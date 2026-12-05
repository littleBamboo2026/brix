// Static-serving check (T33): spawn the preview server and request it the way a
// browser would — this is what Cloudflare Pages will serve from ./public.
//   node tests/check_serve.mjs

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = 8793;
const BASE = `http://127.0.0.1:${PORT}`;

const child = spawn(process.execPath, [resolve(ROOT, 'scripts/serve.mjs'), String(PORT)],
  { stdio: ['ignore', 'pipe', 'inherit'] });

const ready = new Promise((resolveReady, reject) => {
  child.stdout.on('data', (chunk) => {
    if (String(chunk).includes('brix preview')) resolveReady();
  });
  child.on('exit', (code) => reject(new Error(`preview server exited early (${code})`)));
});

/** Raw request so the path is sent verbatim (fetch would normalise ".."). */
function rawGet(path) {
  return new Promise((resolveResponse, reject) => {
    const req = request({ host: '127.0.0.1', port: PORT, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolveResponse({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

try {
  await ready;
  const results = {};

  const expectOk = async (path, pattern) => {
    const response = await fetch(BASE + path);
    results[path] = response.status;
    assert.equal(response.status, 200, `${path} status`);
    if (pattern) {
      assert.match(response.headers.get('content-type') || '', pattern, `${path} content-type`);
    }
    return response;
  };

  await expectOk('/', /text\/html/);
  await expectOk('/404.html', /text\/html/);
  await expectOk('/css/app.css', /text\/css/);
  for (const module of ['errors', 'app', 'view3d', 'scene', 'model', 'catalog', 'github', 'storage']) {
    await expectOk(`/js/${module}.js`, /javascript/);
  }
  const three = await expectOk('/vendor/three.module.min.js', /javascript/);
  assert.ok((await three.arrayBuffer()).byteLength > 100000, 'three.js is served whole');
  await expectOk('/_headers');

  const missing = await fetch(`${BASE}/nope.js`);
  results['/nope.js'] = missing.status;
  assert.equal(missing.status, 404, 'missing file is a 404');

  for (const path of ['/../wrangler.toml', '/..%2fwrangler.toml', '/vendor/../../wrangler.toml']) {
    const response = await rawGet(path);
    results[path] = response.status;
    assert.ok([403, 404].includes(response.status), `${path} must be blocked`);
    assert.ok(!response.body.includes('pages_build_output_dir'), `${path} leaked a file`);
  }

  console.log(JSON.stringify(results));
} finally {
  child.kill();
}
