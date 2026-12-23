import fs from 'node:fs';
import path from 'node:path';
import { createRun, loadConfig, workspacePaths } from '../lib/config.mjs';
import { captureReference, referenceHash, toFileUrl } from '../lib/reference.mjs';
import {
  compactTimestamp,
  ensureDir,
  flagList,
  flagValue,
  isFlagOn,
  pathExists,
  readJson,
  slugify,
  writeJson,
} from '../lib/util.mjs';

function resolveReferenceDir(config, flags, slug, explicitRunId = null) {
  const explicitOut = flagValue(flags, 'out');
  if (explicitOut) {
    const dir = path.resolve(process.cwd(), explicitOut);
    ensureDir(dir);
    return { dir, runId: null, createdRun: null };
  }
  let runId = explicitRunId || flagValue(flags, 'run');
  let createdRun = null;
  if (!runId) {
    createdRun = createRun(config, slug);
    runId = createdRun.runId;
  }
  const wp = workspacePaths(config, runId);
  ensureDir(wp.run);
  return { dir: wp.reference, runId, createdRun };
}

function ensureNotExistingBaseline(dir, flags) {
  const file = path.join(dir, 'reference.json');
  if (!pathExists(file)) return { dir, fresh: false };
  if (!isFlagOn(flags, 'fresh')) {
    throw new Error(`Reference baseline already exists at ${file}. Baselines are immutable: use --fresh to create a new baseline directory or use a new run.`);
  }
  const freshDir = path.join(path.dirname(dir), `reference-${compactTimestamp()}`);
  ensureDir(freshDir);
  return { dir: freshDir, fresh: true };
}

function parseViewportFlag(flags, config) {
  const raw = flagValue(flags, 'viewports');
  if (!raw) return undefined;
  return raw;
}

function imageDimensions(file) {
  try {
    const buffer = fs.readFileSync(file);
    if (buffer.length > 24 && buffer[0] === 0x89 && buffer[1] === 0x50) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (buffer.length > 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        const marker = buffer[offset + 1];
        const length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        offset += 2 + length;
      }
    }
  } catch {
    // ignore
  }
  return { width: null, height: null };
}

