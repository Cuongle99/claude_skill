import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  adminUrlFromStoreDomain,
  buildConfigTemplate,
  loadConfig,
  normalizeShopifyStoreDomain,
} from '../scripts/lib/config.mjs';
import {
  cacheFilePath,
  createAdminApiTransport,
  createShopifyCliTransport,
  extractPublicUrlFromFileNode,
  planManifestPublish,
  publishManifestViaShopifyApi,
  resolveUploadMode,
  uploadToStagedTarget,
} from '../scripts/lib/shopify-files.mjs';
import { matchNewCdnUrlForFile, saveMediaManifest } from '../scripts/lib/media.mjs';

function makeProject(mediaOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-shopify-'));
  const raw = {
    schemaVersion: 1,
    theme: 'demo_theme',
    baseUrl: 'https://shop.example.test/',
    workspaceDir: 'tmp/leo-ui-kit',
    media: {
      provider: 'shopify-files',
      storeDomain: 'my-test-store.myshopify.com',
      uploadMode: 'shopify-cli',
      duplicateResolutionMode: 'APPEND_UUID',
      stagingDir: 'tmp/homepage-images',
      ...mediaOverrides,
    },
  };
  const configPath = path.join(dir, '.leo-ui-kit.json');
  fs.writeFileSync(configPath, JSON.stringify(raw, null, 2));
  const stageDir = path.join(dir, 'tmp', 'homepage-images');
  fs.mkdirSync(stageDir, { recursive: true });
  const manifestPath = path.join(dir, 'tmp', 'leo-ui-kit', 'runs', 'run-1', 'media.json');
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const config = loadConfig({ configPath, start: dir });
  return {
    dir,
    config,
    stageDir,
    manifestPath,
    writeFile(name, data) {
      const full = path.join(stageDir, name);
      fs.writeFileSync(full, data);
      return full;
    },
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('normalizeShopifyStoreDomain and buildConfigTemplate remove hardcoded store defaults', () => {
  assert.equal(normalizeShopifyStoreDomain('my-shop'), 'my-shop.myshopify.com');
  assert.equal(normalizeShopifyStoreDomain('My-Shop.myshopify.com'), 'my-shop.myshopify.com');
  assert.equal(normalizeShopifyStoreDomain('https://admin.shopify.com/store/custom-store/content/files'), 'custom-store.myshopify.com');
  assert.throws(() => normalizeShopifyStoreDomain('evil.example.com'), /Invalid Shopify store domain/i);
  assert.equal(adminUrlFromStoreDomain('custom-store'), 'https://admin.shopify.com/store/custom-store/content/files');

  const prevStore = process.env.LEO_SHOPIFY_STORE;
  const prevAdmin = process.env.LEO_MEDIA_ADMIN_URL;
  delete process.env.LEO_SHOPIFY_STORE;
  delete process.env.LEO_MEDIA_ADMIN_URL;
  try {
    const emptyCfg = buildConfigTemplate({ shopRoot: '.', theme: 't', baseUrl: 'http://localhost/', docsDir: null, tools: {}, assets: {} });
    assert.equal(emptyCfg.media.storeDomain, null);
    assert.equal(emptyCfg.media.adminUrl, null);
    assert.equal(emptyCfg.media.uploadMode, 'auto');
    assert.equal(emptyCfg.media.duplicateResolutionMode, 'APPEND_UUID');

    const customCfg = buildConfigTemplate({
      shopRoot: '.',
      theme: 't',
      baseUrl: 'http://localhost/',
      docsDir: null,
      tools: {},
      assets: {},
      media: { storeDomain: 'client-shop', uploadMode: 'shopify-cli' },
    });
    assert.equal(customCfg.media.storeDomain, 'client-shop.myshopify.com');
    assert.equal(customCfg.media.adminUrl, 'https://admin.shopify.com/store/client-shop/content/files');
    assert.equal(customCfg.media.uploadMode, 'shopify-cli');
  } finally {
    if (prevStore !== undefined) process.env.LEO_SHOPIFY_STORE = prevStore;
    if (prevAdmin !== undefined) process.env.LEO_MEDIA_ADMIN_URL = prevAdmin;
  }
});

test('batch upload handles IMAGE/VIDEO/FILE, polling PROCESSING -> READY, FormData order, and sha256 dedupe cache', async () => {
  const project = makeProject();
  try {
    const imgPath = project.writeFile('hero.png', Buffer.from('fake-png-bytes'));
    const vidPath = project.writeFile('clip.mp4', Buffer.from('fake-mp4-bytes'));
    const docPath = project.writeFile('guide.pdf', Buffer.from('fake-pdf-bytes'));
    const manifest = {
      schemaVersion: 1,
      entries: [
        { id: 'media-001', filename: 'hero.png', localPath: imgPath, contentType: 'image/png', alt: 'Hero', status: 'staged' },
        { id: 'media-002', filename: 'clip.mp4', localPath: vidPath, contentType: 'video/mp4', alt: 'Clip', status: 'staged' },
        { id: 'media-003', filename: 'guide.pdf', localPath: docPath, contentType: 'application/pdf', alt: 'Guide', status: 'staged' },
      ],
    };

    const formOrders = [];
    const mockFetch = async (url, init) => {
      const keys = [...init.body.keys()];
      formOrders.push({ url, keys });
      return { ok: true, status: 204 };
    };

    let pollCount = 0;
    const calls = [];
    const transport = {
      mode: 'shopify-cli',
      async executeGraphql(query, vars) {
        calls.push({ op: query.slice(0, 30), vars });
        if (query.includes('stagedUploadsCreate')) {
          return {
            stagedUploadsCreate: {
              stagedTargets: vars.input.map((inp, idx) => ({
                url: `https://staged.example/${idx}`,
                resourceUrl: `https://res.example/${inp.filename}`,
                parameters: [{ name: 'key', value: `tmp/${inp.filename}` }, { name: 'policy', value: 'sig' }],
              })),
              userErrors: [],
            },
          };
        }
        if (query.includes('fileCreate')) {
          assert.equal(vars.files[0].duplicateResolutionMode, 'APPEND_UUID');
          assert.equal(vars.files[0].contentType, 'IMAGE');
          assert.equal(vars.files[1].contentType, 'VIDEO');
          assert.equal(vars.files[2].contentType, 'FILE');
          return {
            fileCreate: {
              files: [
                { id: 'gid://shopify/MediaImage/1', fileStatus: 'PROCESSING', fileErrors: [] },
                { id: 'gid://shopify/Video/2', fileStatus: 'READY', fileErrors: [], sources: [{ url: 'https://cdn.shopify.com/clip-low.mp4', width: 640, height: 360 }, { url: 'https://cdn.shopify.com/clip-hd.mp4', width: 1920, height: 1080 }] },
                { id: 'gid://shopify/GenericFile/3', fileStatus: 'READY', fileErrors: [], url: 'https://cdn.shopify.com/guide.pdf' },
              ],
              userErrors: [],
            },
          };
        }
        if (query.includes('PollFiles')) {
          pollCount += 1;
          return {
            nodes: [
              pollCount === 1
                ? { id: 'gid://shopify/MediaImage/1', fileStatus: 'PROCESSING', fileErrors: [] }
                : { id: 'gid://shopify/MediaImage/1', fileStatus: 'READY', fileErrors: [], image: { url: 'https://cdn.shopify.com/hero.png', width: 100, height: 50 } },
            ],
          };
        }
        throw new Error(`Unexpected query: ${query}`);
      },
    };

    const verifyUrl = async (url) => ({ ok: true, status: 200, contentType: url.endsWith('.mp4') ? 'video/mp4' : 'image/png', bytes: 100, width: 100, height: 50 });
    const res1 = await publishManifestViaShopifyApi(project.config, manifest, project.manifestPath, {
      transport,
      fetchImpl: mockFetch,
      verifyUrl,
      saveManifest: saveMediaManifest,
      sleepImpl: async () => {},
      pollInitialDelayMs: 1,
    });
    assert.equal(res1.uploaded.length, 3);
    assert.equal(res1.reused.length, 0);
    assert.equal(res1.failed.length, 0);
    assert.equal(pollCount, 2);
    assert.deepEqual(formOrders[0].keys, ['key', 'policy', 'file']);
    assert.equal(manifest.entries[0].publicUrl, 'https://cdn.shopify.com/hero.png');
    assert.equal(manifest.entries[1].publicUrl, 'https://cdn.shopify.com/clip-hd.mp4');
    assert.equal(manifest.entries[2].publicUrl, 'https://cdn.shopify.com/guide.pdf');
    assert.equal(fs.existsSync(cacheFilePath(project.config)), true);

    // Second run with a fresh manifest pointing to identical bytes reuses cache (0 GraphQL calls).
    const manifest2 = {
      schemaVersion: 1,
      entries: [{ id: 'media-001', filename: 'hero-copy.png', localPath: imgPath, contentType: 'image/png', status: 'staged' }],
    };
    let graphCalls = 0;
    const res2 = await publishManifestViaShopifyApi(project.config, manifest2, project.manifestPath, {
      transport: { mode: 'shopify-cli', async executeGraphql() { graphCalls += 1; throw new Error('Should not upload'); } },
      verifyUrl,
      saveManifest: saveMediaManifest,
    });
    assert.equal(graphCalls, 0);
    assert.equal(res2.reused.length, 1);
    assert.equal(manifest2.entries[0].publicUrl, 'https://cdn.shopify.com/hero.png');

    // Dry-run reports cache hit + large image warning (> 1 MB).
    const bigPath = project.writeFile('big-banner.png', Buffer.alloc(1024 * 1024 + 10, 1));
    const plan = planManifestPublish(project.config, {
      entries: [
        { id: 'm1', filename: 'hero.png', localPath: imgPath, contentType: 'image/png', status: 'staged' },
        { id: 'm2', filename: 'big-banner.png', localPath: bigPath, contentType: 'image/png', status: 'staged' },
      ],
    });
    assert.equal(plan.planned[0].cacheHit, true);
    assert.equal(plan.planned[1].cacheHit, false);
    assert.match(plan.planned[1].warnings[0], /large_image/i);

    // --force bypasses cache.
    let forcedCalls = 0;
    await publishManifestViaShopifyApi(project.config, {
      entries: [{ id: 'm1', filename: 'hero.png', localPath: imgPath, contentType: 'image/png', status: 'staged' }],
    }, project.manifestPath, {
      force: true,
      transport: {
        mode: 'shopify-cli',
        async executeGraphql(query, vars) {
          forcedCalls += 1;
          if (query.includes('stagedUploadsCreate')) return { stagedUploadsCreate: { stagedTargets: [{ url: 'https://s/0', resourceUrl: 'https://r/0', parameters: [] }], userErrors: [] } };
          return { fileCreate: { files: [{ id: 'gid://shopify/MediaImage/9', fileStatus: 'READY', image: { url: 'https://cdn.shopify.com/hero-new.png' } }], userErrors: [] } };
        },
      },
      fetchImpl: mockFetch,
      verifyUrl,
      saveManifest: saveMediaManifest,
    });
    assert.equal(forcedCalls, 2);
  } finally {
    project.cleanup();
  }
});

test('uploadToStagedTarget retries HTTP 5xx and fileErrors FAILED entries remain staged', async () => {
  let attempts = 0;
  const ok = await uploadToStagedTarget(
    { url: 'https://staged.example/1', parameters: [] },
    { buffer: Buffer.from('abc'), filename: 'a.png', mimeType: 'image/png' },
    {
      fetchImpl: async () => {
        attempts += 1;
        return attempts < 3 ? { ok: false, status: 503 } : { ok: true, status: 204 };
      },
      sleepImpl: async () => {},
      retryDelayMs: 1,
    },
  );
  assert.equal(ok.ok, true);
  assert.equal(attempts, 3);

  const project = makeProject();
  try {
    const imgPath = project.writeFile('bad.png', Buffer.from('bad-bytes'));
    const manifest = {
      schemaVersion: 1,
      entries: [{ id: 'media-001', filename: 'bad.png', localPath: imgPath, contentType: 'image/png', status: 'staged' }],
    };
    const res = await publishManifestViaShopifyApi(project.config, manifest, project.manifestPath, {
      transport: {
        mode: 'shopify-cli',
        async executeGraphql(query) {
          if (query.includes('stagedUploadsCreate')) {
            return { stagedUploadsCreate: { stagedTargets: [{ url: 'https://s/0', resourceUrl: 'https://r/0', parameters: [] }], userErrors: [] } };
          }
          return {
            fileCreate: {
              files: [{ id: 'gid://shopify/MediaImage/404', fileStatus: 'FAILED', fileErrors: [{ code: 'INVALID_IMAGE_SOURCE_URL', message: 'Corrupt image' }] }],
              userErrors: [],
            },
          };
        },
      },
      fetchImpl: async () => ({ ok: true, status: 204 }),
      verifyUrl: async () => ({ ok: true }),
      saveManifest: saveMediaManifest,
    });
    assert.equal(res.uploaded.length, 0);
    assert.equal(res.failed.length, 1);
    assert.equal(res.failed[0].stage, 'processing_failed');
    assert.equal(manifest.entries[0].status, 'staged');
    assert.match(manifest.entries[0].lastError, /Corrupt image/);
  } finally {
    project.cleanup();
  }
});

test('auth errors guide user to shopify store auth and admin transport redacts secret token', async () => {
  const cliTransport = createShopifyCliTransport({
    storeDomain: 'demo.myshopify.com',
    exec: () => ({ status: 1, stdout: '', stderr: 'Not authenticated for demo.myshopify.com' }),
  });
  await assert.rejects(
    () => cliTransport.executeGraphql('query { shop { name } }'),
    (err) => err.code === 'shopify_auth_required' && /shopify store auth --store demo\.myshopify\.com --scopes read_files,write_files/.test(err.message),
  );

  const secret = 'shpat_super_secret_value_12345';
  const adminTransport = createAdminApiTransport({
    storeDomain: 'demo.myshopify.com',
    token: secret,
    fetchImpl: async () => { throw new Error(`Connection failed with ${secret}`); },
  });
  await assert.rejects(
    () => adminTransport.executeGraphql('query { shop { name } }'),
    (err) => !err.message.includes(secret) && err.message.includes('[REDACTED]'),
  );

  assert.equal(resolveUploadMode({ media: { uploadMode: 'auto' } }, null, { env: { SHOPIFY_ADMIN_TOKEN: 'tok' }, shopifyCli: null }), 'shopify-admin-api');
  assert.equal(resolveUploadMode({ media: { uploadMode: 'auto' } }, null, { env: {}, shopifyCli: '/usr/bin/shopify' }), 'shopify-cli');
  assert.equal(resolveUploadMode({ media: { uploadMode: 'auto' } }, null, { env: {}, shopifyCli: null }), 'browser');
  assert.equal(extractPublicUrlFromFileNode({ image: { url: 'https://cdn.shopify.com/x.png' } }), 'https://cdn.shopify.com/x.png');
});

test('matchNewCdnUrlForFile diffs before/after URLs and avoids shared-prefix collisions', () => {
  const before = ['https://cdn.shopify.com/s/files/1/123/files/aceno-home2-promo-menswear.jpg?v=1'];
  const after = [
    ...before,
    'https://cdn.shopify.com/s/files/1/123/files/aceno-home2-promo-womenswear.jpg?v=2',
    'https://cdn.shopify.com/s/files/1/123/files/aceno-home2-promo-menswear_a1b2c3d4-e5f6.jpg?v=3',
  ];
  assert.equal(
    matchNewCdnUrlForFile(before, after, 'aceno-home2-promo-womenswear.jpg'),
    'https://cdn.shopify.com/s/files/1/123/files/aceno-home2-promo-womenswear.jpg?v=2',
  );
  assert.equal(
    matchNewCdnUrlForFile(before, after, 'aceno-home2-promo-menswear.jpg'),
    'https://cdn.shopify.com/s/files/1/123/files/aceno-home2-promo-menswear_a1b2c3d4-e5f6.jpg?v=3',
  );
  assert.equal(matchNewCdnUrlForFile(after, after, 'aceno-home2-promo-womenswear.jpg'), null);
});
