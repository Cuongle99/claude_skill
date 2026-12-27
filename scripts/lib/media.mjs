import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, workspacePaths } from './config.mjs';
import { openBrowser } from './browser.mjs';
import { planManifestPublish, publishManifestViaShopifyApi, resolveUploadMode } from './shopify-files.mjs';
import { ensureDir, nowIso, pathExists, readJson, sha256, sleep, slugify, writeJson } from './util.mjs';

const CONTENT_TYPE_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

export function probeImageDimensions(buffer) {
  try {
    if (buffer.length >= 24 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), format: 'png' };
    }
    if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7), format: 'jpeg' };
        }
        offset += 2 + length;
      }
    }
    if (buffer.length >= 10 && buffer.toString('ascii', 0, 4) === 'GIF8') {
      return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8), format: 'gif' };
    }
    if (buffer.length >= 30 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buffer.toString('ascii', 12, 16);
      if (chunk === 'VP8X') {
        return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3), format: 'webp' };
      }
      if (chunk === 'VP8 ') {
        return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff, format: 'webp' };
      }
      if (chunk === 'VP8L') {
        const bits = buffer.readUInt32LE(21);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), format: 'webp' };
      }
    }
  } catch {
    // ignore malformed buffers
  }
  return { width: null, height: null, format: null };
}

export function defaultManifestPath(config, explicit = null) {
  if (explicit) return path.resolve(process.cwd(), explicit);
  return path.join(workspacePaths(config).media, 'manifest.json');
}

export function loadMediaManifest(file) {
  if (pathExists(file)) {
    const data = readJson(file);
    if (data && Array.isArray(data.entries)) return data;
  }
  return {
    schemaVersion: 1,
    kind: 'leo-ui-kit.media-manifest',
    createdAt: nowIso(),
    updatedAt: null,
    entries: [],
  };
}

export function saveMediaManifest(file, manifest) {
  const next = { ...manifest, updatedAt: nowIso() };
  writeJson(file, next);
  return next;
}

function extensionFrom(url, contentType) {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (CONTENT_TYPE_EXT[ct]) return CONTENT_TYPE_EXT[ct];
  try {
    const ext = path.extname(new URL(url).pathname).replace('.', '').toLowerCase();
    if (ext && /^[a-z0-9]{2,5}$/.test(ext)) return ext === 'jpeg' ? 'jpg' : ext;
  } catch {
    // ignore
  }
  return 'bin';
}

function kindFrom(contentType, fallback = 'image') {
  const ct = String(contentType || '').toLowerCase();
  if (ct.startsWith('video/')) return 'video';
  return fallback;
}

export function sanitizeStagingName(name) {
  const ext = path.extname(name);
  const base = slugify(path.basename(name, ext), 'asset');
  return `${base}${ext.toLowerCase()}`;
}

export async function downloadAsset(url, stagingDir, filenameBase) {
  if (/^data:/i.test(url)) {
    return { skipped: true, reason: 'data: URI; export the asset manually and use media prepare --files.' };
  }
  if (!/^https?:\/\//i.test(url)) {
    return { skipped: true, reason: 'not an absolute http(s) URL.' };
  }
  ensureDir(stagingDir);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  let response;
  try {
    response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
  } catch (error) {
    return { skipped: true, reason: `download failed: ${error.message}` };
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) return { skipped: true, reason: `HTTP ${response.status}` };
  const contentType = response.headers.get('content-type') || '';
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength && contentLength > 40 * 1024 * 1024) return { skipped: true, reason: `too large (${contentLength} bytes)` };
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length > 40 * 1024 * 1024) return { skipped: true, reason: 'too large (>40MB)' };
  const ext = extensionFrom(url, contentType);
  const filename = `${slugify(filenameBase, 'asset')}.${ext}`;
  const localPath = path.join(stagingDir, filename);
  fs.writeFileSync(localPath, buffer);
  const dims = contentType.startsWith('image/') ? probeImageDimensions(buffer) : { width: null, height: null, format: null };
  return {
    skipped: false,
    localPath,
    filename,
    bytes: buffer.length,
    sha256: sha256(buffer),
    contentType: contentType || null,
    width: dims.width,
    height: dims.height,
    format: dims.format,
    kind: kindFrom(contentType, 'image'),
  };
}

