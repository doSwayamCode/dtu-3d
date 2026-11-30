// 2D campus map drawing (shared by the minimap raster and the full-screen map).
const BCOL = {
  sand: '#d9c3a0', sandstone: '#c98a70', brick: '#b8705a', white: '#e9e5dc', library: '#d3a07d', shed: '#bdb3a4', ctx: '#d3c9bb',
};
const ACOL = {
  water: '#7fb6e3', tennis: '#5f9e7d', basketball: '#c98557', court: '#86b190', football: '#7ab45c',
  track: '#c2685a', sportsground: '#b9cc8b', park: '#a3c47c',
};
export const KIND_COL = { academic: '#e0a45f', hostel: '#7fb0ff', food: '#ff8a6b', sport: '#6fd38b', spot: '#f5d36b', gate: '#ffffff' };

function pathRing(g, ring, T) {
  ring.forEach(([x, z], i) => { const [px, py] = T(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
  g.closePath();
}

// T maps world (x,z) -> canvas px; s = px per metre
export function drawCampus(g, T, s, data, { dark = false } = {}) {
  g.fillStyle = dark ? '#1b2030' : '#e9e2d4';
  g.fillRect(-1e5, -1e5, 2e5, 2e5);
  g.beginPath(); pathRing(g, data.boundary, T);
  g.fillStyle = dark ? '#263325' : '#cfdcae'; g.fill();
  for (const a of data.areas) {
    g.beginPath(); pathRing(g, a.p, T);
    for (const h of a.h || []) pathRing(g, h, T);
    g.fillStyle = ACOL[a.k] || '#9b9'; g.fill('evenodd');
  }
  // roads: casing then fill
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const pass of [0, 1]) {
    for (const r of data.roads) {
      g.beginPath();
      r.p.forEach(([x, z], i) => { const [px, py] = T(x, z); i ? g.lineTo(px, py) : g.moveTo(px, py); });
      const w = Math.max(1, r.w * s);
      if (pass === 0) { g.strokeStyle = dark ? '#0f121b' : (r.k === 'path' ? '#c79a85' : '#b9b2a6'); g.lineWidth = w + Math.max(1, 1.6 * s); }
      else { g.strokeStyle = dark ? '#5b6072' : (r.k === 'path' ? '#e7c3ae' : '#ffffff'); g.lineWidth = w; }
      g.stroke();
    }
  }
  for (const b of data.buildings) {
    g.beginPath(); pathRing(g, b.p, T);
    for (const h of b.o || []) pathRing(g, h, T);
    g.fillStyle = BCOL[b.s] || '#ccc'; g.fill('evenodd');
    g.strokeStyle = 'rgba(60,40,30,0.35)'; g.lineWidth = Math.max(0.5, 0.35 * s); g.stroke();
  }
  // OAT
  g.fillStyle = '#c47f66';
  for (const t of data.oat.tiers) { g.beginPath(); pathRing(g, t.p, T); g.fill(); }
  g.fillStyle = '#d8c7aa'; g.beginPath(); pathRing(g, data.oat.stage, T); g.fill();
  // campus wall
  g.beginPath(); pathRing(g, data.boundary, T);
  g.strokeStyle = '#8c7b66'; g.lineWidth = Math.max(1, 1.2 * s); g.stroke();
}

// Pre-rendered raster for the minimap (1 canvas px = 1/scale m)
export function makeRaster(data, scale = 1, pad = 0) {
  const x0 = data.bounds[0] - pad, z0 = data.bounds[1] - pad, x1 = data.bounds[2] + pad, z1 = data.bounds[3] + pad;
  const c = document.createElement('canvas');
  c.width = Math.ceil((x1 - x0) * scale);
  c.height = Math.ceil((z1 - z0) * scale);
  const g = c.getContext('2d');
  drawCampus(g, (x, z) => [(x - x0) * scale, (z - z0) * scale], scale, data);
  return { canvas: c, x0, z0, scale };
}

export function drawArrow(g, px, py, ang, size, fill = '#ff3b5c') {
  // ang: heading in radians where the model faces (sin, cos) in x/z => screen dir (sin, cos)
  const dx = Math.sin(ang), dy = Math.cos(ang);
  g.save();
  g.translate(px, py);
  g.rotate(Math.atan2(dy, dx) - Math.PI / 2);
  g.beginPath();
  g.moveTo(0, size); g.lineTo(size * 0.7, -size * 0.7); g.lineTo(0, -size * 0.3); g.lineTo(-size * 0.7, -size * 0.7);
  g.closePath();
  g.fillStyle = fill; g.fill();
  g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
  g.restore();
}
