// Page checks (T21-T28): jsdom drives the real page against the real files.
//   node tests/check_dom.mjs
//
// No GPU, so the 3D view fails on purpose and the data panels (export, import,
// GitHub, draft) must keep working. GitHub is a stubbed fetch, never the network.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import jsdom from 'jsdom';

const { JSDOM, VirtualConsole, requestInterceptor } = jsdom;

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = resolve(ROOT, 'public');
const ORIGIN = 'https://brix.example';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

/** Serves jsdom's own subresource requests (classic scripts, css) from ./public. */
const fileInterceptor = requestInterceptor((request) => {
  const url = new URL(request.url);
  if (url.origin !== ORIGIN) return undefined;
  const relative = url.pathname.replace(/^\/+/, '') || 'index.html';
  try {
    return new Response(readFileSync(join(PUBLIC, relative)), {
      status: 200,
      headers: { 'Content-Type': MIME[extname(relative).toLowerCase()] || 'application/octet-stream' },
    });
  } catch {
    return new Response('not found', { status: 404 });
  }
});

const html = await readFile(join(PUBLIC, 'index.html'), 'utf8');
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', () => {});
const dom = new JSDOM(html, {
  url: `${ORIGIN}/`,
  runScripts: 'dangerously',
  resources: { interceptors: [fileInterceptor] },
  pretendToBeVisual: true,
  virtualConsole,
});
const { window } = dom;

// A draft is already in storage, so boot must restore it (T22).
const draft = {
  format: 'brix-build',
  version: 1,
  name: '草稿作品',
  created: '2026-12-05T00:00:00.000Z',
  bricks: [{ id: 1, type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 0, color: '#d01012' }],
};
window.localStorage.setItem('brix.draft.v1', JSON.stringify(draft));

const errors = [];
process.on('unhandledRejection', (reason) => {
  errors.push(`unhandledRejection: ${reason}`);
  process.exitCode = 1;
});

globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;
globalThis.MouseEvent = window.MouseEvent;
globalThis.requestAnimationFrame = window.requestAnimationFrame
  ? window.requestAnimationFrame.bind(window)
  : (callback) => setTimeout(callback, 16);
globalThis.cancelAnimationFrame = window.cancelAnimationFrame
  ? window.cancelAnimationFrame.bind(window)
  : (id) => clearTimeout(id);

// --- GitHub stub: an in-memory repo, never the network ---
const ghCalls = [];
const stored = new Map(); // path -> { sha, content }
globalThis.fetch = async (input, options = {}) => {
  const url = typeof input === 'string' ? new URL(input, window.location.href) : new URL(input.url);
  const method = options.method || 'GET';
  const decoded = decodeURIComponent(url.pathname);
  const key = decoded.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, '');
  ghCalls.push({
    method,
    path: decoded,
    search: url.search,
    headers: options.headers || {},
    body: options.body ? JSON.parse(options.body) : null,
  });

  if (method === 'GET') {
    if (!key.endsWith('.json')) {
      const files = [...stored.keys()]
        .filter((path) => path.startsWith(`${key}/`))
        .map((path) => ({
          type: 'file', name: path.split('/').pop(), path, sha: stored.get(path).sha,
          size: stored.get(path).content.length,
        }));
      return new Response(JSON.stringify(files), { status: 200 });
    }
    const entry = stored.get(key);
    if (!entry) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
    return new Response(JSON.stringify({
      name: key.split('/').pop(), sha: entry.sha, content: entry.content,
    }), { status: 200 });
  }

  if (method === 'PUT') {
    const body = JSON.parse(options.body);
    const sha = `sha-${stored.size + 1}`;
    stored.set(key, { sha, content: body.content });
    return new Response(JSON.stringify({ content: { sha } }), { status: 200 });
  }

  return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
};

await import('../public/js/app.js');

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
for (let i = 0; i < 100 && !(window.__brix && window.__brix.ready); i += 1) {
  await sleep(100);
}

const app = window.__brix;
const doc = window.document;
const summary = {};

assert.ok(app && app.ready, 'app booted');
assert.equal(app.state.error, null, `boot error: ${app.state.error}`);

// --- T21: catalogue and palette render ---
assert.equal(doc.querySelectorAll('#type-list button').length, 18, '18 brick types');
assert.equal(doc.querySelectorAll('#color-list .swatch').length, 14, '14 colours');
assert.equal(doc.querySelectorAll('#tool-buttons button').length, 2, 'place and delete tools');
summary.t21 = { types: 18, colors: 14 };

