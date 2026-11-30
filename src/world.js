// Builds the 3D campus from campus.json (real OSM/Overture footprints, metres, x east / z south).
import * as THREE from 'three';

export const STYLE = {
  sand:      { wall: 0xe3c99c, roof: 0xbcae96 },
  sandstone: { wall: 0xc8826a, roof: 0xa98c7a },
  brick:     { wall: 0xad5f48, roof: 0x9d9187 },
  white:     { wall: 0xf3efe6, roof: 0xcac5bb },
  library:   { wall: 0xd49c76, roof: 0xb79f88 },
  shed:      { wall: 0xbfb5a4, roof: 0x9b958b },
  ctx:       { wall: 0xd7c9b8, roof: 0xb3a99c },
};
const CTX_WALLS = [0xd9cbbb, 0xcdbfae, 0xe2d4c0, 0xc8b8a4, 0xd6c3b7, 0xbfb2a2];

export const AREA_COLORS = {
  water: 0x4f8fc0, tennis: 0x3f7f63, basketball: 0xb86a3e, court: 0x6f9c7a, football: 0x5c9a3f,
  track: 0xb4513f, sportsground: 0x9fb46c, park: 0x86ad5c,
};

const FLOOR_H = 3.5;      // window texture: one row per floor
const BAY_W = 4.0;        // one window per 4 m of facade

// ---------------------------------------------------------------- helpers
function shapeFromRing(ring, holes = []) {
  const s = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  for (const h of holes) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  return s;
}

