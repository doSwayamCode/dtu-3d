// Low-poly student avatar + bicycle. Model faces +z.
import * as THREE from 'three';

export const OPTIONS = {
  skin: ['#f1c79a', '#e0ac69', '#c68642', '#a86b3c', '#8d5524', '#5c3a21'],
  hair: ['short', 'long', 'bun', 'cap', 'buzz'],
  hairColor: ['#141414', '#3b2414', '#6b4423', '#a0522d', '#c9b06b', '#9a9a9a'],
  topStyle: ['tee', 'hoodie', 'kurta'],
  top: ['#1f4e8c', '#8c1d2f', '#2f855a', '#f0a04b', '#f5f5f0', '#1a1a1a', '#6b46c1', '#4fb3bf'],
  bottom: ['#2d3748', '#2a4d7a', '#5a6474', '#d8c8a6', '#151515', '#f2f2ee'],
  shoes: ['#f4f4f4', '#151515', '#c53030', '#2b6cb0', '#d69e2e'],
};

export const DEFAULT_LOOK = {
  name: '', skin: '#c68642', hair: 'short', hairColor: '#141414', topStyle: 'tee',
  top: '#1f4e8c', bottom: '#2a4d7a', shoes: '#f4f4f4', bag: true,
};

const mat = (c) => new THREE.MeshLambertMaterial({ color: c });

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  return mesh;
}

function tube(a, b, r, m) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, 6);
  const mesh = new THREE.Mesh(g, m);
  mesh.position.copy(A).add(B).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  mesh.castShadow = true;
  return mesh;
}

export function buildBike() {
  const g = new THREE.Group();
  const frame = mat(0xc0392b), dark = mat(0x222222), metal = mat(0xb8bcc2);
  const wheels = [];
  for (const z of [-0.52, 0.52]) {
    const w = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.035, 6, 20), dark);
    tyre.rotation.y = Math.PI / 2;
    tyre.castShadow = true;
    w.add(tyre);
    for (let k = 0; k < 3; k++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.62, 0.012), metal);
      s.rotation.x = (k / 3) * Math.PI;
      w.add(s);
    }
    w.position.set(0, 0.36, z);
    g.add(w);
    wheels.push(w);
  }
  g.add(tube([0, 0.36, -0.52], [0, 0.34, 0], 0.025, frame));
  g.add(tube([0, 0.34, 0], [0, 0.88, -0.14], 0.03, frame));
  g.add(tube([0, 0.36, -0.52], [0, 0.88, -0.14], 0.022, frame));
  g.add(tube([0, 0.34, 0], [0, 0.92, 0.4], 0.03, frame));
  g.add(tube([0, 0.88, -0.14], [0, 0.92, 0.4], 0.026, frame));
  g.add(tube([0, 0.36, 0.52], [0, 1.02, 0.4], 0.024, metal));
  g.add(tube([-0.27, 1.06, 0.38], [0.27, 1.06, 0.38], 0.02, dark));
  g.add(box(0.14, 0.05, 0.26, dark, 0, 0.92, -0.16));
  g.userData.wheels = wheels;
  return g;
}

export class Character {
  constructor(look) {
    this.root = new THREE.Group();     // positioned/rotated by game
    this.body = new THREE.Group();     // offset for bike pose
    this.root.add(this.body);
    this.bike = buildBike();
    this.bike.visible = false;
    this.root.add(this.bike);
    this.phase = 0;
    this.setLook(look);
  }

