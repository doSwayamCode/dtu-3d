import * as THREE from 'three';
import data from './campus.json';
import { buildWorld, buildSky } from './world.js';
import { Collider, distToRing, pointInRing } from './collision.js';
import { Character, OPTIONS, DEFAULT_LOOK } from './character.js';
import { drawCampus, makeRaster, drawArrow, KIND_COL } from './map.js';
import { Game } from './game.js';

// ------------------------------------------------------------------ utils
const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('dtusim.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('dtusim.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const show = (el, on = true) => el.classList.toggle('hidden', !on);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const isTouch = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ renderer
const canvas = $('c');
let renderer;
const QUALITY = { low: { pr: 1, shadow: 0 }, medium: { pr: 1.5, shadow: 1024 }, high: { pr: 2, shadow: 2048 } };
let quality = store.get('quality', isTouch ? 'medium' : 'high');
if (!QUALITY[quality]) quality = 'medium';
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
} catch (e) {
  show($('loading'), false);
  show($('nogl'));
  throw e;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 6000);
const sky = buildSky();
scene.add(sky);
scene.fog = new THREE.Fog(0xd9e0e3, 300, 1700);
const hemi = new THREE.HemisphereLight(0xdfeaff, 0x9c8766, 1.3);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);

const { root: world, wallMat } = buildWorld(data, { quality });
scene.add(world);

const collider = new Collider(data);

// street lamps (glow at night)
const lampHeads = (() => {
  const pts = [];
  const col = collider;
  for (const r of data.roads) {
    if (!r.in || r.k !== 'road') continue;
    let acc = 0, side = 1;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1];
      const L = Math.hypot(x2 - x1, z2 - z1);
      while (acc < L) {
        const t = acc / L, x = x1 + (x2 - x1) * t, z = z1 + (z2 - z1) * t;
        const nx = -(z2 - z1) / L, nz = (x2 - x1) / L, off = r.w / 2 + 1.6;
        const lx = x + nx * off * side, lz = z + nz * off * side;
        if (!col.blocked(lx, lz) && col.clearance(lx, lz) > 1) pts.push([lx, lz]);
        side = -side;
        acc += 34;
      }
      acc -= L;
    }
  }
  const pole = new THREE.CylinderGeometry(0.07, 0.1, 5, 5); pole.translate(0, 2.5, 0);
  const head = new THREE.SphereGeometry(0.28, 8, 6); head.translate(0, 5.1, 0);
  const poles = new THREE.InstancedMesh(pole, new THREE.MeshLambertMaterial({ color: 0x4a4d52 }), pts.length);
  const headMat = new THREE.MeshBasicMaterial({ color: 0xd9d4c6 });
  const heads = new THREE.InstancedMesh(head, headMat, pts.length);
  const m = new THREE.Matrix4();
  pts.forEach(([x, z], i) => { m.makeTranslation(x, 0, z); poles.setMatrixAt(i, m); heads.setMatrixAt(i, m); });
  poles.castShadow = true;
  for (const im of [poles, heads]) { im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); world.add(im); }
  return headMat;
})();

// landmark label heights (sit just above the building they mark)
for (const lm of data.landmarks) {
  if (lm.lh != null) continue;
  let h = 0;
  for (const b of data.buildings) if (b.in && pointInRing(lm.x, lm.z, b.p)) h = Math.max(h, b.h);
  lm.lh = h ? h + 2.5 : 4;
}
const LM = data.landmarks;
const LMById = Object.fromEntries(LM.map((l) => [l.id, l]));

// ------------------------------------------------------------------ time of day
const TIMES = {
  day: { top: 0x5f9fd8, hor: 0xe2e9ee, bot: 0xc8b99c, fog: 0xd9e0e3, fn: 300, ff: 1700, hs: 0xdfeaff, hg: 0x9c8766, hi: 1.3,
    sc: 0xfff1dc, si: 2.6, sd: [0.45, 1, 0.55], win: 0, lamp: 0xd9d4c6, exp: 1.0, icon: '☀️' },
  sunset: { top: 0x3e5488, hor: 0xf3a25e, bot: 0x8a6a55, fog: 0xe0b08a, fn: 220, ff: 1400, hs: 0xffc9a0, hg: 0x6a5a6e, hi: 0.95,
    sc: 0xffa860, si: 2.1, sd: [-1, 0.32, 0.35], win: 0.55, lamp: 0xffd9a0, exp: 1.05, icon: '🌇' },
  night: { top: 0x070b1d, hor: 0x1b2747, bot: 0x0d0f18, fog: 0x121a2f, fn: 140, ff: 900, hs: 0x7d92cc, hg: 0x2c2733, hi: 0.85,
    sc: 0xa9bcff, si: 0.8, sd: [0.3, 1, -0.4], win: 1.15, lamp: 0xffd38a, exp: 1.15, icon: '🌙' },
};
let timeKey = store.get('time', 'day');
if (!TIMES[timeKey]) timeKey = 'day';
const sunDir = new THREE.Vector3();
function applyTime(k) {
  timeKey = k;
  const T = TIMES[k];
  sky.setColors(T.top, T.hor, T.bot);
  scene.fog.color.setHex(T.fog); scene.fog.near = T.fn; scene.fog.far = T.ff;
  hemi.color.setHex(T.hs); hemi.groundColor.setHex(T.hg); hemi.intensity = T.hi;
  sun.color.setHex(T.sc); sun.intensity = T.si;
  sunDir.set(...T.sd).normalize();
  wallMat.emissive.setRGB(T.win, T.win * 0.92, T.win * 0.8);
  lampHeads.color.setHex(T.lamp);
  renderer.toneMappingExposure = T.exp;
  $('b-time').textContent = T.icon;
  store.set('time', k);
  syncSettings();
}

