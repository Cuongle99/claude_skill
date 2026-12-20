import fs from 'node:fs';
import path from 'node:path';
import { openBrowser, profileUrl, resolveViewports } from './browser.mjs';
import { collectQaProbeData, preparePageForCapture } from './page-scripts.mjs';
import { ensureDir, nowIso, readJson, relativeTo, sleep, writeJson, writeText } from './util.mjs';

function normalize(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function normKey(text) {
  return normalize(text).toLowerCase().slice(0, 48);
}

function firstFont(value) {
  return String(value || '').split(',')[0].replace(/["']/g, '').trim().toLowerCase();
}

function px(value) {
  const match = String(value || '').trim().match(/^(-?\d+(?:\.\d+)?)px$/i);
  return match ? Number(match[1]) : null;
}

function colorKey(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isPlaceholderLink(href) {
  if (!href) return true;
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'javascript:';
  } catch {
    return href === '#' || /^javascript:/i.test(href);
  }
}

function suspiciousLink(href, attr) {
  const value = String(attr ?? href ?? '').trim();
  if (!value) return 'empty href';
  if (value === '#' || value === '#!') return 'placeholder "#"';
  if (/^javascript:/i.test(value)) return 'javascript: URL';
  if (/figma\.com\//i.test(value)) return 'Figma URL';
  if (/^(tmp[\\/]|file:|[A-Za-z]:[\\/])/i.test(value)) return 'local/temporary path';
  return null;
}

function loadReferenceDetails(referenceDir, vp) {
  const files = vp.detailsFiles || {};
  const read = (key, fallback) => {
    if (!files[key]) return fallback;
    const file = path.join(referenceDir, files[key]);
    if (!fs.existsSync(file)) return fallback;
    return readJson(file, fallback);
  };
  return {
    typography: read('typography', []),
    images: read('images', { images: [], backgrounds: [], videos: [] }),
    links: read('links', []),
    controls: read('controls', { controls: [] }),
    dom: read('dom', { sections: [] }),
  };
}

function compareWithReference({ refBaseline, refDir, refVp, refSectionIndex, localProbe, config }) {
  if (!refBaseline || !refVp) return null;
  if (!localProbe?.root?.rect) {
    return { matched: false, reason: 'Live section was not found at this viewport; reference comparison skipped.', issues: [], warnings: [] };
  }
  const tolerance = config.qa?.tolerance || {};
  const fontTol = tolerance.fontSizePx ?? 1;
  const geomTol = tolerance.geometryPx ?? 4;
  const details = loadReferenceDetails(refDir, refVp);
  const refSections = refVp.sections || [];
  let refSection = refSectionIndex !== null && refSectionIndex !== undefined
    ? refSections.find((s) => Number(s.index) === Number(refSectionIndex))
    : null;
  if (!refSection && refSectionIndex === null) {
    // Best-effort match by first meaningful text sample.
    const firstText = localProbe.textSamples?.[0]?.text;
    if (firstText) {
      const refT = (details.typography || []).find((t) => normKey(t.text) === normKey(firstText));
      if (refT && refT.sectionIndex !== null && refT.sectionIndex !== undefined) {
        refSection = refSections.find((s) => Number(s.index) === Number(refT.sectionIndex));
      }
    }
  }
  if (!refSection) {
    return {
      matched: false,
      reason: refSectionIndex === null || refSectionIndex === undefined
        ? 'No reference section index/name match; pass --ref-section <index>.'
        : `Reference section ${refSectionIndex} not found in viewport ${refVp.name}.`,
      issues: [],
      warnings: [{ code: 'reference_section_unmatched', message: 'Could not match a reference section for comparison.' }],
    };
  }
  const refTypography = (details.typography || []).filter((t) => Number(t.sectionIndex) === Number(refSection.index));
  const localSamples = localProbe.textSamples || [];
  const localByKey = new Map(localSamples.map((s) => [normKey(s.text), s]));
  const issues = [];
  const warnings = [];
  const comparisons = [];
  const matchedKeys = new Set();
  let matchedCount = 0;
  for (const ref of refTypography) {
    if (!['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'a', 'button'].includes(ref.tag)) continue;
    const key = normKey(ref.text);
    if (!key) continue;
    let local = localByKey.get(key);
    if (!local) {
      // Allow matching when local text is prefixed/suffixed by small content changes.
      local = localSamples.find((s) => {
        const lk = normKey(s.text);
        return lk && (lk.includes(key.slice(0, 24)) || key.includes(lk.slice(0, 24)));
      });
    }
    if (!local) {
      warnings.push({ code: 'reference_text_missing', message: `Reference text not found in live section: "${ref.text.slice(0, 60)}" (${ref.tag})`, expected: ref.text, viewport: refVp.name });
      continue;
    }
    matchedCount += 1;
    const expectedSize = px(ref.fontSize);
    const actualSize = px(local.fontSize);
    const checks = [];
    if (expectedSize !== null && actualSize !== null) {
      const diff = Math.abs(expectedSize - actualSize);
      checks.push({ property: 'fontSize', expected: ref.fontSize, actual: local.fontSize, diffPx: diff, pass: diff <= fontTol });
    }
    const checksExtra = [
      ['fontWeight', String(ref.fontWeight), String(local.fontWeight)],
      ['color', colorKey(ref.color), colorKey(local.color)],
      ['fontFamily', firstFont(ref.fontFamily), firstFont(local.fontFamily)],
      ['textTransform', ref.textTransform, local.textTransform],
    ];
    for (const [property, expected, actual] of checksExtra) {
      if (expected === '' || expected === undefined || expected === null) continue;
      checks.push({ property, expected, actual, pass: expected === actual });
    }
    const expH = px(ref.lineHeight);
    const actH = px(local.lineHeight);
    if (expH !== null && actH !== null) {
      checks.push({ property: 'lineHeight', expected: ref.lineHeight, actual: local.lineHeight, diffPx: Math.abs(expH - actH), pass: Math.abs(expH - actH) <= fontTol });
    }
    for (const check of checks) {
      if (!check.pass) {
        issues.push({
          code: 'reference_style_mismatch',
          message: `"${ref.text.slice(0, 50)}" ${check.property}: expected ${check.expected}, got ${check.actual}`,
          text: ref.text,
          property: check.property,
          expected: check.expected,
          actual: check.actual,
          viewport: refVp.name,
        });
      }
    }
    comparisons.push({ text: ref.text.slice(0, 80), tag: ref.tag, matched: true, checks });
  }
  // Geometry / background comparison on the section root.
  const refHeight = Number(refSection.rect.height);
  const localHeight = Number(localProbe.root.rect.height);
  if (Number.isFinite(refHeight) && Number.isFinite(localHeight)) {
    const diff = Math.abs(refHeight - localHeight);
    const allowed = Math.max(geomTol, refHeight * 0.03);
    const item = { property: 'sectionHeight', expected: refHeight, actual: localHeight, diffPx: Math.round(diff * 100) / 100, pass: diff <= allowed };
    comparisons.push({ text: '(section)', tag: 'section', matched: true, checks: [item] });
    if (!item.pass) {
      issues.push({ code: 'reference_geometry_mismatch', message: `Section height: expected ~${refHeight}px, got ${localHeight}px (diff ${Math.round(diff * 100) / 100}px).`, property: 'sectionHeight', expected: refHeight, actual: localHeight, viewport: refVp.name });
    }
  }
  if (refSection.backgroundColor && refSection.backgroundColor !== 'rgba(0, 0, 0, 0)') {
    const refBg = colorKey(refSection.backgroundColor);
    // The live probe reports root background indirectly; collect it from computed style if absent.
    const localBg = localProbe.root.backgroundColor ? colorKey(localProbe.root.backgroundColor) : null;
    if (localBg && refBg !== localBg) {
      issues.push({ code: 'reference_background_mismatch', message: `Section background: expected ${refSection.backgroundColor}, got ${localProbe.root.backgroundColor}.`, property: 'backgroundColor', expected: refSection.backgroundColor, actual: localProbe.root.backgroundColor, viewport: refVp.name });
    }
  }
  return {
    matched: true,
    viewport: refVp.name,
    refSectionIndex: refSection.index,
    refSectionName: refSection.name,
    refScreenshot: refSection.screenshot?.relativePath || null,
    matchedTypography: matchedCount,
    referenceTypographyCount: refTypography.length,
    comparisons,
    issues,
    warnings,
  };
}

async function runInteractionChecks(session, checks, viewportName) {
  const results = [];
  const runAction = async (action) => {
    switch (action.type) {
      case 'wait':
        await sleep(Number(action.ms || 300));
        return { ok: true };
      case 'click': {
        const clicked = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          el.click();
          return true;
        }, { args: [action.selector] });
        if (!clicked) return { ok: false, detail: `selector not found: ${action.selector}` };
        await sleep(Number(action.afterMs ?? 350));
        return { ok: true };
      }
      case 'hover': {
        const rect = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return null;
          el.scrollIntoView({ block: 'center', inline: 'center' });
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, { args: [action.selector] });
        if (!rect) return { ok: false, detail: `selector not found: ${action.selector}` };
        await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
        await sleep(Number(action.afterMs ?? 350));
        return { ok: true };
      }
      case 'press': {
        await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: action.key, code: action.code || action.key, windowsVirtualKeyCode: action.keyCode || 0 });
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: action.key, code: action.code || action.key, windowsVirtualKeyCode: action.keyCode || 0 });
        await sleep(Number(action.afterMs ?? 250));
        return { ok: true };
      }
      case 'expectVisible': {
        const visible = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
        }, { args: [action.selector] });
        return { ok: Boolean(visible), detail: visible ? 'visible' : `not visible: ${action.selector}` };
      }
      case 'expectHidden': {
        const visible = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
        }, { args: [action.selector] });
        return { ok: !visible, detail: !visible ? 'hidden' : `still visible: ${action.selector}` };
      }
      case 'expectText': {
        const text = await session.evaluate((selector) => {
          const el = document.querySelector(selector);
          return el ? (el.innerText || el.textContent || '') : null;
        }, { args: [action.selector] });
        if (text === null) return { ok: false, detail: `selector not found: ${action.selector}` };
        const ok = action.contains ? text.includes(action.contains) : (action.equals ? normalize(text) === normalize(action.equals) : text.length > 0);
        return { ok, detail: ok ? 'text matched' : `text was "${normalize(text).slice(0, 120)}"` };
      }
      case 'expectAttribute': {
        const value = await session.evaluate((selector, attr) => {
          const el = document.querySelector(selector);
          return el ? el.getAttribute(attr) : null;
        }, { args: [action.selector, action.attribute] });
        const ok = action.contains ? String(value || '').includes(action.contains) : value === action.value;
        return { ok, detail: `attribute ${action.attribute}=${JSON.stringify(value)}` };
      }
      case 'expectCount': {
        const count = await session.evaluate((selector) => document.querySelectorAll(selector).length, { args: [action.selector] });
        const ok = action.min !== undefined ? count >= action.min : action.equals !== undefined ? count === action.equals : count > 0;
        return { ok, detail: `count=${count}` };
      }
      case 'eval': {
        const value = await session.evaluate(action.expression);
        const ok = action.expect !== undefined ? value === action.expect : Boolean(value);
        return { ok, detail: `value=${JSON.stringify(value)}` };
      }
      default:
        return { ok: false, detail: `unknown action type: ${action.type}` };
    }
  };
  for (const check of checks || []) {
    const steps = [];
    let ok = true;
    for (const action of check.actions || []) {
      try {
        const result = await runAction(action);
        steps.push({ action: action.type, ...result });
        if (!result.ok) {
          ok = false;
          if (action.optional) continue;
          break;
        }
      } catch (error) {
        steps.push({ action: action.type, ok: false, detail: error.message });
        ok = false;
        break;
      }
    }
    results.push({ name: check.name || 'unnamed check', viewport: viewportName, ok, steps });
  }
  return results;
}

