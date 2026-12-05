// Application wiring: state, toolbar, works panel, GitHub panel and the 3D view.

import { BRICK_TYPES, COLORS, getType } from './catalog.js';
import { buildPath, createGitHubClient } from './github.js';
import {
  REASONS, addBrick, canPlace, clearBuild, createBuild, createHistory, parseBuild,
  removeBrick, targetFromHit, toJSON,
} from './model.js';
import { createStorage } from './storage.js';

const $ = (id) => document.getElementById(id);
const storage = createStorage(window.localStorage);
const history = createHistory();

const state = {
  build: createBuild('未命名作品'),
  tool: 'place',
  typeId: 'brick-2x4',
  color: COLORS[0].hex,
  rot: 0,
  hoverId: null,
  settings: { token: '', owner: '', repo: '', branch: 'main', dir: 'builds' },
  webglError: null,
  threeError: null,
  error: null,
  ready: false,
};

let THREE = null;
let view = null;
let toastTimer = null;

// --- small UI helpers -----------------------------------------------------

function toast(message) {
  const node = $('toast');
  node.hidden = false;
  node.textContent = message;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 2600);
}

function banner(message) {
  const node = $('banner');
  if (!message) {
    node.hidden = true;
    node.textContent = '';
    return;
  }
  node.hidden = false;
  node.textContent = message;
}

function renderHud() {
  $('hud-count').textContent = `${state.build.bricks.length} 块`;
  $('hud-tool').textContent = state.tool === 'delete' ? '删除' : '放置';
  const type = getType(state.typeId);
  $('hud-type').textContent = type
    ? `${type.name} · ${state.rot === 90 ? '横放' : '竖放'}`
    : '';
}

function syncControls() {
  document.querySelectorAll('#tool-buttons button').forEach((button) => {
    button.classList.toggle('active', button.dataset.tool === state.tool);
  });
  document.querySelectorAll('#type-list button').forEach((button) => {
    button.classList.toggle('active', button.dataset.type === state.typeId);
  });
  document.querySelectorAll('#color-list button').forEach((button) => {
    button.classList.toggle('active', button.dataset.color === state.color);
  });
  $('build-name').value = state.build.name;
  $('btn-undo').disabled = !history.canUndo();
  $('btn-redo').disabled = !history.canRedo();
  renderHud();
}

function refresh() {
  storage.saveDraft(state.build);
  if (view) view.setBuild(state.build, state.hoverId);
  syncControls();
}

// --- build operations -----------------------------------------------------

function commit(mutate) {
  history.push(state.build);
  mutate();
  state.hoverId = null;
  refresh();
}

function placeAt(target) {
  const brick = { ...target, color: state.color };
  const check = canPlace(state.build, brick);
  if (!check.ok) {
    toast(`不能放置：${REASONS[check.reason] || check.reason}`);
    return false;
  }
  commit(() => { addBrick(state.build, brick); });
  return true;
}

function deleteAt(brickId) {
  if (!state.build.bricks.some((brick) => brick.id === brickId)) return false;
  commit(() => { removeBrick(state.build, brickId); });
  return true;
}

function undo() {
  if (!history.undo(state.build)) return false;
  state.hoverId = null;
  refresh();
  toast('已撤销');
  return true;
}

function redo() {
  if (!history.redo(state.build)) return false;
  state.hoverId = null;
  refresh();
  toast('已重做');
  return true;
}

function clearAll() {
  if (state.build.bricks.length === 0) {
    toast('已经是空的');
    return false;
  }
  commit(() => { clearBuild(state.build); });
  toast('已清空');
  return true;
}

// --- export / import ------------------------------------------------------

function exportText() {
  return toJSON(state.build);
}

