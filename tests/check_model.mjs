// Model, placement, history and import validation (T01-T09).
//   node tests/check_model.mjs

import assert from 'node:assert/strict';
import { BRICK_TYPES, COLORS } from '../public/js/catalog.js';
import {
  BOUND, MAX_BRICKS, MAX_HEIGHT, addBrick, brickAABB, bricksOverlap, clearBuild, createBuild,
  createHistory, footprint, parseBuild, removeBrick, serialize, targetFromHit, toJSON,
} from '../public/js/model.js';

const summary = {};
const brick = (overrides = {}) => ({
  type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 0, color: '#d01012', ...overrides,
});

assert.equal(BRICK_TYPES.length, 18, '18 brick types');
assert.equal(COLORS.length, 14, '14 colours');

// --- T01: place, and reject a duplicate ---
const build = createBuild('测试作品');
const first = addBrick(build, brick());
assert.equal(first.ok, true);
assert.equal(build.bricks.length, 1);
assert.equal(first.brick.id, 1);
const duplicate = addBrick(build, brick());
assert.equal(duplicate.ok, false);
assert.equal(duplicate.reason, 'overlap');
summary.t01 = { placed: build.bricks.length, duplicate: duplicate.reason };

// --- A1: remove and clear ---
assert.equal(removeBrick(build, 1), true);
assert.equal(removeBrick(build, 99), false);
assert.equal(build.bricks.length, 0);
addBrick(build, brick());
clearBuild(build);
assert.equal(build.bricks.length, 0);

// --- geometry helpers ---
const box = { type: 'brick-2x2', x: 0, y: 0, z: 0, rot: 0 };
assert.deepEqual(brickAABB(box), { x0: 0, x1: 2, y0: 0, y1: 3, z0: 0, z1: 2 });
assert.equal(bricksOverlap(box, { ...box, x: 2 }), false);
assert.equal(bricksOverlap(box, { ...box, x: 1 }), true);
assert.equal(bricksOverlap(box, { ...box, y: 3 }), false);

// --- T02: every rejection has a reason ---
assert.equal(addBrick(build, brick({ x: BOUND })).reason, 'out-of-bounds');
assert.equal(addBrick(build, brick({ x: -BOUND - 2 })).reason, 'out-of-bounds');
assert.equal(addBrick(build, brick({ y: MAX_HEIGHT - 2, x: 10 })).reason, 'too-high');
assert.equal(addBrick(build, brick({ x: 0.5 })).reason, 'not-integer');
assert.equal(addBrick(build, brick({ rot: 45, x: 10 })).reason, 'bad-rotation');
assert.equal(addBrick(build, brick({ type: 'brick-9x9' })).reason, 'unknown-type');
summary.t02 = 'bounds, height, integer, rotation, unknown type all rejected';

const crowded = createBuild('crowded');
for (let i = 0; i < MAX_BRICKS; i += 1) {
  const x = -BOUND + (i % 48);
  const z = -BOUND + Math.floor(i / 48);
  assert.equal(addBrick(crowded, brick({ type: 'brick-1x1', x, z })).ok, true);
}
assert.equal(crowded.bricks.length, MAX_BRICKS);
assert.equal(addBrick(crowded, brick({ type: 'brick-1x1', x: 0, z: 0, y: 3 })).reason, 'too-many');
summary.t02b = { filled: crowded.bricks.length, cap: MAX_BRICKS };

// --- T03: hit -> target cell ---
const board = createBuild('placement');
addBrick(board, brick({ type: 'brick-2x4', x: 0, y: 0, z: 0 })); // x 0..2, z 0..4, y 0..3

assert.deepEqual(
  targetFromHit(board, { kind: 'ground', point: [10.2, 0, 10.4], normal: [0, 1, 0] }, 'brick-2x2', 0),
  { type: 'brick-2x2', x: 9, y: 0, z: 9, rot: 0 },
);
assert.deepEqual(
  targetFromHit(board, { kind: 'brick', brickId: 1, point: [1.0, 1.2, 2.0], normal: [0, 1, 0] }, 'brick-2x2', 0),
  { type: 'brick-2x2', x: 0, y: 3, z: 1, rot: 0 },
);
assert.deepEqual(
  targetFromHit(board, { kind: 'brick', brickId: 1, point: [2.0, 0.6, 2.0], normal: [1, 0, 0] }, 'brick-2x2', 0),
  { type: 'brick-2x2', x: 2, y: 0, z: 1, rot: 0 },
);
assert.deepEqual(
  targetFromHit(board, { kind: 'brick', brickId: 1, point: [1.0, 0.6, 0.0], normal: [0, 0, -1] }, 'brick-2x2', 0),
  { type: 'brick-2x2', x: 0, y: 0, z: -2, rot: 0 },
);
assert.equal(targetFromHit(board, { kind: 'brick', brickId: 999, point: [0, 0, 0], normal: [0, 1, 0] }, 'brick-2x2', 0), null);
summary.t03 = 'ground, top, side-X and side-Z hits all map correctly';

