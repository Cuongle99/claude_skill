import { createRun, latestRunDir, loadConfig } from '../lib/config.mjs';
import { ensureScssBaseline } from '../lib/scss-audit.mjs';
import { flagValue, relativeTo } from '../lib/util.mjs';

export function runCommand(positionals, flags, context) {
  const action = positionals[0] || 'create';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  if (action === 'create') {
    const slug = flagValue(flags, 'slug') || positionals[1] || 'section';
    const created = createRun(config, slug, flagValue(flags, 'run') || null);
    ensureScssBaseline(config, created.runId);
    const out = {
      action: 'run.create',
      runId: created.runId,
      slug: created.slug,
      runDir: created.run,
      paths: created.meta.paths,
      relativeRunDir: relativeTo(config.root, created.run),
    };
    if (context.json) console.log(JSON.stringify(out, null, 2));
    else {
      console.log(`Run created: ${out.runId}`);
      console.log(`Directory: ${out.runDir}`);
      console.log(`Use --run ${out.runId} with runtime snapshot, reference capture, qa run, and state set.`);
    }
    return 0;
  }
  if (action === 'latest') {
    const latest = latestRunDir(config);
    if (!latest) throw new Error('No runs exist yet under the workspace.');
    const out = { action: 'run.latest', runDir: latest, runId: latest ? latest.split(/[\\/]/).pop() : null };
    if (context.json) console.log(JSON.stringify(out, null, 2));
    else console.log(out.runId);
    return 0;
  }
  throw new Error(`Unknown run action "${action}". Use: run create --slug <slug> [--run <id>] | run latest.`);
}
