// 3D scene-graph checks (T17-T20), headless in Node — no GPU, no DOM.
//   node tests/check_scene.mjs

import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/three.module.min.js';
import { addBrick, createBuild, removeBrick } from '../public/js/model.js';
import {
  PLATE, applyHighlight, buildGhost, buildGround, buildScene, placeGhost, setGhostValid,
} from '../public/js/scene.js';

const summary = {};
const round = (value) => Math.round(value * 1000) / 1000;

const build = createBuild('场景');
addBrick(build, { type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 0, color: '#d01012' }); // 8 studs
addBrick(build, { type: 'plate-2x2', x: 0, y: 3, z: 0, rot: 0, color: '#0055bf' }); // 4 studs
addBrick(build, { type: 'tile-2x2', x: 4, y: 0, z: 0, rot: 0, color: '#f4f4f4' }); //  none

const scene = buildScene(THREE, build);

// --- T17: one box per brick, studs merged into one instanced mesh ---
assert.equal(scene.brickMeshes.size, 3, 'three brick meshes');
assert.equal(scene.studCount, 12, '8 + 4 studs, the tile has none');
assert.equal(scene.studMesh.count, 12);
summary.t17 = { bricks: scene.brickMeshes.size, studs: scene.studCount };

// --- T18: geometry and placement follow the grid and plate height ---
const first = scene.brickMeshes.get(1);
assert.equal(first.geometry.parameters.width, 2);
assert.equal(first.geometry.parameters.depth, 4);
assert.ok(Math.abs(first.geometry.parameters.height - 3 * PLATE) < 1e-9, 'brick is three plates tall');
assert.deepEqual(
  [first.position.x, first.position.y, first.position.z].map(round), [1, 0.6, 2]);
const plate = scene.brickMeshes.get(2);
assert.ok(Math.abs(plate.position.y - 3.5 * PLATE) < 1e-9, 'plate sits on top of the brick');
assert.equal(first.userData.brickId, 1, 'meshes are pickable by brick id');

const rotatedBuild = createBuild('rotated');
addBrick(rotatedBuild, { type: 'brick-2x4', x: 0, y: 0, z: 0, rot: 90, color: '#d01012' });
const rotated = buildScene(THREE, rotatedBuild).brickMeshes.get(1);
assert.equal(rotated.geometry.parameters.width, 4, 'rot 90 swaps the footprint');
assert.equal(rotated.geometry.parameters.depth, 2);
summary.t18 = { brickHeight: round(first.geometry.parameters.height), plateY: round(plate.position.y) };

// --- T19: highlight on and off ---
applyHighlight(THREE, scene, 2);
const highlighted = scene.brickMeshes.get(2);
assert.notEqual(highlighted.material, highlighted.userData.baseMaterial);
assert.equal(highlighted.material.emissive.getHexString(), 'ff8a00');
const other = scene.brickMeshes.get(1);
assert.equal(other.material, other.userData.baseMaterial);
assert.equal(other.material.emissive.getHexString(), '000000');
applyHighlight(THREE, scene, null);
assert.equal(scene.brickMeshes.get(2).material, scene.brickMeshes.get(2).userData.baseMaterial);
summary.t19 = 'highlight applied and cleared';

// --- T20: removing a brick shrinks the scene ---
removeBrick(build, 2);
const after = buildScene(THREE, build);
assert.equal(after.brickMeshes.size, 2);
assert.equal(after.studCount, 8);
summary.t20 = { bricks: after.brickMeshes.size, studs: after.studCount };

// --- ground and ghost preview ---
const ground = buildGround(THREE);
assert.ok(ground.children.length >= 2, 'plane plus grid');

const ghost = buildGhost(THREE, 'brick-2x4', '#d01012');
assert.ok(ghost, 'ghost built');
placeGhost(ghost, { type: 'brick-2x4', x: 2, y: 3, z: 4, rot: 0 });
assert.deepEqual([ghost.position.x, ghost.position.y, ghost.position.z].map(round), [3, 1.2, 6]);
placeGhost(ghost, { type: 'brick-2x4', x: 2, y: 3, z: 4, rot: 90 });
assert.equal(ghost.rotation.y, Math.PI / 2, 'ghost rotates with rot=90');
setGhostValid(ghost, false);
assert.equal(ghost.userData.material.color.getHexString(), 'ff3b30', 'invalid ghost turns red');
setGhostValid(ghost, true);
assert.equal(ghost.userData.material.color.getHexString(), 'd01012', 'valid ghost keeps its colour');
assert.equal(buildGhost(THREE, 'nope', '#000000'), null);
summary.ghost = 'placed, rotated and tinted';

console.log(JSON.stringify(summary));
