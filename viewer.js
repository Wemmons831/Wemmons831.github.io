// Draws a 3D model with an optional cutaway. Used by the site and by the editor.
import * as THREE from './vendor/three/three.module.min.js';
import { OrbitControls } from './vendor/three/OrbitControls.js';

// Reads the site's own compact model format (written by model-import.js).
export async function unpack(buffer) {
  const raw = await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(raw).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, n)));
  let o = 4 + n;
  return head.parts.map(p => {
    const q = new Uint16Array(raw, o, p.v * 4); o += p.v * 8;
    const normal = new Int8Array(raw, o, p.v * 4); o += p.v * 4;
    const index = new Uint32Array(raw, o, p.i); o += p.i * 4;
    const pos = new Float32Array(p.v * 3);
    for (let i = 0; i < p.v; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = q[i * 4 + k] / 65535 * 10 - head.size[k] / 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 4, true));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return { geometry: g, closed: p.closed };
  });
}

const AXES = { front: [0, 0, 1], top: [0, 1, 0], across: [1, 0, 0] };

export function createViewer(stage, parts, settings) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
  renderer.localClippingEnabled = true;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const canvas = renderer.domElement;
  canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  stage.append(canvas);

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(22, 1, .1, 1000), turn = new THREE.Group();
  scene.add(turn, camera, new THREE.HemisphereLight(0xffffff, 0x8a9490, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9); sun.position.set(-3, 5, 6); camera.add(sun, sun.target); sun.target.position.set(0, 0, -10);
  const plane = new THREE.Plane(), box = new THREE.Box3(), center = new THREE.Vector3();

  const items = parts.map((p, n) => {
    const mat = new THREE.MeshStandardMaterial({ roughness: .7, metalness: 0, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(p.geometry, mat); mesh.renderOrder = 1e4;
    // Count surfaces behind each pixel of the cut; where the count isn't zero, the cut goes through solid material.
    const count = (side, op) => {
      const m = new THREE.Mesh(p.geometry, new THREE.MeshBasicMaterial({ side, depthWrite: false, depthTest: false, colorWrite: false, clippingPlanes: [plane],
        stencilWrite: true, stencilFunc: THREE.AlwaysStencilFunc, stencilFail: op, stencilZFail: op, stencilZPass: op }));
      m.renderOrder = n * 2 + 1; return m;
    };
    const back = count(THREE.BackSide, THREE.IncrementWrapStencilOp), front = count(THREE.FrontSide, THREE.DecrementWrapStencilOp);
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ roughness: .9, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 0, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp, stencilZPass: THREE.ReplaceStencilOp }));
    cap.renderOrder = n * 2 + 2; cap.onAfterRender = r => r.clearStencil();
    turn.add(mesh, back, front); scene.add(cap);
    return { p, mesh, back, front, cap };
  });

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false; controls.rotateSpeed = .8;
  let s, queued = false, onchange = null, alive = true;
  const draw = () => { if (!queued && alive) { queued = true; requestAnimationFrame(() => { queued = false; if (alive) renderer.render(scene, camera); }); } };
  controls.addEventListener('change', () => { draw(); onchange?.(); });

  // Smallest distance at which the whole model fits when seen from this direction.
  function fit(dir) {
    const back = dir.clone().normalize(), up = Math.abs(back.y) > .999 ? new THREE.Vector3(0, 0, -Math.sign(back.y)) : new THREE.Vector3(0, 1, 0);
    const right = up.cross(back).normalize(), top = back.clone().cross(right);
    const tv = Math.tan(camera.fov * Math.PI / 360), th = tv * camera.aspect, c = new THREE.Vector3(); let d = 0;
    for (let k = 0; k < 8; k++) {
      c.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).sub(center);
      d = Math.max(d, Math.abs(c.dot(right)) / th + c.dot(back), Math.abs(c.dot(top)) / tv + c.dot(back));
    }
    return d * 1.07 || 10;
  }
  function look(view = {}) {
    const size = box.getSize(new THREE.Vector3()), long = size.x > 4 * Math.max(size.y, size.z);
    const dir = new THREE.Vector3(...(view.dir || (long ? [0, .06, 1] : [.28, .2, 1]))).normalize(), d = fit(dir);
    controls.target.copy(center).add(new THREE.Vector3(...(view.target || [0, 0, 0])));
    camera.position.copy(controls.target).addScaledVector(dir, d / (view.zoom || 1));
    controls.minDistance = d / 25; controls.maxDistance = d * 3;
    camera.near = d / 200; camera.far = d * 8; camera.updateProjectionMatrix();
    controls.update(); draw();
  }
  function getView() {
    const dir = camera.position.clone().sub(controls.target), d = dir.length(); dir.normalize();
    const r = v => v.toArray().map(n => +n.toFixed(4));
    return { dir: r(dir), zoom: +(fit(dir) / d).toFixed(4), target: r(controls.target.clone().sub(center)) };
  }

  function update(next) {
    s = next;
    renderer.setClearColor(s.bg || '#2f3e46');
    turn.quaternion.fromArray(s.q || [0, 0, 0, 1]).normalize(); turn.updateMatrixWorld(true);
    box.makeEmpty();
    items.forEach((it, n) => { if (!s.parts[n]?.hidden) box.union(it.p.geometry.boundingBox.clone().applyMatrix4(turn.matrixWorld)); });
    if (box.isEmpty()) box.set(new THREE.Vector3(-5, -5, -5), new THREE.Vector3(5, 5, 5));
    box.getCenter(center);
    const cut = s.section || {}, a = new THREE.Vector3(...(AXES[cut.axis] || AXES.front)), lo = box.min.dot(a), hi = box.max.dot(a);
    const at = lo + (hi - lo) * Math.min(100, Math.max(0, cut.pos ?? 50)) / 100;
    if (cut.flip) plane.set(a.clone(), -at); else plane.set(a.clone().negate(), at);
    const spot = plane.projectPoint(center, new THREE.Vector3());
    items.forEach((it, n) => {
      const p = s.parts[n] || {}, on = !p.hidden, capped = on && !!cut.on && it.p.closed;
      it.mesh.visible = on; it.back.visible = it.front.visible = it.cap.visible = capped;
      it.mesh.material.color.set(p.color || '#cccccc'); it.cap.material.color.set(p.color || '#cccccc');
      const planes = cut.on ? [plane] : [];
      if (it.mesh.material.clippingPlanes?.length !== planes.length) { it.mesh.material.clippingPlanes = planes; it.mesh.material.needsUpdate = true; }
      it.cap.position.copy(spot); it.cap.lookAt(spot.clone().sub(plane.normal));
    });
    draw();
  }

  function resize(keep = true) {
    const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
    const v = keep && s && getView();
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (v) look(v);
  }
  resize(false); update(settings); look(settings.view);
  const watch = new ResizeObserver(() => resize()); watch.observe(stage);

  canvas.addEventListener('keydown', e => {
    const k = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, -.12], ArrowDown: [0, .12] }[e.key], v = camera.position.clone().sub(controls.target);
    if (k) { const sp = new THREE.Spherical().setFromVector3(v); sp.theta += k[0]; sp.phi += k[1]; sp.makeSafe(); v.setFromSpherical(sp); }
    else if (e.key === '+' || e.key === '=') v.multiplyScalar(.88); else if (e.key === '-') v.multiplyScalar(1.14); else return;
    e.preventDefault(); camera.position.copy(controls.target).add(v); controls.update(); draw(); onchange?.();
  });

  return {
    canvas, controls, update, look, getView,
    set onchange(f) { onchange = f; },
    async snapshot(width) {
      const w = stage.clientWidth, h = stage.clientHeight, r = renderer.getPixelRatio();
      renderer.setPixelRatio(1); renderer.setSize(width, Math.round(width * h / w), false); renderer.render(scene, camera);
      const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png'));
      renderer.setPixelRatio(r); renderer.setSize(w, h, false); renderer.render(scene, camera);
      return blob;
    },
    dispose() { alive = false; watch.disconnect(); controls.dispose(); for (const p of parts) p.geometry.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); }
  };
}
