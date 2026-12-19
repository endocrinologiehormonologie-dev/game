// Sahra City Driver — city layout (pure). Deterministic grid + road graph.

export const CITY = {
  GRID: 9,          // 9×9 blocks
  CELL: 80,         // distance between street centre lines
  ROAD: 16,         // asphalt width
  BLOCK: 64,        // block size (CELL - ROAD)
  WALK: 4,          // sidewalk width
  WALL_H: 11,       // city wall height
  WALL_T: 4,        // city wall thickness
  BOUND: 900,       // hard play boundary
};

export function makeLayout(seed = 'sahra-v2') {
  const { GRID, CELL, ROAD, BLOCK } = CITY;
  const HALF = (GRID * CELL + ROAD) / 2;                       // 368
  const SPAN = GRID * CELL + ROAD;                             // 736
  const streetC = (i) => -HALF + ROAD / 2 + i * CELL;          // i = 0..GRID
  const blockA = (i) => -HALF + ROAD + i * CELL;               // top-left corner of block i

  // Corner positions of the grid intersections (streetC × streetC)
  // Road graph: nodes = (i,j) intersections; edges connect neighbours.
  // A road can be closed (roadblocks) which the router avoids.

  const centre = { bx: 4, bz: 4 };
  const mosqueBlock = { bx: 4, bz: 4 };
  const soukBlocks = [
    { bx: 3, bz: 3 }, { bx: 5, bz: 3 }, { bx: 3, bz: 5 }, { bx: 5, bz: 5 },
  ];
  // Deterministic parks (3 blocks), never overlapping mosque/souk.
  const reserved = new Set([mosqueBlock.bx * 10 + mosqueBlock.bz,
    ...soukBlocks.map((b) => b.bx * 10 + b.bz)]);
  const parkBlocks = [];
  const candidates = [[1, 1], [1, 7], [7, 1], [7, 7], [1, 4], [4, 1], [4, 7], [7, 4], [2, 6], [6, 2]];
  for (const [bx, bz] of candidates) {
    if (parkBlocks.length >= 4) break;
    const id = bx * 10 + bz;
    if (reserved.has(id)) continue;
    reserved.add(id);
    parkBlocks.push({ bx, bz });
  }
  // Gate locations: middle of each wall side (through the ring road).
  const gates = [
    { side: 'north', x: streetC(4), z: -HALF - 2 },
    { side: 'south', x: streetC(4), z: HALF + 2 },
    { side: 'west', x: -HALF - 2, z: streetC(4) },
    { side: 'east', x: HALF + 2, z: streetC(4) },
  ];

  // Spawn: on the north–south avenue at the northern edge, facing north? No —
  // facing the city (south) would show the wall behind; we spawn inside the
  // city looking north down the avenue toward the mosque district.
  const spawn = { x: streetC(4), z: streetC(7), h: 0, bx: 4, bz: 7 };

  const layout = {
    seed, GRID, CELL, ROAD, BLOCK, HALF, SPAN,
    streetC, blockA,
    mosqueBlock, soukBlocks, parkBlocks, gates, spawn, centre,
    reserved,
  };
  layout.roads = buildRoadGraph(layout);
  layout.checkpoints = buildCheckpoints(layout);
  layout.lanterns = buildLanternSpots(layout);
  return layout;
}

/** Intersection graph: node index = i*(GRID+1)+j for (i,j) street indices. */
export function buildRoadGraph(L) {
  const N = L.GRID + 1;
  const nodes = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    nodes.push({ i, j, x: L.streetC(i), z: L.streetC(j) });
  }
  const id = (i, j) => i * N + j;
  const eds = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    if (i + 1 < N) eds.push({ a: id(i, j), b: id(i + 1, j), len: L.CELL });
    if (j + 1 < N) eds.push({ a: id(i, j), b: id(i, j + 1), len: L.CELL });
  }
  return { N, nodes, edges: eds, id, closed: new Set() };
}

/** Time-trial loop: 8 checkpoints around the mosque district + outer streets. */
export function buildCheckpoints(L) {
  // Street-index path (closed loop). Spawn is at (4,7) heading north (-Z).
  // Order is chosen so each leg is a straight shot or one turn, with the
  // finish line back at the start.
  // The start/finish line is the spawn point (4,7). CP 1..7 lead clockwise
  // around the mosque district; after CP 7 the driver returns to the start.
  const pts = [
    [4, 3], [4, 1], [7, 1], [7, 6], [5, 6], [2, 6], [2, 3],
  ];
  const list = pts.map(([i, j]) => ({ i, j, x: L.streetC(i), z: L.streetC(j) }));
  const loop = [{ x: L.spawn.x, z: L.spawn.z }, ...list];
  for (let k = 0; k < list.length; k++) {
    const cp = list[k];
    const prev = loop[k]; // previous gate on the loop (spawn for k=0)
    // Unit travel direction when passing the gate, and the road axis it crosses.
    const dx = cp.x - prev.x, dz = cp.z - prev.z;
    if (Math.abs(dx) >= Math.abs(dz)) {
      const sx = Math.sign(dx) || 1;
      cp.travel = { x: sx, z: 0 };
      cp.axis = 'x';
    } else {
      const sz = Math.sign(dz) || 1;
      cp.travel = { x: 0, z: sz };
      cp.axis = 'z';
    }
    cp.yaw = Math.atan2(cp.travel.x, -cp.travel.z); // heading when driving through
    cp.radius = 13;      // proximity radius used by the HUD arrow / minimap
    cp.passWidth = 14;   // half-width of the gate opening
  }
  return list;
}

