// Build model: placement rules, overlap checks, serialisation and validation.
// Pure functions — no DOM, no THREE — so everything here runs headless in Node.

import { getType } from './catalog.js';

export const BOUND = 24;        // footprints must stay inside [-BOUND, BOUND] studs
export const MAX_HEIGHT = 60;   // plates
export const MAX_BRICKS = 1000;
export const HISTORY_LIMIT = 50;
export const FORMAT = 'brix-build';
export const VERSION = 1;

export const REASONS = {
  'unknown-type': '未知零件',
  'bad-rotation': 'rot 只能是 0 或 90',
  'not-integer': '坐标必须是整数',
  'out-of-bounds': '超出边界',
  'too-high': '超过高度上限',
  'too-many': '超过数量上限',
  overlap: '与其他积木重叠',
};

/** Math.round without the -0 that strict assertions dislike. */
const snap = (value) => Math.round(value) + 0;

export function createBuild(name = '未命名作品') {
  return { name, bricks: [], nextId: 1 };
}

export function footprint(typeId, rot) {
  const type = getType(typeId);
  if (!type) return null;
  return rot === 90 ? { w: type.d, d: type.w } : { w: type.w, d: type.d };
}

export function brickAABB(brick) {
  const type = getType(brick.type);
  const size = footprint(brick.type, brick.rot);
  return {
    x0: brick.x,
    x1: brick.x + size.w,
    y0: brick.y,
    y1: brick.y + type.h,
    z0: brick.z,
    z1: brick.z + size.d,
  };
}

export function bricksOverlap(a, b) {
  const A = brickAABB(a);
  const B = brickAABB(b);
  return A.x0 < B.x1 && A.x1 > B.x0
    && A.y0 < B.y1 && A.y1 > B.y0
    && A.z0 < B.z1 && A.z1 > B.z0;
}

export function canPlace(build, brick) {
  if (!getType(brick.type)) return { ok: false, reason: 'unknown-type' };
  if (brick.rot !== 0 && brick.rot !== 90) return { ok: false, reason: 'bad-rotation' };
  if (!Number.isInteger(brick.x) || !Number.isInteger(brick.y) || !Number.isInteger(brick.z)) {
    return { ok: false, reason: 'not-integer' };
  }
  const box = brickAABB(brick);
  if (box.x0 < -BOUND || box.x1 > BOUND || box.z0 < -BOUND || box.z1 > BOUND) {
    return { ok: false, reason: 'out-of-bounds' };
  }
  if (box.y0 < 0 || box.y1 > MAX_HEIGHT) return { ok: false, reason: 'too-high' };
  if (build.bricks.length >= MAX_BRICKS) return { ok: false, reason: 'too-many' };
  for (const other of build.bricks) {
    if (other.id !== brick.id && bricksOverlap(brick, other)) {
      return { ok: false, reason: 'overlap' };
    }
  }
  return { ok: true, reason: null };
}

export function addBrick(build, brick) {
  const check = canPlace(build, brick);
  if (!check.ok) return { ok: false, reason: check.reason, brick: null };
  const placed = {
    id: build.nextId,
    type: brick.type,
    x: brick.x,
    y: brick.y,
    z: brick.z,
    rot: brick.rot,
    color: brick.color,
  };
  build.nextId += 1;
  build.bricks.push(placed);
  return { ok: true, reason: null, brick: placed };
}

export function removeBrick(build, id) {
  const index = build.bricks.findIndex((brick) => brick.id === id);
  if (index < 0) return false;
  build.bricks.splice(index, 1);
  return true;
}

export function clearBuild(build) {
  build.bricks = [];
}

/** Highest top (in plates) among bricks whose footprint intersects the rectangle. */
export function stackHeight(build, x, z, w, d) {
  let top = 0;
  for (const brick of build.bricks) {
    const box = brickAABB(brick);
    if (box.x0 < x + w && box.x1 > x && box.z0 < z + d && box.z1 > z) {
      top = Math.max(top, box.y1);
    }
  }
  return top;
}

/**
 * Turn a raycast hit into a target cell for a brick of `typeId` at `rot`.
 * hit: { kind: 'ground' | 'brick', point: [x, y, z], normal: [nx, ny, nz], brickId? }
 */
