/**
 * Self-contained browser evaluation functions.
 * Each function is serialized with Function#toString() and executed inside the page,
 * so it must not reference module-scope helpers.
 */

export async function preparePageForCapture(args) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const height = () => Math.max(
    document.body ? document.body.scrollHeight : 0,
    document.documentElement ? document.documentElement.scrollHeight : 0,
  );
  // Pass through the page once to trigger lazy images/sections, then return to top.
  let y = 0;
  for (let i = 0; i < 80 && y < height(); i += 1) {
    window.scrollTo(0, y);
    await sleep(args.scrollDelay ?? 100);
    y += Math.max(320, window.innerHeight * 0.8);
  }
  window.scrollTo(0, 0);
  await sleep(200);
  if (document.fonts && document.fonts.ready) {
    await Promise.race([document.fonts.ready, sleep(5000)]);
  }
  const images = [...document.images];
  await Promise.race([
    Promise.all(images.map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => {
      img.addEventListener('load', resolve, { once: true });
      img.addEventListener('error', resolve, { once: true });
      setTimeout(resolve, 4000);
    })))),
    sleep(args.imageTimeout ?? 8000),
  ]);
  await sleep(args.waitMs ?? 500);
  const lazyBarTimeout = args.lazyBarTimeout ?? 4000;
  const barDeadline = Date.now() + lazyBarTimeout;
  const isBarVisible = () => [...document.querySelectorAll('.pre-loading__bar')].some((el) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
  });
  while (Date.now() < barDeadline && isBarVisible()) {
    await sleep(150);
  }
  const preloadingBarVisible = isBarVisible();
  const incompleteImages = images.filter((img) => {
    const r = img.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && (!img.complete || img.naturalWidth === 0);
  }).length;
  return {
    scrollHeight: height(),
    scrollWidth: Math.max(document.documentElement?.scrollWidth || 0, window.innerWidth),
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    clientWidth: document.documentElement?.clientWidth || window.innerWidth,
    scrollbarWidth: Math.max(0, window.innerWidth - (document.documentElement?.clientWidth || window.innerWidth)),
    minimizedWarning: window.innerHeight < 200,
    preloadingBarVisible,
    incompleteImages,
    imageCount: images.length,
  };
}

