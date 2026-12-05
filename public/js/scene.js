// 3D scene graph for a build.
//
// Pure by design: THREE is passed in and no DOM is touched, so the same code
// runs in the browser and headless in Node (tests/check_scene.mjs).

import { getType } from './catalog.js';
import { BOUND, footprint } from './model.js';

export const PLATE = 0.4;        // scene units per plate
export const STUD_RADIUS = 0.3;
export const STUD_HEIGHT = 0.17;
export const HIGHLIGHT = '#ff8a00';
export const INVALID = '#ff3b30';

function material(THREE, color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 });
}

/** A flat base plate with a stud grid, so placements read as snapped. */
export function buildGround(THREE) {
  const group = new THREE.Group();
  group.name = 'ground';
  const size = BOUND * 2;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.95 }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = -0.01;
  group.add(plane);

  const grid = new THREE.GridHelper(size, size, '#94a3b8', '#b6c2d2');
  grid.position.y = 0;
  group.add(grid);
  return group;
}

/**
 * Build the scene for a build: one box mesh per brick (pickable) plus a single
 * InstancedMesh holding every stud (one draw call for all of them).
 */
export function buildScene(THREE, build) {
  const root = new THREE.Group();
  root.name = 'brix-scene';

  const brickMeshes = new Map();
  const materials = new Map();
  const studPositions = [];
  const studColors = [];

  build.bricks.forEach((brick) => {
    const type = getType(brick.type);
    const size = footprint(brick.type, brick.rot);
    if (!materials.has(brick.color)) materials.set(brick.color, material(THREE, brick.color));
    const base = materials.get(brick.color);

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size.w, type.h * PLATE, size.d), base);
    mesh.position.set(
      brick.x + size.w / 2,
      (brick.y + type.h / 2) * PLATE,
      brick.z + size.d / 2,
    );
    mesh.userData.brickId = brick.id;
    mesh.userData.baseMaterial = base;
    root.add(mesh);
    brickMeshes.set(brick.id, mesh);

    if (type.studs) {
      for (let i = 0; i < size.w; i += 1) {
        for (let j = 0; j < size.d; j += 1) {
          studPositions.push([
            brick.x + i + 0.5,
            (brick.y + type.h) * PLATE + STUD_HEIGHT / 2,
            brick.z + j + 0.5,
          ]);
          studColors.push(brick.color);
        }
      }
    }
  });

  let studMesh = null;
  if (studPositions.length > 0) {
    studMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(STUD_RADIUS, STUD_RADIUS, STUD_HEIGHT, 20),
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55, metalness: 0.05 }),
      studPositions.length,
    );
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    studPositions.forEach((position, index) => {
      matrix.makeTranslation(position[0], position[1], position[2]);
      studMesh.setMatrixAt(index, matrix);
      studMesh.setColorAt(index, color.set(studColors[index]));
    });
    studMesh.instanceMatrix.needsUpdate = true;
    if (studMesh.instanceColor) studMesh.instanceColor.needsUpdate = true;
    root.add(studMesh);
  }

  return { root, brickMeshes, studMesh, studCount: studPositions.length };
}

/** Glow one brick; every other brick goes back to its base material. */
export function applyHighlight(THREE, scene, brickId) {
  scene.brickMeshes.forEach((mesh, id) => {
    const wanted = id === brickId;
    if (wanted && !mesh.userData.highlightMaterial) {
      const highlight = mesh.userData.baseMaterial.clone();
      highlight.emissive = new THREE.Color(HIGHLIGHT);
      highlight.emissiveIntensity = 0.45;
      mesh.userData.highlightMaterial = highlight;
    }
    const target = wanted ? mesh.userData.highlightMaterial : mesh.userData.baseMaterial;
    if (mesh.material !== target) mesh.material = target;
  });
}

/** Translucent preview of the brick about to be placed (built unrotated). */
export function buildGhost(THREE, typeId, color) {
  const type = getType(typeId);
  if (!type) return null;
  const group = new THREE.Group();
  group.name = 'ghost';
  const mat = new THREE.MeshStandardMaterial({
    color, transparent: true, opacity: 0.55, depthWrite: false,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(type.w, type.h * PLATE, type.d), mat);
  box.position.y = (type.h * PLATE) / 2;
  group.add(box);
  if (type.studs) {
    for (let i = 0; i < type.w; i += 1) {
      for (let j = 0; j < type.d; j += 1) {
        const stud = new THREE.Mesh(
          new THREE.CylinderGeometry(STUD_RADIUS, STUD_RADIUS, STUD_HEIGHT, 16), mat);
        stud.position.set(
          i + 0.5 - type.w / 2,
          type.h * PLATE + STUD_HEIGHT / 2,
          j + 0.5 - type.d / 2,
        );
        group.add(stud);
      }
    }
  }
  group.userData.material = mat;
  group.userData.color = color;
  return group;
}

export function placeGhost(ghost, target) {
  const size = footprint(target.type, target.rot);
  ghost.position.set(target.x + size.w / 2, target.y * PLATE, target.z + size.d / 2);
  ghost.rotation.y = target.rot === 90 ? Math.PI / 2 : 0;
}

export function setGhostValid(ghost, ok) {
  const mat = ghost.userData.material;
  mat.color.set(ok ? ghost.userData.color : INVALID);
  mat.opacity = ok ? 0.55 : 0.35;
}