export function stageLocalFile(filePath, stagingDir) {
  if (!pathExists(filePath)) throw new Error(`File not found: ${filePath}`);
  ensureDir(stagingDir);
  const stat = fs.statSync(filePath);
  const filename = sanitizeStagingName(path.basename(filePath));
  const localPath = path.join(stagingDir, filename);
  if (path.resolve(filePath) !== path.resolve(localPath)) fs.copyFileSync(filePath, localPath);
  const buffer = fs.readFileSync(localPath);
  const isVideo = /\.(mp4|webm|mov)$/i.test(filename);
  const dims = isVideo ? { width: null, height: null, format: null } : probeImageDimensions(buffer);
  return {
    localPath,
    filename,
    bytes: stat.size,
    sha256: sha256(buffer),
    contentType: isVideo ? 'video/*' : `image/${dims.format || path.extname(filename).replace('.', '') || 'unknown'}`,
    width: dims.width,
    height: dims.height,
    format: dims.format,
    kind: isVideo ? 'video' : 'image',
  };
}

export function entryKey(entry) {
  return entry.sourceUrl || entry.localPath || entry.filename;
}

export function upsertManifestEntry(manifest, entry) {
  const key = entryKey(entry);
  const index = manifest.entries.findIndex((e) => entryKey(e) === key || (entry.localPath && e.localPath === entry.localPath));
  if (index >= 0) {
    manifest.entries[index] = { ...manifest.entries[index], ...entry, id: manifest.entries[index].id };
    return manifest.entries[index];
  }
  const id = `media-${String(manifest.entries.length + 1).padStart(3, '0')}`;
  const created = { id, status: 'staged', publicUrl: null, ...entry };
  manifest.entries.push(created);
  return created;
}