export function targetFromHit(build, hit, typeId, rot) {
  const size = footprint(typeId, rot);
  if (!size) return null;

  let x;
  let z;
  let y = 0;

  if (hit.kind === 'brick') {
    const hitBrick = build.bricks.find((brick) => brick.id === hit.brickId);
    if (!hitBrick) return null;
    const [px, , pz] = hit.point;
    const [nx, ny, nz] = hit.normal;
    const box = brickAABB(hitBrick);

    if (Math.abs(ny) > 0.5) {
      // top or bottom face: centre the footprint on the hit point
      x = snap(px - size.w / 2);
      z = snap(pz - size.d / 2);
      y = hitBrick.y;
    } else if (Math.abs(nx) > 0.5) {
      // side face along X: push the footprint out past that face
      x = nx > 0 ? box.x1 : box.x0 - size.w;
      z = snap(pz - size.d / 2);
      y = hitBrick.y;
    } else {
      // side face along Z
      x = snap(px - size.w / 2);
      z = nz > 0 ? box.z1 : box.z0 - size.d;
      y = hitBrick.y;
    }
  } else {
    const [px, , pz] = hit.point;
    x = snap(px - size.w / 2);
    z = snap(pz - size.d / 2);
  }

  // auto-raise above anything already occupying the footprint
  y = Math.max(y, stackHeight(build, x, z, size.w, size.d));
  return { type: typeId, x, y, z, rot };
}

export function serialize(build, now = new Date()) {
  return {
    format: FORMAT,
    version: VERSION,
    name: build.name,
    created: now.toISOString(),
    bricks: build.bricks.map((brick) => ({
      id: brick.id,
      type: brick.type,
      x: brick.x,
      y: brick.y,
      z: brick.z,
      rot: brick.rot,
      color: brick.color,
    })),
  };
}

export function toJSON(build, now) {
  return `${JSON.stringify(serialize(build, now), null, 2)}\n`;
}

function fail(errors) {
  return { ok: false, build: null, errors };
}

/** Validate and load a build. Returns { ok, build, errors } and never throws. */
export function parseBuild(input) {
  let data = input;
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input);
    } catch {
      return fail(['不是合法的 JSON']);
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(['顶层必须是对象']);

  const errors = [];
  if (data.format !== FORMAT) errors.push(`format 必须是 ${FORMAT}`);
  if (data.version !== VERSION) errors.push(`version 必须是 ${VERSION}`);
  if (typeof data.name !== 'string' || data.name.length === 0 || data.name.length > 80) {
    errors.push('name 必须是非空字符串（不超过 80 字符）');
  }
  if (!Array.isArray(data.bricks)) return fail([...errors, 'bricks 必须是数组']);
  if (data.bricks.length > MAX_BRICKS) errors.push(`bricks 超过上限 ${MAX_BRICKS}`);
  if (errors.length) return fail(errors);

  const build = createBuild(data.name);
  const seen = new Set();

  data.bricks.forEach((raw, index) => {
    const label = `第 ${index + 1} 块`;
    if (!raw || typeof raw !== 'object') { errors.push(`${label}：不是对象`); return; }
    if (!getType(raw.type)) { errors.push(`${label}：未知零件 ${String(raw.type)}`); return; }
    if (!Number.isInteger(raw.id)) { errors.push(`${label}：id 必须是整数`); return; }
    if (seen.has(raw.id)) { errors.push(`${label}：id 重复`); return; }
    if (!Number.isInteger(raw.x) || !Number.isInteger(raw.y) || !Number.isInteger(raw.z)) {
      errors.push(`${label}：坐标必须是整数`);
      return;
    }
    if (raw.rot !== 0 && raw.rot !== 90) { errors.push(`${label}：rot 只能是 0 或 90`); return; }
    if (typeof raw.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(raw.color)) {
      errors.push(`${label}：color 必须是 #rrggbb`);
      return;
    }
    seen.add(raw.id);
    const brick = {
      id: raw.id,
      type: raw.type,
      x: raw.x,
      y: raw.y,
      z: raw.z,
      rot: raw.rot,
      color: raw.color.toLowerCase(),
    };
    const check = canPlace(build, brick);
    if (!check.ok) {
      errors.push(`${label}：${REASONS[check.reason] || check.reason}`);
      return;
    }
    build.bricks.push(brick);
    build.nextId = Math.max(build.nextId, brick.id + 1);
  });

  if (errors.length) return fail(errors);
  return { ok: true, build, errors: [] };
}

function applySnapshot(build, snapshot) {
  build.name = snapshot.name;
  build.bricks = snapshot.bricks;
  build.nextId = snapshot.nextId;
}

/**
 * Undo/redo over whole-build snapshots. Call `push(build)` BEFORE mutating:
 * it records the state to come back to.
 */
export function createHistory(limit = HISTORY_LIMIT) {
  const past = [];
  const future = [];
  const snapshot = (build) => JSON.stringify({
    name: build.name, bricks: build.bricks, nextId: build.nextId,
  });

  return {
    push(build) {
      past.push(snapshot(build));
      if (past.length > limit) past.shift();
      future.length = 0;
    },
    undo(build) {
      if (past.length === 0) return false;
      future.push(snapshot(build));
      applySnapshot(build, JSON.parse(past.pop()));
      return true;
    },
    redo(build) {
      if (future.length === 0) return false;
      past.push(snapshot(build));
      applySnapshot(build, JSON.parse(future.pop()));
      return true;
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    clear() { past.length = 0; future.length = 0; },
    size: () => past.length,
  };
}
