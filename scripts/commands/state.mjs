import { loadConfig, loadState, saveState } from '../lib/config.mjs';
import { flagValue, isFlagOn } from '../lib/util.mjs';

const VALID_STATUSES = new Set(['spec_ready', 'blueprint_ready', 'built', 'qa_failed', 'awaiting_user', 'approved']);

export function stateCommand(positionals, flags, context) {
  const action = positionals[0] || 'show';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const state = loadState(config);

  if (action === 'show') {
    if (context.json) console.log(JSON.stringify(state, null, 2));
    else {
      if (!state.activeSection) console.log('No active section.');
      else {
        console.log(`Active section: ${state.activeSection.slug} [${state.activeSection.status}] run=${state.activeSection.runId || '(none)'} hook=${state.activeSection.hook || '(unset)'}`);
        if (state.activeSection.note) console.log(`Note: ${state.activeSection.note}`);
      }
      console.log(`Approved/closed sections: ${(state.history || []).length}`);
    }
    return 0;
  }

  if (action === 'set') {
    const status = String(flagValue(flags, 'status', '') || '');
    if (!VALID_STATUSES.has(status) || status === 'approved') {
      throw new Error('state set requires --status spec_ready|blueprint_ready|built|qa_failed|awaiting_user. Use state approve for explicit approval.');
    }
    const runId = flagValue(flags, 'run') || state.activeSection?.runId || null;
    const slug = flagValue(flags, 'slug') || state.activeSection?.slug || null;
    if (!slug) throw new Error('state set requires --slug <section-slug> for a new active section.');
    const current = state.activeSection;
    if (current && (current.runId !== runId || current.slug !== slug)) {
      const locked = ['built', 'qa_failed', 'awaiting_user'].includes(current.status);
      if (locked && !isFlagOn(flags, 'allow-new')) {
        throw new Error(`Active section "${current.slug}" is ${current.status} and was not explicitly approved. Finish it, get explicit approval (state approve), or ask the user whether to switch sections before passing --allow-new.`);
      }
    }
    const now = new Date().toISOString();
    state.activeSection = {
      ...(current && current.runId === runId && current.slug === slug ? current : {}),
      runId,
      slug,
      title: flagValue(flags, 'title') || current?.title || slug,
      hook: flagValue(flags, 'hook') || current?.hook || null,
      sourceType: flagValue(flags, 'source-type') || current?.sourceType || null,
      status,
      note: flagValue(flags, 'note') || current?.note || null,
      updatedAt: now,
      createdAt: current && current.runId === runId && current.slug === slug && current.createdAt ? current.createdAt : now,
    };
    saveState(config, state);
    if (context.json) console.log(JSON.stringify({ ok: true, state: loadState(config) }, null, 2));
    else console.log(`State: ${slug} -> ${status}${runId ? ` (run ${runId})` : ''}`);
    return 0;
  }

  if (action === 'approve') {
    if (!state.activeSection) throw new Error('No active section to approve.');
    if (state.activeSection.status !== 'awaiting_user') {
      throw new Error(`Only a section in awaiting_user after QA can be approved; current status is "${state.activeSection.status}".`);
    }
    const approved = { ...state.activeSection, status: 'approved', approvedAt: new Date().toISOString(), approvalNote: flagValue(flags, 'note', 'User explicitly approved moving on.') };
    state.history = [...(state.history || []), approved];
    state.activeSection = null;
    saveState(config, state);
    if (context.json) console.log(JSON.stringify({ ok: true, approved, state: loadState(config) }, null, 2));
    else console.log(`Approved section "${approved.slug}". The next design source may now start a new section.`);
    return 0;
  }

  if (action === 'clear') {
    if (!state.activeSection) {
      console.log('No active section to clear.');
      return 0;
    }
    const previous = state.activeSection;
    if (!flagValue(flags, 'reason')) throw new Error('state clear requires --reason "<why>" so the history records why the section was abandoned.');
    state.history = [...(state.history || []), { ...previous, status: 'abandoned', abandonedReason: flagValue(flags, 'reason'), abandonedAt: new Date().toISOString() }];
    state.activeSection = null;
    saveState(config, state);
    console.log(`Cleared active section "${previous.slug}" (recorded as abandoned).`);
    return 0;
  }

  throw new Error(`Unknown state action "${action}". Use: state show | set | approve | clear.`);
}