function download(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function exportBuild() {
  const text = exportText();
  const filename = buildPath('', state.build.name).split('/').pop();
  try {
    download(filename, text);
    $('works-msg').textContent = `已导出 ${filename}`;
  } catch {
    $('works-msg').textContent = '当前环境不支持直接下载，请使用 window.__brix.exportText()';
  }
  return text;
}

function importText(text) {
  const parsed = parseBuild(text);
  if (!parsed.ok) {
    $('works-msg').textContent = `导入失败：${parsed.errors.join('；')}`;
    return false;
  }
  history.push(state.build);
  state.build = parsed.build;
  state.hoverId = null;
  refresh();
  $('works-msg').textContent = `已导入「${state.build.name}」（${state.build.bricks.length} 块）`;
  return true;
}

// --- GitHub ---------------------------------------------------------------

function readSettings() {
  return {
    token: $('gh-token').value.trim(),
    owner: $('gh-owner').value.trim(),
    repo: $('gh-repo').value.trim(),
    branch: $('gh-branch').value.trim() || 'main',
    dir: $('gh-dir').value.trim() || 'builds',
  };
}

function writeSettings(settings) {
  state.settings = settings;
  storage.saveSettings(settings);
}

function client() {
  const settings = readSettings();
  if (!settings.token || !settings.owner || !settings.repo) {
    throw new Error('请先填写 token、owner 和 repo');
  }
  return createGitHubClient({
    fetch: (input, init) => fetch(input, init),
    token: settings.token,
    owner: settings.owner,
    repo: settings.repo,
    branch: settings.branch,
  });
}

async function saveToGitHub() {
  const settings = readSettings();
  writeSettings(settings);
  try {
    const api = client();
    const path = buildPath(settings.dir, state.build.name);
    const sha = await api.getFileSha(path);
    const message = `${sha ? '更新' : '新增'}作品：${state.build.name}`;
    await api.saveBuild(path, exportText(), message, sha);
    $('gh-msg').textContent = `已保存到 ${settings.owner}/${settings.repo} 的 ${path}`;
    await listFromGitHub();
    return true;
  } catch (error) {
    $('gh-msg').textContent = `保存失败：${error.message}`;
    return false;
  }
}

async function listFromGitHub() {
  const settings = readSettings();
  const list = $('gh-list');
  list.innerHTML = '';
  try {
    const files = await client().listBuilds(settings.dir);
    if (files.length === 0) {
      $('gh-msg').textContent = '该目录下还没有作品';
      return [];
    }
    $('gh-msg').textContent = `找到 ${files.length} 个作品`;
    files.forEach((file) => {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = file.name;
      button.dataset.path = file.path;
      button.addEventListener('click', () => { loadFromGitHub(file.path); });
      item.appendChild(button);
      list.appendChild(item);
    });
    return files;
  } catch (error) {
    $('gh-msg').textContent = `读取列表失败：${error.message}`;
    return [];
  }
}

async function loadFromGitHub(path) {
  try {
    const loaded = await client().loadBuild(path);
    history.push(state.build);
    state.build = loaded.build;
    state.hoverId = null;
    refresh();
    $('gh-msg').textContent = `已载入 ${loaded.name}（${state.build.bricks.length} 块）`;
    return true;
  } catch (error) {
    $('gh-msg').textContent = `载入失败：${error.message}`;
    return false;
  }
}

function clearToken() {
  storage.clearToken();
  $('gh-token').value = '';
  $('gh-msg').textContent = '已清除本机保存的 token';
}

// --- 3D view --------------------------------------------------------------

function handleHover(hit) {
  state.hoverId = hit && hit.kind === 'brick' ? hit.brickId : null;
  if (view) view.setSelected(state.hoverId);
  if (!view) return;
  if (state.tool === 'place' && hit) {
    const target = targetFromHit(state.build, hit, state.typeId, state.rot);
    if (target) {
      const check = canPlace(state.build, { ...target, color: state.color });
      view.setGhost({ typeId: state.typeId, target, ok: check.ok, color: state.color });
      return;
    }
  }
  view.setGhost(null);
}

function handleClick(hit) {
  if (!hit) return;
  if (state.tool === 'delete') {
    if (hit.kind === 'brick') deleteAt(hit.brickId);
    return;
  }
  const target = targetFromHit(state.build, hit, state.typeId, state.rot);
  if (target) placeAt(target);
}

async function initView() {
  const root = $('view-root');
  root.innerHTML = '';
  if (!THREE) {
    state.webglError = state.threeError || 'three.js 不可用';
    banner(`3D 视图不可用（${state.webglError}）。导出、导入与 GitHub 面板仍可使用。`);
    return;
  }
  try {
    const { createView3D } = await import('./view3d.js');
    view = await createView3D({
      THREE, container: root, onHover: handleHover, onClick: handleClick,
    });
    banner('');
  } catch (error) {
    state.webglError = error.message || String(error);
    view = null;
    banner(`3D 视图不可用（${state.webglError}）。导出、导入与 GitHub 面板仍可使用。`);
  }
}

// --- sidebar rendering ----------------------------------------------------

function renderTypeList() {
  const host = $('type-list');
  host.innerHTML = '';
  $('type-count').textContent = `${BRICK_TYPES.length} 种`;
  BRICK_TYPES.forEach((type) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.type = type.id;
    button.textContent = type.name;
    button.addEventListener('click', () => {
      state.typeId = type.id;
      syncControls();
    });
    host.appendChild(button);
  });
}

