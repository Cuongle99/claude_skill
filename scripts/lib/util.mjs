import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readText(file) {
  return fs.readFileSync(file, 'utf8');
}

export function writeText(file, text) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (arguments.length >= 2) return fallback;
    throw new Error(`Cannot read JSON ${file}: ${error.message}`);
  }
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return file;
}

export function pathExists(target) {
  try {
    fs.accessSync(target);
    return true;
  } catch {
    return false;
  }
}

export function sha256(value) {
  const data = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function shortHash(value, length = 12) {
  return sha256(value).slice(0, length);
}

export function nowIso() {
  return new Date().toISOString();
}

export function compactTimestamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

export function slugify(value, fallback = 'item') {
  const slug = String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

export function toPosix(value) {
  return String(value).replace(/\\/g, '/');
}

export function isAbsolutePath(value) {
  return path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value);
}

export function resolveMaybeRelative(root, value) {
  if (!value) return value;
  return path.normalize(isAbsolutePath(value) ? value : path.resolve(root, value));
}

export function relativeTo(root, target) {
  return toPosix(path.relative(root, target) || '.');
}

export function isPathInside(parent, child) {
  if (!parent || !child) return false;
  const normalize = (value) => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const rel = path.relative(normalize(parent), normalize(child));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

export function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  let rest = false;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (rest) {
      positionals.push(token);
      continue;
    }
    if (token === '--') {
      rest = true;
      continue;
    }
    if (token.startsWith('--')) {
      const body = token.slice(2);
      let key;
      let value;
      const eq = body.indexOf('=');
      if (eq >= 0) {
        key = body.slice(0, eq);
        value = body.slice(eq + 1);
      } else {
        key = body;
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          value = next;
          i += 1;
        } else {
          value = true;
        }
      }
      if (Object.prototype.hasOwnProperty.call(flags, key)) {
        flags[key] = asArray(flags[key]).concat(value);
      } else {
        flags[key] = value;
      }
      continue;
    }
    positionals.push(token);
  }
  return { positionals, flags };
}

export function flagValue(flags, key, fallback = undefined) {
  const value = flags[key];
  if (value === undefined) return fallback;
  if (Array.isArray(value)) return value[value.length - 1];
  return value;
}

export function flagList(flags, key) {
  return asArray(flags[key]).flatMap((item) => String(item).split(',')).map((s) => s.trim()).filter(Boolean);
}

export function isFlagOn(flags, key) {
  if (!Object.prototype.hasOwnProperty.call(flags, key)) return false;
  const value = flagValue(flags, key);
  return value === true || value === 'true' || value === '1' || value === 'yes';
}

export function parseViewport(value) {
  const match = String(value || '').trim().match(/^(\d+)\s*[xX]\s*(\d+)$/);
  if (!match) throw new Error(`Invalid viewport "${value}". Expected WIDTHxHEIGHT, e.g. 1440x900`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function runCommand(command, args = [], options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd,
    env: { ...process.env, ...(options.env || {}) },
    input: options.input,
    encoding: 'utf8',
    timeout: options.timeout ?? 120000,
    maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024,
    shell: options.shell ?? false,
    windowsHide: true,
  });
  return {
    command,
    args,
    status: result.status,
    signal: result.signal,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
    error: result.error ? result.error.message : null,
  };
}

export function findExecutable(candidates) {
  for (const candidate of candidates.filter(Boolean)) {
    if (candidate.includes(path.sep) || /^[A-Za-z]:[\\/]/.test(candidate)) {
      if (pathExists(candidate)) return candidate;
      continue;
    }
    const probe = process.platform === 'win32'
      ? runCommand('where', [candidate], { timeout: 5000 })
      : runCommand('which', [candidate], { timeout: 5000 });
    if (probe.status === 0) {
      const first = probe.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      if (first) return first;
    }
  }
  return null;
}

export function defaultBrowserCandidates() {
  const env = process.env.LEO_BROWSER_BIN;
  if (process.platform === 'win32') {
    return [
      env,
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    ];
  }
  if (process.platform === 'darwin') {
    return [
      env,
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  return [env, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
}

export function defaultPhpCandidates() {
  const env = process.env.LEO_PHP_BIN;
  if (process.platform === 'win32') {
    return [
      env,
      'D:/xampp/php/php.exe',
      'C:/xampp/php/php.exe',
      'C:/laragon/bin/php/php.exe',
      'php',
    ];
  }
  return [env, 'php'];
}

export function normalizeUrl(url) {
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.toString();
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function tempDir(prefix = 'leo-ui-kit-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function errorMessage(error) {
  if (!error) return 'Unknown error';
  return error instanceof Error ? error.message : String(error);
}