// ------------------------------------------------------------------ quality
function applyQuality(q) {
  quality = q;
  const Q = QUALITY[q];
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
  renderer.shadowMap.enabled = Q.shadow > 0;
  sun.castShadow = Q.shadow > 0;
  if (Q.shadow) {
    if (sun.shadow.map && sun.shadow.mapSize.x !== Q.shadow) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  }
  scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
  store.set('quality', q);
  resize();
  syncSettings();
}

let viewOffsetOn = false;
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 70 : 60;
  if (viewOffsetOn) customViewOffset(true);
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

// ------------------------------------------------------------------ player
const look = { ...DEFAULT_LOOK, ...store.get('look', {}) };
const hero = new Character(look);
scene.add(hero.root);

const S = {
  mode: 'menu',
  pos: new THREE.Vector3(data.spawn.x, 0, data.spawn.z),
  vel: new THREE.Vector3(),
  vy: 0, grounded: true,
  heading: data.spawn.yaw + Math.PI,
  camYaw: data.spawn.yaw, camPitch: 0.3, camDist: 7.5,
  run: false, bike: false, jumpQueued: false,
  roof: null,
  found: new Set(store.get('found', []).filter((id) => LMById[id])),
  labels: store.get('labels', true),
  flyIn: 0,
  moved: false,
};
const camTarget = new THREE.Vector3().copy(S.pos);
const camPos = new THREE.Vector3(600, 320, 300);
camera.position.copy(camPos);

// ------------------------------------------------------------------ input
const keys = new Set();
const joy = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
const drags = new Map();
let pinch = null;

window.addEventListener('keydown', (e) => {
  if (e.target && e.target.tagName === 'INPUT') return;
  const playing = S.mode === 'play';
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code) && playing) e.preventDefault();
  if (e.repeat) { keys.add(e.code); return; }
  keys.add(e.code);
  if (e.code === 'Escape') {
    if (S.mode === 'map') closeMap();
    else if (S.mode === 'pause') resume();
    else if (S.mode === 'play') openPause();
    else if (S.mode === 'custom') closeCustom();
    else if (S.mode === 'tasks') closeTasks();
  }
  if (S.mode === 'tasks' && e.code === 'KeyT') { closeTasks(); return; }
  if (S.mode === 'map' && e.code === 'KeyM') { closeMap(); return; }
  if (!playing) return;
  if (e.code === 'KeyM') openMap();
  if (e.code === 'KeyB') toggleBike();
  if (e.code === 'KeyN') cycleTime();
  if (e.code === 'KeyR') toggleRun();
  if (e.code === 'Space') S.jumpQueued = true;
  if (e.code === 'KeyH') { const h = $('help'); h.style.opacity = h.style.opacity === '0' ? '1' : '0'; }
  if (e.code === 'KeyE') { if (!$('b-roof').classList.contains('hidden')) roofAction(); else actAction(); }
  if (e.code === 'KeyT') openTasks();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => { keys.clear(); joyEnd(); drags.clear(); pinch = null; });

// camera drag + pinch on the 3D canvas
canvas.addEventListener('pointerdown', (e) => {
  if (S.mode !== 'play' && S.mode !== 'custom') return;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic event */ }
  drags.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
  if (drags.size === 2) {
    const [a, b] = [...drags.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: S.camDist };
  }
});
canvas.addEventListener('pointermove', (e) => {
  const d = drags.get(e.pointerId);
  if (!d) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  d.x = e.clientX; d.y = e.clientY;
  if (pinch && drags.size >= 2) {
    const [a, b] = [...drags.values()];
    const nd = Math.hypot(a.x - b.x, a.y - b.y);
    if (nd > 10) S.camDist = clamp(pinch.dist * (pinch.d / nd), 2.5, 160);
    return;
  }
  const k = d.type === 'touch' ? 0.0065 : 0.0048;
  S.camYaw -= dx * k;
  S.camPitch = clamp(S.camPitch + dy * k * 0.85, 0.02, 1.4);
});
const endDrag = (e) => { drags.delete(e.pointerId); if (drags.size < 2) pinch = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (e) => {
  if (S.mode !== 'play' && S.mode !== 'custom') return;
  e.preventDefault();
  S.camDist = clamp(S.camDist * Math.exp(e.deltaY * 0.0012), 2.5, 160);
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// virtual joystick (touch, left side)
const joyEl = $('joy'), joyBase = $('joy-base'), joyKnob = $('joy-knob');
joyEl.addEventListener('pointerdown', (e) => {
  if (joy.id !== null) return;
  if (e.pointerType === 'mouse') {
    // desktop: treat as camera drag instead
    canvas.dispatchEvent(new PointerEvent('pointerdown', e));
    return;
  }
  joyEl.setPointerCapture(e.pointerId);
  joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
  joyBase.style.display = 'block';
  joyBase.style.left = e.clientX + 'px';
  joyBase.style.top = (e.clientY - joyEl.getBoundingClientRect().top) + 'px';
  joyKnob.style.transform = 'translate(0px,0px)';
  $('joy-hint').style.display = 'none';
});
joyEl.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joy.id) return;
  let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
  const R = 52, L = Math.hypot(dx, dy);
  if (L > R) { dx *= R / L; dy *= R / L; }
  joy.x = dx / R; joy.y = -dy / R;
  joyKnob.style.transform = `translate(${dx}px,${dy}px)`;
});
function joyEnd(e) {
  if (e && e.pointerId !== joy.id) return;
  joy.id = null; joy.x = joy.y = 0;
  joyBase.style.display = 'none';
}
joyEl.addEventListener('pointerup', joyEnd);
joyEl.addEventListener('pointercancel', joyEnd);
if (!isTouch) { joyEl.style.display = 'none'; }

