// Game layer: samosa collectibles, timed challenges, task list with credits + ranks, and students walking around.
import * as THREE from 'three';

const MEDAL = { gold: '🥇', silver: '🥈', bronze: '🥉', done: '✅' };
const MEDAL_ORDER = ['done', 'bronze', 'silver', 'gold'];
const MEDAL_COL = { gold: 0xffc94d, silver: 0xcfd6dd, bronze: 0xd08a52, done: 0x7fd38b, none: 0xff5a7a };
const RANKS = [[0, 'Fresher'], [60, 'Sophomore'], [150, 'Junior'], [260, 'Senior'], [380, 'Super Senior'], [470, 'DTU Legend']];
const LINES = [
  'Bhai, attendance short ho rahi hai 😭', 'Mic Mac chalein?', 'OAT pe milte hain, 6 baje.', 'Kal 9 baje ki class hai… SPS mein.',
  'Library mein seat mili kya?', 'Engifest kab hai is baar?', 'Placement season aa gaya yaar!', 'Hostel ka WiFi chal raha hai kya?',
  'Assignment submit kar diya?', 'Nescafe pe chai?', 'Cycle se chalo, jaldi pahunchenge.', 'Lake side kitna shaant hai na.',
  'End-sems ke liye notes hain kya?', 'Sports Complex mein match hai aaj.', 'Samose dhoondh rahe ho? Roads pe dekho 👀',
];
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class Game {
  constructor(ctx) {
    this.ctx = ctx;
    const { data, store, scene } = ctx;
    this.G = data.game;
    this.got = new Set(store.get('got', []).filter((i) => i < this.G.collect.length));
    this.best = store.get('best', {});
    this.stats = { walk: 0, bike: 0, jumps: 0, roofs: [], night: false, oatTop: false, talked: [], ...store.get('stats', {}) };
    this.doneTasks = new Set(store.get('tasks', []));
    this.active = null;
    this.saveT = 0;
    this.t = 0;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.buildCollectibles();
    this.buildBeacons();
    this.buildNPCs();
    this.tasks = this.defineTasks();
    this.refreshHUD();
  }

  // ---------------------------------------------------------------- collectibles
  buildCollectibles() {
    const g = new THREE.TetrahedronGeometry(0.55, 0);
    g.scale(1, 0.8, 0.7);
    this.samosa = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xf2b23e, emissive: 0x9a5a08, flatShading: true }), this.G.collect.length);
    this.samosa.castShadow = true;
    this.samosa.frustumCulled = false;
    this.group.add(this.samosa);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }

  updateCollectibles(pos) {
    const C = this.G.collect;
    for (let i = 0; i < C.length; i++) {
      const [x, y, z] = C[i];
      const has = this.got.has(i);
      if (!has && Math.abs(pos.x - x) < 2.2 && Math.abs(pos.z - z) < 2.2 && Math.abs(pos.y - y) < 2.6) {
        this.got.add(i);
        this.ctx.store.set('got', [...this.got]);
        this.ctx.toast(`🥟 Samosa ${this.got.size}/${C.length}`, this.got.size === C.length ? 'You found every samosa on campus!' : '');
        this.refreshHUD(); this.checkTasks();
      }
      const sc = this.got.has(i) ? 0.0001 : 1;
      this._q.setFromAxisAngle(this._up, this.t * 1.8 + i);
      this._p.set(x, y + 1.15 + Math.sin(this.t * 2.2 + i) * 0.15, z);
      this._s.set(sc, sc, sc);
      this.samosa.setMatrixAt(i, this._m.compose(this._p, this._q, this._s));
    }
    this.samosa.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- challenges
  buildBeacons() {
    this.beacons = [];
    const geo = new THREE.CylinderGeometry(1.1, 1.1, 9, 16, 1, true);
    geo.translate(0, 4.5, 0);
    for (const c of this.G.challenges) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, fog: false });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(c.start[0], 0, c.start[1]);
      this.group.add(m);
      this.beacons.push({ c, m });
    }
    const cg = new THREE.CylinderGeometry(6, 6, 16, 28, 1, true);
    cg.translate(0, 8, 0);
    this.cpMesh = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ color: 0x4fd1ff, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    this.cpMesh.visible = false;
    this.group.add(this.cpMesh);
    const ag = new THREE.ConeGeometry(0.28, 0.9, 10);
    ag.rotateX(Math.PI / 2);
    this.arrow = new THREE.Mesh(ag, new THREE.MeshBasicMaterial({ color: 0x4fd1ff, fog: false }));
    this.arrow.visible = false;
    this.group.add(this.arrow);
    this.colorBeacons();
  }

  colorBeacons() {
    for (const b of this.beacons) b.m.material.color.setHex(MEDAL_COL[(this.best[b.c.id] || {}).m || 'none']);
  }

  nearStart(pos) {
    if (this.active || this.ctx.S.roof) return null;
    for (const c of this.G.challenges) if (Math.hypot(pos.x - c.start[0], pos.z - c.start[1]) < 6) return c;
    return null;
  }

  start(c) {
    this.active = { c, i: 0, t: 0 };
    this.ctx.toast(`🏁 ${c.n}`, `${c.d} Gold: ${fmt(c.medals[0])}`, 'Challenge started');
    this.refreshHUD();
  }

  cancel(silent) {
    if (!this.active) return;
    const c = this.active.c;
    this.active = null;
    if (!silent) this.ctx.toast('Challenge cancelled', c.n);
    this.refreshHUD();
  }

  finish() {
    const { c, t } = this.active;
    const m = t <= c.medals[0] ? 'gold' : t <= c.medals[1] ? 'silver' : t <= c.medals[2] ? 'bronze' : 'done';
    const old = this.best[c.id];
    const better = !old || t < old.t;
    this.best[c.id] = { t: better ? +t.toFixed(1) : old.t, m: !old || MEDAL_ORDER.indexOf(m) > MEDAL_ORDER.indexOf(old.m) ? m : old.m };
    this.ctx.store.set('best', this.best);
    this.active = null;
    const next = m === 'gold' ? 'Top time!' : m === 'silver' ? `Gold needs ${fmt(c.medals[0])}.` : m === 'bronze' ? `Silver needs ${fmt(c.medals[1])}.` : `Bronze needs ${fmt(c.medals[2])}. Try cycling (B).`;
    this.ctx.toast(`${MEDAL[m]} ${c.n}: ${fmt(t)}`, `${better && old ? 'New personal best! ' : ''}${next}`, 'Challenge complete');
    this.colorBeacons(); this.refreshHUD(); this.checkTasks();
  }

  updateChallenge(dt, pos) {
    const a = this.active;
    for (const b of this.beacons) {
      b.m.visible = !a;
      b.m.material.opacity = 0.3 + Math.sin(this.t * 3) * 0.12;
    }
    if (!a) { this.cpMesh.visible = false; this.arrow.visible = false; return; }
    a.t += dt;
    const cp = a.c.cps[a.i];
    const d = Math.hypot(pos.x - cp[0], pos.z - cp[1]);
    if (d < 7 && !this.ctx.S.roof) {
      a.i++;
      if (a.i >= a.c.cps.length) { this.finish(); return; }
      this.ctx.toast(`Checkpoint ${a.i}/${a.c.cps.length}`, '');
    }
    const n = a.c.cps[a.i];
    const last = a.i === a.c.cps.length - 1;
    this.cpMesh.visible = true;
    this.cpMesh.position.set(n[0], 0, n[1]);
    this.cpMesh.material.color.setHex(last ? 0xffc94d : 0x4fd1ff);
    this.cpMesh.material.opacity = 0.24 + Math.sin(this.t * 4) * 0.08;
    this.arrow.visible = true;
    this.arrow.position.set(pos.x, pos.y + 2.75 + Math.sin(this.t * 5) * 0.06, pos.z);
    this.arrow.rotation.y = Math.atan2(n[0] - pos.x, n[1] - pos.z);
    this.arrow.material.color.setHex(last ? 0xffc94d : 0x4fd1ff);
    const el = this.ctx.$('chal');
    el.textContent = `⏱ ${fmt(a.t)} · ${a.i + 1}/${a.c.cps.length} · ${Math.round(Math.hypot(pos.x - n[0], pos.z - n[1]))} m`;
  }

  // minimap / map overlays. T: world (x,z) -> px
  drawRoute(g, T, clampR, cx, cy) {
    const a = this.active;
    if (a) {
      g.beginPath();
      a.c.route.forEach(([x, z], i) => { const [px, py] = T(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      g.lineWidth = 5; g.strokeStyle = 'rgba(30,150,255,0.85)'; g.lineJoin = 'round'; g.stroke();
      const n = a.c.cps[a.i];
      let [px, py] = T(n[0], n[1]);
      if (clampR) { const d = Math.hypot(px - cx, py - cy); if (d > clampR) { px = cx + (px - cx) / d * clampR; py = cy + (py - cy) / d * clampR; } }
      g.beginPath(); g.arc(px, py, 9, 0, Math.PI * 2); g.fillStyle = '#ffc94d'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#1b1b25'; g.stroke();
    } else {
      g.font = '18px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const c of this.G.challenges) {
        const [px, py] = T(c.start[0], c.start[1]);
        if (clampR && Math.hypot(px - cx, py - cy) > clampR) continue;
        g.fillText('🏁', px, py);
      }
    }
  }

  // ---------------------------------------------------------------- students walking around
  buildNPCs() {
    const { data } = this.ctx;
    const roads = data.roads.filter((r) => r.in && r.k === 'road').map((r) => {
      let L = 0; const cum = [0];
      for (let i = 1; i < r.p.length; i++) { L += Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); cum.push(L); }
      return { p: r.p, cum, L, w: r.w };
    }).filter((r) => r.L > 70).sort((a, b) => b.L - a.L);
    const N = Math.min(22, roads.length);
    this.npcs = [];
    let seed = 2026;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const r = roads[Math.floor((i / N) * roads.length)];
      this.npcs.push({ r, s: rnd() * r.L, dir: rnd() < 0.5 ? 1 : -1, v: 1.0 + rnd() * 0.5, side: rnd() < 0.5 ? 1 : -1, x: 0, z: 0, yaw: 0, talk: 0, cool: 0, ph: rnd() * 6 });
    }
    const lam = () => new THREE.MeshLambertMaterial({ color: 0xffffff });
    const mk = (geo) => { const im = new THREE.InstancedMesh(geo, lam(), N); im.castShadow = true; im.frustumCulled = false; this.group.add(im); return im; };
    const legs = new THREE.BoxGeometry(0.36, 0.86, 0.2); legs.translate(0, 0.43, 0);
    const torso = new THREE.BoxGeometry(0.48, 0.62, 0.27); torso.translate(0, 1.18, 0);
    const head = new THREE.SphereGeometry(0.17, 10, 8); head.translate(0, 1.7, 0);
    const hair = new THREE.SphereGeometry(0.182, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55); hair.translate(0, 1.7, -0.01);
    this.nLegs = mk(legs); this.nTorso = mk(torso); this.nHead = mk(head); this.nHair = mk(hair);
    const tops = [0x1f4e8c, 0x8c1d2f, 0x2f855a, 0xf0a04b, 0xf5f5f0, 0x6b46c1, 0x4fb3bf, 0x333333];
    const bots = [0x2d3748, 0x2a4d7a, 0x5a6474, 0x151515];
    const skins = [0xf1c79a, 0xe0ac69, 0xc68642, 0xa86b3c, 0x8d5524];
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      this.nTorso.setColorAt(i, c.setHex(tops[Math.floor(rnd() * tops.length)]));
      this.nLegs.setColorAt(i, c.setHex(bots[Math.floor(rnd() * bots.length)]));
      this.nHead.setColorAt(i, c.setHex(skins[Math.floor(rnd() * skins.length)]));
      this.nHair.setColorAt(i, c.setHex(rnd() < 0.8 ? 0x161616 : 0x3b2414));
    }
    this.bubble = document.createElement('div');
    this.bubble.className = 'lbl bubble';
    this.ctx.$('labels').appendChild(this.bubble);
    this.talking = null;
    this._v = new THREE.Vector3();
  }

  updateNPCs(dt, pos, playing) {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      n.cool -= dt;
      if (n.talk > 0) {
        n.talk -= dt;
        n.yaw = Math.atan2(pos.x - n.x, pos.z - n.z);
        if (n.talk <= 0 && this.talking === n) this.talking = null;
      } else {
        n.s += n.dir * n.v * dt;
        if (n.s > n.r.L) { n.s = n.r.L; n.dir = -1; } else if (n.s < 0) { n.s = 0; n.dir = 1; }
        const cum = n.r.cum; let k = 1;
        while (k < cum.length - 1 && cum[k] < n.s) k++;
        const a = n.r.p[k - 1], b = n.r.p[k], seg = cum[k] - cum[k - 1] || 1, f = (n.s - cum[k - 1]) / seg;
        const dx = (b[0] - a[0]) / seg, dz = (b[1] - a[1]) / seg, off = (n.r.w / 2 + 0.6) * n.side;
        const x = a[0] + (b[0] - a[0]) * f - dz * off, z = a[1] + (b[1] - a[1]) * f + dx * off;
        if (!this.ctx.collider.blocked(x, z)) { n.x = x; n.z = z; }
        n.yaw = Math.atan2(dx * n.dir, dz * n.dir);
        if (playing && n.cool <= 0 && !this.talking && !this.ctx.S.roof && Math.hypot(pos.x - n.x, pos.z - n.z) < 3.2) {
          n.talk = 3.8; n.cool = 25; this.talking = n;
          n.line = LINES[Math.floor(Math.random() * LINES.length)];
          if (!this.stats.talked.includes(i)) { this.stats.talked.push(i); this.saveStats(true); this.checkTasks(); }
        }
      }
      const bob = n.talk > 0 ? 0 : Math.abs(Math.sin(this.t * 6 + n.ph)) * 0.05;
      this._q.setFromAxisAngle(this._up, n.yaw);
      this._p.set(n.x, bob, n.z); this._s.set(1, 1, 1);
      this._m.compose(this._p, this._q, this._s);
      this.nLegs.setMatrixAt(i, this._m); this.nTorso.setMatrixAt(i, this._m); this.nHead.setMatrixAt(i, this._m); this.nHair.setMatrixAt(i, this._m);
    }
    for (const im of [this.nLegs, this.nTorso, this.nHead, this.nHair]) im.instanceMatrix.needsUpdate = true;
    const n = this.talking;
    if (n && playing) {
      this._v.set(n.x, 2.15, n.z).project(this.ctx.camera);
      if (this._v.z < 1) {
        this.bubble.textContent = n.line;
        this.bubble.style.display = 'block';
        this.bubble.style.transform = `translate(-50%,-100%) translate(${((this._v.x * 0.5 + 0.5) * window.innerWidth).toFixed(1)}px,${((-this._v.y * 0.5 + 0.5) * window.innerHeight).toFixed(1)}px)`;
        return;
      }
    }
    this.bubble.style.display = 'none';
  }

  // ---------------------------------------------------------------- tasks
  defineTasks() {
    const S = this.ctx.S, LM = this.ctx.data.landmarks.length, C = this.G.collect.length, CH = this.G.challenges;
    const medals = (min) => CH.filter((c) => this.best[c.id] && MEDAL_ORDER.indexOf(this.best[c.id].m) >= min).length;
    return [
      { id: 'ex5', n: 'Campus tour', d: 'Discover 5 places', cr: 10, f: () => [S.found.size, 5] },
      { id: 'ex15', n: 'Knows the shortcuts', d: 'Discover 15 places', cr: 20, f: () => [S.found.size, 15] },
      { id: 'exAll', n: 'Walking campus map', d: `Discover all ${LM} places`, cr: 50, f: () => [S.found.size, LM] },
      { id: 'sa10', n: 'Snack break', d: 'Collect 10 samosas', cr: 15, f: () => [this.got.size, 10] },
      { id: 'sa25', n: 'Samosa hunter', d: 'Collect 25 samosas', cr: 25, f: () => [this.got.size, 25] },
      { id: 'saAll', n: 'Canteen legend', d: `Collect all ${C} samosas`, cr: 50, f: () => [this.got.size, C] },
      { id: 'ch1', n: 'On the clock', d: 'Finish any challenge', cr: 15, f: () => [medals(0), 1] },
      { id: 'ch4', n: 'Always on time', d: 'Finish 4 challenges', cr: 30, f: () => [medals(0), 4] },
      { id: 'chAll', n: 'Timetable master', d: `Finish all ${CH.length} challenges`, cr: 40, f: () => [medals(0), CH.length] },
      { id: 'gold3', n: 'Gold standard', d: 'Earn 3 gold medals', cr: 40, f: () => [medals(3), 3] },
      { id: 'goldAll', n: 'Unbeatable', d: `Gold in all ${CH.length} challenges`, cr: 60, f: () => [medals(3), CH.length] },
      { id: 'walk', n: 'Leg day', d: 'Walk or run 2 km', cr: 15, f: () => [Math.floor(this.stats.walk), 2000], unit: 'm' },
      { id: 'bike', n: 'Cycle gang', d: 'Cycle 3 km', cr: 15, f: () => [Math.floor(this.stats.bike), 3000], unit: 'm' },
      { id: 'roofs', n: 'Top-floor view', d: 'Visit the roofs of Academic Blocks 3 and 4', cr: 20, f: () => [this.stats.roofs.length, 2] },
      { id: 'oat', n: 'Back-row seat', d: 'Climb to the top step of the OAT', cr: 15, f: () => [this.stats.oatTop ? 1 : 0, 1] },
      { id: 'night', n: 'Night owl', d: 'See the campus at night', cr: 10, f: () => [this.stats.night ? 1 : 0, 1] },
      { id: 'talk', n: 'Social butterfly', d: 'Walk up to 5 different students', cr: 15, f: () => [this.stats.talked.length, 5] },
      { id: 'jump', n: 'Warm-up', d: 'Jump 25 times', cr: 5, f: () => [this.stats.jumps, 25] },
    ];
  }

  credits() { return this.tasks.reduce((a, t) => a + (this.doneTasks.has(t.id) ? t.cr : 0), 0); }
  rank() { const c = this.credits(); let r = RANKS[0][1]; for (const [min, n] of RANKS) if (c >= min) r = n; return r; }

  checkTasks() {
    const before = this.rank();
    for (const t of this.tasks) {
      if (this.doneTasks.has(t.id)) continue;
      const [a, b] = t.f();
      if (a >= b) {
        this.doneTasks.add(t.id);
        this.ctx.toast(`${t.n} (+${t.cr} credits)`, t.d, 'Task complete');
      }
    }
    this.ctx.store.set('tasks', [...this.doneTasks]);
    const after = this.rank();
    if (after !== before) setTimeout(() => this.ctx.toast(`You are now a ${after}! 🎓`, `${this.credits()} credits earned.`, 'Rank up'), 1500);
    this.refreshHUD();
  }

  saveStats(now) {
    if (!now && this.saveT < 5) return;
    this.saveT = 0;
    this.ctx.store.set('stats', this.stats);
  }

  addMove(d, mode) { if (mode === 'bike') this.stats.bike += d; else this.stats.walk += d; }
  onJump() { this.stats.jumps++; }
  onRoof(id) { if (!this.stats.roofs.includes(id)) { this.stats.roofs.push(id); this.saveStats(true); this.checkTasks(); } }

  refreshHUD() {
    const $ = this.ctx.$;
    $('stat').textContent = `🥟 ${this.got.size}/${this.G.collect.length} · ⭐ ${this.credits()} · ${this.rank()}`;
    $('chal').classList.toggle('hidden', !this.active);
  }

  renderTasks(el, onGo) {
    const cr = this.credits(), total = this.tasks.reduce((a, t) => a + t.cr, 0);
    const nextRank = RANKS.find(([min]) => min > cr);
    let h = `<h2>${esc(this.rank())}</h2><p class="fine" style="margin:-8px 0 12px">⭐ ${cr}/${total} credits${nextRank ? ` · ${nextRank[0] - cr} more to become ${nextRank[1]}` : ' · top rank!'}</p>`;
    h += '<h3>Challenges</h3><p class="fine" style="margin:-6px 0 8px">Walk into a glowing beam (🏁 on the map) and press Start.</p>';
    for (const c of this.G.challenges) {
      const b = this.best[c.id];
      h += `<div class="trow"><div><b>${b ? MEDAL[b.m] + ' ' : ''}${esc(c.n)}</b><small>${esc(c.d)}</small><small>${c.len} m · 🥇 ${fmt(c.medals[0])} · 🥈 ${fmt(c.medals[1])} · 🥉 ${fmt(c.medals[2])}${b ? ` · best ${fmt(b.t)}` : ''}</small></div><button data-go="${c.id}">Go</button></div>`;
    }
    h += '<h3>Tasks</h3>';
    for (const t of this.tasks) {
      const [a, b] = t.f(); const done = this.doneTasks.has(t.id); const pct = Math.min(100, Math.round((a / b) * 100));
      h += `<div class="trow${done ? ' done' : ''}"><div><b>${done ? '✅ ' : ''}${esc(t.n)}</b><small>${esc(t.d)} · ${Math.min(a, b)}/${b}${t.unit ? ' ' + t.unit : ''}</small><i class="bar"><i style="width:${pct}%"></i></i></div><span class="cr">+${t.cr}</span></div>`;
    }
    el.innerHTML = h;
    el.querySelectorAll('[data-go]').forEach((btn) => { btn.onclick = () => onGo(this.G.challenges.find((c) => c.id === btn.dataset.go)); });
  }

  reset() {
    this.got.clear(); this.best = {}; this.doneTasks.clear();
    this.stats = { walk: 0, bike: 0, jumps: 0, roofs: [], night: false, oatTop: false, talked: [] };
    for (const k of ['got', 'best', 'tasks', 'stats']) this.ctx.store.set(k, k === 'best' || k === 'stats' ? (k === 'best' ? {} : this.stats) : []);
    this.active = null; this.colorBeacons(); this.refreshHUD();
  }

  update(dt, playing) {
    this.t += dt;
    const { S } = this.ctx, pos = S.pos;
    if (playing) {
      this.saveT += dt;
      this.updateCollectibles(pos);
      this.updateChallenge(dt, pos);
      if (!this.stats.night && this.ctx.getTime() === 'night') { this.stats.night = true; this.saveStats(true); this.checkTasks(); }
      if (!this.stats.oatTop && !S.roof && S.grounded && Math.abs(pos.y - this.G.oatTop) < 0.05 && this.ctx.collider.groundAt(pos.x, pos.z) >= this.G.oatTop - 0.01) {
        this.stats.oatTop = true; this.saveStats(true); this.checkTasks();
      }
      if (this.saveT >= 5) { this.saveStats(); this.checkTasks(); }
    }
    this.updateNPCs(dt, pos, playing);
  }
}
