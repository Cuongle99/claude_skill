import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectPhpBinary } from './config.mjs';
import { runCommand } from './util.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');
export const PHP_DIR = path.join(PLUGIN_ROOT, 'scripts', 'php');
const JSON_START = '<<<LEO_UI_KIT_JSON>>>';
const JSON_END = '<<<END_LEO_UI_KIT_JSON>>>';

export class PhpBridgeError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = 'PhpBridgeError';
    Object.assign(this, info);
  }
}

export function extractJsonPayload(text) {
  const start = text.lastIndexOf(JSON_START);
  const end = text.lastIndexOf(JSON_END);
  if (start < 0 || end < 0 || end <= start) return null;
  const raw = text.slice(start + JSON_START.length, end).trim();
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new PhpBridgeError(`PHP bridge produced invalid JSON: ${error.message}`, { raw });
  }
}

export function runPhpBridge({ config = null, root = null, script, args = [], timeout = 120000, allowFailure = false }) {
  const php = config?.tools?.php || detectPhpBinary();
  if (!php) throw new PhpBridgeError('PHP CLI not found. Set tools.php in .leo-ui-kit.json or LEO_PHP_BIN.');
  const projectRoot = root || config?.root;
  if (!projectRoot) throw new PhpBridgeError('No PrestaShop root configured for PHP bridge.');
  const scriptPath = path.isAbsolute(script) ? script : path.join(PHP_DIR, script);
  const fullArgs = ['-d', 'display_errors=0', '-d', 'display_startup_errors=0', scriptPath, `--root=${projectRoot}`];
  for (const [key, value] of Object.entries(args || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (value === true) fullArgs.push(`--${key}`);
    else if (Array.isArray(value)) {
      for (const item of value) fullArgs.push(`--${key}=${item}`);
    } else fullArgs.push(`--${key}=${value}`);
  }
  const result = runCommand(php, fullArgs, { cwd: config?.paths?.shopRoot || projectRoot, timeout });
  const payload = extractJsonPayload(result.stdout);
  if (!payload) {
    const message = [
      `PHP bridge ${script} failed (exit ${result.status})`,
      result.error ? `spawn: ${result.error}` : '',
      result.stderr ? `stderr: ${result.stderr.trim().slice(-2000)}` : '',
      result.stdout ? `stdout: ${result.stdout.trim().slice(-2000)}` : '',
    ].filter(Boolean).join('\n');
    if (allowFailure) return { ok: false, payload: null, ...result };
    throw new PhpBridgeError(message, { result });
  }
  if (!payload.ok) {
    const err = new PhpBridgeError(payload.error || `PHP bridge ${script} reported failure`, { payload, result });
    if (allowFailure) return { ok: false, payload, ...result };
    throw err;
  }
  return { ...result, ok: true, payload, data: payload.data };
}

export function runPhpBridgeData(options) {
  return runPhpBridge(options).data;
}
