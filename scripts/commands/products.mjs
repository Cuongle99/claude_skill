import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { runPhpBridge } from '../lib/php.mjs';
import { flagValue, isFlagOn } from '../lib/util.mjs';
import { fetchRuntime } from './runtime.mjs';

export function productsCommand(positionals, flags, context) {
  const action = positionals[0] || 'list';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });

  if (action === 'list') {
    const runtime = fetchRuntime(config);
    const templates = (runtime.productListTemplates || []).map((tpl) => ({
      ...tpl,
      selectable: tpl.plistKey !== 'default' && tpl.themeTemplate?.exists === true && tpl.shopActive === true,
    }));
    const result = {
      action: 'products.list',
      runtimeHash: runtime.snapshotHash,
      homeCategory: runtime.homeCategory,
      templates,
      note: 'Only show templates and ask the user to choose; never auto-select one, never use "default".',
    };
    if (context.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`Home category option: ${runtime.homeCategory.optionKey} (${runtime.homeCategory.name})`);
      console.log(`Product List templates for shop #${runtime.shop.id}: ${templates.length}`);
      for (const tpl of templates) {
        console.log(`  ${tpl.selectable ? '[selectable]' : '[NOT selectable]'} ${tpl.plistKey} — "${tpl.name}"`);
        console.log(`    theme .tpl: ${tpl.themeTemplate?.exists ? 'present' : 'MISSING'} (${tpl.themeTemplate?.path || ''})`);
        console.log(`    recordActive=${tpl.recordActive}, shopActive=${tpl.shopActive}, usedIn=${tpl.usage?.length ?? 0} widget(s)`);
        for (const ref of (tpl.usage || []).slice(0, 8)) {
          console.log(`      - content #${ref.contentId} ${ref.hook} section ${ref.sectionId} (${ref.widgetType})`);
        }
      }
      console.log('Ask the user which template to use (or whether to create a new one) before building a product widget.');
    }
    return 0;
  }

  if (action === 'verify') {
    const key = flagValue(flags, 'key') || positionals[1];
    if (!key) throw new Error('products verify requires --key <plist_key>.');
    const result = runPhpBridge({ config, script: 'products.php', args: { action: 'verify', key } }).data;
    if (context.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`${result.valid ? 'VALID' : 'INVALID'}: ${result.key} — "${result.name}"`);
      console.log(`  record #${result.id}, shopActive=${result.shopActive}`);
      console.log(`  theme .tpl: ${result.themeTemplate.exists ? 'present' : 'MISSING'} (${result.themeTemplate.path})`);
      console.log(`  module .tpl: ${result.moduleTemplate.exists ? 'present' : 'absent'} (${result.moduleTemplate.path})`);
    }
    return result.valid ? 0 : 2;
  }

  if (action === 'create') {
    const plan = flagValue(flags, 'plan') || positionals[1];
    if (!plan) throw new Error('products create requires --plan <template-plan.json> [--apply].');
    const planPath = path.resolve(process.cwd(), plan);
    const result = runPhpBridge({
      config,
      script: 'products.php',
      args: { action: 'create', plan: planPath, apply: isFlagOn(flags, 'apply') },
    }).data;
    if (context.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`${result.dryRun ? 'DRY RUN — nothing written' : 'CREATED'}: template ${result.key} — "${result.name}"`);
      console.log(`  target .tpl: ${result.targetFile} (${result.tplBytes} bytes, hash ${result.tplHash})`);
      if (!result.dryRun) console.log(`  record #${result.recordId}; fileExists=${result.fileExists}; shopActive=${result.shopActive}; valid=${result.valid}`);
      console.log(result.message);
      if (result.dryRun) console.log('Re-run with --apply only after the user approved this template plan.');
    }
    return result.dryRun || result.valid ? 0 : 2;
  }

  throw new Error(`Unknown products action "${action}". Use: products list | verify | create.`);
}
