import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, resolveViewports } from './browser.mjs';
import { collectPageData, preparePageForCapture } from './page-scripts.mjs';
import { ensureDir, nowIso, relativeTo, sha256, writeJson, writeText } from './util.mjs';

export function toFileUrl(filePath) {
  const resolved = path.resolve(filePath).replace(/\\/g, '/');
  return `file:///${resolved.replace(/^\/+/, '')}`;
}

function uniqueAssets(viewports) {
  const map = new Map();
  for (const vp of viewports) {
    const add = (item, kind) => {
      if (!item.src) return;
      const key = item.src;
      if (!map.has(key)) {
        map.set(key, {
          url: item.src,
          kinds: [kind],
          viewports: [vp.name],
          alt: item.alt || '',
          sectionIndexes: item.sectionIndex === null || item.sectionIndex === undefined ? [] : [item.sectionIndex],
          naturalWidth: item.naturalWidth || null,
          naturalHeight: item.naturalHeight || null,
          displayWidth: item.displayWidth || item.rect?.width || null,
          displayHeight: item.displayHeight || item.rect?.height || null,
          notes: [],
        });
      } else {
        const entry = map.get(key);
        if (!entry.kinds.includes(kind)) entry.kinds.push(kind);
        if (!entry.viewports.includes(vp.name)) entry.viewports.push(vp.name);
        if (item.sectionIndex !== null && item.sectionIndex !== undefined && !entry.sectionIndexes.includes(item.sectionIndex)) entry.sectionIndexes.push(item.sectionIndex);
        if (!entry.alt && item.alt) entry.alt = item.alt;
      }
    };
    for (const img of vp.page.images) add(img, 'image');
    for (const bg of vp.page.backgrounds) add(bg, 'background');
    for (const video of vp.page.videos) add({ src: video.src, sections: video.sectionIndex }, 'video');
    for (const video of vp.page.videos) {
      if (video.poster) add({ src: video.poster, sectionIndex: video.sectionIndex }, 'video-poster');
    }
  }
  return [...map.values()];
}

export function buildReferenceReport(baseline) {
  const lines = [];
  lines.push(`# Reference baseline — ${baseline.source.title || baseline.source.slug}`);
  lines.push('');
  lines.push(`- Slug: \`${baseline.source.slug}\``);
  lines.push(`- Source type: ${baseline.source.type}`);
  lines.push(`- URL: ${baseline.source.url}`);
  lines.push(`- Captured at: ${baseline.source.capturedAt}`);
  lines.push(`- Baseline hash: \`${baseline.source.hash}\``);
  if (baseline.source.note) lines.push(`- Note: ${baseline.source.note}`);
  lines.push('');
  lines.push('## Viewports');
  lines.push('');
  lines.push('| Viewport | Size | Scroll size | Horizontal overflow | Sections | Images | Links | Full screenshot |');
  lines.push('| --- | --- | --- | --- | ---: | ---: | ---: | --- |');
  for (const vp of baseline.viewports) {
    lines.push(`| ${vp.name} | ${vp.width}x${vp.height} | ${vp.scrollWidth}x${vp.scrollHeight} | ${vp.hasHorizontalOverflow ? 'YES' : 'no'} | ${vp.sections.length} | ${vp.imagesCount} | ${vp.linksCount} | ${vp.screenshot?.relativePath || ''} |`);
  }
  lines.push('');
  for (const vp of baseline.viewports) {
    lines.push(`## ${vp.name} (${vp.width}x${vp.height}) sections`);
    lines.push('');
    lines.push('| # | Kind | Name | Top | Height | Tags/classes | Screenshot |');
    lines.push('| ---: | --- | --- | ---: | ---: | --- | --- |');
    for (const section of vp.sections) {
      const label = (section.name || '').replace(/\|/g, '\\|').slice(0, 80);
      const tagInfo = `${section.tag}${section.id ? `#${section.id}` : ''}${section.classes ? `.${section.classes}` : ''}`.replace(/\|/g, '\\|').slice(0, 100);
      lines.push(`| ${section.index} | ${section.kind} | ${label} | ${section.rect.y} | ${section.rect.height} | ${tagInfo} | ${section.screenshot?.relativePath || ''} |`);
    }
    lines.push('');
    lines.push(`Typography samples: ${vp.typographyCount}; images: ${vp.imagesCount}; links: ${vp.linksCount}; controls: ${vp.controlsCount}.`);
    if (vp.breakpoints?.numericPixels?.length) lines.push(`Breakpoint pixels seen in media queries: ${vp.breakpoints.numericPixels.join(', ')}`);
    lines.push('');
  }
  if (baseline.assets?.length) {
    lines.push('## Assets (URLs)');
    lines.push('');
    lines.push('| Kind | URL | Viewports | Alt |');
    lines.push('| --- | --- | --- | --- |');
    for (const asset of baseline.assets.slice(0, 200)) {
      const url = asset.url.length > 140 ? `${asset.url.slice(0, 137)}...` : asset.url;
      lines.push(`| ${asset.kinds.join(', ')} | ${url} | ${asset.viewports.join(', ')} | ${(asset.alt || '').replace(/\|/g, '\\|')} |`);
    }
    lines.push('');
    lines.push('New homepage assets must be staged and uploaded to Shopify Files; do not put these source URLs into final layout settings.');
    lines.push('');
  }
  if (baseline.notes?.length) {
    lines.push('## Notes');
    lines.push('');
    for (const note of baseline.notes) lines.push(`- ${note}`);
    lines.push('');
  }
  lines.push('Capture stores only visual/DOM measurements and screenshots in the local workspace. No cookies, localStorage or auth tokens are read or written. The baseline is immutable for a run; capture a new baseline instead of overwriting it.');
  lines.push('');
  return `${lines.join('\n')}\n`;
}