export async function verifyPublicUrl(url) {
  const result = { url, ok: false, status: null, contentType: null, bytes: null, width: null, height: null, error: null, checks: [] };
  if (!/^https?:\/\//i.test(url)) {
    result.error = 'URL is not absolute http(s).';
    return result;
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    result.error = 'Invalid URL.';
    return result;
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1') {
    result.checks.push({ name: 'public_host', ok: false, detail: 'localhost is not a public URL' });
  } else if (/^admin\./i.test(host)) {
    result.checks.push({ name: 'public_host', ok: false, detail: 'admin host is not a public file URL' });
  } else {
    result.checks.push({ name: 'public_host', ok: true, detail: host });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    result.status = response.status;
    result.contentType = response.headers.get('content-type') || null;
    if (!response.ok) {
      result.error = `HTTP ${response.status}`;
      return result;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    result.bytes = buffer.length;
    const ct = String(result.contentType || '');
    if (!ct.startsWith('image/') && !ct.startsWith('video/')) {
      result.checks.push({ name: 'media_content_type', ok: false, detail: ct || 'missing content-type' });
    } else {
      result.checks.push({ name: 'media_content_type', ok: true, detail: ct });
    }
    if (ct.startsWith('image/')) {
      const dims = probeImageDimensions(buffer);
      result.width = dims.width;
      result.height = dims.height;
      result.checks.push({ name: 'image_decodes', ok: Boolean(dims.width && dims.height), detail: dims.width ? `${dims.width}x${dims.height}` : 'dimensions not parsed (svg or unsupported format)' });
      if (dims.width && dims.height) {
        result.checks.push({ name: 'non_trivial_size', ok: buffer.length > 64, detail: `${buffer.length} bytes` });
      }
    }
    result.ok = result.checks.every((c) => c.ok);
    return result;
  } catch (error) {
    result.error = error.message;
    return result;
  } finally {
    clearTimeout(timer);
  }
}

const CDN_URL_RE = /https:\/\/cdn\.shopify\.com\/s\/files\/[^"'\s<>\\]+/gi;

export function extractShopifyCdnUrls(html) {
  const matches = String(html || '').match(CDN_URL_RE) || [];
  return [...new Set(matches.map((u) => u.replace(/[),.;]+$/, '')))];
}

export function matchNewCdnUrlForFile(beforeUrls, afterUrls, filename) {
  const before = new Set(beforeUrls || []);
  const added = (afterUrls || []).filter((u) => !before.has(u));
  if (!added.length) return null;
  const ext = path.extname(filename || '');
  const stem = path.basename(filename || '', ext).toLowerCase();
  const fullLower = String(filename || '').toLowerCase();
  if (!stem) return null;
  const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedExt = ext ? ext.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  // Match exact filename or Shopify APPEND_UUID suffix (`<stem>_<uuid>.<ext>`), avoiding shared-prefix collisions.
  const exactRe = new RegExp(`/${escapedStem}(?:_[a-f0-9-]{8,})?${escapedExt}(?:\\?|$)`, 'i');
  return added.find((url) => exactRe.test(url))
    || added.find((url) => {
      try {
        return path.basename(new URL(url).pathname).toLowerCase() === fullLower;
      } catch {
        return false;
      }
    })
    || null;
}

export async function publishManifest(config, manifest, manifestPath, options = {}) {
  const mode = resolveUploadMode(config, options.mode, options.deps);
  if (mode === 'browser') {
    const result = await publishManifestViaBrowser(config, manifest, manifestPath, options);
    return { mode: 'browser', reused: [], failed: [], ...result };
  }
  return publishManifestViaShopifyApi(config, manifest, manifestPath, {
    ...options,
    mode,
    verifyUrl: options.verifyUrl || verifyPublicUrl,
    saveManifest: options.saveManifest || saveMediaManifest,
  });
}

export { planManifestPublish, resolveUploadMode };

/**
 * Fallback automation of Shopify Files upload using a persistent, headed browser profile.
 * Prefer `shopify-cli` or `shopify-admin-api` modes whenever available.
 * The user must already be logged into the admin; the script never reads or stores cookies.
 */
export async function publishManifestViaBrowser(config, manifest, manifestPath, options = {}) {
  const pending = manifest.entries.filter((e) => e.status !== 'published' && e.localPath && pathExists(e.localPath));
  if (!pending.length) return { uploaded: [], pending: [], note: 'No staged local files to upload.' };
  const adminUrl = config.media?.adminUrl;
  if (!adminUrl) throw new Error('config.media.adminUrl is not configured.');
  const browser = await openBrowser(config, {
    headed: true,
    forceHeaded: true,
    headless: false,
    persistProfile: true,
    attachPort: options.attachPort,
  });
  const uploaded = [];
  const notes = [];
  try {
    await browser.session.navigate(adminUrl, { timeout: 60000, settleMs: 2000 });
    const timeout = Number(options.timeoutMs || 180000);
    const started = Date.now();
    let ready = false;
    while (Date.now() - started < timeout) {
      const probe = await browser.session.evaluate(() => {
        const inputs = [...document.querySelectorAll('input[type="file"]')];
        return {
          fileInputs: inputs.length,
          url: location.href,
          title: document.title,
          loginVisible: /log in|sign in/i.test(document.body?.innerText?.slice(0, 2000) || ''),
        };
      }).catch(() => null);
      if (probe?.fileInputs > 0) {
        ready = true;
        break;
      }
      if (options.log) options.log(`Waiting for Shopify Files upload UI or login… (${probe?.title || 'loading'})`);
      await sleep(2500);
    }
    if (!ready) {
      notes.push('File input was not found in the admin page (login required, different Shopify UI, or blocked automation). Entries remain staged; upload manually and use media register.');
      return { uploaded, pending: pending.map((e) => e.id), notes };
    }
    const beforeHtml = await browser.session.evaluate('document.documentElement.outerHTML').catch(() => '');
    const beforeUrls = extractShopifyCdnUrls(beforeHtml);
    const { root } = await browser.session.send('DOM.getDocument', { depth: 1 });
    const { nodeId } = await browser.session.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type="file"]' });
    if (!nodeId) {
      notes.push('Upload input disappeared before upload.');
      return { uploaded, pending: pending.map((e) => e.id), notes };
    }
    await browser.session.send('DOM.setFileInputFiles', { nodeId, files: pending.map((e) => e.localPath) });
    notes.push(`Selected ${pending.length} file(s) in the admin file input. Polling for newly published CDN URLs…`);
    const maxWait = Number(options.uploadWaitMs || 30000);
    const pollDeadline = Date.now() + maxWait;
    while (Date.now() < pollDeadline) {
      await sleep(2500);
      const afterHtml = await browser.session.evaluate('document.documentElement.outerHTML').catch(() => '');
      const afterUrls = extractShopifyCdnUrls(afterHtml);
      for (const entry of pending) {
        if (entry.status === 'published') continue;
        const candidate = matchNewCdnUrlForFile(beforeUrls, afterUrls, entry.filename);
        if (!candidate) continue;
        const verification = await verifyPublicUrl(candidate);
        if (verification.ok) {
          entry.publicUrl = candidate;
          entry.status = 'published';
          entry.publishedAt = nowIso();
          uploaded.push({ id: entry.id, publicUrl: entry.publicUrl });
        }
      }
      if (pending.every((e) => e.status === 'published')) break;
    }
    saveMediaManifest(manifestPath, manifest);
    const remaining = pending.filter((e) => e.status !== 'published').map((e) => e.id);
    if (remaining.length) notes.push(`Could not auto-detect public URLs for: ${remaining.join(', ')}. Copy each public file URL from Shopify Files and run "media register --manifest <file> --entry <id-or-filename> --url <url>".`);
    return { uploaded, pending: remaining, notes };
  } finally {
    if (!options.keepOpen) browser.close();
  }
}