function setBtn(id, on) { $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on ? 'true' : 'false'); }
function toggleBike() { S.bike = !S.bike; setBtn('b-bike', S.bike); toast(S.bike ? '🚲 On your cycle' : '🚶 Walking', S.bike ? 'Press B again to hop off.' : ''); }
function toggleRun() { S.run = !S.run; setBtn('b-run', S.run); }
$('b-bike').addEventListener('click', toggleBike);
$('b-run').addEventListener('click', toggleRun);
$('b-jump').addEventListener('click', () => { S.jumpQueued = true; });
$('b-map').addEventListener('click', () => openMap());
$('minimap').addEventListener('click', () => openMap());
$('b-time').addEventListener('click', () => cycleTime());
$('b-menu').addEventListener('click', () => openPause());
$('b-roof').addEventListener('click', () => roofAction());
$('b-act').addEventListener('click', () => actAction());
$('b-tasks').addEventListener('click', () => openTasks());
function cycleTime() { const order = ['day', 'sunset', 'night']; applyTime(order[(order.indexOf(timeKey) + 1) % 3]); }
// keep HUD buttons from stealing keyboard focus (so Space doesn't re-click them)
document.querySelectorAll('#hud button').forEach((b) => b.addEventListener('mouseup', () => { b.blur(); canvas.focus({ preventScroll: true }); }));

// ------------------------------------------------------------------ toasts
const toastBox = $('toasts');
function toast(title, body = '', kicker = '') {
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = (kicker ? `<span class="k">${esc(kicker)}</span>` : '') + `<b>${esc(title)}</b>` + (body ? `<small>${esc(body)}</small>` : '');
  toastBox.appendChild(t);
  while (toastBox.children.length > 3) toastBox.firstChild.remove();
  setTimeout(() => { t.style.transition = 'opacity .5s'; t.style.opacity = '0'; setTimeout(() => t.remove(), 520); }, kicker ? 4200 : 2200);
}

