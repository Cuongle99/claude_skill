#!/usr/bin/env node
import { parseArgs, isFlagOn, errorMessage } from './lib/util.mjs';
import { runSetup } from './commands/setup.mjs';
import { runtimeCommand } from './commands/runtime.mjs';
import { widgetsCommand } from './commands/widgets.mjs';
import { validateCommand } from './commands/validate.mjs';
import { sectionCommand } from './commands/section.mjs';
import { referenceCommand } from './commands/reference.mjs';
import { qaCommand } from './commands/qa.mjs';
import { assetsCommand } from './commands/assets.mjs';
import { scssCommand } from './commands/scss.mjs';
import { productsCommand } from './commands/products.mjs';
import { mediaCommand } from './commands/media.mjs';
import { modulesCommand } from './commands/modules.mjs';
import { docsCommand } from './commands/docs.mjs';
import { stateCommand } from './commands/state.mjs';
import { runCommand } from './commands/run.mjs';

const HELP = `leo-ui-kit — PrestaShop Leo Elements conversion toolkit

Usage:
  node leo.mjs <command> [action] [options]

Commands:
  setup detect|init|doctor               Detect project, write .leo-ui-kit.json, or check tooling
  runtime snapshot|verify                Read-only runtime inventory and staleness check
  widgets schema                         Dump real Section/Column/widget control schemas
  validate                               Validate a blueprint against runtime + project policy
  section apply|rollback                 Dry-run/apply exactly one section; restore a backup
  reference capture|import|analyze       Capture a demo-site baseline or import HTML/images
  assets build|verify                    Run configured asset build and verify compiled CSS
  scss audit                             Audit SCSS changes against styleGaps and widget schemas
  products list|verify|create            Inspect Product List templates; verify a template
  media prepare|verify|publish           Stage/validate media, verify public URLs, publish to files
  modules list|inspect|apply             Menu / slideshow / blog data helpers
  qa run|report                          Browser capture, DOM checks, and QA report
  docs audit|regen                       Audit project docs and regenerate widget references
  state show|set|approve|clear           Single-section workflow state
  run create|latest                      Create or locate a workspace run

Global options:
  --config <path>   Use a specific .leo-ui-kit.json
  --json            Print machine-readable JSON
  --help            Show this help
`;

async function main() {
  const argv = process.argv.slice(2);
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return 0;
  }
  const { positionals, flags } = parseArgs(argv);
  const command = positionals[0];
  const rest = positionals.slice(1);
  const context = {
    json: isFlagOn(flags, 'json'),
    startDir: process.cwd(),
  };
  switch (command) {
    case 'setup':
      return runSetup(rest, flags, context);
    case 'runtime':
      return runtimeCommand(rest, flags, context);
    case 'widgets':
      return widgetsCommand(rest, flags, context);
    case 'validate':
      return validateCommand(rest, flags, context);
    case 'section':
      return sectionCommand(rest, flags, context);
    case 'reference':
      return await referenceCommand(rest, flags, context);
    case 'qa':
      return await qaCommand(rest, flags, context);
    case 'assets':
      return await assetsCommand(rest, flags, context);
    case 'scss':
      return scssCommand(rest, flags, context);
    case 'products':
      return productsCommand(rest, flags, context);
    case 'media':
      return await mediaCommand(rest, flags, context);
    case 'modules':
      return modulesCommand(rest, flags, context);
    case 'docs':
      return docsCommand(rest, flags, context);
    case 'state':
      return stateCommand(rest, flags, context);
    case 'run':
      return runCommand(rest, flags, context);
    default:
      console.error(`Unknown or not-yet-available command "${command}". Run with --help for the command list.`);
      return 1;
  }
}

try {
  const code = await main();
  process.exitCode = typeof code === 'number' ? code : 0;
} catch (error) {
  const json = process.argv.includes('--json');
  if (json) {
    console.log(JSON.stringify({ ok: false, error: errorMessage(error), details: error.payload || null }, null, 2));
  } else {
    console.error(`Error: ${errorMessage(error)}`);
    if (process.env.LEO_DEBUG && error?.stack) console.error(error.stack);
    if (error.payload?.details) {
      console.error(JSON.stringify(error.payload.details, null, 2));
    }
  }
  process.exitCode = 1;
}