function flatGeometry(ring, holes, y) {
  const g = new THREE.ShapeGeometry(shapeFromRing(ring, holes));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

function mergeFlat(list) {
  // list of {geo, color}; returns one non-indexed geometry with vertex colours
  let count = 0;
  const parts = list.map(({ geo, color }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    count += g.attributes.position.count;
    return { g, color: new THREE.Color(color) };
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  let o = 0;
  for (const { g, color } of parts) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    for (let i = 0; i < n; i++) {
      nor[(o + i) * 3 + 1] = 1;
      col[(o + i) * 3] = color.r; col[(o + i) * 3 + 1] = color.g; col[(o + i) * 3 + 2] = color.b;
    }
    o += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

function overlayMaterial(props, layer) {
  return new THREE.MeshLambertMaterial({
    ...props, polygonOffset: true, polygonOffsetFactor: -1 - layer, polygonOffsetUnits: -2 - layer * 2,
  });
}

// Window/facade texture: a 4x4 block of bays x floors. White wall (tinted by vertex colour) with glass panes;
// the emissive twin lights only some windows so buildings look lived-in at night.
const GRID = 4;
function facadeTextures() {
  const T = 128, S = T * GRID;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lit = [];
  for (let i = 0; i < GRID * GRID; i++) lit.push(rnd() < 0.62 ? 0.55 + rnd() * 0.45 : 0);
  const make = (night) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = night ? '#000' : '#fff'; g.fillRect(0, 0, S, S);
    for (let fy = 0; fy < GRID; fy++) for (let bx = 0; bx < GRID; bx++) {
      const ox = bx * T, oy = fy * T;
      if (night) {
        const L = lit[fy * GRID + bx];
        if (L > 0) {
          const warm = 200 + Math.round(55 * L), mid = 160 + Math.round(60 * L);
          g.fillStyle = `rgb(${warm},${mid},${Math.round(90 + 40 * L)})`;
          g.fillRect(ox + 24, oy + 28, 80, 62);
        }
      } else {
        g.fillStyle = '#e8e2d8'; g.fillRect(ox + 20, oy + 24, 88, 70);
        g.fillStyle = (bx + fy) % 3 ? '#4d6377' : '#56708a'; g.fillRect(ox + 24, oy + 28, 80, 62);
        g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(ox + 24, oy + 28, 80, 20);
        g.fillStyle = '#e8e2d8'; g.fillRect(ox + 62, oy + 28, 4, 62);
        g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(ox, oy + T - 6, T, 6);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  return { map: make(false), glow: make(true) };
}

// ---------------------------------------------------------------- buildings
function buildBuildings(data) {
  const wallPos = [], wallNor = [], wallUv = [], wallCol = [];
  const roofPos = [], roofCol = [];
  const tmp = new THREE.Color();
  data.buildings.forEach((b, idx) => {
    const st = STYLE[b.s] || STYLE.sand;
    const wallHex = b.s === 'ctx' ? CTX_WALLS[idx % CTX_WALLS.length] : st.wall;
    const wc = new THREE.Color(wallHex);
    const rc = new THREE.Color(st.roof);
    const h = b.h, hw = b.h + (b.s === 'shed' ? 0 : 0.45);   // walls rise past the roof as a parapet
    const rings = [b.p, ...(b.o || [])];
    rings.forEach((ring, ri) => {
      // outer ring is stored clockwise in (x, z-south) => outward normal = (dz, -dx) rotated; compute per edge
      const n = ring.length;
      // signed area to get orientation
      let area = 0;
      for (let i = 0; i < n; i++) { const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % n]; area += x1 * z2 - x2 * z1; }
      // area > 0 => counter-clockwise in (x,z): outward normal of edge (dx,dz) is (dz,-dx) = -(-dz,dx)
      const sign = (area > 0 ? -1 : 1) * (ri === 0 ? 1 : -1);
      let u = 0;
      for (let i = 0; i < n; i++) {
        const [x1, z1] = ring[i], [x2, z2] = ring[(i + 1) % n];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;
        // outward normal (x,z): for area>0 in x/z space (clockwise when viewed from above with z south) normal = (-dz, dx)
        let nx = -dz / len * sign, nz = dx / len * sign;
        const u2 = u + len / (BAY_W * GRID);
        const v1 = hw / (FLOOR_H * GRID);
        const quad = [
          [x1, 0, z1, u, 0], [x2, 0, z2, u2, 0], [x2, hw, z2, u2, v1],
          [x1, 0, z1, u, 0], [x2, hw, z2, u2, v1], [x1, hw, z1, u, v1],
        ];
        // keep front-face winding consistent with the outward normal
        const flip = (nx * -dz + nz * dx) < 0;
        const order = flip ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
        for (const k of order) {
          const q = quad[k];
          wallPos.push(q[0], q[1], q[2]); wallNor.push(nx, 0, nz); wallUv.push(q[3], q[4]);
          wallCol.push(wc.r, wc.g, wc.b);
        }
        u = u2;
      }
    });
    // roof
    const contour = b.p.map(([x, z]) => new THREE.Vector2(x, z));
    const holes = (b.o || []).map(r => r.map(([x, z]) => new THREE.Vector2(x, z)));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, holes); } catch (e) { tris = []; }
    const all = contour.concat(...holes);
    for (const t of tris) {
      // ensure upward-facing winding (counter-clockwise seen from +y)
      const a = all[t[0]], b2 = all[t[1]], c = all[t[2]];
      const cross = (b2.x - a.x) * (c.y - a.y) - (b2.y - a.y) * (c.x - a.x);
      const tri = cross > 0 ? [a, c, b2] : [a, b2, c];
      for (const p of tri) { roofPos.push(p.x, h, p.y); roofCol.push(rc.r, rc.g, rc.b); }
    }
  });
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNor, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
  wallGeo.computeBoundingSphere();
  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  const rn = new Float32Array(roofPos.length);
  for (let i = 1; i < rn.length; i += 3) rn[i] = 1;
  roofGeo.setAttribute('normal', new THREE.BufferAttribute(rn, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roofCol, 3));
  roofGeo.computeBoundingSphere();
  return { wallGeo, roofGeo };
}

// ---------------------------------------------------------------- roads (ribbons with round joins)
function buildRibbons(lines, y) {
  const pos = [];
  const push = (x, z) => pos.push(x, y, z);
  for (const { p, w } of lines) {
    const r = w / 2;
    for (let i = 0; i < p.length - 1; i++) {
      const [x1, z1] = p[i], [x2, z2] = p[i + 1];
      const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const nx = -dz / len * r, nz = dx / len * r;
      // two triangles, wound to face +y
      push(x1 + nx, z1 + nz); push(x2 - nx, z2 - nz); push(x2 + nx, z2 + nz);
      push(x1 + nx, z1 + nz); push(x1 - nx, z1 - nz); push(x2 - nx, z2 - nz);
    }
    // round joins and caps
    const seg = r > 4 ? 14 : 10;
    for (let i = 0; i < p.length; i++) {
      const [cx, cz] = p[i];
      for (let k = 0; k < seg; k++) {
        const a1 = (k / seg) * Math.PI * 2, a2 = ((k + 1) / seg) * Math.PI * 2;
        push(cx, cz); push(cx + Math.cos(a2) * r, cz + Math.sin(a2) * r); push(cx + Math.cos(a1) * r, cz + Math.sin(a1) * r);
      }
    }
  }
  // fix winding: compute per-triangle and flip if facing down
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], az = pos[i + 2], bx = pos[i + 3], bz = pos[i + 5], cx = pos[i + 6], cz = pos[i + 8];
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (ny < 0) {
      for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const n = new Float32Array(pos.length);
  for (let i = 1; i < n.length; i += 3) n[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- boundary wall
function buildWall(boundary, gate) {
  const H = 2.3, T = 0.35;
  const pos = [], nor = [];
  const gx = gate.x, gz = gate.z, gap = gate.w / 2 + 2.2;
  const quad = (a, b, c, d, n) => { for (const p of [a, b, c, a, c, d]) { pos.push(...p); nor.push(...n); } };
  const n = boundary.length;
  for (let i = 0; i < n; i++) {
    let [x1, z1] = boundary[i], [x2, z2] = boundary[(i + 1) % n];
    const segs = [[x1, z1, x2, z2]];
    // cut a gap for the main gate
    const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
    const t = ((gx - x1) * dx + (gz - z1) * dz) / (len * len);
    const px = x1 + dx * t, pz = z1 + dz * t;
    if (t > 0 && t < 1 && Math.hypot(px - gx, pz - gz) < 3) {
      const t1 = t - gap / len, t2 = t + gap / len;
      segs.length = 0;
      if (t1 > 0) segs.push([x1, z1, x1 + dx * t1, z1 + dz * t1]);
      if (t2 < 1) segs.push([x1 + dx * t2, z1 + dz * t2, x2, z2]);
    }
    for (const [a1, b1, a2, b2] of segs) {
      const L = Math.hypot(a2 - a1, b2 - b1);
      if (L < 0.01) continue;
      const nx = -(b2 - b1) / L, nz = (a2 - a1) / L;
      const ox = nx * T / 2, oz = nz * T / 2;
      // both faces + top
      quad([a1 + ox, 0, b1 + oz], [a2 + ox, 0, b2 + oz], [a2 + ox, H, b2 + oz], [a1 + ox, H, b1 + oz], [nx, 0, nz]);
      quad([a2 - ox, 0, b2 - oz], [a1 - ox, 0, b1 - oz], [a1 - ox, H, b1 - oz], [a2 - ox, H, b2 - oz], [-nx, 0, -nz]);
      quad([a1 + ox, H, b1 + oz], [a2 + ox, H, b2 + oz], [a2 - ox, H, b2 - oz], [a1 - ox, H, b1 - oz], [0, 1, 0]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.computeBoundingSphere();
  return g;
}

function textCanvas(lines, w, h, bg, fg) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach(([txt, size, y, font]) => {
    g.font = `700 ${size}px ${font || 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'}`;
    g.fillText(txt, w / 2, y);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Main gate: two side piers + centre pier, a crossbeam with the university name.
function buildGate(gate) {
  const grp = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xf1ede6 });
  const accent = new THREE.MeshLambertMaterial({ color: 0xb9744f });
  const W = gate.w;
  const pier = new THREE.BoxGeometry(1.6, 5.7, 1.6);
  for (const off of [-W / 2 - 0.8, 0, W / 2 + 0.8]) {
    const m = new THREE.Mesh(pier, white);
    m.position.set(off, 2.85, 0);
    m.castShadow = m.receiveShadow = true;
    grp.add(m);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 2.2), accent);
    cap.position.set(off, 7.8, 0);
    grp.add(cap);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(W + 3.8, 1.9, 2.0), white);
  beam.position.set(0, 6.6, 0);
  beam.castShadow = true;
  grp.add(beam);
  const tex = textCanvas([
    ['दिल्ली प्रौद्योगिकी विश्वविद्यालय', 46, 40, '"Noto Sans Devanagari", "Nirmala UI", "Kohinoor Devanagari", "Mangal", sans-serif'],
    ['DELHI TECHNOLOGICAL UNIVERSITY', 44, 100],
  ], 1024, 140, '#f4efe7', '#7a2e1d');
  const signMat = new THREE.MeshBasicMaterial({ map: tex });
  for (const side of [1, -1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(W + 3.2, 1.6), signMat);
    sign.position.set(0, 6.6, 1.02 * side);
    if (side < 0) sign.rotation.y = Math.PI;
    grp.add(sign);
  }
  // orient: gate.a = direction along the boundary
  grp.position.set(gate.x, 0, gate.z);
  grp.rotation.y = -gate.a;
  return grp;
}

// OAT: stage + stepped seating tiers rising away from the stage.
function buildOAT(oat) {
  const grp = new THREE.Group();
  const stageMat = new THREE.MeshLambertMaterial({ color: 0xc9b79c });
  const seatMat = new THREE.MeshLambertMaterial({ color: 0xb8715a });
  const extrude = (ring, h, mat) => {
    const shape = shapeFromRing(ring);
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    grp.add(m);
  };
  extrude(oat.stage, 0.8, stageMat);
  for (const t of oat.tiers || []) extrude(t.p, t.h, seatMat);
  return grp;
}

// ---------------------------------------------------------------- trees (instanced)
function buildTrees(trees, quality) {
  const grp = new THREE.Group();
  const list = quality === 'low' ? trees.filter((_, i) => i % 2 === 0) : trees;
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.6, 5);
  trunkGeo.translate(0, 1.3, 0);
  const roundGeo = new THREE.IcosahedronGeometry(2.3, 0);
  roundGeo.scale(1, 0.85, 1);
  roundGeo.translate(0, 3.9, 0);
  const tallGeo = new THREE.ConeGeometry(1.5, 5.2, 7);
  tallGeo.translate(0, 4.6, 0);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6b4f3a });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, list.length);
  const roundList = list.filter(t => t[3] !== 3), tallList = list.filter(t => t[3] === 3);
  const rounds = new THREE.InstancedMesh(roundGeo, leafMat, Math.max(1, roundList.length));
  const talls = new THREE.InstancedMesh(tallGeo, leafMat, Math.max(1, tallList.length));
  rounds.count = roundList.length; talls.count = tallList.length;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const greens = [0x4d7a35, 0x5e8a3a, 0x3f6b30, 0x6b8f3f];
  const c = new THREE.Color();
  list.forEach((t, i) => {
    const sc = t[2];
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 2.399) % (Math.PI * 2));
    p.set(t[0], 0, t[1]); s.set(sc, sc, sc);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
  });
  roundList.forEach((t, i) => {
    const sc = t[2];
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i * 1.7) % 6.28);
    p.set(t[0], 0, t[1]); s.set(sc, sc * (0.9 + (i % 5) * 0.06), sc);
    m.compose(p, q, s);
    rounds.setMatrixAt(i, m);
    rounds.setColorAt(i, c.setHex(greens[(i * 7 + t[3]) % greens.length]));
  });
  tallList.forEach((t, i) => {
    const sc = t[2];
    p.set(t[0], 0, t[1]); s.set(sc, sc, sc); q.identity();
    m.compose(p, q, s);
    talls.setMatrixAt(i, m);
    talls.setColorAt(i, c.setHex(i % 2 ? 0x3d6a2e : 0x47763a));
  });
  for (const im of [trunks, rounds, talls]) {
    im.castShadow = true;
    im.receiveShadow = false;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    grp.add(im);
  }
  return grp;
}

