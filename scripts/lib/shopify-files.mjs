import fs from 'node:fs';
import path from 'node:path';
import { adminUrlFromStoreDomain, normalizeShopifyStoreDomain, workspacePaths } from './config.mjs';
import {
  findExecutable,
  nowIso,
  pathExists,
  readJson,
  runCommand,
  sha256,
  sleep,
  tempDir,
  writeJson,
} from './util.mjs';

export const DEFAULT_SHOPIFY_API_VERSION = '2026-10';
export const DEFAULT_TOKEN_ENV = 'SHOPIFY_ADMIN_TOKEN';
export const DEFAULT_DUPLICATE_MODE = 'APPEND_UUID';
export const LARGE_IMAGE_WARN_BYTES = 1024 * 1024;
export const REQUIRED_SHOPIFY_SCOPES = 'read_files,write_files';

export const VALID_UPLOAD_MODES = new Set(['auto', 'shopify-cli', 'shopify-admin-api', 'browser']);
export const VALID_DUPLICATE_MODES = new Set(['APPEND_UUID', 'REPLACE', 'RAISE_ERROR']);

export const STAGED_UPLOADS_CREATE_MUTATION = `mutation StagedUploadsCreate($input: [StagedUploadInput!]!) {
  stagedUploadsCreate(input: $input) {
    stagedTargets {
      url
      resourceUrl
      parameters {
        name
        value
      }
    }
    userErrors {
      field
      message
    }
  }
}`;

export const FILE_CREATE_MUTATION = `mutation FileCreate($files: [FileCreateInput!]!) {
  fileCreate(files: $files) {
    files {
      id
      fileStatus
      fileErrors {
        code
        message
        details
      }
      ... on MediaImage {
        image {
          url
          width
          height
        }
      }
      ... on GenericFile {
        url
      }
      ... on Video {
        sources {
          url
          mimeType
          width
          height
        }
      }
    }
    userErrors {
      field
      message
      code
    }
  }
}`;

export const POLL_FILES_QUERY = `query PollFiles($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on File {
      id
      fileStatus
      fileErrors {
        code
        message
        details
      }
    }
    ... on MediaImage {
      image {
        url
        width
        height
      }
    }
    ... on GenericFile {
      url
    }
    ... on Video {
      sources {
        url
        mimeType
        width
        height
      }
    }
  }
}`;

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

export { adminUrlFromStoreDomain, normalizeShopifyStoreDomain };

export function resolveStoreDomain(config, explicitStore = null) {
  if (explicitStore) return normalizeShopifyStoreDomain(explicitStore);
  if (config.media?.storeDomain) return normalizeShopifyStoreDomain(config.media.storeDomain);
  if (config.media?.adminUrl) {
    try {
      return normalizeShopifyStoreDomain(config.media.adminUrl);
    } catch {
      return null;
    }
  }
  return null;
}

export function findShopifyCli(finder = findExecutable) {
  return finder(['shopify']);
}

export function resolveUploadMode(config, explicitMode = null, deps = {}) {
  const rawMode = String(explicitMode || config.media?.uploadMode || 'auto').trim().toLowerCase();
  if (!VALID_UPLOAD_MODES.has(rawMode)) {
    throw new Error(`Invalid upload mode "${rawMode}". Use: auto | shopify-cli | shopify-admin-api | browser.`);
  }
  if (rawMode !== 'auto') return rawMode;
  const tokenEnv = config.media?.tokenEnv || DEFAULT_TOKEN_ENV;
  const env = deps.env || process.env;
  if (env[tokenEnv] && String(env[tokenEnv]).trim()) return 'shopify-admin-api';
  const cli = deps.shopifyCli !== undefined ? deps.shopifyCli : findShopifyCli();
  if (cli) return 'shopify-cli';
  return 'browser';
}

export function fileSha256(filePath) {
  return sha256(fs.readFileSync(filePath));
}

export function cacheFilePath(config) {
  return path.join(workspacePaths(config).media, 'uploaded-cache.json');
}

