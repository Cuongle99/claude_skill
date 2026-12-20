import path from 'node:path';
import { attachBrowser, launchBrowser } from './cdp.mjs';

export async function openBrowser(config, options = {}) {
  const tools = config.tools || {};
  const executable = options.executable || tools.browser;
  const headed = options.headed ?? (options.forceHeaded ? true : tools.browserMode === 'headed' && options.useHeaded !== false);
  if (options.attachPort) {
    return attachBrowser(Number(options.attachPort), { targetMatch: options.targetMatch });
  }
  const usePersistentProfile = Boolean(options.persistProfile);
  const profileDir = usePersistentProfile && config.paths.browserProfileDir
    ? config.paths.browserProfileDir
    : options.profileDir;
  const browser = await launchBrowser({
    executable,
    headless: options.headless !== undefined ? options.headless : !headed,
    profileDir,
    port: options.port,
    windowWidth: options.windowWidth,
    windowHeight: options.windowHeight,
    userAgent: options.userAgent,
    extraArgs: options.extraArgs,
  });
  return browser;
}

export function resolveViewports(config, options = {}) {
  const defaults = config.qa?.viewports || {
    desktop: { width: 1920, height: 1080 },
    tablet: { width: 768, height: 1024 },
    mobile: { width: 390, height: 844 },
  };
  if (Array.isArray(options.viewports) && options.viewports.length) return options.viewports;
  if (typeof options.viewports === 'string' && options.viewports.trim()) {
    return options.viewports.split(',').map((part, index) => {
      const trimmed = part.trim();
      const [name, dims] = trimmed.includes('=') ? trimmed.split('=') : [`viewport-${index + 1}`, trimmed];
      const [width, height] = dims.toLowerCase().split('x').map(Number);
      if (!width || !height) throw new Error(`Invalid viewport "${trimmed}". Use name=WIDTHxHEIGHT.`);
      return { name, width, height };
    });
  }
  return Object.entries(defaults).map(([name, dims]) => ({ name, width: dims.width, height: dims.height }));
}

export function profileUrl(config, options = {}) {
  const base = String(options.url || config.baseUrl || '').replace(/\/?$/, '/');
  if (!options.profileId) return base;
  const template = config.previewUrlTemplate || '?id_leoelements_profiles={profileId}';
  const suffix = template.replace('{profileId}', encodeURIComponent(String(options.profileId)));
  if (suffix.startsWith('?')) return `${base.replace(/\/$/, '')}/${suffix}`;
  return `${base.replace(/\/$/, '')}/${suffix.replace(/^\//, '')}`;
}

export function defaultProfileDir(config) {
  return path.join(config.paths.workspaceDir, 'browser-profile');
}