export function referenceHash(baselineCore) {
  const clone = JSON.parse(JSON.stringify(baselineCore));
  delete clone.capturedAt;
  delete clone.hash;
  return sha256(JSON.stringify(clone));
}

export async function captureReference(config, options) {
  const outDir = path.resolve(options.outDir);
  ensureDir(outDir);
  ensureDir(path.join(outDir, 'screenshots'));
  ensureDir(path.join(outDir, 'viewports'));
  const viewports = resolveViewports(config, { viewports: options.viewports });
  const browser = await openBrowser(config, {
    headed: Boolean(options.headed),
    attachPort: options.attachPort,
    targetMatch: options.targetMatch,
    persistProfile: Boolean(options.persistProfile),
    forceHeaded: Boolean(options.headed),
  });
  const captured = [];
  try {
    for (const vp of viewports) {
      browser.session.resetDiagnostics();
      await browser.session.setViewport(vp.width, vp.height);
      await browser.session.navigate(options.url, { timeout: options.timeout ?? 60000, settleMs: options.settleMs ?? 1000 });
      const prepared = await browser.session.evaluate(preparePageForCapture, {
        args: [{ waitMs: options.waitMs ?? 500, scrollDelay: options.scrollDelay ?? 100 }],
      });
      // Ensure scroll position is reset before screenshot geometry is measured.
      await browser.session.evaluate('window.scrollTo(0, 0); true;');
      await new Promise((resolve) => setTimeout(resolve, 300));
      const page = await browser.session.evaluate(collectPageData, {
        args: [{
          maxTypography: options.maxTypography ?? 350,
          maxImages: options.maxImages ?? 250,
          maxBackgrounds: options.maxBackgrounds ?? 200,
          maxLinks: options.maxLinks ?? 600,
          maxDomNodes: options.maxDomNodes ?? 500,
        }],
      });
      const fullShotPath = path.join(outDir, 'screenshots', `${vp.name}-full.png`);
      const fullShot = await browser.session.fullPageScreenshot(fullShotPath, { maxHeight: options.maxScreenshotHeight ?? 20000 });
      const sectionShots = [];
      for (const section of page.sections) {
        if (section.index >= (options.maxSectionScreenshots ?? 30)) break;
        if (!section.rect.height || section.rect.height > 12000) continue;
        const file = path.join(outDir, 'screenshots', `${vp.name}-section-${String(section.index).padStart(2, '0')}.png`);
        try {
          const shot = await browser.session.screenshotRect(file, {
            x: 0,
            y: Math.max(0, section.rect.y),
            width: vp.width,
            height: Math.max(1, section.rect.height),
          });
          const capture = {
            relativePath: relativeTo(outDir, file),
            width: shot.width,
            height: shot.height,
          };
          section.screenshot = capture;
          sectionShots.push({ index: section.index, ...capture });
        } catch (error) {
          section.screenshot = { error: error.message };
        }
      }
      // Full data to per-viewport files; summary stays in reference.json.
      const domFile = path.join(outDir, 'viewports', `${vp.name}-dom.json`);
      const typographyFile = path.join(outDir, 'viewports', `${vp.name}-typography.json`);
      const imagesFile = path.join(outDir, 'viewports', `${vp.name}-images.json`);
      const linksFile = path.join(outDir, 'viewports', `${vp.name}-links.json`);
      const controlsFile = path.join(outDir, 'viewports', `${vp.name}-controls.json`);
      const pageFile = path.join(outDir, 'viewports', `${vp.name}-page.json`);
      writeJson(domFile, { viewport: vp, sections: page.sections.map((s) => ({ index: s.index, name: s.name, outline: page.dom.find((d) => d.sectionIndex === s.index)?.outline || null })), landmarks: page.landmarks });
      writeJson(typographyFile, page.typography);
      writeJson(imagesFile, { images: page.images, backgrounds: page.backgrounds, videos: page.videos, iconFonts: page.iconFonts });
      writeJson(linksFile, page.links);
      writeJson(controlsFile, { controls: page.controls, links: page.links });
      writeJson(pageFile, {
        title: page.title,
        url: page.url,
        lang: page.lang,
        viewport: page.viewport,
        hasHorizontalOverflow: page.hasHorizontalOverflow,
        bodyClasses: page.bodyClasses,
        landmarks: page.landmarks,
        breakpoints: page.breakpoints,
        fontFaces: page.fontFaces,
        fontUsage: page.fontUsage,
        sections: page.sections,
        prepared,
      });
      captured.push({
        vp,
        page,
        fullShot,
        sectionShots,
        files: {
          dom: relativeTo(outDir, domFile),
          typography: relativeTo(outDir, typographyFile),
          images: relativeTo(outDir, imagesFile),
          links: relativeTo(outDir, linksFile),
          controls: relativeTo(outDir, controlsFile),
          page: relativeTo(outDir, pageFile),
        },
        diagnostics: {
          consoleErrors: browser.session.consoleMessages.filter((m) => m.type === 'error').length,
          exceptions: browser.session.exceptions.length,
          failedRequests: browser.session.failedRequests.length,
        },
      });
    }
  } finally {
    browser.close();
  }

  const baseHost = (() => {
    try { return new URL(options.url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  })();
  const summaryViewports = captured.map(({ vp, page, fullShot, files, diagnostics }) => ({
    name: vp.name,
    width: vp.width,
    height: vp.height,
    mobile: vp.width <= 480,
    title: page.title,
    lang: page.lang,
    scrollWidth: page.viewport.scrollWidth,
    scrollHeight: page.viewport.scrollHeight,
    hasHorizontalOverflow: page.hasHorizontalOverflow,
    sections: page.sections,
    imagesCount: page.images.length,
    backgroundsCount: page.backgrounds.length,
    videosCount: page.videos.length,
    linksCount: page.links.length,
    controlsCount: page.controls.length,
    typographyCount: page.typography.length,
    fontFaces: page.fontFaces,
    fontUsage: page.fontUsage,
    breakpoints: page.breakpoints,
    screenshot: {
      relativePath: relativeTo(outDir, fullShot.path),
      width: fullShot.width,
      height: fullShot.height,
      fullHeight: fullShot.fullHeight,
      truncated: fullShot.truncated,
    },
    detailsFiles: files,
    diagnostics,
  }));
  const baseline = {
    schemaVersion: 1,
    kind: 'leo-ui-kit.reference-baseline',
    source: {
      type: options.sourceType || 'demo',
      slug: options.slug,
      url: options.url,
      host: baseHost,
      title: captured[0]?.page?.title || '',
      capturedAt: nowIso(),
      note: options.note || null,
      localOnly: true,
    },
    viewports: summaryViewports,
    assets: uniqueAssets(captured.map(({ vp, page }) => ({ name: vp.name, page }))),
    notes: [
      'Baseline is immutable for this run. Capture a new baseline for a newer live demo state.',
      'Screenshots and extracted URLs live under the local workspace only; do not commit them or copy source URLs into layout settings.',
    ],
  };
  baseline.source.hash = referenceHash({ source: baseline.source, viewports: summaryViewports, assets: baseline.assets });
  writeJson(path.join(outDir, 'reference.json'), baseline);
  writeJson(path.join(outDir, 'assets.json'), baseline.assets);
  writeText(path.join(outDir, 'REFERENCE-REPORT.md'), buildReferenceReport(baseline));
  return { dir: outDir, baseline };
}