/** Ten lantern spots: parks, souk corners, gate arches, courtyard. Deterministic. */
export function buildLanternSpots(L) {
  const spots = [];
  // 4 parks → centre fountains
  for (const p of L.parkBlocks) {
    spots.push({ x: L.blockA(p.bx) + L.BLOCK / 2 + 9, z: L.blockA(p.bz) + L.BLOCK / 2 + 9, name: 'park' });
  }
  // 4 souk corners
  for (const s of L.soukBlocks) {
    spots.push({ x: L.blockA(s.bx) + L.BLOCK / 2, z: L.blockA(s.bz) + L.BLOCK / 2, name: 'souk' });
  }
  // 2 gate arches (north & south)
  spots.push({ x: L.streetC(4), z: -L.HALF, name: 'northgate' });
  spots.push({ x: L.streetC(4), z: L.HALF, name: 'southgate' });
  return spots.map((s, i) => ({ ...s, id: i }));
}

// ---------------------------------------------------------------- query helpers

/** 2D spatial hash for static colliders. */
export class SpatialHash {
  constructor(cellSize = 32) {
    this.cell = cellSize;
    this.map = new Map();
  }
  _key(cx, cz) { return (cx + 4096) * 8192 + (cz + 4096); }
  insert(c) {
    const x0 = Math.floor((c.x - c.hw) / this.cell), x1 = Math.floor((c.x + c.hw) / this.cell);
    const z0 = Math.floor((c.z - c.hd) / this.cell), z1 = Math.floor((c.z + c.hd) / this.cell);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = this._key(cx, cz);
      let arr = this.map.get(k);
      if (!arr) { arr = []; this.map.set(k, arr); }
      arr.push(c);
    }
  }
  query(x, z, r) {
    const out = [];
    const seen = new Set();
    const x0 = Math.floor((x - r) / this.cell), x1 = Math.floor((x + r) / this.cell);
    const z0 = Math.floor((z - r) / this.cell), z1 = Math.floor((z + r) / this.cell);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const arr = this.map.get(this._key(cx, cz));
      if (!arr) continue;
      for (const c of arr) {
        if (seen.has(c)) continue;
        seen.add(c);
        // exact filter: keep only colliders whose AABB overlaps the query box
        if (Math.abs(c.x - x) - c.hw <= r && Math.abs(c.z - z) - c.hd <= r) out.push(c);
      }
    }
    return out;
  }
}

/** Nearest street intersection to a point; returns {i, j, x, z, d}. */
export function nearestIntersection(L, x, z) {
  const i = Math.round((x + L.HALF - L.ROAD / 2) / L.CELL);
  const j = Math.round((z + L.HALF - L.ROAD / 2) / L.CELL);
  const ci = Math.max(0, Math.min(L.GRID, i));
  const cj = Math.max(0, Math.min(L.GRID, j));
  const nx = L.streetC(ci), nz = L.streetC(cj);
  return { i: ci, j: cj, x: nx, z: nz, d: Math.hypot(x - nx, z - nz) };
}

/**
 * Snap a position onto the nearest road centre-line. Returns the snapped
 * position plus a safe heading (tangent of the road).
 */
export function snapToRoad(L, x, z) {
  const { HALF } = L;
  const inside = Math.abs(x) <= HALF && Math.abs(z) <= HALF;
  // distance to nearest vertical street and horizontal street
  let bi = 0, bv = Infinity, bj = 0, bh = Infinity;
  for (let i = 0; i <= L.GRID; i++) {
    const c = L.streetC(i);
    const dv = Math.abs(x - c); if (dv < bv) { bv = dv; bi = i; }
    const dh = Math.abs(z - c); if (dh < bh) { bh = dh; bj = i; }
  }
  if (bv <= bh) {
    return { x: L.streetC(bi), z: Math.max(-HALF, Math.min(HALF, z)), h: 0, road: 'vertical', index: bi };
  }
  return { x: Math.max(-HALF, Math.min(HALF, x)), z: L.streetC(bj), h: Math.PI / 2, road: 'horizontal', index: bj };
}

/** Route between two nodes along the road graph (A*, avoids closed edges). */
export function findRoute(L, start, goal) {
  const g = L.roads;
  const open = new Map();
  const gScore = new Map();
  const fScore = new Map();
  const came = new Map();
  const key = (n) => n;
  const h = (a, b) => {
    const pa = g.nodes[a], pb = g.nodes[b];
    return Math.abs(pa.x - pb.x) + Math.abs(pa.z - pb.z);
  };
  const neighbors = new Map();
  for (const e of g.edges) {
    const ek = e.a < e.b ? e.a + ':' + e.b : e.b + ':' + e.a;
    if (g.closed.has(ek)) continue;
    let la = neighbors.get(e.a); if (!la) { la = []; neighbors.set(e.a, la); } la.push([e.b, e.len]);
    let lb = neighbors.get(e.b); if (!lb) { lb = []; neighbors.set(e.b, lb); } lb.push([e.a, e.len]);
  }
  gScore.set(start, 0); fScore.set(start, h(start, goal)); open.set(start, true);
  while (open.size) {
    let cur = -1, bestF = Infinity;
    for (const n of open.keys()) {
      const f = fScore.get(n) ?? Infinity;
      if (f < bestF) { bestF = f; cur = n; }
    }
    if (cur === goal) {
      const path = [cur];
      let p = cur;
      while (came.has(p)) { p = came.get(p); path.push(p); }
      path.reverse();
      return path.map((id) => g.nodes[id]);
    }
    open.delete(cur);
    for (const [nb, len] of (neighbors.get(cur) || [])) {
      const tentative = (gScore.get(cur) ?? Infinity) + len;
      if (tentative < (gScore.get(nb) ?? Infinity)) {
        came.set(nb, cur);
        gScore.set(nb, tentative);
        fScore.set(nb, tentative + h(nb, goal));
        open.set(nb, true);
      }
    }
  }
  return null;
}
