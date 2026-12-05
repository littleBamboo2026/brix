// GitHub client checks (T10-T16) against an injected mock fetch — no network.
//   node tests/check_github.mjs

import assert from 'node:assert/strict';
import { addBrick, createBuild, toJSON } from '../public/js/model.js';
import { buildPath, createGitHubClient, fromBase64, toBase64 } from '../public/js/github.js';

const summary = {};

/** Routes are keyed by "METHOD /decoded/path"; a handler may be a value or a function. */
function mockFetch(routes) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    const parsed = new URL(url);
    const key = `${method} ${decodeURIComponent(parsed.pathname)}`;
    calls.push({
      url,
      method,
      path: decodeURIComponent(parsed.pathname),
      search: parsed.search,
      headers: options.headers || {},
      body: options.body ? JSON.parse(options.body) : null,
    });
    const handler = routes[key];
    if (!handler) {
      return new Response(JSON.stringify({ message: 'Not Found' }), {
        status: 404, headers: { 'Content-Type': 'application/json' },
      });
    }
    const result = typeof handler === 'function' ? handler(calls[calls.length - 1], calls) : handler;
    const status = result.status || 200;
    const body = result.body !== undefined ? result.body : result;
    return new Response(JSON.stringify(body), {
      status, headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fetch, calls };
}

const build = createBuild('我的城堡');
addBrick(build, { type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 0, color: '#d01012' });
const text = toJSON(build);
const client = (routes, extra = {}) => {
  const mock = mockFetch(routes);
  return { ...mock, api: createGitHubClient({ fetch: mock.fetch, token: 't', owner: 'me', repo: 'repo', ...extra }) };
};

// --- helpers ---
assert.equal(fromBase64(toBase64('我的城堡 🎉 brix')), '我的城堡 🎉 brix');
assert.equal(buildPath('builds', '我的城堡'), 'builds/我的城堡.json');
assert.equal(buildPath('/builds/', 'a b/c'), 'builds/a-b-c.json');
assert.equal(buildPath('', '   '), 'builds/build.json');

// --- T10: list only .json files, on the configured branch ---
{
  const { api, calls } = client({
    'GET /repos/me/repo/contents/builds': [
      { type: 'file', name: 'a.json', path: 'builds/a.json', sha: 'sha-a', size: 10 },
      { type: 'file', name: 'notes.txt', path: 'builds/notes.txt', sha: 'sha-n', size: 5 },
      { type: 'dir', name: 'sub', path: 'builds/sub' },
    ],
  });
  const files = await api.listBuilds('builds');
  assert.equal(files.length, 1);
  assert.equal(files[0].path, 'builds/a.json');
  assert.equal(files[0].sha, 'sha-a');
  assert.equal(calls[0].search, '?ref=main');
  summary.t10 = files;
}

// --- T11: load decodes base64 and validates ---
{
  const { api } = client({
    'GET /repos/me/repo/contents/builds/我的城堡.json': {
      name: '我的城堡.json', sha: 'sha-1', content: toBase64(text),
    },
  });
  const loaded = await api.loadBuild('builds/我的城堡.json');
  assert.equal(loaded.build.name, '我的城堡');
  assert.equal(loaded.build.bricks.length, 1);
  assert.equal(loaded.sha, 'sha-1');
  summary.t11 = { name: loaded.name, bricks: loaded.build.bricks.length };
}

// --- T11b: a malformed remote file is refused ---
{
  const { api } = client({
    'GET /repos/me/repo/contents/builds/bad.json': {
      name: 'bad.json', sha: 'sha-bad', content: toBase64('{"format":"other"}'),
    },
  });
  await assert.rejects(() => api.loadBuild('builds/bad.json'), /作品文件不合法/);
}

// --- T12: create (no sha) ---
{
  const { api, calls } = client({ 'PUT /repos/me/repo/contents/builds/a.json': { content: { sha: 'new' } } });
  await api.saveBuild('builds/a.json', text, 'add a');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].body.message, 'add a');
  assert.equal(calls[0].body.branch, 'main');
  assert.equal(calls[0].body.sha, undefined, 'a new file must not carry a sha');
  assert.equal(fromBase64(calls[0].body.content), text, 'content round-trips');
  summary.t12 = { method: calls[0].method, hasSha: 'sha' in calls[0].body };
}

// --- T13: update (with sha) ---
{
  const { api, calls } = client({ 'PUT /repos/me/repo/contents/builds/a.json': { content: { sha: 'next' } } });
  await api.saveBuild('builds/a.json', text, 'update a', 'old-sha');
  assert.equal(calls[0].body.sha, 'old-sha');
  summary.t13 = { sha: calls[0].body.sha };
}

// --- T14: 409 refetches the sha and retries once ---
{
  let puts = 0;
  const { api, calls } = client({
    'PUT /repos/me/repo/contents/builds/a.json': () => {
      puts += 1;
      return puts === 1
        ? { status: 409, body: { message: 'sha was not supplied' } }
        : { body: { content: { sha: 'ok' } } };
    },
    'GET /repos/me/repo/contents/builds/a.json': {
      name: 'a.json', sha: 'fresh-sha', content: toBase64(text),
    },
  });
  await api.saveBuild('builds/a.json', text, 'update', 'stale-sha');
  const putCalls = calls.filter((call) => call.method === 'PUT');
  assert.equal(putCalls.length, 2);
  assert.equal(putCalls[1].body.sha, 'fresh-sha');
  summary.t14 = { attempts: putCalls.length, retriedSha: putCalls[1].body.sha };
}

// --- T15: friendly errors ---
for (const [status, needle] of [[401, 'token 无效'], [403, '权限不足'], [404, '不存在'], [422, '请求被拒绝']]) {
  const { api } = client({ 'GET /repos/me/repo/contents/builds': { status, body: { message: 'x' } } });
  await assert.rejects(
    () => api.listBuilds('builds'),
    (error) => error.status === status && error.message.includes(needle),
  );
}
summary.t15 = [401, 403, 404, 422];

// --- T16: auth header, host and branch ---
{
  const { api, calls } = client({ 'GET /repos/me/repo/contents/builds': [] }, { token: 'secret-token', branch: 'dev' });
  await api.listBuilds('builds');
  assert.equal(calls[0].headers.Authorization, 'Bearer secret-token');
  assert.ok(calls[0].url.startsWith('https://api.github.com/'), 'only api.github.com is contacted');
  assert.equal(calls[0].search, '?ref=dev');
  summary.t16 = { host: new URL(calls[0].url).host, branch: 'dev' };
}

// --- sha lookup returns null when the file is absent ---
{
  const { api } = client({});
  assert.equal(await api.getFileSha('builds/missing.json'), null);
}

console.log(JSON.stringify(summary));
