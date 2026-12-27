import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { ensureDir, sleep } from './util.mjs';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function fetchJson(url, timeoutMs = 1500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export class CdpSession {
  constructor(wsUrl, options = {}) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.consoleMessages = [];
    this.exceptions = [];
    this.failedRequests = [];
    this.responses = [];
    this.options = options;
  }

  async connect() {
    if (typeof WebSocket === 'undefined') {
      throw new Error('This toolkit needs Node >= 22 with a global WebSocket implementation.');
    }
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting to browser CDP WebSocket.')), 20000);
      this.ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      }, { once: true });
      this.ws.addEventListener('error', (event) => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${event?.message || 'unknown'}`));
      }, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
      } catch {
        return;
      }
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) {
          const error = new Error(`${pending.method}: ${message.error.message || JSON.stringify(message.error)}`);
          error.code = message.error.code;
          error.data = message.error.data;
          pending.reject(error);
        } else {
          pending.resolve(message.result || {});
        }
        return;
      }
      if (message.method) {
        this.handleEvent(message.method, message.params || {});
        const handlers = this.listeners.get(message.method);
        if (handlers) {
          for (const handler of [...handlers]) {
            try {
              handler(message.params || {});
            } catch {
              // Listener errors must not break the CDP message pump.
            }
          }
        }
      }
    });
    this.ws.addEventListener('close', () => {
      for (const pending of this.pending.values()) {
        pending.reject(new Error('CDP connection closed.'));
      }
      this.pending.clear();
    });
    await Promise.all([
      this.send('Page.enable'),
      this.send('Runtime.enable'),
      this.send('Network.enable').catch(() => null),
      this.send('Log.enable').catch(() => null),
      this.send('DOM.enable').catch(() => null),
    ]);
    return this;
  }

  handleEvent(method, params) {
    if (method === 'Runtime.consoleAPICalled') {
      const type = params.type || 'log';
      const text = (params.args || []).map((arg) => {
        if (arg.value !== undefined) return String(arg.value);
        if (arg.description) return arg.description;
        return arg.type || '';
      }).join(' ');
      this.consoleMessages.push({ type, text, timestamp: params.timestamp });
      if (this.consoleMessages.length > 500) this.consoleMessages.shift();
    } else if (method === 'Runtime.exceptionThrown') {
      const details = params.exceptionDetails || {};
      this.exceptions.push({
        text: details.text || '',
        description: details.exception?.description || '',
        url: details.url || '',
        lineNumber: details.lineNumber,
        columnNumber: details.columnNumber,
        timestamp: params.timestamp,
      });
      if (this.exceptions.length > 100) this.exceptions.shift();
    } else if (method === 'Network.loadingFailed') {
      if (params.errorText && !/aborted|canceled/i.test(params.errorText)) {
        this.failedRequests.push({
          requestId: params.requestId,
          errorText: params.errorText,
          type: params.type,
          blockedReason: params.blockedReason || null,
          timestamp: params.timestamp,
        });
        if (this.failedRequests.length > 300) this.failedRequests.shift();
      }
    } else if (method === 'Network.responseReceived') {
      const response = params.response || {};
      this.responses.push({
        url: response.url,
        status: response.status,
        mimeType: response.mimeType,
        type: params.type,
        fromDiskCache: Boolean(response.fromDiskCache),
      });
      if (this.responses.length > 1500) this.responses.shift();
    } else if (method === 'Log.entryAdded') {
      const entry = params.entry || {};
      if (entry.level === 'error') {
        this.consoleMessages.push({ type: 'log-error', text: entry.text || '', url: entry.url || '', timestamp: entry.timestamp });
      }
    }
  }

  on(method, handler) {
    if (!this.listeners.has(method)) this.listeners.set(method, new Set());
    this.listeners.get(method).add(handler);
    return () => this.listeners.get(method)?.delete(handler);
  }

  waitForEvent(method, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      let off = () => {};
      const timer = setTimeout(() => {
        off();
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeoutMs);
      off = this.on(method, (params) => {
        clearTimeout(timer);
        off();
        resolve(params);
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId;
    this.nextId += 1;
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) {
        reject(new Error(`CDP socket is not open (${method}).`));
        return;
      }
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async navigate(url, options = {}) {
    const timeout = options.timeout ?? 45000;
    const loaded = this.waitForEvent('Page.loadEventFired', timeout).catch(() => null);
    const result = await this.send('Page.navigate', { url });
    if (result.errorText) throw new Error(`Navigation failed: ${result.errorText}`);
    await loaded;
    await sleep(options.settleMs ?? 800);
    return result;
  }

  async reload(options = {}) {
    const loaded = this.waitForEvent('Page.loadEventFired', options.timeout ?? 45000).catch(() => null);
    await this.send('Page.reload', { ignoreCache: Boolean(options.ignoreCache) });
    await loaded;
    await sleep(options.settleMs ?? 800);
  }

  async setViewport(width, height, options = {}) {
    const mobile = options.mobile ?? width <= 480;
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: options.deviceScaleFactor ?? 1,
      mobile,
      screenWidth: width,
      screenHeight: height,
    });
    await this.send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(mobile) }).catch(() => null);
    await sleep(options.settleMs ?? 400);
  }

  async evaluate(expression, options = {}) {
    const source = typeof expression === 'function'
      ? `(${expression.toString()})(${(options.args || []).map((arg) => JSON.stringify(arg)).join(', ')})`
      : String(expression);
    const result = await this.send('Runtime.evaluate', {
      expression: source,
      awaitPromise: options.awaitPromise ?? true,
      returnByValue: options.returnByValue ?? true,
      userGesture: options.userGesture ?? true,
    });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      const text = details.exception?.description || details.text || 'Evaluation failed';
      throw new Error(`Page evaluation failed: ${text}`);
    }
    return result.result?.value;
  }

  async screenshot(filePath, options = {}) {
    const params = { format: options.format || 'png', fromSurface: true, captureBeyondViewport: Boolean(options.clip) };
    if (options.clip) params.clip = { scale: 1, ...options.clip };
    if (options.quality && params.format === 'jpeg') params.quality = options.quality;
    const result = await this.send('Page.captureScreenshot', params);
    ensureDir(path.dirname(filePath));
    fs.writeFileSync(filePath, Buffer.from(result.data, 'base64'));
    return filePath;
  }

  async getLayoutMetrics() {
    return this.send('Page.getLayoutMetrics');
  }

  async fullPageScreenshot(filePath, options = {}) {
    const metrics = await this.getLayoutMetrics();
    const size = metrics.cssContentSize || metrics.contentSize;
    const width = Math.ceil(size.width);
    const maxHeight = options.maxHeight ?? 20000;
    const height = Math.min(Math.ceil(size.height), maxHeight);
    await this.screenshot(filePath, {
      format: options.format || 'png',
      clip: { x: 0, y: 0, width, height },
    });
    return { path: filePath, width, height, fullHeight: Math.ceil(size.height), truncated: Math.ceil(size.height) > height };
  }

  async screenshotRect(filePath, rect, options = {}) {
    const x = Math.max(0, Math.floor(rect.x));
    const y = Math.max(0, Math.floor(rect.y));
    const width = Math.max(1, Math.ceil(rect.width));
    const height = Math.max(1, Math.ceil(rect.height));
    await this.screenshot(filePath, {
      format: options.format || 'png',
      clip: { x, y, width, height: Math.min(height, options.maxHeight ?? 30000) },
    });
    return { path: filePath, width, height };
  }

  resetDiagnostics() {
    this.consoleMessages = [];
    this.exceptions = [];
    this.failedRequests = [];
    this.responses = [];
  }

  close() {
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
  }
}

export async function attachBrowser(port, options = {}) {
  const base = `http://127.0.0.1:${port}`;
  let targets;
  for (let i = 0; i < 40; i += 1) {
    try {
      targets = await fetchJson(`${base}/json/list`);
      if (Array.isArray(targets) && targets.length) break;
    } catch {
      // retry
    }
    await sleep(250);
  }
  if (!Array.isArray(targets) || !targets.length) throw new Error(`No CDP targets found on port ${port}.`);
  let target = null;
  if (options.targetMatch) {
    target = targets.find((t) => t.type === 'page' && String(t.url || '').includes(options.targetMatch));
  }
  if (!target) target = targets.find((t) => t.type === 'page') || targets[0];
  if (!target?.webSocketDebuggerUrl) throw new Error('CDP target has no webSocketDebuggerUrl.');
  const session = new CdpSession(target.webSocketDebuggerUrl, options);
  await session.connect();
  return { session, target, port, owned: false, close: () => session.close() };
}

