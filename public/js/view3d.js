// WebGL view: renderer, camera, orbit controls, picking and the ghost preview.
// The scene graph itself lives in scene.js, which is renderer-free.

import { getType } from './catalog.js';
import {
  applyHighlight, buildGhost, buildGround, buildScene, placeGhost, setGhostValid,
} from './scene.js';

export async function createView3D({ THREE, container, onHover, onClick }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dbeafe');
  scene.add(buildGround(THREE));

  const hemi = new THREE.HemisphereLight('#ffffff', '#8a97a6', 1.0);
  const sun = new THREE.DirectionalLight('#ffffff', 1.25);
  sun.position.set(18, 30, 22);
  scene.add(hemi, sun);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  const target = new THREE.Vector3(0, 2, 0);
  const orbit = { radius: 52, theta: 0.7, phi: 1.05 };
  let current = null;
  let ghost = null;
  let ghostKey = '';

  function placeCamera() {
    const { radius, theta, phi } = orbit;
    camera.position.set(
      target.x + radius * Math.sin(phi) * Math.sin(theta),
      target.y + radius * Math.cos(phi),
      target.z + radius * Math.sin(phi) * Math.cos(theta),
    );
    camera.lookAt(target);
  }

  function resize() {
    const width = container.clientWidth || 900;
    const height = container.clientHeight || 600;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  // --- picking ---
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function pick(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const candidates = current ? [current.root, ...scene.children] : scene.children;
    const hits = raycaster.intersectObjects(candidates, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node) {
        if (node.userData && node.userData.brickId) {
          const normal = hit.face ? hit.face.normal : new THREE.Vector3(0, 1, 0);
          return {
            kind: 'brick',
            brickId: node.userData.brickId,
            point: [hit.point.x, hit.point.y, hit.point.z],
            normal: [normal.x, normal.y, normal.z],
          };
        }
        node = node.parent;
      }
      if (hit.object.parent && hit.object.parent.name === 'ground') {
        return {
          kind: 'ground',
          point: [hit.point.x, hit.point.y, hit.point.z],
          normal: [0, 1, 0],
        };
      }
    }
    return null;
  }

  // --- orbit: right-drag rotates, wheel zooms, left click acts ---
  let dragging = false;
  let moved = 0;
  let lastX = 0;
  let lastY = 0;
  let button = 0;

  function onPointerDown(event) {
    dragging = true;
    moved = 0;
    button = event.button;
    lastX = event.clientX;
    lastY = event.clientY;
  }

  function onPointerMove(event) {
    if (dragging && button === 2) {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      orbit.theta -= dx * 0.006;
      orbit.phi = Math.max(0.25, Math.min(1.5, orbit.phi - dy * 0.006));
      placeCamera();
      return;
    }
    if (!dragging) onHover(pick(event));
  }

  function onPointerUp(event) {
    if (!dragging) return;
    dragging = false;
    if (button === 0 && moved < 6) onClick(pick(event));
  }

  function onWheel(event) {
    event.preventDefault();
    orbit.radius = Math.max(12, Math.min(160, orbit.radius * (1 + event.deltaY * 0.001)));
    placeCamera();
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  const dom = renderer.domElement;
  dom.addEventListener('pointerdown', onPointerDown);
  dom.addEventListener('pointermove', onPointerMove);
  dom.addEventListener('pointerup', onPointerUp);
  dom.addEventListener('wheel', onWheel, { passive: false });
  dom.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('resize', resize);

  let frame = 0;
  function loop() {
    frame = requestAnimationFrame(loop);
    renderer.render(scene, camera);
  }

  resize();
  placeCamera();
  loop();

  return {
    kind: '3d',

    /** Rebuild the scene for a new build state. */
    setBuild(build, highlightedId) {
      if (current) scene.remove(current.root);
      current = buildScene(THREE, build);
      scene.add(current.root);
      applyHighlight(THREE, current, highlightedId ?? null);
      this.setGhost(null);
    },

    setSelected(brickId) {
      if (current) applyHighlight(THREE, current, brickId ?? null);
    },

    /** ghostState: { typeId, target, ok, color } or null. */
    setGhost(ghostState) {
      if (!ghostState) {
        if (ghost) ghost.visible = false;
        return;
      }
      const key = `${ghostState.typeId}|${ghostState.color}`;
      if (key !== ghostKey) {
        if (ghost) scene.remove(ghost);
        ghost = buildGhost(THREE, ghostState.typeId, ghostState.color);
        ghostKey = key;
        if (ghost) scene.add(ghost);
      }
      if (!ghost) return;
      ghost.visible = true;
      placeGhost(ghost, ghostState.target);
      setGhostValid(ghost, ghostState.ok);
    },

    resetView() {
      orbit.radius = 52;
      orbit.theta = 0.7;
      orbit.phi = 1.05;
      placeCamera();
    },

    brickCount: () => (current ? current.brickMeshes.size : 0),
    studCount: () => (current ? current.studCount : 0),
    typeName: (typeId) => (getType(typeId) ? getType(typeId).name : ''),

    resize,
    dispose() {
      cancelAnimationFrame(frame);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('resize', resize);
      renderer.dispose();
      container.innerHTML = '';
    },
  };
}