export function loadUploadCache(file) {
  if (!pathExists(file)) return { schemaVersion: 1, entries: {} };
  const data = readJson(file, { schemaVersion: 1, entries: {} });
  return {
    schemaVersion: 1,
    entries: data && typeof data.entries === 'object' && !Array.isArray(data.entries) ? data.entries : {},
  };
}

export function saveUploadCache(file, cache) {
  writeJson(file, { schemaVersion: 1, updatedAt: nowIso(), entries: cache.entries || {} });
}

export function cacheKey(storeDomain, hash) {
  return `${storeDomain || 'default'}:${hash}`;
}

export function inferMimeType(entry) {
  const ct = String(entry.contentType || '').split(';')[0].trim().toLowerCase();
  if (ct && !ct.endsWith('/*') && ct !== 'image/unknown') return ct;
  const ext = path.extname(entry.filename || entry.localPath || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function inferFileContentType(mimeType) {
  const ct = String(mimeType || '').toLowerCase();
  if (ct.startsWith('video/')) return 'VIDEO';
  if (ct.startsWith('image/')) return 'IMAGE';
  return 'FILE';
}

export function extractPublicUrlFromFileNode(node) {
  if (!node || typeof node !== 'object') return null;
  if (node.image?.url) return node.image.url;
  if (node.url) return node.url;
  if (Array.isArray(node.sources) && node.sources.length) {
    const sorted = [...node.sources]
      .filter((s) => s && s.url)
      .sort((a, b) => ((Number(b.width) || 0) * (Number(b.height) || 0)) - ((Number(a.width) || 0) * (Number(a.height) || 0)));
    if (sorted[0]?.url) return sorted[0].url;
  }
  return null;
}

export function authHelpCommand(storeDomain) {
  const target = storeDomain || '<your-store>.myshopify.com';
  return `shopify store auth --store ${target} --scopes ${REQUIRED_SHOPIFY_SCOPES} --json`;
}

function isAuthErrorText(text) {
  return /not authenticated|store auth|unauthorized|401|access denied|missing.*scope|invalid.*token|login required|no stored/i.test(String(text || ''));
}

export function createShopifyCliTransport({ storeDomain, apiVersion = DEFAULT_SHOPIFY_API_VERSION, exec = runCommand } = {}) {
  if (!storeDomain) throw new Error('Shopify store domain is required. Set media.storeDomain in .leo-ui-kit.json or pass --store <store>.myshopify.com.');
  return {
    mode: 'shopify-cli',
    storeDomain,
    async executeGraphql(query, variables = {}, { allowMutations = false } = {}) {
      const dir = tempDir('leo-ui-kit-shopify-');
      const queryFile = path.join(dir, 'op.graphql');
      const varFile = path.join(dir, 'vars.json');
      try {
        fs.writeFileSync(queryFile, query, 'utf8');
        fs.writeFileSync(varFile, JSON.stringify(variables || {}), 'utf8');
        const args = [
          'store',
          'execute',
          '--store',
          storeDomain,
          '--version',
          apiVersion,
          '--query-file',
          queryFile,
          '--variable-file',
          varFile,
          '--no-input',
          '--json',
        ];
        if (allowMutations) args.push('--allow-mutations');
        const res = exec('shopify', args, { timeout: 60000, shell: process.platform === 'win32' });
        const combined = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
        let parsed = null;
        try {
          parsed = JSON.parse(String(res.stdout || '').trim());
        } catch {
          // Non-JSON error output handled below.
        }
        if (res.status !== 0) {
          const msg = parsed?.error?.message || parsed?.errors?.[0]?.message || res.error || combined || `exit code ${res.status}`;
          if (isAuthErrorText(msg)) {
            const err = new Error(`Shopify CLI authentication required for ${storeDomain}. Run: ${authHelpCommand(storeDomain)}`);
            err.code = 'shopify_auth_required';
            throw err;
          }
          throw new Error(`Shopify CLI execute failed: ${msg}`);
        }
        if (!parsed) throw new Error(`Shopify CLI returned non-JSON output: ${combined.slice(0, 300)}`);
        if (Array.isArray(parsed.errors) && parsed.errors.length) {
          const msg = parsed.errors.map((e) => e.message || String(e)).join('; ');
          if (isAuthErrorText(msg)) {
            const err = new Error(`Shopify CLI authentication/scope error for ${storeDomain}: ${msg}. Run: ${authHelpCommand(storeDomain)}`);
            err.code = 'shopify_auth_required';
            throw err;
          }
          throw new Error(`Shopify GraphQL error: ${msg}`);
        }
        return parsed.data ?? parsed;
      } finally {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          // ignore temp cleanup failure
        }
      }
    },
  };
}

export function createAdminApiTransport({ storeDomain, apiVersion = DEFAULT_SHOPIFY_API_VERSION, token, fetchImpl = fetch } = {}) {
  if (!storeDomain) throw new Error('Shopify store domain is required. Set media.storeDomain in .leo-ui-kit.json or pass --store <store>.myshopify.com.');
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error(`Missing Shopify Admin API token in environment variable.`);
  const endpoint = `https://${storeDomain}/admin/api/${apiVersion}/graphql.json`;
  return {
    mode: 'shopify-admin-api',
    storeDomain,
    async executeGraphql(query, variables = {}) {
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Shopify-Access-Token': cleanToken,
          },
          body: JSON.stringify({ query, variables }),
        });
      } catch (error) {
        const msg = String(error?.message || error).replaceAll(cleanToken, '[REDACTED]');
        throw new Error(`Shopify Admin API request failed: ${msg}`);
      }
      if (response.status === 401 || response.status === 403) {
        const err = new Error(`Shopify Admin API rejected credentials for ${storeDomain} (HTTP ${response.status}). Check token and ${REQUIRED_SHOPIFY_SCOPES} scopes.`);
        err.code = 'shopify_auth_required';
        throw err;
      }
      if (!response.ok) {
        throw new Error(`Shopify Admin API returned HTTP ${response.status}.`);
      }
      const parsed = await response.json();
      if (Array.isArray(parsed.errors) && parsed.errors.length) {
        throw new Error(`Shopify GraphQL error: ${parsed.errors.map((e) => e.message || String(e)).join('; ')}`);
      }
      return parsed.data;
    },
  };
}