export async function launchBrowser(options = {}) {
  const executable = options.executable;
  if (!executable) throw new Error('Browser executable is not configured (tools.browser / LEO_BROWSER_BIN).');
  if (!fs.existsSync(executable)) throw new Error(`Browser executable not found: ${executable}`);
  const headless = options.headless !== false;
  const port = options.port && options.attachPort ? Number(options.port) : await getFreePort();
  const isTempProfile = !options.profileDir;
  const profileDir = options.profileDir || path.join(process.env.TEMP || process.env.TMP || '/tmp', `leo-ui-kit-browser-${process.pid}-${Date.now()}`);
  ensureDir(profileDir);
  const args = [
    `--remote-debugging-port=${port}`,
    '--remote-allow-origins=*',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-extensions',
    '--disable-popup-blocking',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--disable-blink-features=AutomationControlled',
    `--window-size=${options.windowWidth || 1920},${options.windowHeight || 1080}`,
    ...(options.userAgent ? [`--user-agent=${options.userAgent}`] : []),
    ...(headless ? ['--headless=new', '--disable-gpu'] : []),
    ...(options.extraArgs || []),
    'about:blank',
  ];
  const proc = spawn(executable, args, { stdio: 'ignore', windowsHide: true });
  let spawnError = null;
  proc.on('error', (error) => { spawnError = error; });
  let targets = null;
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i += 1) {
    if (spawnError) throw new Error(`Could not launch browser: ${spawnError.message}`);
    try {
      targets = await fetchJson(`${base}/json/list`);
      if (Array.isArray(targets) && targets.some((t) => t.type === 'page')) break;
    } catch {
      // retry
    }
    await sleep(250);
  }
  const target = (targets || []).find((t) => t.type === 'page');
  if (!target?.webSocketDebuggerUrl) {
    try { proc.kill(); } catch { /* ignore */ }
    throw new Error(`Browser did not expose a CDP page target on port ${port}.`);
  }
  const session = new CdpSession(target.webSocketDebuggerUrl, options);
  await session.connect();
  if (options.userAgent) {
    await session.send('Emulation.setUserAgentOverride', { userAgent: options.userAgent }).catch(() => null);
  }
  await session.send('Emulation.setScriptExecutionDisabled', { value: false }).catch(() => null);
  const close = () => {
    session.close();
    try {
      proc.kill();
    } catch {
      // ignore
    }
    if (isTempProfile) {
      const cleanup = () => {
        try {
          fs.rmSync(profileDir, { recursive: true, force: true });
        } catch {
          // ignore locked files during shutdown
        }
      };
      cleanup();
      // Retry briefly on Windows where Chrome can hold profile locks for a moment after kill.
      if (fs.existsSync(profileDir)) setTimeout(cleanup, 500).unref?.();
    }
  };
  return { session, target, proc, port, owned: true, profileDir, close };
}
