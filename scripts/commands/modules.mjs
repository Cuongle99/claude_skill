import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { flagValue, isFlagOn } from '../lib/util.mjs';

export function modulesCommand(positionals, flags, context) {
  const action = positionals[0] || 'inspect';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });

  if (action === 'inspect' || action === 'list') {
    const data = runPhpBridge({ config, script: 'modules.php', args: { action: 'inspect' } }).data;
    if (context.json) console.log(JSON.stringify(data, null, 2));
    else {
      console.log(`Menu module: ${data.menu.available ? 'available' : 'not available'} — ${data.menu.groups.length} group(s)`);
      for (const group of data.menu.groups) {
        console.log(`  [menu] #${group.id} "${group.title}" randkey=${group.randkey} items=${group.itemCount} active=${group.active} hook=${group.hook || '(none)'}`);
      }
      console.log(`Slideshow module: ${data.slideshow.available ? 'available' : 'not available'} — ${data.slideshow.groups.length} group(s)`);
      for (const group of data.slideshow.groups) {
        console.log(`  [slideshow] #${group.id} "${group.title}" randkey=${group.randkey} slides=${group.slides.length} active=${group.active}`);
      }
      console.log(`Blog module: ${data.blog.available ? 'available' : 'not available'} — ${data.blog.categories.length} categories, ${data.blog.postCount} post(s)`);
      for (const cat of data.blog.categories) {
        console.log(`  [blog] category #${cat.id} "${cat.title}" active=${cat.active}`);
      }
      console.log('Use real randkeys/IDs from this output; do not invent them.');
    }
    return 0;
  }

  if (action === 'apply') {
    const plan = flagValue(flags, 'plan') || positionals[1];
    if (!plan) throw new Error('modules apply requires --plan <module-plan.json> [--apply].');
    const planPath = path.resolve(process.cwd(), plan);
    const result = runPhpBridge({
      config,
      script: 'modules.php',
      args: { action: 'apply', plan: planPath, apply: isFlagOn(flags, 'apply') },
    }).data;
    if (context.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`${result.dryRun ? 'DRY RUN — nothing written' : 'APPLIED'}: ${result.scope} "${result.groupTitle}"`);
      if (result.scope === 'slideshow') console.log(`  slides: ${result.slideCount}`);
      if (result.scope === 'menu') console.log(`  items: ${result.itemCount}`);
      if (!result.dryRun) {
        console.log(`  group #${result.groupId} randkey=${result.randkey}`);
        if (result.slideIds) console.log(`  slide IDs: ${result.slideIds.join(', ')}`);
        if (result.items) console.log(`  item IDs: ${result.items.map((i) => `${i.id}:${i.title}`).join(', ')}`);
        console.log(`  verified=${result.verified}`);
      }
      console.log(result.message);
      if (result.dryRun) console.log('Re-run with --apply only after the user confirmed this plan.');
    }
    return result.dryRun || result.verified ? 0 : 2;
  }

  throw new Error(`Unknown modules action "${action}". Use: modules inspect | apply.`);
}