export async function referenceCommand(positionals, flags, context) {
  const action = positionals[0] || 'capture';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });

  if (action === 'capture' || action === 'import') {
    const imageArg = flagValue(flags, 'image');
    const htmlArg = flagValue(flags, 'html');
    const urlArg = flagValue(flags, 'url') || positionals[1];
    const isImport = action === 'import' || Boolean(imageArg || htmlArg);
    if (!urlArg && !imageArg && !htmlArg) {
      throw new Error('reference capture requires --url <url> (or reference import --html <file> | --image <file>).');
    }
    let targetUrl = urlArg || null;
    let sourceType = flagValue(flags, 'source-type', isImport ? 'import' : 'demo');
    if (htmlArg) {
      const htmlPath = path.resolve(process.cwd(), htmlArg);
      if (!pathExists(htmlPath)) throw new Error(`HTML file not found: ${htmlPath}`);
      targetUrl = toFileUrl(htmlPath);
      sourceType = 'import-html';
    }
    if (targetUrl && !/^[a-z][a-z0-9+.-]*:/i.test(targetUrl)) {
      const candidate = path.resolve(process.cwd(), targetUrl);
      if (pathExists(candidate) && fs.statSync(candidate).isFile()) {
        targetUrl = toFileUrl(candidate);
        if (sourceType === 'demo') sourceType = 'import-html';
      } else {
        throw new Error(`URL must include a scheme (https://...) or point to an existing local HTML file: ${targetUrl}`);
      }
    }
    const slug = slugify(flagValue(flags, 'slug') || (targetUrl ? new URL(targetUrl).pathname.split('/').filter(Boolean).pop() || 'reference' : path.basename(imageArg, path.extname(imageArg))), 'reference');
    let { dir, runId } = resolveReferenceDir(config, flags, slug);
    if (imageArg && !htmlArg && !urlArg) {
      const imagePath = path.resolve(process.cwd(), imageArg);
      if (!pathExists(imagePath)) throw new Error(`Image file not found: ${imagePath}`);
      const existing = ensureNotExistingBaseline(dir, flags);
      dir = existing.dir;
      ensureDir(path.join(dir, 'screenshots'));
      const extension = path.extname(imagePath).toLowerCase() || '.png';
      const imageRel = `screenshots/manual-reference-image${extension}`;
      const dest = path.join(dir, imageRel);
      fs.copyFileSync(imagePath, dest);
      const dims = imageDimensions(imagePath);
      const frameRaw = flagValue(flags, 'frame');
      let frame = null;
      if (frameRaw) {
        const match = String(frameRaw).trim().match(/^(\d+)\s*[xX]\s*(\d+)$/);
        if (!match) throw new Error(`Invalid --frame "${frameRaw}". Use WIDTHxHEIGHT, e.g. 1440x900.`);
        frame = { width: Number(match[1]), height: Number(match[2]) };
      }
      if (!frame && dims.width && dims.height) frame = { width: dims.width, height: dims.height };
      const viewportName = flagValue(flags, 'viewport-name', 'desktop') || 'desktop';
      const nodeId = flagValue(flags, 'node-id') || null;
      const nodeUrl = flagValue(flags, 'node-url') || null;
      const neighbors = flagValue(flags, 'neighbors') || null;
      const nodeName = flagValue(flags, 'name') || path.basename(imagePath);
      const hasSize = Boolean(dims.width && dims.height && frame);
      const manualSection = hasSize ? {
        index: 0,
        kind: sourceType === 'figma' ? 'figma-node' : 'image',
        tag: 'figure',
        id: '',
        classes: nodeName,
        name: nodeName,
        rect: { x: 0, y: 0, width: dims.width, height: dims.height },
        screenshot: { relativePath: imageRel, width: dims.width, height: dims.height },
      } : null;
      const defaultNote = sourceType === 'figma'
        ? 'Figma node export image; desktop frame is the only image reference (tablet/mobile are responsive-only unless separate exports are supplied). Record frame size and spacing to surrounding sections in source.frame/source.neighbors and blueprint.designSource.'
        : 'Manual reference image; measurements must be taken by the agent from the image.';
      const manualViewports = hasSize ? [{
        name: viewportName,
        width: frame.width,
        height: frame.height,
        scrollWidth: dims.width,
        scrollHeight: dims.height,
        hasHorizontalOverflow: false,
        sections: [manualSection],
        imagesCount: 0,
        backgroundsCount: 0,
        videosCount: 0,
        linksCount: 0,
        controlsCount: 0,
        typographyCount: 0,
        screenshot: { relativePath: imageRel, width: dims.width, height: dims.height },
        detailsFiles: {},
        diagnostics: {},
      }] : [];
      const source = {
        type: sourceType,
        slug,
        url: path.basename(imagePath),
        host: null,
        title: nodeName,
        capturedAt: new Date().toISOString(),
        note: flagValue(flags, 'note', defaultNote),
        nodeId,
        nodeUrl,
        frame: frame || null,
        imageSize: dims.width && dims.height ? { width: dims.width, height: dims.height } : null,
        neighbors,
        localOnly: true,
      };
      const baseline = {
        schemaVersion: 1,
        kind: 'leo-ui-kit.reference-baseline',
        source,
        viewports: manualViewports,
        manualImage: { path: imageRel, ...dims },
        assets: [],
        notes: [
          'Imported reference image only; no DOM/computed style was captured. Pixel comparison requires a PNG exported at 1x matching the frame/viewport width (images are never resized to force a match).',
          ...(neighbors ? [`Spacing/neighbor notes: ${neighbors}`] : []),
        ],
      };
      source.hash = referenceHash({ source: baseline.source, viewports: baseline.viewports, assets: baseline.assets });
      writeJson(path.join(dir, 'reference.json'), baseline);
      const out = {
        action: 'reference.import',
        dir,
        runId,
        baselinePath: path.join(dir, 'reference.json'),
        manualImage: baseline.manualImage,
        viewports: manualViewports.map((v) => ({ name: v.name, width: v.width, height: v.height, sections: v.sections.length })),
        frame: baseline.source.frame,
        hash: source.hash,
      };
      if (context.json) console.log(JSON.stringify(out, null, 2));
      else {
        console.log(`Imported reference image baseline: ${out.baselinePath}`);
        if (runId) console.log(`Run: ${runId}`);
        if (baseline.source.frame) console.log(`Frame/viewport: ${viewportName} ${baseline.source.frame.width}x${baseline.source.frame.height}`);
      }
      return 0;
    }
    const existing = ensureNotExistingBaseline(dir, flags);
    dir = existing.dir;
    const captureResult = await captureReference(config, {
      url: targetUrl,
      slug,
      outDir: dir,
      viewports: parseViewportFlag(flags, config),
      headless: !isFlagOn(flags, 'headed'),
      headed: isFlagOn(flags, 'headed'),
      attachPort: flagValue(flags, 'attach-port'),
      targetMatch: flagValue(flags, 'target-match'),
      persistProfile: isFlagOn(flags, 'persist-profile'),
      waitMs: flagValue(flags, 'wait-ms') ? Number(flagValue(flags, 'wait-ms')) : 500,
      settleMs: flagValue(flags, 'settle-ms') ? Number(flagValue(flags, 'settle-ms')) : 1000,
      note: flagValue(flags, 'note') || null,
      sourceType,
    });
    const summary = captureResult.baseline.viewports.map((vp) => ({
      name: vp.name,
      size: `${vp.width}x${vp.height}`,
      sections: vp.sections.length,
      scrollHeight: vp.scrollHeight,
      overflow: vp.hasHorizontalOverflow,
      screenshot: vp.screenshot.relativePath,
    }));
    const out = {
      action: 'reference.capture',
      dir,
      runId,
      baselinePath: path.join(dir, 'reference.json'),
      reportPath: path.join(dir, 'REFERENCE-REPORT.md'),
      hash: captureResult.baseline.source.hash,
      capturedAt: captureResult.baseline.source.capturedAt,
      viewports: summary,
      notes: captureResult.baseline.notes,
    };
    if (context.json) {
      console.log(JSON.stringify(out, null, 2));
    } else {
      console.log(`Captured reference baseline: ${out.baselinePath}`);
      if (runId) console.log(`Run: ${runId}`);
      console.log(`Hash: ${out.hash}`);
      for (const vp of summary) {
        console.log(`  ${vp.name} ${vp.size}: ${vp.sections} sections, height ${vp.scrollHeight}${vp.overflow ? ', HORIZONTAL OVERFLOW' : ''} -> ${vp.screenshot}`);
      }
      console.log(`Report: ${out.reportPath}`);
    }
    return 0;
  }

  if (action === 'analyze') {
    const refPath = flagValue(flags, 'reference') ? path.resolve(process.cwd(), flagValue(flags, 'reference')) : null;
    if (!refPath) throw new Error('reference analyze requires --reference <path/to/reference.json>.');
    const dir = path.dirname(refPath);
    const baseline = readJson(refPath);
    const vpName = flagValue(flags, 'viewport') || baseline.viewports[0]?.name;
    const vp = baseline.viewports.find((v) => v.name === vpName);
    if (!vp) throw new Error(`Viewport "${vpName}" not found in baseline (have: ${baseline.viewports.map((v) => v.name).join(', ')}).`);
    const sectionIndex = flagValue(flags, 'section') !== undefined ? Number(flagValue(flags, 'section')) : null;
    const files = vp.detailsFiles || {};
    const load = (key) => (files[key] ? readJson(path.join(dir, files[key])) : null);
    const result = {
      source: baseline.source,
      viewport: { name: vp.name, width: vp.width, height: vp.height, scrollHeight: vp.scrollHeight, hasHorizontalOverflow: vp.hasHorizontalOverflow, breakpoints: vp.breakpoints },
      sections: vp.sections,
      screenshots: { full: vp.screenshot },
    };
    if (sectionIndex !== null) {
      const section = vp.sections.find((s) => s.index === sectionIndex);
      if (!section) throw new Error(`Section ${sectionIndex} not found in viewport ${vpName}.`);
      const typography = (load('typography') || []).filter((t) => t.sectionIndex === sectionIndex);
      const imagesData = load('images');
      const links = (load('links') || []).filter((l) => l.sectionIndex === sectionIndex);
      const controls = (load('controls')?.controls || []).filter((c) => c.sectionIndex === sectionIndex);
      const dom = load('dom');
      result.section = section;
      result.details = {
        typography,
        images: (imagesData?.images || []).filter((i) => i.sectionIndex === sectionIndex),
        backgrounds: (imagesData?.backgrounds || []).filter((i) => i.sectionIndex === sectionIndex),
        videos: (imagesData?.videos || []).filter((i) => i.sectionIndex === sectionIndex),
        iconFonts: (imagesData?.iconFonts || []).filter((i) => i.sectionIndex === sectionIndex),
        links,
        controls,
        outline: dom?.sections?.find((s) => s.index === sectionIndex)?.outline || null,
      };
    } else {
      result.fonts = { fontFaces: vp.fontFaces, usage: vp.fontUsage };
      result.assets = baseline.assets || [];
    }
    if (context.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Baseline: ${baseline.source.title} (${baseline.source.type}) @ ${baseline.source.url}`);
      console.log(`Viewport ${vp.name} ${vp.width}x${vp.height}, page height ${vp.scrollHeight}`);
      for (const s of vp.sections) {
        console.log(`  [${s.index}] ${s.kind} (${s.tag}${s.id ? `#${s.id}` : ''}) top=${s.rect.y} h=${s.rect.height} — ${s.name}`);
      }
      if (sectionIndex !== null) {
        console.log(`Section ${sectionIndex} details: ${result.details.typography.length} typography samples, ${result.details.images.length} images, ${result.details.links.length} links, ${result.details.controls.length} controls`);
      }
    }
    return 0;
  }

  throw new Error(`Unknown reference action "${action}". Use: reference capture | import | analyze.`);
}
