// GitHub Contents API client. `fetch` is injected so tests run without network.
// Only ever talks to api.github.com; the token stays in the caller's browser.

import { parseBuild } from './model.js';

const API = 'https://api.github.com';

const MESSAGES = {
  401: 'token 无效或已过期',
  403: 'token 权限不足（需要该仓库的 Contents 读写）',
  404: '仓库、分支或路径不存在',
  409: '远端文件已被改动',
  422: '请求被拒绝（检查分支与路径）',
};

export function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function fromBase64(b64) {
  const binary = atob(String(b64).replace(/\s+/g, ''));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** `builds` + "我的城堡" -> "builds/我的城堡.json" */
export function buildPath(dir, name) {
  const slug = String(name)
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'build';
  const clean = String(dir).replace(/^\/+|\/+$/g, '') || 'builds';
  return `${clean}/${slug}.json`;
}

export function createGitHubClient({ fetch, token, owner, repo, branch = 'main' }) {
  if (typeof fetch !== 'function') throw new Error('fetch is required');

  const headers = () => ({
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
  });

  const contentsPath = (path) => {
    const encoded = String(path).split('/').filter(Boolean).map(encodeURIComponent).join('/');
    return `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encoded}`;
  };

  async function call(method, path, body) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: body ? { ...headers(), 'Content-Type': 'application/json' } : headers(),
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      const error = new Error(MESSAGES[response.status] || `GitHub 返回 ${response.status}`);
      error.status = response.status;
      error.detail = data && data.message ? data.message : '';
      throw error;
    }
    return data;
  }

  return {
    async listBuilds(dir = 'builds') {
      const data = await call('GET', `${contentsPath(dir)}?ref=${encodeURIComponent(branch)}`);
      if (!Array.isArray(data)) throw new Error('该路径不是目录');
      return data
        .filter((entry) => entry.type === 'file' && entry.name.endsWith('.json'))
        .map((entry) => ({ name: entry.name, path: entry.path, sha: entry.sha, size: entry.size }));
    },

    async getFile(path) {
      const data = await call('GET', `${contentsPath(path)}?ref=${encodeURIComponent(branch)}`);
      return { name: data.name, sha: data.sha, text: fromBase64(data.content) };
    },

    async getFileSha(path) {
      try {
        return (await this.getFile(path)).sha;
      } catch (error) {
        if (error.status === 404) return null;
        throw error;
      }
    },

    async loadBuild(path) {
      const file = await this.getFile(path);
      const parsed = parseBuild(file.text);
      if (!parsed.ok) throw new Error(`作品文件不合法：${parsed.errors.join('；')}`);
      return { name: file.name, sha: file.sha, build: parsed.build };
    },

    /** `text` is the JSON string to commit; `sha` is required when updating. */
    async saveBuild(path, text, message, sha) {
      const body = { message, content: toBase64(text), branch };
      if (sha) body.sha = sha;
      try {
        return await call('PUT', contentsPath(path), body);
      } catch (error) {
        if (error.status !== 409) throw error;
        const fresh = await this.getFileSha(path); // remote moved: retry once with its sha
        if (!fresh) throw error;
        return call('PUT', contentsPath(path), { ...body, sha: fresh });
      }
    },
  };
}