export async function uploadToStagedTarget(target, { buffer, filename, mimeType }, { fetchImpl = fetch, maxRetries = 2, retryDelayMs = 500, sleepImpl = sleep } = {}) {
  const buildForm = () => {
    const form = new FormData();
    // Shopify GCS/S3 targets require signed policy fields to precede the file part.
    for (const param of target.parameters || []) {
      form.append(param.name, param.value);
    }
    form.append('file', new Blob([buffer], { type: mimeType }), filename);
    return form;
  };
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetchImpl(target.url, { method: 'POST', body: buildForm() });
      if (response.ok) return { ok: true, status: response.status };
      lastError = new Error(`Staged upload failed with HTTP ${response.status}`);
      if (response.status < 500 || attempt === maxRetries) throw lastError;
    } catch (error) {
      lastError = error;
      const isHttpClientError = /HTTP 4\d\d/.test(String(error?.message || ''));
      if (isHttpClientError || attempt === maxRetries) throw error;
    }
    await sleepImpl(retryDelayMs * (2 ** attempt));
  }
  throw lastError || new Error('Staged upload failed.');
}

export async function pollFilesUntilReady(transport, fileIds, { maxWaitMs = 60000, initialDelayMs = 1000, sleepImpl = sleep, nowImpl = Date.now } = {}) {
  const results = new Map();
  let pendingIds = [...fileIds];
  let delay = initialDelayMs;
  const deadline = nowImpl() + maxWaitMs;
  while (pendingIds.length) {
    const data = await transport.executeGraphql(POLL_FILES_QUERY, { ids: pendingIds }, { allowMutations: false });
    const nodes = Array.isArray(data?.nodes) ? data.nodes : [];
    const nextPending = [];
    const seen = new Set();
    for (const node of nodes) {
      if (!node?.id) continue;
      seen.add(node.id);
      if (node.fileStatus === 'READY' || node.fileStatus === 'FAILED') {
        results.set(node.id, node);
      } else {
        nextPending.push(node.id);
      }
    }
    for (const id of pendingIds) {
      if (!seen.has(id)) nextPending.push(id);
    }
    pendingIds = nextPending;
    if (!pendingIds.length) break;
    if (nowImpl() >= deadline) break;
    await sleepImpl(delay);
    delay = Math.min(delay * 2, 4000);
  }
  return { results, timedOutIds: pendingIds };
}

