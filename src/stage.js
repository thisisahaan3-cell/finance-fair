import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

/*
 * One fixed, transparent canvas renders every exhibit on the page.
 * Each [data-exhibit] element gets its own scene and camera; we draw it
 * into that element's on-screen rectangle with a scissor test.
 */

const CONFIG = {
  kalash:   { url: '/models/kalash.glb',   height: 1.0, focus: 0.47, spin: 0.16, yaw: 0.6,  pitch: 0.12, fit: 1.7, shadow: 0.55, exposure: 1.05 },
  elephant: { url: '/models/elephant.glb', height: 1.0, focus: 0.5,  spin: 0.12, yaw: -0.9, pitch: 0.18, fit: 1.35, shadow: 0.28, exposure: 1.0 },
  register: { url: '/models/register.glb', height: 1.0, focus: 0.5,  spin: 0.10, yaw: -0.6, pitch: 0.22, fit: 1.45, shadow: 0.55, exposure: 1.0 },
  diya:     { url: '/models/diya.glb',     height: 1.0, focus: 0.27, spin: 0.14, yaw: 0.3,  pitch: 0.1,  fit: 1.15, shadow: 0.5,  exposure: 1.1, frameH: 0.62 },
};

export function initStage() {
  const canvas = document.getElementById('stage');
  const exhibits = [...document.querySelectorAll('[data-exhibit]')];
  if (!canvas || !exhibits.length) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) {
    canvas.remove();
    return; // stills stay visible
  }
  if (!renderer.getContext()) { canvas.remove(); return; }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0x000000, 0);
  renderer.setScissorTest(true);

  const pmrem = new THREE.PMREMGenerator(renderer);
  let envMap = null;
  const envReady = new HDRLoader().loadAsync('/env/studio.hdr').then((tex) => {
    envMap = pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
    views.forEach((v) => (v.scene.environment = envMap));
  });

  const loader = new GLTFLoader();
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  window.addEventListener('pointermove', (e) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
  }, { passive: true });

  const views = exhibits.map((el) => {
    const cfg = CONFIG[el.dataset.exhibit];
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 50);
    const pivot = new THREE.Group();
    scene.add(pivot);

    const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
    key.position.set(0.7, 3.6, 1.1);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 8;
    key.shadow.camera.left = key.shadow.camera.bottom = -1.2;
    key.shadow.camera.right = key.shadow.camera.top = 1.2;
    key.shadow.radius = 6;
    key.shadow.bias = -0.0005;
    scene.add(key);

    // Warm rim light from behind: gives brass and wood a lit edge against the background.
    const rim = new THREE.DirectionalLight(0xffc27a, 2.2);
    rim.position.set(-2.2, 1.8, -2.6);
    scene.add(rim);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.ShadowMaterial({ opacity: cfg.shadow })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    return { el, cfg, scene, camera, pivot, model: null, loading: false, visible: false, fade: 0, drag: 0, vel: 0, dragging: false };
  });

  // Start every download the moment the page opens, all in parallel.
  function load(view) {
    if (view.loading) return;
    view.loading = true;
    const gltfReady = loader.loadAsync(view.cfg.url);
    Promise.all([gltfReady, envReady]).then(async ([gltf]) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const s = view.cfg.height / size.y;
      model.scale.setScalar(s);
      model.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => {
          if (/flame/i.test(m.name)) {
            m.blending = THREE.AdditiveBlending;
            m.depthWrite = false;
            o.castShadow = false;
          }
          if (m.transparent) o.castShadow = false;
          m.envMapIntensity = 1.0;
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
            if (m[k]) m[k].anisotropy = renderer.capabilities.getMaxAnisotropy();
          }
        });
      });
      view.pivot.add(model);
      view.size = size.multiplyScalar(s);
      // Upload textures and compile shaders before the first frame, so nothing hitches on scroll.
      try { await renderer.compileAsync(view.scene, view.camera); } catch (e) { /* older drivers */ }
      view.model = model;
      view.el.classList.add('is-live');
    }).catch(() => { /* still image stays in place */ });
  }
  views.forEach(load);

  // Only draw exhibits that are on screen.
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = views.find((x) => x.el === en.target);
      v.visible = en.isIntersecting;
    });
  }, { rootMargin: '20% 0px 20% 0px' });
  views.forEach((v) => io.observe(v.el));

  // Drag to turn, with momentum.
  views.forEach((v) => {
    let lastX = 0, lastT = 0;
    v.el.addEventListener('pointerdown', (e) => {
      v.dragging = true; lastX = e.clientX; lastT = performance.now();
      v.el.setPointerCapture(e.pointerId); v.el.classList.add('is-dragging');
    });
    v.el.addEventListener('pointermove', (e) => {
      if (!v.dragging) return;
      const dx = e.clientX - lastX; const now = performance.now();
      const d = dx * 0.012;
      v.drag += d; v.vel = d / Math.max(1, now - lastT) * 16;
      lastX = e.clientX; lastT = now;
    });
    const end = () => { v.dragging = false; v.el.classList.remove('is-dragging'); };
    v.el.addEventListener('pointerup', end);
    v.el.addEventListener('pointercancel', end);
  });

  let W = 0, H = 0;
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    renderer.setSize(W, H, false);
  }
  resize();
  window.addEventListener('resize', resize);

  const barH = () => document.querySelector('.bar')?.offsetHeight || 0;
  const clock = new THREE.Timer();
  let running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) tick(); });

  function frame(view, rect, t) {
    const { camera, pivot, cfg } = view;
    const aspect = rect.width / rect.height;
    camera.aspect = aspect;

    // Fit the object: distance based on height and width.
    const h = cfg.height * (cfg.frameH || 1);
    const fovR = THREE.MathUtils.degToRad(camera.fov);
    const wNeed = Math.max(view.size.x, view.size.z) * 1.15;
    const distH = (h * cfg.fit) / (2 * Math.tan(fovR / 2));
    const distW = (wNeed * cfg.fit) / (2 * Math.tan(fovR / 2) * aspect);
    const dist = Math.max(distH, distW);
    const focusY = cfg.height * cfg.focus;

    const pitch = cfg.pitch + pointer.y * -0.05;
    camera.position.set(
      Math.sin(pointer.x * 0.12) * dist,
      focusY + Math.sin(pitch) * dist,
      Math.cos(pointer.x * 0.12) * dist * Math.cos(pitch)
    );
    camera.lookAt(0, focusY, 0);
    camera.updateProjectionMatrix();

    // Scroll: progress of the element through the viewport, -1..1
    const mid = rect.top + rect.height / 2;
    const prog = (mid - H / 2) / (H / 2 + rect.height / 2);
    const spin = reduced ? 0 : t * cfg.spin;
    if (!view.dragging) { view.drag += view.vel; view.vel *= 0.94; }
    pivot.rotation.y = cfg.yaw + spin - prog * 0.9 + view.drag;
    if (!reduced && view.el.dataset.exhibit === 'kalash') {
      pivot.position.y = Math.sin(t * 0.9) * 0.012;
    }
  }

  function tick() {
    if (!running) return;
    clock.update(); const t = clock.getElapsed();
    pointer.x += (pointer.tx - pointer.x) * 0.05;
    pointer.y += (pointer.ty - pointer.y) * 0.05;

    renderer.setScissor(0, 0, W, H);
    renderer.clear();
    const top = barH();

    for (const v of views) {
      if (!v.model || !v.visible) continue;
      const r = v.el.getBoundingClientRect();
      if (r.bottom < top || r.top > H || r.width < 2 || r.height < 2) continue;

      v.fade = Math.min(1, v.fade + (reduced ? 1 : 0.025));
      const e = 1 - Math.pow(1 - v.fade, 3);
      v.pivot.scale.setScalar(0.94 + 0.06 * e);
      frame(v, r, t);

      // Clip against the fixed top bar.
      const visTop = Math.max(r.top, top);
      const visBottom = Math.min(r.bottom, H);
      renderer.setViewport(r.left, H - r.bottom, r.width, r.height);
      renderer.setScissor(r.left, H - visBottom, r.width, visBottom - visTop);
      renderer.toneMappingExposure = v.cfg.exposure;
      renderer.render(v.scene, v.camera);
    }
    requestAnimationFrame(tick);
  }
  tick();
}