// ------------------------------------------------------------------ labels
const labelLayer = $('labels');
const labelItems = [];
for (const lm of LM) {
  const el = document.createElement('div');
  el.className = 'lbl';
  el.innerHTML = `<i style="background:${KIND_COL[lm.k] || '#fff'}"></i>${esc(lm.s || lm.n)}`;
  labelLayer.appendChild(el);
  labelItems.push({ el, x: lm.x, y: lm.lh, z: lm.z, lm, max: 260 });
}
for (const l of data.labels) {
  if (l.k === 'road') continue;
  const el = document.createElement('div');
  el.className = 'lbl minor';
  el.textContent = l.n;
  labelLayer.appendChild(el);
  labelItems.push({ el, x: l.x, y: 3.2, z: l.z, lm: null, max: 70 });
}
const meLabel = document.createElement('div');
meLabel.className = 'lbl me';
labelLayer.appendChild(meLabel);
const v3 = new THREE.Vector3();
function updateLabels() {
  const w = window.innerWidth, h = window.innerHeight;
  const active = S.labels && (S.mode === 'play');
  const vis = [];
  if (active) {
    for (const it of labelItems) {
      const d = Math.hypot(it.x - camera.position.x, it.z - camera.position.z);
      const lim = it.max * (S.camDist > 40 ? 2 : 1);
      if (d > lim) continue;
      v3.set(it.x, it.y, it.z).project(camera);
      if (v3.z > 1 || v3.x < -1.1 || v3.x > 1.1 || v3.y < -1.1 || v3.y > 1.1) continue;
      vis.push({ it, d, sx: (v3.x * 0.5 + 0.5) * w, sy: (-v3.y * 0.5 + 0.5) * h });
    }
    vis.sort((a, b) => a.d - b.d);
  }
  const shown = new Set();
  const placed = [];
  for (const v of vis) {
    if (shown.size >= 10) break;
    // simple declutter
    if (placed.some((p) => Math.abs(p[0] - v.sx) < 90 && Math.abs(p[1] - v.sy) < 26)) continue;
    placed.push([v.sx, v.sy]);
    shown.add(v.it);
    const sc = clamp(1.15 - v.d / 700, 0.7, 1.05);
    v.it.el.style.display = 'block';
    v.it.el.style.transform = `translate(-50%,-100%) translate(${v.sx.toFixed(1)}px,${v.sy.toFixed(1)}px) scale(${sc.toFixed(3)})`;
    if (v.it.lm) v.it.el.classList.toggle('found', S.found.has(v.it.lm.id));
  }
  for (const it of labelItems) if (!shown.has(it)) it.el.style.display = 'none';
  // name tag
  if (active && look.name && S.camDist < 30) {
    v3.set(S.pos.x, S.pos.y + 2.25, S.pos.z).project(camera);
    if (v3.z < 1) {
      meLabel.textContent = look.name;
      meLabel.style.display = 'block';
      meLabel.style.transform = `translate(-50%,-100%) translate(${((v3.x * 0.5 + 0.5) * w).toFixed(1)}px,${((-v3.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
      return;
    }
  }
  meLabel.style.display = 'none';
}

// ------------------------------------------------------------------ discovery / location
function distToLandmark(lm, x, z) {
  if (lm.g) return pointInRing(x, z, lm.g) ? 0 : distToRing(x, z, lm.g);
  return Math.hypot(lm.x - x, lm.z - z);
}
function updateProgress() {
  $('progress').textContent = `🧭 ${S.found.size}/${LM.length} explored`;
}
let lastWhere = '';
let roofCandidate = null;
function checkPlaces() {
  const x = S.pos.x, z = S.pos.z;
  let near = null, nd = Infinity;
  roofCandidate = null;
  for (const lm of LM) {
    const d = distToLandmark(lm, x, z);
    if (d < nd) { nd = d; near = lm; }
    if (!S.found.has(lm.id) && d <= lm.r) {
      S.found.add(lm.id);
      store.set('found', [...S.found]);
      updateProgress(); setTimeout(() => game.checkTasks(), 0);
      toast(lm.n, lm.d, `Discovered · ${S.found.size}/${LM.length}`);
      if (S.found.size === LM.length) setTimeout(() => toast('You explored all of DTU! 🎓', 'Every spot on the map is ticked off. Legend.', 'Campus complete'), 1200);
    }
    if (lm.roof && !S.roof && d < 18) roofCandidate = lm;
  }
  const where = S.roof ? `📍 Roof of ${S.roof.lm.n}` : (near && nd < 45 ? `📍 ${near.n}` : '📍 Exploring DTU');
  if (where !== lastWhere) { $('where').textContent = where; lastWhere = where; }
  const rb = $('b-roof');
  if (S.roof) { rb.textContent = '🛗 Back down'; show(rb, true); }
  else if (roofCandidate) { rb.textContent = `🛗 Roof (${roofCandidate.s})`; rb.title = 'Take the lift to the roof (E)'; show(rb, true); }
  else show(rb, false);
}

// ------------------------------------------------------------------ teleport / roof
function fadeThen(fn) {
  const f = $('fade');
  f.style.opacity = '1';
  setTimeout(() => { fn(); f.style.opacity = '0'; }, 300);
}
function placePlayer(x, z, yaw) {
  const [fx, fz] = collider.findFree(x, z, 0.6);
  S.pos.set(fx, collider.groundAt(fx, fz), fz);
  S.vel.set(0, 0, 0); S.vy = 0;
  S.heading = yaw + Math.PI;
  S.camYaw = yaw;
  S.camDist = clamp(S.camDist, 9, 40);
  S.camPitch = 0.3;
  camTarget.copy(S.pos);
  snapCamera();
}
function teleportTo(lm) {
  game.cancel();
  fadeThen(() => {
    S.roof = null;
    placePlayer(lm.tp[0], lm.tp[1], lm.tp[2]);
    checkPlaces();
  });
}
function roofAction() {
  game.cancel();
  if (S.roof) {
    const lm = S.roof.lm;
    fadeThen(() => { S.roof = null; placePlayer(lm.tp[0], lm.tp[1], lm.tp[2]); checkPlaces(); });
  } else if (roofCandidate) {
    const lm = roofCandidate;
    fadeThen(() => {
      const b = data.buildings[lm.roof.i];
      S.roof = { lm, ring: b.p, h: lm.roof.h };
      S.pos.set(lm.roof.x, lm.roof.h, lm.roof.z);
      S.vel.set(0, 0, 0); S.vy = 0;
      S.camDist = Math.max(S.camDist, 10); S.camPitch = 0.35;
      camTarget.copy(S.pos);
      snapCamera();
      checkPlaces();
      toast(`Rooftop · ${lm.n}`, 'Eight floors up. Look around, then tap "Back down".');
      game.onRoof(lm.id);
    });
  }
}
function roofMove(px, pz, nx, nz) {
  const ok = (x, z) => pointInRing(x, z, S.roof.ring) && distToRing(x, z, S.roof.ring) > 0.8;
  if (ok(nx, nz)) return [nx, nz];
  if (ok(nx, pz)) return [nx, pz];
  if (ok(px, nz)) return [px, nz];
  return [px, pz];
}

// ------------------------------------------------------------------ simulation
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), want = new THREE.Vector3();
function stepPlayer(dt) {
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += joy.x; iz += joy.y;
  let mag = Math.min(1, Math.hypot(ix, iz));
  if (mag < 0.08) mag = 0;
  const running = S.run || keys.has('ShiftLeft') || keys.has('ShiftRight');
  const mode = S.bike ? 'bike' : running ? 'run' : 'walk';
  const vmax = S.bike ? 12 : running ? 8 : 4.2;
  fwd.set(-Math.sin(S.camYaw), 0, -Math.cos(S.camYaw));
  right.set(Math.cos(S.camYaw), 0, -Math.sin(S.camYaw));
  want.set(0, 0, 0);
  if (mag > 0) {
    want.addScaledVector(fwd, iz).addScaledVector(right, ix).normalize().multiplyScalar(vmax * mag);
    if (!S.moved) { S.moved = true; setTimeout(() => { $('help').style.opacity = '0'; }, 6000); }
  }
  S.vel.lerp(want, damp(S.bike ? 3.2 : 11, dt));
  const speed = Math.hypot(S.vel.x, S.vel.z);
  if (speed > 0.25) S.heading = lerpAngle(S.heading, Math.atan2(S.vel.x, S.vel.z), damp(S.bike ? 7 : 13, dt));

  // horizontal move with sub-steps so nothing tunnels through thin walls
  const dist = speed * dt;
  const n = Math.max(1, Math.ceil(dist / 0.2));
  const r = S.bike ? 0.55 : 0.35;
  const ox = S.pos.x, oz = S.pos.z;
  for (let i = 0; i < n; i++) {
    const nx = S.pos.x + (S.vel.x * dt) / n, nz = S.pos.z + (S.vel.z * dt) / n;
    let res;
    if (S.roof) res = roofMove(S.pos.x, S.pos.z, nx, nz);
    else {
      res = collider.move(S.pos.x, S.pos.z, nx, nz, r);
      const g = collider.groundAt(res[0], res[1]);
      if (g - S.pos.y > 0.55) res = [S.pos.x, S.pos.z]; // too tall to step up
    }
    S.pos.x = res[0]; S.pos.z = res[1];
  }
  game.addMove(Math.hypot(S.pos.x - ox, S.pos.z - oz), mode);
  // vertical
  const ground = S.roof ? S.roof.h : collider.groundAt(S.pos.x, S.pos.z);
  if (S.jumpQueued && S.grounded) { S.vy = S.bike ? 5 : 6.2; S.grounded = false; game.onJump(); }
  S.jumpQueued = false;
  S.vy -= 20 * dt;
  S.pos.y += S.vy * dt;
  if (S.pos.y <= ground) { S.pos.y = ground; S.vy = 0; S.grounded = true; }
  else if (S.pos.y - ground > 0.05) S.grounded = false;
  hero.animate(dt, speed, mode, !S.grounded && S.pos.y - ground > 0.15);
}

function snapCamera() {
  computeCamDesired(camPos);
  camera.position.copy(camPos);
  camera.lookAt(camTarget.x, camTarget.y + 1.4, camTarget.z);
}
function computeCamDesired(out) {
  const cp = Math.cos(S.camPitch), sp = Math.sin(S.camPitch);
  out.set(camTarget.x + Math.sin(S.camYaw) * cp * S.camDist, camTarget.y + 1.4 + sp * S.camDist, camTarget.z + Math.cos(S.camYaw) * cp * S.camDist);
  const g = S.roof ? S.roof.h : collider.groundAt(out.x, out.z);
  if (out.y < g + 0.5) out.y = g + 0.5;
  return out;
}

const desired = new THREE.Vector3();
let menuT = 0;
function updateCamera(dt) {
  if (S.mode === 'menu') {
    menuT += dt * 0.035;
    desired.set(Math.cos(menuT) * 560, 260, Math.sin(menuT) * 560 + 40);
    camPos.lerp(desired, damp(1.5, dt));
    camera.position.copy(camPos);
    camera.lookAt(0, 0, 40);
    return;
  }
  if (S.mode === 'custom') {
    const hx = Math.sin(S.heading), hz = Math.cos(S.heading);
    desired.set(S.pos.x + hx * 4.1 - hz * 0.9, S.pos.y + 1.5, S.pos.z + hz * 4.1 + hx * 0.9);
    camPos.lerp(desired, damp(3, dt));
    camera.position.copy(camPos);
    camera.lookAt(S.pos.x - hz * 0.5, S.pos.y + 1.05, S.pos.z + hx * 0.5);
    return;
  }
  camTarget.lerp(S.pos, damp(S.flyIn > 0 ? 4 : 18, dt));
  computeCamDesired(desired);
  camPos.lerp(desired, damp(S.flyIn > 0 ? 2.4 : 16, dt));
  if (S.flyIn > 0) S.flyIn -= dt;
  camera.position.copy(camPos);
  camera.lookAt(camTarget.x, camTarget.y + 1.4, camTarget.z);
}

function updateSun() {
  const span = clamp(S.mode === 'menu' ? 700 : S.camDist * 2.2 + 60, 80, 700);
  const c = S.mode === 'menu' ? new THREE.Vector3(0, 0, 40) : S.pos;
  sun.position.set(c.x + sunDir.x * 400, sunDir.y * 400, c.z + sunDir.z * 400);
  sun.target.position.set(c.x, 0, c.z);
  const sc = sun.shadow.camera;
  if (sc.right !== span) {
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 10; sc.far = 1200;
    sc.updateProjectionMatrix();
  }
}

// ------------------------------------------------------------------ minimap
const raster = makeRaster(data, 1, 260);
const mm = $('minimap'), mg = mm.getContext('2d');
function drawMinimap() {
  const W = mm.width, R = W / 2;
  const view = 170; // metres shown across radius
  const s = R / view;
  mg.save();
  mg.clearRect(0, 0, W, W);
  mg.beginPath(); mg.arc(R, R, R, 0, Math.PI * 2); mg.clip();
  mg.fillStyle = '#e9e2d4'; mg.fillRect(0, 0, W, W);
  const sx = (S.pos.x - raster.x0 - view) * raster.scale, sz = (S.pos.z - raster.z0 - view) * raster.scale;
  mg.imageSmoothingEnabled = true;
  mg.drawImage(raster.canvas, sx, sz, (view * 2) * raster.scale, (view * 2) * raster.scale, 0, 0, W, W);
  for (const lm of LM) {
    const px = R + (lm.x - S.pos.x) * s, py = R + (lm.z - S.pos.z) * s;
    if (Math.hypot(px - R, py - R) > R - 6) continue;
    mg.beginPath(); mg.arc(px, py, S.found.has(lm.id) ? 7 : 6, 0, Math.PI * 2);
    mg.fillStyle = S.found.has(lm.id) ? KIND_COL[lm.k] : 'rgba(255,255,255,0.9)';
    mg.fill(); mg.lineWidth = 2.5; mg.strokeStyle = 'rgba(20,20,30,0.8)'; mg.stroke();
  }
  game.drawRoute(mg, (x, z) => [R + (x - S.pos.x) * s, R + (z - S.pos.z) * s], R - 12, R, R);
  // view cone
  const cy = S.camYaw;
  mg.beginPath(); mg.moveTo(R, R);
  mg.arc(R, R, 60, Math.atan2(-Math.cos(cy), -Math.sin(cy)) - 0.5, Math.atan2(-Math.cos(cy), -Math.sin(cy)) + 0.5);
  mg.closePath(); mg.fillStyle = 'rgba(255,255,255,0.28)'; mg.fill();
  drawArrow(mg, R, R, S.heading, 15);
  mg.restore();
  // N marker
  mg.fillStyle = 'rgba(11,13,28,.85)'; mg.beginPath(); mg.arc(R, 20, 15, 0, Math.PI * 2); mg.fill();
  mg.fillStyle = '#fff'; mg.font = '700 17px system-ui, sans-serif'; mg.textAlign = 'center'; mg.textBaseline = 'middle'; mg.fillText('N', R, 21);
}

// ------------------------------------------------------------------ full map
const bm = $('bigmap'), bg = bm.getContext('2d');
const mapView = { cx: 0, cz: 0, s: 1, sel: null };
function sizeBigMap() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  bm.width = Math.round(window.innerWidth * dpr);
  bm.height = Math.round(window.innerHeight * dpr);
  return dpr;
}
function fitMap() {
  const xs = data.boundary.map((p) => p[0]), zs = data.boundary.map((p) => p[1]);
  const minx = Math.min(...xs), maxx = Math.max(...xs), minz = Math.min(...zs), maxz = Math.max(...zs);
  mapView.cx = (minx + maxx) / 2; mapView.cz = (minz + maxz) / 2;
  const pad = 70;
  mapView.s = Math.min((window.innerWidth - pad) / (maxx - minx), (window.innerHeight - pad * 2.2) / (maxz - minz));
}
function mapT() {
  const w = window.innerWidth, h = window.innerHeight;
  return (x, z) => [w / 2 + (x - mapView.cx) * mapView.s, h / 2 + (z - mapView.cz) * mapView.s];
}
function drawBigMap() {
  const dpr = bm.width / window.innerWidth;
  bg.setTransform(dpr, 0, 0, dpr, 0, 0);
  const T = mapT();
  drawCampus(bg, T, mapView.s, data);
  // pins
  for (const lm of LM) {
    const [px, py] = T(lm.x, lm.z);
    const f = S.found.has(lm.id), sel = mapView.sel === lm;
    bg.beginPath(); bg.arc(px, py, sel ? 11 : 8, 0, Math.PI * 2);
    bg.fillStyle = f ? KIND_COL[lm.k] : '#ffffff';
    bg.fill(); bg.lineWidth = sel ? 3.5 : 2.5; bg.strokeStyle = sel ? '#0b0d1c' : 'rgba(20,20,30,.85)'; bg.stroke();
    if (f) { bg.fillStyle = '#0b0d1c'; bg.font = '700 10px system-ui,sans-serif'; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillText('✓', px, py + 0.5); }
  }
  // names when zoomed in enough
  if (mapView.s > 0.9) {
    bg.font = '600 12px system-ui,sans-serif'; bg.textAlign = 'left'; bg.textBaseline = 'middle';
    for (const lm of LM) {
      const [px, py] = T(lm.x, lm.z);
      const t = lm.s || lm.n;
      bg.lineWidth = 3; bg.strokeStyle = 'rgba(255,255,255,.9)'; bg.strokeText(t, px + 12, py);
      bg.fillStyle = '#1b1b25'; bg.fillText(t, px + 12, py);
    }
  }
  game.drawRoute(bg, T);
  const [mx, my] = T(S.pos.x, S.pos.z);
  drawArrow(bg, mx, my, S.heading, 13);
}
function buildLegend() {
  const names = { academic: 'Academic', hostel: 'Hostels', food: 'Food', sport: 'Sports', spot: 'Hangouts' };
  $('legend').innerHTML = Object.entries(names).map(([k, n]) => `<span><i style="background:${KIND_COL[k]}"></i>${n}</span>`).join('') +
    '<span><i style="background:#fff;border:1px solid #333"></i>Not yet visited</span>';
}
function buildSelect() {
  const sel = $('m-select');
  const groups = { gate: 'Entrance', academic: 'Academic', hostel: 'Hostels', food: 'Food', sport: 'Sports', spot: 'Hangouts' };
  let html = '<option value="">Jump to a place…</option>';
  for (const [k, g] of Object.entries(groups)) {
    const items = LM.filter((l) => l.k === k);
    if (!items.length) continue;
    html += `<optgroup label="${g}">` + items.map((l) => `<option value="${l.id}">${S.found.has(l.id) ? '✓ ' : ''}${esc(l.n)}</option>`).join('') + '</optgroup>';
  }
  sel.innerHTML = html;
}
function selectPlace(lm, center) {
  mapView.sel = lm;
  const card = $('placecard');
  if (!lm) { show(card, false); drawBigMap(); return; }
  if (center) { mapView.cx = lm.x; mapView.cz = lm.z; mapView.s = Math.max(mapView.s, 1.4); }
  const f = S.found.has(lm.id);
  card.innerHTML = `<h3>${esc(lm.n)}</h3><p>${esc(lm.d)}${f ? '' : ' <i>(not visited yet)</i>'}</p>` +
    `<div class="acts"><button id="pc-go" class="primary">Teleport here</button><button id="pc-x">Close</button></div>`;
  show(card, true);
  $('pc-go').onclick = () => { closeMap(); teleportTo(lm); };
  $('pc-x').onclick = () => selectPlace(null);
  drawBigMap();
}
$('m-select').addEventListener('change', (e) => {
  const lm = LMById[e.target.value];
  if (lm) selectPlace(lm, true);
  e.target.value = '';
});
$('m-close').addEventListener('click', () => closeMap());
$('m-me').addEventListener('click', () => { mapView.cx = S.pos.x; mapView.cz = S.pos.z; mapView.s = Math.max(mapView.s, 1.4); drawBigMap(); });
// pan / zoom / tap on the big map
const mp = new Map();
let mpPinch = null, mpMoved = 0;
bm.addEventListener('pointerdown', (e) => {
  bm.setPointerCapture(e.pointerId);
  mp.set(e.pointerId, { x: e.clientX, y: e.clientY });
  mpMoved = 0;
  if (mp.size === 2) { const [a, b] = [...mp.values()]; mpPinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: mapView.s }; }
});
bm.addEventListener('pointermove', (e) => {
  const p = mp.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  mpMoved += Math.abs(dx) + Math.abs(dy);
  if (mpPinch && mp.size >= 2) {
    const [a, b] = [...mp.values()];
    mapView.s = clamp(mpPinch.s * Math.hypot(a.x - b.x, a.y - b.y) / mpPinch.d, 0.3, 6);
  } else if (mp.size === 1) {
    mapView.cx -= dx / mapView.s; mapView.cz -= dy / mapView.s;
  }
  drawBigMap();
});
const mpEnd = (e) => {
  const was = mp.has(e.pointerId);
  mp.delete(e.pointerId);
  if (mp.size < 2) mpPinch = null;
  if (was && e.type === 'pointerup' && mpMoved < 8 && mp.size === 0) {
    const T = mapT();
    let best = null, bd = 26;
    for (const lm of LM) { const [px, py] = T(lm.x, lm.z); const d = Math.hypot(px - e.clientX, py - e.clientY); if (d < bd) { bd = d; best = lm; } }
    selectPlace(best);
  }
};
bm.addEventListener('pointerup', mpEnd);
bm.addEventListener('pointercancel', mpEnd);
bm.addEventListener('wheel', (e) => {
  e.preventDefault();
  const T = mapT();
  const before = [(e.clientX - window.innerWidth / 2) / mapView.s + mapView.cx, (e.clientY - window.innerHeight / 2) / mapView.s + mapView.cz];
  mapView.s = clamp(mapView.s * Math.exp(-e.deltaY * 0.0015), 0.3, 6);
  mapView.cx = before[0] - (e.clientX - window.innerWidth / 2) / mapView.s;
  mapView.cz = before[1] - (e.clientY - window.innerHeight / 2) / mapView.s;
  void T;
  drawBigMap();
}, { passive: false });

function openMap() {
  if (S.mode !== 'play') return;
  S.mode = 'map';
  keys.clear(); joyEnd();
  sizeBigMap(); fitMap(); buildSelect(); buildLegend();
  mapView.sel = null; show($('placecard'), false);
  show($('mapscreen'));
  drawBigMap();
}
function closeMap() {
  show($('mapscreen'), false);
  S.mode = 'play';
}
window.addEventListener('resize', () => { if (S.mode === 'map') { sizeBigMap(); drawBigMap(); } });

// ------------------------------------------------------------------ pause + settings
function segButtons(el, opts, cur, onPick) {
  el.innerHTML = '';
  for (const [val, label] of opts) {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = val === cur ? 'on' : '';
    b.onclick = () => onPick(val);
    el.appendChild(b);
  }
}
function syncSettings() {
  segButtons($('s-quality'), [['low', 'Low'], ['medium', 'Med'], ['high', 'High']], quality, (v) => applyQuality(v));
  segButtons($('s-time'), [['day', '☀️'], ['sunset', '🌇'], ['night', '🌙']], timeKey, (v) => applyTime(v));
  segButtons($('s-labels'), [[true, 'On'], [false, 'Off']], S.labels, (v) => { S.labels = v; store.set('labels', v); syncSettings(); });
}
function openPause() {
  if (S.mode !== 'play') return;
  S.mode = 'pause'; keys.clear(); joyEnd();
  syncSettings();
  show($('pause'));
}
function resume() { show($('pause'), false); S.mode = 'play'; canvas.focus({ preventScroll: true }); }
$('p-resume').onclick = resume;
$('p-custom').onclick = () => { show($('pause'), false); openCustom('play'); };
$('p-title').onclick = () => { show($('pause'), false); toTitle(); };
$('s-reset').onclick = () => {
  S.found.clear(); store.set('found', []); updateProgress(); game.reset();
  $('s-reset').textContent = 'Progress reset ✓';
  setTimeout(() => { $('s-reset').textContent = 'Reset all progress'; }, 1800);
};

// ------------------------------------------------------------------ customizer
let customReturn = 'menu';
function renderCustom() {
  $('c-name').value = look.name || '';
  document.querySelectorAll('#custom [data-k]').forEach((el) => {
    const k = el.dataset.k;
    el.innerHTML = '';
    if (el.classList.contains('sw')) {
      for (const c of OPTIONS[k]) {
        const b = document.createElement('button');
        b.style.background = c;
        b.setAttribute('aria-label', `${k} ${c}`);
        if (look[k] === c) b.className = 'on';
        b.onclick = () => { look[k] = c; saveLook(); renderCustom(); };
        el.appendChild(b);
      }
    } else {
      const opts = k === 'bag' ? [[true, 'Yes'], [false, 'No']] :
        OPTIONS[k].map((v) => [v, { short: 'Short', long: 'Long', bun: 'Bun', cap: 'Cap', buzz: 'Buzz', tee: 'T-shirt', hoodie: 'Hoodie', kurta: 'Kurta' }[v] || v]);
      for (const [v, label] of opts) {
        const b = document.createElement('button');
        b.textContent = label;
        if (look[k] === v) b.className = 'on';
        b.onclick = () => { look[k] = v; saveLook(); renderCustom(); };
        el.appendChild(b);
      }
    }
  });
}
function saveLook() {
  hero.setLook(look);
  store.set('look', look);
}
$('c-name').addEventListener('input', (e) => {
  look.name = e.target.value.replace(/[<>]/g, '').slice(0, 18);
  store.set('look', look);
});
function customViewOffset(on) {
  const w = window.innerWidth, h = window.innerHeight;
  viewOffsetOn = on;
  if (!on) { camera.clearViewOffset(); return; }
  if (w > 700) camera.setViewOffset(w, h, Math.min(400, w) / 2, 0, w, h);
  else camera.setViewOffset(w, h, 0, h * 0.27, w, h);
}
function openCustom(from) {
  customReturn = from;
  customViewOffset(true);
  show($('menu'), false); show($('hud'), false);
  S.mode = 'custom';
  renderCustom();
  show($('custom'));
}
function closeCustom() {
  show($('custom'), false);
  customViewOffset(false);
  if (customReturn === 'play') startPlay(false); else toTitle();
}
$('c-back').onclick = () => closeCustom();
$('c-play').onclick = () => { show($('custom'), false); customViewOffset(false); startPlay(customReturn !== 'play'); };

// ------------------------------------------------------------------ flow
function toTitle() {
  S.mode = 'menu';
  show($('hud'), false); show($('custom'), false); show($('mapscreen'), false); show($('pause'), false); show($('tasks'), false);
  game.cancel(true);
  show($('menu'));
  updateLabels();
}
function startPlay(flyIn) {
  show($('menu'), false); show($('custom'), false);
  show($('hud'));
  if (flyIn) S.flyIn = 2.2;
  S.mode = 'play';
  updateProgress();
  checkPlaces();
  canvas.focus({ preventScroll: true });
  if (!store.get('welcomed', false)) {
    store.set('welcomed', true);
    setTimeout(() => toast('Welcome to DTU! 👋', isTouch ? 'Drag the left side to walk, drag the right side to look around. Visit every spot on the map.' :
      'WASD to walk, drag to look. Find all the spots on the map.'), 900);
  }
}
$('m-play').onclick = () => startPlay(true);
$('m-custom').onclick = () => openCustom('menu');

// ------------------------------------------------------------------ loop
let last = performance.now(), placeT = 0, mmT = 0, fps = 60, simTime = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  fps += ((dt > 0 ? 1 / dt : 60) - fps) * 0.05;
  if (S.mode === 'play') { stepPlayer(dt); simTime += dt; }
  else if (S.mode === 'custom') { S.heading += dt * 0.5; hero.animate(dt, 0, 'walk', false); }
  else hero.animate(dt, 0, 'walk', false);
  hero.root.position.copy(S.pos);
  hero.root.rotation.y = S.heading;
  updateCamera(dt);
  updateSun();
  const jet = world.userData.fountainJet;
  if (jet) jet.scale.y = 1 + Math.sin(now * 0.006) * 0.08;
  if (S.mode === 'play') {
    placeT += dt; mmT += dt;
    if (placeT > 0.2) { placeT = 0; checkPlaces(); }
    if (mmT > 1 / 30) { mmT = 0; drawMinimap(); }
  }
  game.update(dt, S.mode === 'play');
  if (S.mode === 'play') updateAct();
  updateLabels();
  renderer.render(scene, camera);
}

canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  $('nogl').innerHTML = '<div><h2>Graphics paused</h2><p class="fine">The browser reset the 3D view. <button onclick="location.reload()">Reload</button></p></div>';
  show($('nogl'));
});

// ------------------------------------------------------------------ game layer (samosas, challenges, tasks, students)
const game = new Game({ data, store, scene, camera, collider, S, toast, $, getTime: () => timeKey });
let actChal = null;
function updateAct() {
  const b = $('b-act');
  if (game.active) { if (b.dataset.k !== 'quit') { b.dataset.k = 'quit'; b.textContent = '✕ Quit challenge'; } show(b, true); return; }
  const c = game.nearStart(S.pos);
  actChal = c;
  if (c) { if (b.dataset.k !== c.id) { b.dataset.k = c.id; b.textContent = `🏁 Start: ${c.n}`; b.title = 'Start challenge (E)'; } show(b, true); }
  else { b.dataset.k = ''; show(b, false); }
}
function actAction() {
  if (game.active) game.cancel();
  else if (actChal) game.start(actChal);
}
function openTasks() {
  if (S.mode !== 'play') return;
  S.mode = 'tasks'; keys.clear(); joyEnd();
  game.checkTasks();
  game.renderTasks($('tasks-body'), (c) => {
    closeTasks();
    game.cancel(true);
    fadeThen(() => {
      S.roof = null;
      const n = c.route[Math.min(1, c.route.length - 1)];
      placePlayer(c.start[0], c.start[1], Math.atan2(-(n[0] - c.start[0]), -(n[1] - c.start[1])));
      S.pos.x = c.start[0]; S.pos.z = c.start[1]; camTarget.copy(S.pos); snapCamera();
      checkPlaces();
    });
  });
  show($('tasks'));
}
function closeTasks() { show($('tasks'), false); S.mode = 'play'; canvas.focus({ preventScroll: true }); }
$('t-close').onclick = closeTasks;

// ------------------------------------------------------------------ boot
applyQuality(quality);
applyTime(timeKey);
resize();
updateProgress();
S.labels = store.get('labels', true);
renderer.compile(scene, camera);
requestAnimationFrame((t) => {
  last = t;
  requestAnimationFrame(frame);
  const ld = $('loading');
  ld.style.opacity = '0';
  setTimeout(() => ld.remove(), 520);
  show($('menu'));
});

// small debug/test hook (read-only use)
window.__dtu = { game, S, data, LM, collider, teleportTo: (id) => teleportTo(LMById[id]), get fps() { return fps; }, get simTime() { return simTime; }, renderer, camera };