// --- T22: the draft was restored, and changes are saved again ---
assert.equal(app.state.build.name, '草稿作品', 'draft restored on boot');
assert.equal(app.brickCount(), 1);
assert.equal(app.placeAt({ type: 'brick-2x2', x: 4, y: 0, z: 0, rot: 0 }), true);
assert.equal(app.brickCount(), 2);
const saved = app.storage.loadDraft();
assert.equal(saved.bricks.length, 2, 'draft updated after placing');
assert.equal(saved.name, '草稿作品');
summary.t22 = { restored: 1, afterPlace: saved.bricks.length };

// --- T28: undo and redo through the buttons ---
doc.getElementById('btn-undo').click();
assert.equal(app.brickCount(), 1, 'undo removes the last brick');
doc.getElementById('btn-redo').click();
assert.equal(app.brickCount(), 2, 'redo brings it back');
summary.t28 = { afterUndo: 1, afterRedo: 2 };

// --- T23: export produces a valid build file ---
const text = app.exportText();
const parsed = JSON.parse(text);
assert.equal(parsed.format, 'brix-build');
assert.equal(parsed.version, 1);
assert.equal(parsed.name, '草稿作品');
assert.equal(parsed.bricks.length, 2);
summary.t23 = { bytes: text.length, bricks: parsed.bricks.length };

// --- T24: a bad import is refused and changes nothing ---
assert.equal(app.importText('{"format":"other"}'), false);
assert.match(doc.getElementById('works-msg').textContent, /导入失败/);
assert.equal(app.brickCount(), 2, 'the current build is untouched');
assert.equal(app.importText(JSON.stringify({
  format: 'brix-build', version: 1, name: '导入的作品', created: '2026-12-05T00:00:00.000Z',
  bricks: [{ id: 1, type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 0, color: '#0055bf' }],
})), true);
assert.equal(app.state.build.name, '导入的作品');
summary.t24 = { rejected: true, imported: app.state.build.name };

// --- T25: GitHub save, list and load ---
doc.getElementById('gh-token').value = 'test-token';
doc.getElementById('gh-owner').value = 'me';
doc.getElementById('gh-repo').value = 'builds-repo';
doc.getElementById('gh-branch').value = 'main';
doc.getElementById('gh-dir').value = 'builds';

assert.equal(await app.saveToGitHub(), true, 'save succeeded');
const put = ghCalls.find((call) => call.method === 'PUT');
assert.ok(put, 'a PUT was issued');
assert.match(put.path, /\/contents\/builds\/导入的作品\.json$/);
assert.equal(put.body.branch, 'main');
assert.ok(put.body.message.includes('导入的作品'));
assert.equal(put.headers.Authorization, 'Bearer test-token');

const files = await app.listFromGitHub();
assert.equal(files.length, 1, 'the saved build is listed');
assert.equal(doc.querySelectorAll('#gh-list button').length, 1);
assert.equal(await app.loadFromGitHub(files[0].path), true);
assert.equal(app.state.build.name, '导入的作品');
summary.t25 = { saved: put.path, listed: files.length, loaded: app.state.build.name };

// --- T26: the token never leaves through the export or the commit body ---
assert.ok(!app.exportText().includes('test-token'), 'export must not contain the token');
assert.ok(!JSON.stringify(put.body).includes('test-token'), 'commit body must not contain the token');
summary.t26 = 'token absent from export and commit body';

// --- T27: WebGL unavailable, data panels still work ---
const banner = doc.getElementById('banner');
assert.equal(banner.hidden, false, 'fallback banner is visible');
assert.match(banner.textContent, /3D 视图不可用/);
assert.ok(app.state.webglError, 'the WebGL error is recorded');
assert.equal(app.placeAt({ type: 'brick-2x2', x: 6, y: 0, z: 0, rot: 0 }), true,
  'placing still works through the data layer');
summary.t27 = { banner: banner.textContent, webglError: app.state.webglError };

// --- no uncaught errors anywhere ---
assert.equal(window.__errors.length, 0, 'errors.js collected nothing');
assert.deepEqual(errors, [], 'no unhandled rejections');

console.log(JSON.stringify(summary));
dom.window.close();