function renderColorList() {
  const host = $('color-list');
  host.innerHTML = '';
  $('color-count').textContent = `${COLORS.length} 色`;
  COLORS.forEach((color) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'swatch';
    button.dataset.color = color.hex;
    button.title = color.name;
    button.setAttribute('aria-label', color.name);
    button.addEventListener('click', () => {
      state.color = color.hex;
      syncControls();
    });
    host.appendChild(button);
  });
}

function fillSettings() {
  $('gh-token').value = state.settings.token || '';
  $('gh-owner').value = state.settings.owner || '';
  $('gh-repo').value = state.settings.repo || '';
  $('gh-branch').value = state.settings.branch || 'main';
  $('gh-dir').value = state.settings.dir || 'builds';
}

function bindControls() {
  document.querySelectorAll('#tool-buttons button').forEach((button) => {
    button.addEventListener('click', () => {
      state.tool = button.dataset.tool;
      if (view) view.setGhost(null);
      syncControls();
    });
  });
  $('btn-rotate').addEventListener('click', () => {
    state.rot = state.rot === 0 ? 90 : 0;
    syncControls();
  });
  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);
  $('btn-clear').addEventListener('click', clearAll);
  $('btn-view').addEventListener('click', () => { if (view) view.resetView(); });

  $('build-name').addEventListener('change', (event) => {
    const name = event.target.value.trim();
    if (name) {
      state.build.name = name;
      storage.saveDraft(state.build);
    }
    syncControls();
  });
  $('btn-export').addEventListener('click', exportBuild);
  $('btn-import').addEventListener('click', () => $('file-input').click());
  $('file-input').addEventListener('change', (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => importText(String(reader.result || ''));
    reader.readAsText(file);
    event.target.value = '';
  });

  $('btn-gh-save').addEventListener('click', saveToGitHub);
  $('btn-gh-list').addEventListener('click', listFromGitHub);
  $('btn-gh-clear').addEventListener('click', clearToken);

  window.addEventListener('keydown', (event) => {
    const tag = event.target && event.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (event.key === 'r' || event.key === 'R') {
      state.rot = state.rot === 0 ? 90 : 0;
      syncControls();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
    }
  });
}

// --- boot -----------------------------------------------------------------

window.__brix = {
  state,
  storage,
  history,
  setTool: (tool) => { state.tool = tool; syncControls(); },
  setType: (typeId) => { state.typeId = typeId; syncControls(); },
  setColor: (hex) => { state.color = hex; syncControls(); },
  placeAt,
  deleteAt,
  undo,
  redo,
  clearAll,
  exportText,
  importText,
  saveToGitHub,
  listFromGitHub,
  loadFromGitHub,
  clearToken,
  brickCount: () => state.build.bricks.length,
  viewBrickCount: () => (view ? view.brickCount() : 0),
  viewStudCount: () => (view ? view.studCount() : 0),
  ready: false,
};

async function boot() {
  try {
    state.settings = { ...state.settings, ...storage.loadSettings() };
    const draft = storage.loadDraft();
    if (draft) {
      const parsed = parseBuild(draft);
      if (parsed.ok) state.build = parsed.build;
    }
    renderTypeList();
    renderColorList();
    fillSettings();
    bindControls();
    try {
      THREE = await import('../vendor/three.module.min.js');
    } catch (error) {
      state.threeError = error.message || String(error);
    }
    await initView();
    refresh();
    state.ready = true;
  } catch (error) {
    state.error = error.message || String(error);
    banner(`加载失败：${state.error}`);
  }
  window.__brix.ready = true;
}

boot();