  setLook(look) {
    this.look = { ...DEFAULT_LOOK, ...look };
    const L = this.look;
    // dispose old
    this.body.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    this.body.clear();
    const skin = mat(L.skin), top = mat(L.top), bottom = mat(L.bottom), shoes = mat(L.shoes), hair = mat(L.hairColor);
    const hip = 0.92;
    // legs
    this.legs = [];
    for (const sx of [-0.11, 0.11]) {
      const leg = new THREE.Group();
      leg.position.set(sx, hip, 0);
      leg.add(box(0.17, 0.86, 0.19, bottom, 0, -0.43, 0));
      leg.add(box(0.19, 0.11, 0.3, shoes, 0, -0.87, 0.05));
      this.body.add(leg);
      this.legs.push(leg);
    }
    // torso
    this.torso = new THREE.Group();
    this.torso.position.set(0, hip, 0);
    this.body.add(this.torso);
    this.torso.add(box(0.5, 0.64, 0.28, top, 0, 0.33, 0));
    if (L.topStyle === 'kurta') this.torso.add(box(0.53, 0.42, 0.31, top, 0, -0.14, 0));
    if (L.topStyle === 'hoodie') {
      this.torso.add(box(0.36, 0.17, 0.12, top, 0, 0.66, -0.15));
      this.torso.add(box(0.26, 0.14, 0.03, top, 0, 0.22, 0.15));
    }
    if (L.bag) this.torso.add(box(0.36, 0.44, 0.16, mat(0x2f2f35), 0, 0.33, -0.22));
    // neck + head
    this.torso.add(box(0.12, 0.1, 0.12, skin, 0, 0.7, 0));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 12), skin);
    head.position.set(0, 0.86, 0);
    head.castShadow = true;
    this.torso.add(head);
    const eye = mat(0x1a1a1a);
    for (const ex of [-0.06, 0.06]) this.torso.add(box(0.035, 0.035, 0.02, eye, ex, 0.88, 0.155));
    // hair
    if (L.hair !== 'cap') {
      const cover = L.hair === 'buzz' ? 0.5 : 0.56;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(L.hair === 'buzz' ? 0.17 : 0.178, 16, 10, 0, Math.PI * 2, 0, Math.PI * cover), hair);
      cap.position.set(0, 0.86, -0.008);
      cap.rotation.x = -0.25;
      cap.castShadow = true;
      this.torso.add(cap);
      if (L.hair === 'long') this.torso.add(box(0.32, 0.42, 0.08, hair, 0, 0.72, -0.13));
      if (L.hair === 'bun') {
        const bun = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), hair);
        bun.position.set(0, 1.0, -0.12);
        this.torso.add(bun);
      }
    } else {
      const capMat = mat(L.top === '#f5f5f0' ? '#8c1d2f' : '#f5f5f0');
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), capMat);
      cap.position.set(0, 0.88, 0);
      cap.castShadow = true;
      this.torso.add(cap);
      this.torso.add(box(0.22, 0.025, 0.17, capMat, 0, 0.89, 0.2));
      this.torso.add(box(0.3, 0.12, 0.06, hair, 0, 0.8, -0.13));
    }
    // arms
    this.arms = [];
    for (const sx of [-0.31, 0.31]) {
      const arm = new THREE.Group();
      arm.position.set(sx, hip + 0.6, 0);
      if (L.topStyle === 'tee') {
        arm.add(box(0.14, 0.24, 0.15, top, 0, -0.1, 0));
        arm.add(box(0.11, 0.38, 0.12, skin, 0, -0.38, 0));
      } else {
        arm.add(box(0.14, 0.6, 0.15, top, 0, -0.29, 0));
      }
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), skin);
      hand.position.set(0, -0.62, 0);
      arm.add(hand);
      this.body.add(arm);
      this.arms.push(arm);
    }
  }

  // speed in m/s, mode 'walk' | 'run' | 'bike', air: bool
  animate(dt, speed, mode, air) {
    const biking = mode === 'bike';
    this.bike.visible = biking;
    if (biking) {
      this.phase += dt * (speed * 1.1);
      this.body.position.set(0, 0.1, -0.12);
      this.torso.rotation.x = 0.32;
      const p = this.phase;
      this.legs[0].rotation.x = -1.05 + Math.sin(p) * 0.45;
      this.legs[1].rotation.x = -1.05 - Math.sin(p) * 0.45;
      for (const a of this.arms) { a.rotation.x = -1.05; a.position.z = 0.12; }
      for (const w of this.bike.userData.wheels) w.rotation.x += dt * speed / 0.36;
      return;
    }
    this.body.position.set(0, 0, 0);
    for (const a of this.arms) a.position.z = 0;
    if (air) {
      this.legs[0].rotation.x = -0.5; this.legs[1].rotation.x = 0.3;
      this.arms[0].rotation.x = -0.9; this.arms[1].rotation.x = 0.4;
      this.torso.rotation.x = 0.05;
      return;
    }
    if (speed > 0.15) {
      this.phase += dt * speed * (mode === 'run' ? 1.55 : 2.0);
      const amp = Math.min(1, speed / 4) * (mode === 'run' ? 0.85 : 0.6);
      const s = Math.sin(this.phase);
      this.legs[0].rotation.x = s * amp;
      this.legs[1].rotation.x = -s * amp;
      this.arms[0].rotation.x = -s * amp * 0.9;
      this.arms[1].rotation.x = s * amp * 0.9;
      this.torso.rotation.x = mode === 'run' ? 0.14 : 0.03;
      this.body.position.y = Math.abs(Math.cos(this.phase)) * (mode === 'run' ? 0.06 : 0.03);
    } else {
      this.phase += dt * 1.6;
      const k = Math.min(1, dt * 10);
      for (const l of this.legs) l.rotation.x += (0 - l.rotation.x) * k;
      for (const a of this.arms) a.rotation.x += (0 - a.rotation.x) * k;
      this.torso.rotation.x += (0 - this.torso.rotation.x) * k;
      this.body.position.y = Math.sin(this.phase) * 0.006;
    }
  }
}
