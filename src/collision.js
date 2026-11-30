// 2D collision against real building footprints, the lake and the campus wall.
const CELL = 16;
const key = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);

export function pointInRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], zi = ring[i][1], xj = ring[j][0], zj = ring[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function distToRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const d = segDist(x, z, ring[j][0], ring[j][1], ring[i][0], ring[i][1]);
    if (d < best) best = d;
  }
  return best;
}

function segDist(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1, dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function bbox(ring) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, z] of ring) { if (x < a) a = x; if (z < b) b = z; if (x > c) c = x; if (z > d) d = z; }
  return [a, b, c, d];
}

export class Collider {
  constructor(data) {
    this.segs = [];      // flat [x1,z1,x2,z2]
    this.polys = [];     // {outer, holes, bb}
    this.circles = [];   // [x,z,r]
    this.grid = new Map();
    this.boundary = data.boundary;
    this.boundaryBB = bbox(data.boundary);
    for (const b of data.buildings) if (b.in) this.addPoly(b.p, b.o || []);
    for (const a of data.areas) if (a.k === 'water') this.addPoly(a.p, a.h || []);
    this.addRingSegs(data.boundary);
    const f = data.landmarks.find(l => l.id === 'fountain');
    if (f) this.addCircle(f.x, f.z, data.fountainR || 4.6);
    // gate piers
    const g = data.gate, ca = Math.cos(g.a), sa = Math.sin(g.a);
    for (const off of [-g.w / 2 - 0.8, 0, g.w / 2 + 0.8]) this.addCircle(g.x + ca * off, g.z + sa * off, 1.15);
    // OAT stepped seating heights
    this.steps = [{ ring: data.oat.stage, h: data.oat.stageH || 0.8 }, ...data.oat.tiers.map(t => ({ ring: t.p, h: t.h }))];
    this.stepsBB = bbox(this.steps.flatMap(s => s.ring));
  }

  cellsFor(bb, cb) {
    const x0 = Math.floor(bb[0] / CELL), z0 = Math.floor(bb[1] / CELL), x1 = Math.floor(bb[2] / CELL), z1 = Math.floor(bb[3] / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = key(ix, iz);
      let c = this.grid.get(k);
      if (!c) { c = { s: [], p: [], c: [] }; this.grid.set(k, c); }
      cb(c);
    }
  }

  addRingSegs(ring) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const s = this.segs.length;
      this.segs.push([ring[j][0], ring[j][1], ring[i][0], ring[i][1]]);
      this.cellsFor(bbox([ring[j], ring[i]]), c => c.s.push(s));
    }
  }

  addPoly(outer, holes) {
    const idx = this.polys.length;
    const bb = bbox(outer);
    this.polys.push({ outer, holes, bb });
    this.cellsFor(bb, c => c.p.push(idx));
    this.addRingSegs(outer);
    for (const h of holes) this.addRingSegs(h);
  }

  addCircle(x, z, r) {
    const idx = this.circles.length;
    this.circles.push([x, z, r]);
    this.cellsFor([x - r, z - r, x + r, z + r], c => c.c.push(idx));
  }

  near(x, z, r, cb) {
    const seen = this._seen || (this._seen = new Set());
    seen.clear();
    const x0 = Math.floor((x - r) / CELL), z0 = Math.floor((z - r) / CELL), x1 = Math.floor((x + r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const c = this.grid.get(key(ix, iz));
      if (c) cb(c, seen);
    }
  }

  insideBoundary(x, z) {
    const b = this.boundaryBB;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
    return pointInRing(x, z, this.boundary);
  }

  insideSolid(x, z) {
    let hit = false;
    this.near(x, z, 0.01, (c, seen) => {
      if (hit) return;
      for (const pi of c.p) {
        if (seen.has('p' + pi)) continue;
        seen.add('p' + pi);
        const P = this.polys[pi];
        if (x < P.bb[0] || x > P.bb[2] || z < P.bb[1] || z > P.bb[3]) continue;
        if (pointInRing(x, z, P.outer) && !P.holes.some(h => pointInRing(x, z, h))) { hit = true; return; }
      }
      for (const ci of c.c) {
        const [cx, cz, cr] = this.circles[ci];
        if (Math.hypot(x - cx, z - cz) < cr) { hit = true; return; }
      }
    });
    return hit;
  }

  blocked(x, z) {
    return !this.insideBoundary(x, z) || this.insideSolid(x, z);
  }

  // Move from (px,pz) towards (nx,nz) keeping a circle of radius r clear of walls. Returns [x,z].
  move(px, pz, nx, nz, r) {
    let x = nx, z = nz;
    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      this.near(x, z, r + 0.5, (c, seen) => {
        for (const si of c.s) {
          if (seen.has(si)) continue;
          seen.add(si);
          const [x1, z1, x2, z2] = this.segs[si];
          const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((x - x1) * dx + (z - z1) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const qx = x1 + t * dx, qz = z1 + t * dz;
          const ex = x - qx, ez = z - qz, d = Math.hypot(ex, ez);
          if (d < r && d > 1e-6) { x = qx + (ex / d) * r; z = qz + (ez / d) * r; pushed = true; }
        }
        for (const ci of c.c) {
          if (seen.has('c' + ci)) continue;
          seen.add('c' + ci);
          const [cx, cz, cr] = this.circles[ci];
          const ex = x - cx, ez = z - cz, d = Math.hypot(ex, ez), R = cr + r;
          if (d < R && d > 1e-6) { x = cx + (ex / d) * R; z = cz + (ez / d) * R; pushed = true; }
        }
      });
      if (!pushed) break;
    }
    if (this.blocked(x, z)) {
      // slide along one axis, else stay put
      if (!this.blocked(nx, pz)) return [nx, pz];
      if (!this.blocked(px, nz)) return [px, nz];
      return [px, pz];
    }
    return [x, z];
  }

  // Ground height (OAT stage and seating tiers are walkable steps)
  groundAt(x, z) {
    const b = this.stepsBB;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return 0;
    let h = 0;
    for (const s of this.steps) if (s.h > h && pointInRing(x, z, s.ring)) h = s.h;
    return h;
  }

  // Nearest free spot (used after teleports)
  findFree(x, z, r = 0.6) {
    if (!this.blocked(x, z) && this.clearance(x, z) >= r) return [x, z];
    for (let rad = 1; rad < 60; rad += 1) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const qx = x + Math.cos(a) * rad, qz = z + Math.sin(a) * rad;
        if (!this.blocked(qx, qz) && this.clearance(qx, qz) >= r) return [qx, qz];
      }
    }
    return [x, z];
  }

  clearance(x, z) {
    let best = Infinity;
    this.near(x, z, 2, (c) => {
      for (const si of c.s) {
        const [x1, z1, x2, z2] = this.segs[si];
        const d = segDist(x, z, x1, z1, x2, z2);
        if (d < best) best = d;
      }
    });
    return best;
  }
}