export function collectPageData(args) {
  const maxTypography = args.maxTypography ?? 350;
  const maxImages = args.maxImages ?? 250;
  const maxBackgrounds = args.maxBackgrounds ?? 200;
  const maxLinks = args.maxLinks ?? 600;
  const maxDomNodes = args.maxDomNodes ?? 500;
  const maxDots = args.maxDomNodes ?? 500;
  const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const normalize = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => {
    if (!el || !(el instanceof Element)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0;
  };
  const classString = (el, max = 3) => [...(el.classList || [])].slice(0, max).join('.');
  const rectDoc = (el) => {
    const r = el.getBoundingClientRect();
    return {
      x: round(r.left + window.scrollX),
      y: round(r.top + window.scrollY),
      width: round(r.width),
      height: round(r.height),
    };
  };
  const sectionIndexOf = (el) => {
    const holder = el.closest ? el.closest('[data-leo-ref-section]') : null;
    return holder ? Number(holder.getAttribute('data-leo-ref-section')) : null;
  };

  // --- section detection -------------------------------------------------
  const blockTags = new Set(['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT', 'TEMPLATE', 'META']);
  const isBlock = (el) => el && !blockTags.has(el.tagName) && visible(el) && el.getBoundingClientRect().height >= 20;
  const shopifySections = [...document.querySelectorAll('.shopify-section')]
    .filter((el) => !el.parentElement || !el.parentElement.closest('.shopify-section'));
  let roots = [];
  if (shopifySections.length) {
    roots = shopifySections.filter(isBlock);
  } else {
    const main = document.querySelector('main, #MainContent, [role="main"]');
    const container = main || document.body;
    const direct = [...container.children].filter(isBlock);
    roots = direct.filter((el) => {
      const tag = el.tagName.toLowerCase();
      if (tag === 'header' || tag === 'footer' || tag === 'section' || tag === 'article') return true;
      const r = el.getBoundingClientRect();
      return r.height >= 40;
    });
    // If the page wraps everything in a single main child, look one level deeper.
    if (roots.length <= 1) {
      const deeper = roots.length === 1 ? [...roots[0].children].filter(isBlock) : [];
      if (deeper.length >= 2) roots = deeper;
    }
  }
  // Include body-level header/footer landmarks when the main list does not contain them.
  const extra = [...document.querySelectorAll('body > header, body > footer')].filter(isBlock);
  for (const el of extra) {
    if (!roots.some((root) => root === el || root.contains(el) || el.contains(root))) roots.push(el);
  }
  // Remove nested duplicates and sort by visual order.
  roots = roots.filter((el, index) => roots.findIndex((other) => other === el) === index);
  roots = roots.filter((el) => !roots.some((other) => other !== el && other.contains(el)));
  roots.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return (ra.top + window.scrollY) - (rb.top + window.scrollY);
  });
  roots = roots.slice(0, 60);
  roots.forEach((el, index) => el.setAttribute('data-leo-ref-section', String(index)));

  const sections = roots.map((el, index) => {
    const rect = rectDoc(el);
    const cs = getComputedStyle(el);
    const heading = el.querySelector('h1, h2, h3, [role="heading"]');
    const name = normalize(el.getAttribute('aria-label') || el.getAttribute('data-section-id') || el.getAttribute('data-section-type') || (heading ? heading.innerText : '') || classString(el, 2) || el.id || el.tagName.toLowerCase()).slice(0, 120);
    const className = String(el.className || '').slice(0, 180);
    const tag = el.tagName.toLowerCase();
    const innerSignal = [...el.querySelectorAll(':scope > section, :scope > div, :scope > header, :scope > footer, :scope > h1, :scope > h2')]
      .slice(0, 4)
      .map((child) => `${child.className || ''} ${child.id || ''}`)
      .join(' ')
      .toLowerCase();
    const structuralSignal = `${className} ${el.id || ''} ${innerSignal}`.toLowerCase();
    const nameSignal = name.toLowerCase();
    let kind = 'section';
    if (tag === 'header' || /header|announcement|topbar|navbar/.test(structuralSignal)) kind = 'header';
    else if (tag === 'footer' || /footer|copyright/.test(structuralSignal)) kind = 'footer';
    else if (/slide|hero|banner|slideshow/.test(structuralSignal)) kind = 'hero-or-slideshow';
    else if (/product|collection|featured|grid/.test(`${structuralSignal} ${nameSignal}`)) kind = 'products-or-grid';
    return {
      index,
      kind,
      tag,
      id: el.id || null,
      classes: classString(el, 4),
      name,
      rect,
      height: rect.height,
      width: rect.width,
      backgroundColor: cs.backgroundColor,
      backgroundImage: (cs.backgroundImage || '').slice(0, 220),
      textSnippet: normalize(el.innerText).slice(0, 220),
      counts: {
        images: el.querySelectorAll('img').length,
        links: el.querySelectorAll('a[href]').length,
        buttons: el.querySelectorAll('button, [role="button"]').length,
        inputs: el.querySelectorAll('input, textarea, select').length,
        headings: el.querySelectorAll('h1,h2,h3,h4,h5,h6').length,
        videos: el.querySelectorAll('video').length,
      },
      selector: el.id ? `#${CSS.escape(el.id)}` : `[data-leo-ref-section="${index}"]`,
    };
  });

  // --- typography samples -------------------------------------------------
  const typography = [];
  const seenTypography = new Set();
  const textEls = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,p,a,button,span,label,li,strong,em')];
  for (const el of textEls) {
    if (typography.length >= maxTypography) break;
    if (!visible(el)) continue;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
    const text = normalize(el.innerText).slice(0, 100);
    if (!text) continue;
    const cs = getComputedStyle(el);
    const hasDirectText = [...el.childNodes].some((node) => node.nodeType === 3 && normalize(node.nodeValue).length > 0);
    const interesting = hasDirectText || ['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BUTTON', 'A'].includes(el.tagName);
    if (!interesting) continue;
    const signature = `${el.tagName}|${cs.fontSize}|${cs.fontWeight}|${cs.color}|${cs.lineHeight}|${text.slice(0, 35)}`;
    if (seenTypography.has(signature)) continue;
    seenTypography.add(signature);
    const r = rectDoc(el);
    typography.push({
      sectionIndex: sectionIndexOf(el),
      tag: el.tagName.toLowerCase(),
      classes: classString(el, 2),
      text,
      rect: r,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textTransform: cs.textTransform,
      textDecorationLine: cs.textDecorationLine,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      textAlign: cs.textAlign,
      marginTop: cs.marginTop,
      marginBottom: cs.marginBottom,
      padding: cs.padding,
      border: `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`,
      borderRadius: cs.borderRadius,
      display: cs.display,
      gap: cs.gap,
    });
  }

  // --- media --------------------------------------------------------------
  const images = [];
  for (const img of document.images) {
    if (images.length >= maxImages) break;
    const r = rectDoc(img);
    images.push({
      type: 'img',
      sectionIndex: sectionIndexOf(img),
      src: img.currentSrc || img.src || img.getAttribute('data-src') || '',
      srcAttribute: img.getAttribute('src') || '',
      dataSrc: img.getAttribute('data-src') || null,
      srcset: img.getAttribute('srcset') || null,
      alt: img.getAttribute('alt') || '',
      loading: img.getAttribute('loading') || null,
      visible: visible(img),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      rect: r,
      displayWidth: r.width,
      displayHeight: r.height,
      objectFit: getComputedStyle(img).objectFit,
    });
  }
  const backgrounds = [];
  for (const el of document.querySelectorAll('body *')) {
    if (backgrounds.length >= maxBackgrounds) break;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const bg = cs.backgroundImage;
    if (!bg || bg === 'none' || !bg.includes('url(')) continue;
    const match = bg.match(/url\((["']?)(.*?)\1\)/);
    if (!match || !match[2]) continue;
    const r = rectDoc(el);
    if (r.width < 8 || r.height < 8) continue;
    backgrounds.push({
      type: 'background',
      sectionIndex: sectionIndexOf(el),
      element: `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${classString(el) ? `.${classString(el)}` : ''}`,
      src: match[2],
      backgroundSize: cs.backgroundSize,
      backgroundPosition: cs.backgroundPosition,
      backgroundRepeat: cs.backgroundRepeat,
      rect: r,
    });
  }
  const videos = [...document.querySelectorAll('video')].map((video) => ({
    type: 'video',
    sectionIndex: sectionIndexOf(video),
    src: video.currentSrc || video.src || (video.querySelector('source') ? video.querySelector('source').src : ''),
    sources: [...video.querySelectorAll('source')].map((s) => s.src),
    poster: video.poster || '',
    autoplay: video.autoplay,
    loop: video.loop,
    muted: video.muted,
    controls: video.controls,
    rect: rectDoc(video),
  }));
  const iconFonts = [];
  for (const el of document.querySelectorAll('i, span')) {
    if (iconFonts.length >= 60) break;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const text = normalize(el.innerText);
    if (!text || text.length > 2) continue;
    if (/icon/i.test(cs.fontFamily) || el.className && /(^|\s)(fa|fas|far|fab|icon|eicon|bi)[-\s]/.test(el.className)) {
      iconFonts.push({ sectionIndex: sectionIndexOf(el), tag: el.tagName.toLowerCase(), classes: classString(el, 3), fontFamily: cs.fontFamily, content: text, rect: rectDoc(el) });
    }
  }

  // --- links and interactive controls ------------------------------------
  const links = [];
  for (const a of document.querySelectorAll('a[href]')) {
    if (links.length >= maxLinks) break;
    if (!visible(a)) continue;
    links.push({
      sectionIndex: sectionIndexOf(a),
      href: a.href,
      hrefAttribute: a.getAttribute('href'),
      text: normalize(a.innerText).slice(0, 100),
      ariaLabel: a.getAttribute('aria-label') || null,
      target: a.getAttribute('target') || null,
      rel: a.getAttribute('rel') || null,
      rect: rectDoc(a),
    });
  }
  const controls = [];
  for (const el of document.querySelectorAll('button, [role="button"], input, select, textarea, summary, details, [class*="slider"], [class*="carousel"], [class*="tab"], [class*="accordion"], [class*="dropdown"], [class*="menu"]')) {
    if (controls.length >= 180) break;
    if (!visible(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' && !['search', 'text', 'email', 'submit', 'button'].includes(el.type)) continue;
    controls.push({
      sectionIndex: sectionIndexOf(el),
      tag,
      type: el.getAttribute('type') || null,
      classes: classString(el, 3),
      text: normalize(el.innerText || el.value || el.getAttribute('aria-label') || '').slice(0, 80),
      href: el.tagName === 'A' ? el.href : null,
      ariaLabel: el.getAttribute('aria-label') || null,
      rect: rectDoc(el),
    });
  }

  // --- fonts and breakpoints ---------------------------------------------
  const fontFaces = [];
  if (document.fonts) {
    for (const face of document.fonts) {
      fontFaces.push({ family: face.family, weight: face.weight, style: face.style, status: face.status });
      if (fontFaces.length >= 80) break;
    }
  }
  const mediaConditions = new Set();
  const numericBreakpoints = new Set();
  for (const sheet of [...document.styleSheets]) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    if (!rules) continue;
    for (const rule of [...rules]) {
      const media = rule.media ? rule.media.mediaText : (rule.conditionText || '');
      if (media && /(width|max-width|min-width)/i.test(media)) {
        mediaConditions.add(media);
        const matches = media.matchAll(/(\d+(?:\.\d+)?)px/g);
        for (const m of matches) numericBreakpoints.add(Number(m[1]));
      }
    }
  }

  // --- DOM outline --------------------------------------------------------
  let domCount = 0;
  const outline = (el, depth) => {
    if (!el || domCount >= maxDomNodes || depth > 5) return null;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META'].includes(el.tagName)) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    domCount += 1;
    const node = {
      tag: el.tagName.toLowerCase(),
      id: el.id || undefined,
      classes: classString(el, 2) || undefined,
      role: el.getAttribute('role') || undefined,
      name: normalize(el.getAttribute('aria-label') || '').slice(0, 80) || undefined,
      rect: { x: round(r.left + window.scrollX), y: round(r.top + window.scrollY), width: round(r.width), height: round(r.height) },
    };
    if (['IMG', 'VIDEO', 'INPUT', 'BUTTON', 'A', 'H1', 'H2', 'H3', 'H4', 'P', 'LI'].includes(el.tagName)) {
      if (el.tagName === 'IMG') node.src = el.currentSrc || el.src || '';
      else if (el.tagName === 'A') { node.href = el.href; node.text = normalize(el.innerText).slice(0, 80); }
      else if (el.tagName === 'VIDEO') node.src = el.currentSrc || el.src || '';
      else node.text = normalize(el.innerText || el.value || '').slice(0, 100);
    } else {
      const directText = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue).join(' ');
      const text = normalize(directText).slice(0, 80);
      if (text) node.text = text;
    }
    if (depth < 5) {
      const children = [];
      for (const child of [...el.children]) {
        if (domCount >= maxDomNodes) break;
        const built = outline(child, depth + 1);
        if (built) children.push(built);
      }
      if (children.length) node.children = children;
    }
    return node;
  };
  const dom = roots.map((root, index) => ({ sectionIndex: index, outline: outline(root, 0) })).filter(Boolean);

  // --- page metadata ------------------------------------------------------
  const typographySummary = typography.map((t) => ({
    fontFamily: t.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
    fontSize: t.fontSize,
    fontWeight: t.fontWeight,
    color: t.color,
  }));
  const fontUsage = {};
  for (const t of typographySummary) {
    const key = `${t.fontFamily}|${t.fontSize}|${t.fontWeight}`;
    fontUsage[key] = (fontUsage[key] || 0) + 1;
  }
  return {
    title: document.title || '',
    url: location.href,
    lang: document.documentElement.lang || null,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      scrollX: round(window.scrollX),
      scrollY: round(window.scrollY),
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0),
      scrollHeight: Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0),
    },
    hasHorizontalOverflow: Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0) > window.innerWidth + 1,
    bodyClasses: String(document.body.className || '').slice(0, 300),
    sections,
    landmarks: [...document.querySelectorAll('header, nav, main, footer')].filter(visible).slice(0, 20).map((el) => ({
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      classes: classString(el, 3),
      rect: rectDoc(el),
    })),
    typography,
    fontUsage,
    fontFaces,
    breakpoints: {
      conditions: [...mediaConditions].sort().slice(0, 80),
      numericPixels: [...numericBreakpoints].sort((a, b) => a - b),
    },
    images,
    backgrounds,
    videos,
    iconFonts,
    links,
    controls,
    dom,
  };
}

