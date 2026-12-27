import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import {
  defaultManifestPath,
  downloadAsset,
  loadMediaManifest,
  planManifestPublish,
  publishManifest,
  saveMediaManifest,
  stageLocalFile,
  upsertManifestEntry,
  verifyPublicUrl,
} from '../lib/media.mjs';
import { ensureDir, flagList, flagValue, isFlagOn, readJson, slugify } from '../lib/util.mjs';

export async function mediaCommand(positionals, flags, context) {
  const action = positionals[0] || 'prepare';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const manifestPath = defaultManifestPath(config, flagValue(flags, 'manifest') || flagValue(flags, 'out'));
  const stagingDir = config.paths.mediaStagingDir;
  ensureDir(stagingDir);
  ensureDir(path.dirname(manifestPath));

  if (action === 'prepare') {
    const manifest = loadMediaManifest(manifestPath);
    const referenceFlag = flagValue(flags, 'reference');
    const files = flagList(flags, 'files');
    const singleFile = flagValue(flags, 'file');
    if (!referenceFlag && !files.length && !singleFile) {
      throw new Error('media prepare requires --reference <reference.json>, --files <a,b>, or --file <path>.');
    }
    const prepared = [];
    const skipped = [];
    if (referenceFlag) {
      const referencePath = path.resolve(process.cwd(), referenceFlag);
      const baseline = readJson(referencePath);
      const sectionFilter = flagValue(flags, 'section') !== undefined ? Number(flagValue(flags, 'section')) : null;
      const maxAssets = Number(flagValue(flags, 'limit', 80));
      const assets = (baseline.assets || []).filter((asset) => {
        if (sectionFilter !== null) {
          return (asset.sectionIndexes || []).includes(sectionFilter);
        }
        return true;
      }).slice(0, maxAssets);
      let counter = 0;
      for (const asset of assets) {
        counter += 1;
        const base = `${slugify(baseline.source?.slug || 'ref', 'ref')}-${String(counter).padStart(2, '0')}-${slugify(asset.kinds?.[0] || 'asset', 'asset')}`;
        if (isFlagOn(flags, 'skip-download')) {
          skipped.push({ url: asset.url, reason: 'skip-download' });
          continue;
        }
        const result = await downloadAsset(asset.url, stagingDir, base);
        if (result.skipped) {
          skipped.push({ url: asset.url.length > 200 ? `${asset.url.slice(0, 200)}…` : asset.url, reason: result.reason });
          continue;
        }
        const entry = upsertManifestEntry(manifest, {
          sourceUrl: asset.url,
          kind: result.kind,
          alt: asset.alt || '',
          localPath: result.localPath,
          filename: result.filename,
          bytes: result.bytes,
          sha256: result.sha256,
          contentType: result.contentType,
          width: result.width,
          height: result.height,
          format: result.format,
          referencePath,
          sectionIndexes: asset.sectionIndexes || [],
          status: 'staged',
        });
        prepared.push(entry);
      }
    }
    const filePaths = [...files];
    if (singleFile) filePaths.push(...flagList(flags, 'file'));
    for (const file of filePaths) {
      const absolute = path.resolve(process.cwd(), file);
      const staged = stageLocalFile(absolute, stagingDir);
      const entry = upsertManifestEntry(manifest, {
        sourceUrl: null,
        kind: staged.kind,
        alt: flagValue(flags, 'alt', ''),
        localPath: staged.localPath,
        filename: staged.filename,
        bytes: staged.bytes,
        sha256: staged.sha256,
        contentType: staged.contentType,
        width: staged.width,
        height: staged.height,
        format: staged.format,
        status: 'staged',
      });
      prepared.push(entry);
    }
    saveMediaManifest(manifestPath, manifest);
    const output = { action: 'media.prepare', manifestPath, stagingDir, prepared, skipped, totalEntries: manifest.entries.length };
    if (context.json) console.log(JSON.stringify(output, null, 2));
    else {
      console.log(`Manifest: ${manifestPath}`);
      console.log(`Staging:  ${stagingDir}`);
      console.log(`Prepared ${prepared.length} asset(s); skipped ${skipped.length}; manifest total ${manifest.entries.length}.`);
      for (const entry of prepared) {
        console.log(`  ${entry.id} ${entry.filename} (${entry.width || '?'}x${entry.height || '?'}, ${entry.bytes} bytes) <- ${entry.sourceUrl || 'local file'}`);
      }
      for (const item of skipped.slice(0, 30)) {
        console.log(`  SKIPPED ${item.url}: ${item.reason}`);
      }
      console.log('Next: upload the staged files to Shopify Files, then verify/register the public URLs. Do not place staging paths or source URLs in layout settings.');
    }
    return 0;
  }

  if (action === 'verify') {
    const urls = [];
    const urlFlag = flagValue(flags, 'url');
    if (urlFlag) urls.push(...flagList(flags, 'url'));
    const manifest = flagValue(flags, 'manifest') ? loadMediaManifest(manifestPath) : null;
    if (manifest && !urls.length) {
      for (const entry of manifest.entries) {
        if (entry.publicUrl) urls.push(entry.publicUrl);
      }
    }
    if (!urls.length) throw new Error('media verify requires --url <url> (repeatable/comma-separated) or a manifest with publicUrl entries.');
    const results = [];
    for (const url of urls) {
      const verification = await verifyPublicUrl(url);
      results.push(verification);
    }
    const ok = results.every((r) => r.ok);
    const output = { action: 'media.verify', ok, results };
    if (context.json) console.log(JSON.stringify(output, null, 2));
    else {
      for (const r of results) {
        console.log(`${r.ok ? 'OK' : 'FAIL'} ${r.url} -> status=${r.status} type=${r.contentType || '?'} bytes=${r.bytes ?? '?'}${r.width ? ` ${r.width}x${r.height}` : ''}${r.error ? ` error=${r.error}` : ''}`);
        for (const check of r.checks.filter((c) => !c.ok)) console.log(`   - failed ${check.name}: ${check.detail}`);
      }
    }
    return ok ? 0 : 2;
  }

  if (action === 'publish') {
    if (!flagValue(flags, 'manifest')) throw new Error('media publish requires --manifest <file> [--apply] [--mode auto|shopify-cli|shopify-admin-api|browser] [--store <domain>] [--force] [--no-cache].');
    const manifest = loadMediaManifest(manifestPath);
    const publishOptions = {
      mode: flagValue(flags, 'mode') || null,
      storeDomain: flagValue(flags, 'store') || null,
      force: isFlagOn(flags, 'force'),
      noCache: isFlagOn(flags, 'no-cache'),
      attachPort: flagValue(flags, 'attach-port'),
      timeoutMs: flagValue(flags, 'timeout') ? Number(flagValue(flags, 'timeout')) * 1000 : undefined,
      uploadWaitMs: flagValue(flags, 'upload-wait') ? Number(flagValue(flags, 'upload-wait')) * 1000 : undefined,
      keepOpen: isFlagOn(flags, 'keep-open'),
      log: context.json ? null : (message) => console.log(message),
    };
    if (!isFlagOn(flags, 'apply')) {
      const plan = planManifestPublish(config, manifest, publishOptions);
      const output = {
        action: 'media.publish',
        dryRun: true,
        uploadMode: plan.uploadMode,
        storeDomain: plan.storeDomain,
        duplicateResolutionMode: plan.duplicateResolutionMode,
        useCache: plan.useCache,
        adminUrl: config.media?.adminUrl || null,
        pending: plan.planned.map((item) => ({
          id: item.id,
          filename: item.filename,
          localPath: item.localPath,
          bytes: item.bytes,
          sha256: item.sha256,
          cacheHit: item.cacheHit,
          cachedUrl: item.cachedUrl,
          warnings: item.warnings,
        })),
        note: 'Uploading to Shopify Files is an outward-facing action. Show this list to the user and re-run with --apply after explicit confirmation.',
      };
      if (context.json) console.log(JSON.stringify(output, null, 2));
      else {
        console.log('DRY RUN — nothing uploaded.');
        console.log(`Mode: ${output.uploadMode} | Store: ${output.storeDomain || '(unset)'} | Duplicate mode: ${output.duplicateResolutionMode}`);
        if (output.adminUrl) console.log(`Destination: ${output.adminUrl}`);
        for (const item of output.pending) {
          const tag = item.cacheHit ? 'CACHE HIT (reuse)' : 'UPLOAD';
          const warn = item.warnings.length ? ` [${item.warnings.join('; ')}]` : '';
          console.log(`  [${tag}] ${item.id} ${item.filename} (${item.bytes} bytes) ${item.localPath}${warn}`);
        }
        console.log(output.note);
      }
      return 0;
    }
    let result;
    try {
      result = await publishManifest(config, manifest, manifestPath, publishOptions);
    } catch (error) {
      if (error?.code === 'shopify_auth_required') {
        const output = { action: 'media.publish', dryRun: false, ok: false, error: error.message, code: error.code };
        if (context.json) console.log(JSON.stringify(output, null, 2));
        else console.log(`AUTH ERROR: ${error.message}`);
        return 2;
      }
      throw error;
    }
    const output = { action: 'media.publish', dryRun: false, manifestPath, ...result };
    if (context.json) console.log(JSON.stringify(output, null, 2));
    else {
      console.log(`Mode: ${result.mode || 'unknown'}${result.storeDomain ? ` | Store: ${result.storeDomain}` : ''}`);
      console.log(`Uploaded: ${(result.uploaded || []).length} | Reused from cache: ${(result.reused || []).length} | Failed: ${(result.failed || []).length}`);
      for (const item of result.uploaded || []) console.log(`  [UPLOADED] ${item.id} -> ${item.publicUrl}`);
      for (const item of result.reused || []) console.log(`  [REUSED] ${item.id} -> ${item.publicUrl}`);
      for (const item of result.failed || []) console.log(`  [FAILED] ${item.id} (${item.stage}): ${item.error}`);
      if (result.pending.length) console.log(`Pending: ${result.pending.join(', ')}`);
      for (const note of result.notes || []) console.log(`Note: ${note}`);
    }
    return result.pending.length ? 2 : 0;
  }

  if (action === 'register') {
    if (!flagValue(flags, 'manifest')) throw new Error('media register requires --manifest <file> --entry <id|filename> --url <publicUrl>.');
    const manifest = loadMediaManifest(manifestPath);
    const entryFlag = String(flagValue(flags, 'entry') || '');
    const url = String(flagValue(flags, 'url') || '').trim();
    if (!entryFlag || !url) throw new Error('media register requires --entry <id|filename> and --url <publicUrl>.');
    const entry = manifest.entries.find((e) => e.id === entryFlag || e.filename === entryFlag || e.localPath === entryFlag || e.sourceUrl === entryFlag);
    if (!entry) throw new Error(`No manifest entry matching "${entryFlag}".`);
    const verification = await verifyPublicUrl(url);
    if (!verification.ok) {
      const output = { action: 'media.register', ok: false, entryId: entry.id, verification };
      if (context.json) console.log(JSON.stringify(output, null, 2));
      else console.log(`URL verification FAILED for ${url}: ${verification.error || verification.checks.filter((c) => !c.ok).map((c) => c.detail).join('; ')}`);
      return 2;
    }
    entry.publicUrl = url;
    entry.status = 'published';
    entry.publishedAt = new Date().toISOString();
    entry.verification = { status: verification.status, contentType: verification.contentType, bytes: verification.bytes, width: verification.width, height: verification.height };
    saveMediaManifest(manifestPath, manifest);
    const output = { action: 'media.register', ok: true, entry, manifestPath };
    if (context.json) console.log(JSON.stringify(output, null, 2));
    else {
      console.log(`Registered ${entry.id} (${entry.filename}) -> ${url}`);
      console.log(`  status=${verification.status}, type=${verification.contentType}, bytes=${verification.bytes}${verification.width ? `, ${verification.width}x${verification.height}` : ''}`);
    }
    return 0;
  }

  throw new Error(`Unknown media action "${action}". Use: prepare | verify | publish | register.`);
}