export function planManifestPublish(config, manifest, options = {}) {
  const storeDomain = resolveStoreDomain(config, options.storeDomain);
  const uploadMode = resolveUploadMode(config, options.mode, options.deps);
  const useCache = options.noCache ? false : (config.media?.dedupeCache !== false);
  const cache = useCache ? loadUploadCache(cacheFilePath(config)) : { schemaVersion: 1, entries: {} };
  const pending = manifest.entries.filter((e) => e.status !== 'published' && e.localPath && pathExists(e.localPath));
  const planned = pending.map((entry) => {
    const stat = fs.statSync(entry.localPath);
    const bytes = Number.isFinite(entry.bytes) ? entry.bytes : stat.size;
    const hash = entry.sha256 || fileSha256(entry.localPath);
    const cached = useCache && !options.force ? cache.entries[cacheKey(storeDomain, hash)] : null;
    const warnings = [];
    if (bytes > LARGE_IMAGE_WARN_BYTES && inferFileContentType(inferMimeType(entry)) === 'IMAGE') {
      warnings.push(`large_image (${(bytes / (1024 * 1024)).toFixed(2)} MB > 1 MB)`);
    }
    return {
      entry,
      id: entry.id,
      filename: entry.filename,
      localPath: entry.localPath,
      bytes,
      sha256: hash,
      cacheHit: Boolean(cached?.publicUrl),
      cachedUrl: cached?.publicUrl || null,
      warnings,
    };
  });
  return {
    uploadMode,
    storeDomain,
    useCache,
    duplicateResolutionMode: config.media?.duplicateResolutionMode || DEFAULT_DUPLICATE_MODE,
    planned,
  };
}