export function collectQaProbeData(args) {
  const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
  const normalize = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const selector = args.selector || null;
  const root = selector ? document.querySelector(selector) : document.body;
  if (!root) return { error: `Selector not found: ${selector}` };
  const inRoot = (el) => !selector || root === el || root.contains(el);
  const rectDoc = (el) => {
    const r = el.getBoundingClientRect();
    return { x: round(r.left + window.scrollX), y: round(r.top + window.scrollY), width: round(r.width), height: round(r.height) };
  };
  const rootRect = rectDoc(root);
  const images = [...root.querySelectorAll('img')].map((img) => ({
    src: img.currentSrc || img.src || '',
    alt: img.getAttribute('alt') || '',
    complete: img.complete,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    rect: rectDoc(img),
    visible: img.getBoundingClientRect().width > 0 && img.getBoundingClientRect().height > 0,
  }));
  const ignoreLinkSelectors = Array.isArray(args.ignoreLinkSelectors)
    ? args.ignoreLinkSelectors.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const links = [...root.querySelectorAll('a[href]')].map((a) => {
    let ignoredBySelector = null;
    for (const sel of ignoreLinkSelectors) {
      try {
        if (a.matches(sel) || a.closest(sel)) {
          ignoredBySelector = sel;
          break;
        }
      } catch {
        // Ignore invalid CSS selectors in user config so probe never crashes.
      }
    }
    return {
      href: a.href,
      hrefAttribute: a.getAttribute('href'),
      text: normalize(a.innerText).slice(0, 120),
      rect: rectDoc(a),
      ignoredBySelector,
    };
  });
  const textSamples = [];
  const seen = new Set();
  for (const el of root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,a,button,span,li,label,strong,em')) {
    if (textSamples.length >= (args.maxText ?? 200)) break;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const text = normalize(el.innerText).slice(0, 100);
    if (!text) continue;
    const cs = getComputedStyle(el);
    const sig = `${el.tagName}|${cs.fontSize}|${cs.fontWeight}|${cs.color}|${text.slice(0, 30)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    textSamples.push({
      tag: el.tagName.toLowerCase(),
      text,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      textTransform: cs.textTransform,
      color: cs.color,
      backgroundColor: cs.backgroundColor,
      textAlign: cs.textAlign,
      marginTop: cs.marginTop,
      marginBottom: cs.marginBottom,
      padding: cs.padding,
      gap: cs.gap,
      rect: rectDoc(el),
      visible: true,
    });
  }
  const overflowEls = [];
  if (args.checkOverflow !== false) {
    for (const el of root.querySelectorAll('*')) {
      if (overflowEls.length >= 25) break;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right > window.innerWidth + 1 || r.left < -1) {
        // Off-canvas drawers/modals/dropdowns are commonly translated outside the viewport on purpose.
        let intentionallyOffscreen = false;
        let ancestor = el;
        while (ancestor && ancestor !== document.documentElement) {
          const acs = getComputedStyle(ancestor);
          const acn = typeof ancestor.className === 'string' ? ancestor.className : '';
          if (acs.position === 'fixed' || ancestor.getAttribute('aria-hidden') === 'true' || /(drawer|offcanvas|off-canvas|modal|popup|dropdown|cart__panel|panel-body|submenu|megamenu|sidebar)/i.test(acn)) {
            intentionallyOffscreen = true;
            break;
          }
          ancestor = ancestor.parentElement;
        }
        if (intentionallyOffscreen) continue;
        const cs = getComputedStyle(el);
        overflowEls.push({ tag: el.tagName.toLowerCase(), classes: String(el.className || '').slice(0, 80), rect: rectDoc(el), position: cs.position });
      }
    }
  }
  const sectionCount = root.matches && root.matches('section, .elementor-top-section') ? 1 : root.querySelectorAll(':scope > section, :scope > .elementor-top-section').length;
  return {
    url: location.href,
    title: document.title,
    lang: document.documentElement.lang || null,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      clientWidth: document.documentElement?.clientWidth || window.innerWidth,
      scrollbarWidth: Math.max(0, window.innerWidth - (document.documentElement?.clientWidth || window.innerWidth)),
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
    },
    root: { selector: selector || 'body', rect: rootRect, tag: root.tagName.toLowerCase(), classes: String(root.className || '').slice(0, 160), textSnippet: normalize(root.innerText).slice(0, 300), sectionCount },
    images,
    links,
    textSamples,
    overflowEls,
    documentOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
}