// ---------------------------------------------------------------- sky dome
export function buildSky() {
  const g = new THREE.SphereGeometry(3500, 32, 16);
  const col = new Float32Array(g.attributes.position.count * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.setColors = (top, horizon, bottom) => {
    const t = new THREE.Color(top), h = new THREE.Color(horizon), b = new THREE.Color(bottom), c = new THREE.Color();
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 3500;
      if (y >= 0) c.copy(h).lerp(t, Math.pow(y, 0.6)); else c.copy(h).lerp(b, Math.min(1, -y * 4));
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.attributes.color.needsUpdate = true;
  };
  return mesh;
}

// ---------------------------------------------------------------- main entry
export function buildWorld(data, { quality = 'high' } = {}) {
  const root = new THREE.Group();
  const tex = facadeTextures();

  // ground outside campus (dusty Delhi beige) and campus lawn
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), new THREE.MeshLambertMaterial({ color: 0xc7b58f }));
  outside.rotation.x = -Math.PI / 2;
  outside.position.y = -0.05;
  outside.receiveShadow = true;
  root.add(outside);
  const lawn = new THREE.Mesh(flatGeometry(data.boundary, [], 0), overlayMaterial({ color: 0xa3b574 }, 0));
  lawn.receiveShadow = true;
  root.add(lawn);

  // land areas
  const areaParts = [];
  const order = ['sportsground', 'park', 'football', 'tennis', 'basketball', 'court', 'track'];
  const sorted = data.areas.filter(a => a.k !== 'water').sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k));
  sorted.forEach((a, i) => areaParts.push({ geo: flatGeometry(a.p, a.h || [], 0.02 + i * 0.0005), color: AREA_COLORS[a.k] || 0x88aa66 }));
  if (areaParts.length) {
    const areas = new THREE.Mesh(mergeFlat(areaParts), overlayMaterial({ vertexColors: true }, 1));
    areas.receiveShadow = true;
    root.add(areas);
  }
  // water
  const water = data.areas.filter(a => a.k === 'water');
  if (water.length) {
    const wm = new THREE.Mesh(mergeFlat(water.map(a => ({ geo: flatGeometry(a.p, a.h || [], 0.05), color: AREA_COLORS.water }))),
      new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: 0x99bbdd, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    wm.receiveShadow = true;
    root.add(wm);
    // stone edge around the lake
    const edge = new THREE.Mesh(buildRibbons(water.map(a => ({ p: [...a.p, a.p[0]], w: 1.6 })), 0.07),
      overlayMaterial({ color: 0xb9ab92 }, 3));
    root.add(edge);
  }

  // roads + paths
  const roads = data.roads.filter(r => r.k === 'road');
  const paths = data.roads.filter(r => r.k === 'path');
  const roadMesh = new THREE.Mesh(buildRibbons(roads, 0.1), overlayMaterial({ color: 0x66676b }, 4));
  roadMesh.receiveShadow = true;
  root.add(roadMesh);
  // kerb/footpath strip under campus roads (red sandstone), drawn slightly wider
  const kerb = new THREE.Mesh(buildRibbons(roads.filter(r => r.in).map(r => ({ p: r.p, w: r.w + 2.2 })), 0.08),
    overlayMaterial({ color: 0xb27a62 }, 2));
  kerb.receiveShadow = true;
  root.add(kerb);
  if (paths.length) {
    const pm = new THREE.Mesh(buildRibbons(paths, 0.12), overlayMaterial({ color: 0xb8826a }, 5));
    pm.receiveShadow = true;
    root.add(pm);
  }

  // buildings
  const { wallGeo, roofGeo } = buildBuildings(data);
  const wallMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: tex.map, emissive: 0x000000, emissiveMap: tex.glow, side: THREE.DoubleSide });
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.castShadow = walls.receiveShadow = true;
  const roofs = new THREE.Mesh(roofGeo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  roofs.castShadow = roofs.receiveShadow = true;
  root.add(walls, roofs);

  const wall = new THREE.Mesh(buildWall(data.boundary, data.gate),
    new THREE.MeshLambertMaterial({ color: 0xe0d6c4, side: THREE.DoubleSide }));
  wall.castShadow = wall.receiveShadow = true;
  root.add(wall);
  root.add(buildGate(data.gate));
  root.add(buildOAT(data.oat));

  // fountain at the roundabout
  const f = data.landmarks.find(l => l.id === 'fountain');
  if (f) {
    const fg = new THREE.Group();
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.7, 28), new THREE.MeshLambertMaterial({ color: 0xd8cfc0 }));
    basin.position.y = 0.35;
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.1, 28), new THREE.MeshPhongMaterial({ color: 0x5c9ccc, shininess: 80 }));
    pool.position.y = 0.66;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.5, 2.2, 12), new THREE.MeshLambertMaterial({ color: 0xe8e2d6 }));
    col.position.y = 1.4;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.6, 0.4, 20), new THREE.MeshLambertMaterial({ color: 0xe8e2d6 }));
    bowl.position.y = 2.5;
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.8, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xd9f0ff, transparent: true, opacity: 0.55 }));
    jet.position.y = 3.5;
    fg.add(basin, pool, col, bowl, jet);
    fg.traverse(o => { if (o.isMesh) o.castShadow = true; });
    fg.position.set(f.x, 0, f.z);
    fg.userData.jet = jet;
    root.add(fg);
    root.userData.fountainJet = jet;
  }

  root.add(buildTrees(data.trees, quality));
  return { root, wallMat };
}