export async function runQa(config, options) {
  const outDir = path.resolve(options.outDir);
  ensureDir(outDir);
  const url = options.url || profileUrl(config, { profileId: options.profileId });
  const selector = options.selector || null;
  const referencePath = options.referencePath ? path.resolve(options.referencePath) : null;
  const refDir = referencePath ? path.dirname(referencePath) : null;
  const refBaseline = referencePath ? readJson(referencePath) : null;
  let viewports = resolveViewports(config, { viewports: options.viewports });
  if (!options.viewports && refBaseline?.viewports?.length) {
    viewports = refBaseline.viewports.map((v) => ({ name: v.name, width: v.width, height: v.height }));
  }
  const refSectionIndex = options.refSection !== undefined && options.refSection !== null && options.refSection !== ''
    ? Number(options.refSection)
    : null;
  let interactionChecks = options.interactions || [];
  if (options.checksFile) {
    const checks = readJson(path.resolve(options.checksFile));
    interactionChecks = [...interactionChecks, ...(checks.interactions || checks.checks || [])];
  }
  const browser = await openBrowser(config, {
    headed: Boolean(options.headed),
    attachPort: options.attachPort,
    targetMatch: options.targetMatch,
    persistProfile: Boolean(options.persistProfile),
    forceHeaded: Boolean(options.headed),
  });
  const viewportResults = [];
  try {
    for (const vp of viewports) {
      const refVp = refBaseline?.viewports?.find((v) => v.name === vp.name) || refBaseline?.viewports?.find((v) => Number(v.width) === Number(vp.width)) || null;
      browser.session.resetDiagnostics();
      await browser.session.setViewport(vp.width, vp.height);
      await browser.session.navigate(url, { timeout: options.timeout ?? 60000, settleMs: options.settleMs ?? 1000 });
      await browser.session.evaluate(preparePageForCapture, { args: [{ waitMs: options.waitMs ?? 500 }] });
      await browser.session.evaluate('window.scrollTo(0, 0); true;');
      await sleep(250);
      let probe;
      let effectiveSelector = selector;
      if (!effectiveSelector && options.sectionId) {
        effectiveSelector = `[data-id="${String(options.sectionId).replace(/"/g, '\\"')}"], .elementor-element-${String(options.sectionId).replace(/[^A-Za-z0-9_-]/g, '')}`;
      }
      probe = await browser.session.evaluate(collectQaProbeData, { args: [{ selector: effectiveSelector, maxText: options.maxText ?? 220 }] });
      if (probe.error && options.sectionId && !selector) {
        // Fallback: try data-id only.
        probe = await browser.session.evaluate(collectQaProbeData, { args: [{ selector: `[data-id="${String(options.sectionId).replace(/"/g, '\\"')}"]`, maxText: options.maxText ?? 220 }] });
      }
      const issues = [];
      const warnings = [];
      if (probe.error) {
        issues.push({ code: 'section_not_found', message: probe.error, viewport: vp.name });
        probe = { url, viewport: { width: vp.width, height: vp.height }, root: null, images: [], links: [], textSamples: [], overflowEls: [], documentOverflow: false };
      } else {
        // Broken images
        const broken = (probe.images || []).filter((img) => img.visible && (!img.complete || img.naturalWidth === 0));
        for (const img of broken.slice(0, 20)) {
          issues.push({ code: 'broken_image', message: `Image failed to load or has no natural size: ${img.src}`, src: img.src, viewport: vp.name });
        }
        for (const img of (probe.images || []).filter((i) => i.visible && /^data:/i.test(i.src))) {
          warnings.push({ code: 'data_uri_image', message: `Image uses a data: URI: ${img.src.slice(0, 80)}…`, viewport: vp.name });
        }
        // Link checks
        for (const link of probe.links || []) {
          const reason = suspiciousLink(link.href, link.hrefAttribute);
          if (reason) issues.push({ code: 'bad_link', message: `Link "${normalize(link.text).slice(0, 50)}" -> ${link.hrefAttribute || link.href}: ${reason}`, href: link.hrefAttribute || link.href, viewport: vp.name });
        }
        // Overflow
        if (probe.documentOverflow) issues.push({ code: 'horizontal_overflow_document', message: `Document scrollWidth ${probe.viewport.scrollWidth}px exceeds viewport ${vp.width}px.`, viewport: vp.name });
        for (const el of (probe.overflowEls || []).slice(0, 15)) {
          // Absolute/fixed off-canvas drawers are common intentional elements; report as warnings unless the element is in normal flow.
          const list = ['absolute', 'fixed'].includes(el.position) ? warnings : issues;
          list.push({ code: list === issues ? 'horizontal_overflow_element' : 'offcanvas_overflow_element', message: `<${el.tag} class="${el.classes}"> extends outside viewport: x=${el.rect.x}, width=${el.rect.width}.`, viewport: vp.name, element: el });
        }
        // Root background for reference comparison
        if (effectiveSelector) {
          const bg = await browser.session.evaluate((sel) => {
            const el = document.querySelector(sel);
            return el ? getComputedStyle(el).backgroundColor : null;
          }, { args: [effectiveSelector] });
          if (bg) probe.root.backgroundColor = bg;
        }
      }
      const runIdPart = `${vp.name}`;
      const fullShotFile = path.join(outDir, 'screenshots', `${runIdPart}-full.png`);
      const fullShot = await browser.session.fullPageScreenshot(fullShotFile, { maxHeight: options.maxScreenshotHeight ?? 20000 });
      let sectionShot = null;
      if (!probe.error && probe.root?.rect) {
        const sectionFile = path.join(outDir, 'screenshots', `${runIdPart}-section.png`);
        sectionShot = await browser.session.screenshotRect(sectionFile, {
          x: 0,
          y: Math.max(0, probe.root.rect.y),
          width: vp.width,
          height: Math.max(1, probe.root.rect.height),
        });
        sectionShot.relativePath = relativeTo(outDir, sectionFile);
      }
      const diagnostics = {
        consoleErrors: browser.session.consoleMessages.filter((m) => m.type === 'error' || m.type === 'assert').slice(-50),
        logErrors: browser.session.consoleMessages.filter((m) => m.type === 'log-error').slice(-50),
        exceptions: browser.session.exceptions.slice(-30),
        failedRequests: browser.session.failedRequests.slice(-50),
        badResponses: browser.session.responses.filter((r) => r.status >= 400 && !/favicon/i.test(r.url)).slice(-50),
      };
      if (diagnostics.exceptions.length) warnings.push({ code: 'page_exception', message: `${diagnostics.exceptions.length} uncaught exception(s) in console.`, viewport: vp.name });
      if (diagnostics.badResponses.length) warnings.push({ code: 'http_error_response', message: `${diagnostics.badResponses.length} HTTP >=400 response(s).`, viewport: vp.name });
      const interactionResults = interactionChecks.length ? await runInteractionChecks(browser.session, interactionChecks, vp.name) : [];
      for (const result of interactionResults) {
        if (!result.ok) issues.push({ code: 'interaction_failed', message: `Interaction check "${result.name}" failed: ${result.steps.find((s) => !s.ok)?.detail || 'unknown'}`, viewport: vp.name, check: result });
      }
      const referenceComparison = refBaseline && refVp
        ? compareWithReference({ refBaseline, refDir, refVp, refSectionIndex, localProbe: probe, config })
        : null;
      if (referenceComparison) {
        issues.push(...referenceComparison.issues.map((i) => ({ ...i, viewport: vp.name })));
        warnings.push(...referenceComparison.warnings.map((i) => ({ ...i, viewport: vp.name })));
      }
      // Drop duplicate issue messages produced by container/page diagnostics.
      viewportResults.push({
        name: vp.name,
        width: vp.width,
        height: vp.height,
        url,
        selector: effectiveSelector,
        screenshot: {
          full: { relativePath: relativeTo(outDir, fullShot.path), ...fullShot },
          section: sectionShot ? { relativePath: sectionShot.relativePath, width: sectionShot.width, height: sectionShot.height } : null,
        },
        probe,
        reference: referenceComparison,
        interactions: interactionResults,
        diagnostics,
        issues,
        warnings,
      });
    }
  } finally {
    browser.close();
  }

  const allIssues = viewportResults.flatMap((v) => v.issues.map((i) => ({ viewport: v.name, ...i })));
  const allWarnings = viewportResults.flatMap((v) => v.warnings.map((i) => ({ viewport: v.name, ...i })));
  const report = {
    schemaVersion: 1,
    kind: 'leo-ui-kit.qa-report',
    generatedAt: nowIso(),
    ok: allIssues.length === 0,
    url,
    selector,
    outDir,
    reference: refBaseline ? { path: referencePath, hash: refBaseline.source?.hash || null, refSectionIndex } : null,
    summary: {
      status: allIssues.length ? 'FAIL' : 'PASS',
      issues: allIssues.length,
      warnings: allWarnings.length,
      viewports: viewportResults.map((v) => ({ name: v.name, width: v.width, height: v.height, issues: v.issues.length, warnings: v.warnings.length })),
    },
    viewports: viewportResults.map((v) => ({
      name: v.name,
      width: v.width,
      height: v.height,
      url: v.url,
      selector: v.selector,
      screenshot: v.screenshot,
      root: v.probe.error ? null : {
        tag: v.probe.root.tag,
        rect: v.probe.root.rect,
        sectionCount: v.probe.root.sectionCount,
        textSnippet: v.probe.root.textSnippet,
        backgroundColor: v.probe.root.backgroundColor || null,
      },
      counts: {
        images: v.probe.images?.length || 0,
        links: v.probe.links?.length || 0,
        textSamples: v.probe.textSamples?.length || 0,
      },
      overflowEls: v.probe.overflowEls || [],
      reference: v.reference,
      interactions: v.interactions,
      diagnostics: v.diagnostics,
      issues: v.issues,
      warnings: v.warnings,
    })),
    issues: allIssues,
    warnings: allWarnings,
  };
  writeJson(path.join(outDir, 'qa-report.json'), report);
  writeText(path.join(outDir, 'qa-report.html'), buildQaHtml(report, outDir));
  return report;
}

 export function buildQaHtml(report, baseDir) {
  const img = (rel, label) => {
    if (!rel) return '<div class="missing">No screenshot</div>';
    return `<figure><figcaption>${escapeHtml(label)}</figcaption><img src="${escapeHtml(rel)}" alt="${escapeHtml(label)}"></figure>`;
  };
  const issueRows = (items) => items.length
    ? items.map((i) => `<tr><td>${escapeHtml(i.viewport || '')}</td><td>${escapeHtml(i.code || '')}</td><td>${escapeHtml(i.message || '')}</td></tr>`).join('')
    : '<tr><td colspan="3">None</td></tr>';
  const vpSections = report.viewports.map((vp) => {
    const refShot = vp.reference?.refScreenshot;
    const interactions = vp.interactions?.length
      ? `<h4>Interactions</h4><ul>${vp.interactions.map((c) => `<li>${c.ok ? 'PASS' : 'FAIL'} — ${escapeHtml(c.name)}</li>`).join('')}</ul>`
      : '';
    const refBlock = vp.reference?.matched
      ? `<h4>Reference comparison</h4><p>Matched reference section #${vp.reference.refSectionIndex} "${escapeHtml(vp.reference.refSectionName || '')}"; matched typography samples: ${vp.reference.matchedTypography}/${vp.reference.referenceTypographyCount}.</p>`
      : vp.reference ? `<p>${escapeHtml(vp.reference.reason || 'Reference comparison unavailable.')}</p>` : '<p>No reference baseline supplied; self-checks only.</p>';
    return `<section class="vp">
      <h2>${escapeHtml(vp.name)} — ${vp.width}x${vp.height}</h2>
      <p><a href="${escapeHtml(vp.url)}">${escapeHtml(vp.url)}</a>${vp.selector ? ` — selector <code>${escapeHtml(vp.selector)}</code>` : ''}</p>
      <div class="shots">
        ${refShot ? img(path.relative(baseDir, path.join(path.dirname(report.reference.path), refShot)), 'Reference baseline section') : ''}
        ${img(vp.screenshot.section?.relativePath || vp.screenshot.full.relativePath, 'Live section')}
      </div>
      ${refBlock}
      ${interactions}
      <h4>Issues (${vp.issues.length})</h4><table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(vp.issues)}</tbody></table>
      <h4>Warnings (${vp.warnings.length})</h4><table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(vp.warnings)}</tbody></table>
    </section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Leo UI Kit QA Report</title>
<style>
 body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:24px;line-height:1.45;color:#1f2328;background:#fff}
 h1{font-size:22px} h2{font-size:18px;margin-top:28px;border-top:1px solid #ddd;padding-top:16px}
 .status{font-weight:700;padding:4px 10px;border-radius:6px;color:#fff;display:inline-block}
 .PASS{background:#1a7f37}.FAIL{background:#cf222e}
 table{border-collapse:collapse;width:100%;margin:8px 0 16px;font-size:13px} th,td{border:1px solid #d0d7de;padding:6px 8px;text-align:left;vertical-align:top} th{background:#f6f8fa}
 .shots{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap} figure{margin:0;max-width:48%;min-width:260px} figure img{max-width:100%;border:1px solid #d0d7de}
 figcaption{font-size:12px;color:#57606a;margin-bottom:4px}
 code{background:#f6f8fa;padding:1px 4px;border-radius:4px}
 .missing{padding:24px;border:1px dashed #aaa;color:#666}
</style></head><body>
<h1>Leo UI Kit — QA report <span class="status ${escapeHtml(report.summary.status)}">${escapeHtml(report.summary.status)}</span></h1>
<p>Generated ${escapeHtml(report.generatedAt)} · URL <a href="${escapeHtml(report.url)}">${escapeHtml(report.url)}</a> · Issues: ${report.summary.issues} · Warnings: ${report.summary.warnings}</p>
<p>This report contains automated checks and reference comparisons. Visual review against the supplied design source is still required; do not claim pixel parity when differences remain.</p>
<h2>All issues</h2>
<table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(report.issues)}</tbody></table>
<h2>All warnings</h2>
<table><thead><tr><th>Viewport</th><th>Code</th><th>Message</th></tr></thead><tbody>${issueRows(report.warnings)}</tbody></table>
${vpSections}
</body></html>
`;
}