export async function publishManifestViaShopifyApi(config, manifest, manifestPath, options = {}) {
  const {
    verifyUrl,
    saveManifest,
    force = false,
    noCache = false,
    mode = null,
    storeDomain: explicitStore = null,
    transport: injectedTransport = null,
    fetchImpl = fetch,
    sleepImpl = sleep,
    nowImpl = Date.now,
    pollMaxWaitMs = 60000,
    pollInitialDelayMs = 1000,
    retryDelayMs = 500,
    log = null,
  } = options;
  if (typeof verifyUrl !== 'function') throw new Error('verifyUrl callback is required.');
  const storeDomain = resolveStoreDomain(config, explicitStore);
  const resolvedMode = injectedTransport?.mode || resolveUploadMode(config, mode, options.deps);
  const apiVersion = config.media?.apiVersion || DEFAULT_SHOPIFY_API_VERSION;
  const dupModeRaw = String(config.media?.duplicateResolutionMode || DEFAULT_DUPLICATE_MODE).toUpperCase();
  const duplicateResolutionMode = VALID_DUPLICATE_MODES.has(dupModeRaw) ? dupModeRaw : DEFAULT_DUPLICATE_MODE;
  const useCache = noCache ? false : (config.media?.dedupeCache !== false);
  const cFile = cacheFilePath(config);
  const cache = useCache ? loadUploadCache(cFile) : { schemaVersion: 1, entries: {} };
  const pending = manifest.entries.filter((e) => e.status !== 'published' && e.localPath && pathExists(e.localPath));
  if (!pending.length) {
    return { mode: resolvedMode, storeDomain, uploaded: [], reused: [], failed: [], pending: [], notes: ['No staged local files to upload.'] };
  }

  const uploaded = [];
  const reused = [];
  const failed = [];
  const notes = [];
  const toUpload = [];

  for (const entry of pending) {
    const hash = entry.sha256 || fileSha256(entry.localPath);
    entry.sha256 = hash;
    if (useCache && !force) {
      const hit = cache.entries[cacheKey(storeDomain, hash)];
      if (hit?.publicUrl) {
        const verification = await verifyUrl(hit.publicUrl);
        if (verification.ok) {
          entry.publicUrl = hit.publicUrl;
          entry.shopifyFileId = hit.fileId || entry.shopifyFileId || null;
          entry.status = 'published';
          entry.publishedAt = nowIso();
          entry.verification = {
            status: verification.status,
            contentType: verification.contentType,
            bytes: verification.bytes,
            width: verification.width,
            height: verification.height,
          };
          reused.push({ id: entry.id, publicUrl: entry.publicUrl, sha256: hash });
          continue;
        }
      }
    }
    const buffer = fs.readFileSync(entry.localPath);
    const mimeType = inferMimeType(entry);
    const contentType = inferFileContentType(mimeType);
    if (contentType === 'IMAGE' && buffer.length > LARGE_IMAGE_WARN_BYTES) {
      notes.push(`Warning: ${entry.filename} is ${(buffer.length / (1024 * 1024)).toFixed(2)} MB (> 1 MB). Consider optimizing to WebP/JPG if needed.`);
    }
    toUpload.push({ entry, hash, buffer, mimeType, contentType });
  }

  if (toUpload.length) {
    let transport = injectedTransport;
    if (!transport) {
      if (resolvedMode === 'shopify-admin-api') {
        const tokenEnv = config.media?.tokenEnv || DEFAULT_TOKEN_ENV;
        const token = process.env[tokenEnv];
        if (!token || !String(token).trim()) {
          const err = new Error(`Missing env var "${tokenEnv}" for shopify-admin-api upload mode. Set ${tokenEnv} or use --mode shopify-cli.`);
          err.code = 'shopify_auth_required';
          throw err;
        }
        transport = createAdminApiTransport({ storeDomain, apiVersion, token, fetchImpl });
      } else {
        transport = createShopifyCliTransport({ storeDomain, apiVersion });
      }
    }

    if (log) log(`Creating ${toUpload.length} staged upload target(s) on ${storeDomain} (${transport.mode})…`);
    const stagedData = await transport.executeGraphql(
      STAGED_UPLOADS_CREATE_MUTATION,
      {
        input: toUpload.map(({ entry, buffer, mimeType }) => ({
          filename: entry.filename,
          mimeType,
          httpMethod: 'POST',
          resource: 'FILE',
          fileSize: String(buffer.length),
        })),
      },
      { allowMutations: true },
    );
    const stagedErrors = stagedData?.stagedUploadsCreate?.userErrors || [];
    if (stagedErrors.length) {
      throw new Error(`stagedUploadsCreate failed: ${stagedErrors.map((e) => e.message).join('; ')}`);
    }
    const targets = stagedData?.stagedUploadsCreate?.stagedTargets || [];
    if (targets.length !== toUpload.length) {
      throw new Error(`stagedUploadsCreate returned ${targets.length} target(s) for ${toUpload.length} file(s).`);
    }

    const uploadedItems = [];
    for (let i = 0; i < toUpload.length; i += 1) {
      const item = toUpload[i];
      const target = targets[i];
      try {
        await uploadToStagedTarget(target, { buffer: item.buffer, filename: item.entry.filename, mimeType: item.mimeType }, { fetchImpl, retryDelayMs, sleepImpl });
        uploadedItems.push({ ...item, target });
      } catch (error) {
        item.entry.lastError = error.message;
        failed.push({ id: item.entry.id, stage: 'staged_upload', error: error.message });
      }
    }

    if (uploadedItems.length) {
      if (log) log(`Creating ${uploadedItems.length} Shopify file record(s)…`);
      const createData = await transport.executeGraphql(
        FILE_CREATE_MUTATION,
        {
          files: uploadedItems.map(({ entry, target, contentType }) => ({
            originalSource: target.resourceUrl,
            contentType,
            filename: entry.filename,
            alt: entry.alt || '',
            duplicateResolutionMode,
          })),
        },
        { allowMutations: true },
      );
      const createUserErrors = createData?.fileCreate?.userErrors || [];
      if (createUserErrors.length) {
        notes.push(`fileCreate userErrors: ${createUserErrors.map((e) => `${e.code || 'ERROR'}: ${e.message}`).join('; ')}`);
      }
      const createdFiles = createData?.fileCreate?.files || [];
      const createdByIndex = uploadedItems.map((item, idx) => ({ item, file: createdFiles[idx] || null }));
      const needsPolling = [];
      const resolvedNodes = new Map();

      for (const pair of createdByIndex) {
        if (!pair.file?.id) {
          const msg = createUserErrors.map((e) => e.message).join('; ') || 'fileCreate returned no file node.';
          pair.item.entry.lastError = msg;
          failed.push({ id: pair.item.entry.id, stage: 'file_create', error: msg });
          continue;
        }
        if (pair.file.fileStatus === 'READY' || pair.file.fileStatus === 'FAILED') {
          resolvedNodes.set(pair.file.id, pair.file);
        } else {
          needsPolling.push(pair.file.id);
        }
      }

      if (needsPolling.length) {
        if (log) log(`Polling ${needsPolling.length} file(s) until READY…`);
        const polled = await pollFilesUntilReady(transport, needsPolling, {
          maxWaitMs: pollMaxWaitMs,
          initialDelayMs: pollInitialDelayMs,
          sleepImpl,
          nowImpl,
        });
        for (const [id, node] of polled.results.entries()) resolvedNodes.set(id, node);
        for (const id of polled.timedOutIds) {
          const pair = createdByIndex.find((p) => p.file?.id === id);
          if (pair) {
            pair.item.entry.lastError = 'Timed out waiting for Shopify fileStatus READY.';
            failed.push({ id: pair.item.entry.id, stage: 'poll_timeout', error: pair.item.entry.lastError });
          }
        }
      }

      for (const pair of createdByIndex) {
        const fileId = pair.file?.id;
        if (!fileId) continue;
        const node = resolvedNodes.get(fileId);
        if (!node) continue;
        if (node.fileStatus === 'FAILED') {
          const msg = (node.fileErrors || []).map((e) => `${e.code || 'FAILED'}: ${e.message}`).join('; ') || 'Shopify file processing failed.';
          pair.item.entry.lastError = msg;
          failed.push({ id: pair.item.entry.id, stage: 'processing_failed', error: msg });
          continue;
        }
        const publicUrl = extractPublicUrlFromFileNode(node);
        if (!publicUrl) {
          pair.item.entry.lastError = 'Shopify returned READY file without a public URL.';
          failed.push({ id: pair.item.entry.id, stage: 'missing_url', error: pair.item.entry.lastError });
          continue;
        }
        const verification = await verifyUrl(publicUrl);
        if (!verification.ok) {
          pair.item.entry.lastError = verification.error || 'verifyPublicUrl failed';
          failed.push({ id: pair.item.entry.id, stage: 'verify_failed', error: pair.item.entry.lastError, publicUrl });
          continue;
        }
        delete pair.item.entry.lastError;
        pair.item.entry.publicUrl = publicUrl;
        pair.item.entry.shopifyFileId = fileId;
        pair.item.entry.status = 'published';
        pair.item.entry.publishedAt = nowIso();
        pair.item.entry.verification = {
          status: verification.status,
          contentType: verification.contentType,
          bytes: verification.bytes,
          width: verification.width,
          height: verification.height,
        };
        uploaded.push({ id: pair.item.entry.id, publicUrl, shopifyFileId: fileId });
        if (useCache) {
          cache.entries[cacheKey(storeDomain, pair.item.hash)] = {
            publicUrl,
            fileId,
            filename: pair.item.entry.filename,
            verifiedAt: nowIso(),
          };
        }
      }
    }
  }

  if (typeof saveManifest === 'function') saveManifest(manifestPath, manifest);
  if (useCache && (uploaded.length || reused.length)) saveUploadCache(cFile, cache);
  const remaining = pending.filter((e) => e.status !== 'published').map((e) => e.id);
  return {
    mode: resolvedMode,
    storeDomain,
    uploaded,
    reused,
    failed,
    pending: remaining,
    notes,
  };
}