// --- T04: auto-raise above whatever occupies the footprint ---
const stacked = createBuild('stack');
addBrick(stacked, brick({ type: 'brick-2x4', x: 0, y: 0, z: 0 }));
addBrick(stacked, brick({ type: 'brick-2x4', x: 0, y: 3, z: 0 }));
const raised = targetFromHit(stacked, { kind: 'ground', point: [1.0, 0, 2.0], normal: [0, 1, 0] }, 'brick-2x4', 0);
assert.equal(raised.y, 6);
summary.t04 = { autoRaisedTo: raised.y };

// --- T05: rotation swaps the footprint ---
assert.deepEqual(footprint('brick-2x4', 0), { w: 2, d: 4 });
assert.deepEqual(footprint('brick-2x4', 90), { w: 4, d: 2 });
assert.equal(footprint('nope', 0), null);

// --- T06: undo / redo and the history cap ---
const historyBuild = createBuild('history');
const history = createHistory();
history.push(historyBuild);
addBrick(historyBuild, brick());
assert.equal(history.canUndo(), true);
assert.equal(history.undo(historyBuild), true);
assert.equal(historyBuild.bricks.length, 0);
assert.equal(history.canRedo(), true);
assert.equal(history.redo(historyBuild), true);
assert.equal(historyBuild.bricks.length, 1);
assert.equal(history.undo(historyBuild), true);
assert.equal(history.undo(historyBuild), false, 'nothing left to undo');
const limited = createHistory(3);
for (let i = 0; i < 10; i += 1) limited.push(historyBuild);
assert.equal(limited.size(), 3, 'history cap holds');
summary.t06 = { cap: limited.size() };

// --- T07: export shape ---
addBrick(build, brick());
const doc = serialize(build, new Date('2026-12-05T00:00:00Z'));
assert.equal(doc.format, 'brix-build');
assert.equal(doc.version, 1);
assert.equal(doc.name, '测试作品');
assert.equal(doc.created, '2026-12-05T00:00:00.000Z');
assert.equal(doc.bricks.length, 1);
assert.deepEqual(Object.keys(doc.bricks[0]).sort(), ['color', 'id', 'rot', 'type', 'x', 'y', 'z']);

// --- T08: import validation ---
const good = parseBuild(toJSON(build));
assert.equal(good.ok, true);
assert.equal(good.build.bricks.length, 1);

const base = { format: 'brix-build', version: 1, name: 'ok', bricks: [] };
const validBrick = { id: 1, type: 'brick-2x2', x: 0, y: 0, z: 0, rot: 0, color: '#0055bf' };
const invalidCases = [
  ['not json', '{oops', '不是合法的 JSON'],
  ['top level array', '[]', '顶层必须是对象'],
  ['bad format', { ...base, format: 'other' }, 'format'],
  ['bad version', { ...base, version: 2 }, 'version'],
  ['empty name', { ...base, name: '' }, 'name'],
  ['bricks not array', { ...base, bricks: {} }, 'bricks'],
  ['unknown type', { ...base, bricks: [{ ...validBrick, type: 'brick-9x9' }] }, '未知零件'],
  ['non-integer coords', { ...base, bricks: [{ ...validBrick, x: 1.5 }] }, '坐标必须是整数'],
  ['bad rot', { ...base, bricks: [{ ...validBrick, rot: 45 }] }, 'rot'],
  ['bad colour', { ...base, bricks: [{ ...validBrick, color: 'red' }] }, 'color'],
  ['duplicate id', { ...base, bricks: [validBrick, { ...validBrick, x: 5 }] }, 'id 重复'],
  ['out of bounds', { ...base, bricks: [{ ...validBrick, x: BOUND }] }, '超出边界'],
  ['overlap', { ...base, bricks: [validBrick, { ...validBrick, id: 2, x: 1 }] }, '重叠'],
  ['too many', { ...base, bricks: Array.from({ length: MAX_BRICKS + 1 }, (_, i) => ({ ...validBrick, id: i + 1, x: -BOUND + (i % 48), z: -BOUND + Math.floor(i / 48) })) }, '超过上限'],
];
for (const [label, input, needle] of invalidCases) {
  const parsed = parseBuild(input);
  assert.equal(parsed.ok, false, `${label} must be rejected`);
  assert.equal(parsed.build, null, `${label} must not return a build`);
  assert.ok(parsed.errors.join('；').includes(needle), `${label} should mention ${needle}`);
}
summary.t08 = { invalidCases: invalidCases.length };

// --- T09: Chinese names survive the round trip ---
const castle = createBuild('我的城堡');
addBrick(castle, brick({ color: '#0055bf' }));
const text = toJSON(castle);
assert.ok(text.includes('我的城堡'));
const back = parseBuild(text);
assert.equal(back.ok, true);
assert.equal(back.build.name, '我的城堡');
assert.equal(back.build.bricks[0].color, '#0055bf');
summary.t09 = { name: back.build.name };

console.log(JSON.stringify(summary));
