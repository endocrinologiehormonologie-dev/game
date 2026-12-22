'use strict';
// GTA-style HUD: rotating radar with a GPS route, status bars, cash, race
// timer, street names and banners.

const Hud = (() => {
  const $ = id => document.getElementById(id);
  const DISTRICT_NAMES = {
    downtown: ['Downtown Sahra', 'وسط المدينة'], commercial: ['Sahra Strip', 'شارع الصحراء'],
    midrise: ['Medina Heights', 'المدينة العليا'], residential: ['Palm Hills', 'تلال النخيل'],
    park: ['Oasis Park', 'حديقة الواحة'], mosque: ['Golden Mosque', 'المسجد الذهبي'],
    parking: ['Grand Lot', 'موقف السيارات'], gas: ['Dune Fuel', 'محطة الوقود'],
  };
  let world, base, map, ctx, size = [0, 0], streetKey = '', streetTimer = 0, bannerTimer = null;
  const M = { x0: 0, z0: 0, k: 1 };

  // World -> map pixel. North (+z) is up, so +x (the ocean) is west (left).
  const mx = x => (M.x0 - x) * M.k;
  const my = z => (M.z0 - z) * M.k;

  function drawBase(w) {
    const margin = 260;
    M.x0 = w.X1 + margin;
    M.z0 = w.Z1 + margin;
    M.k = 1;
    const width = Math.round(w.X1 - w.X0 + margin * 2), height = Math.round(w.Z1 - w.Z0 + margin * 2);
    base = document.createElement('canvas');
    base.width = width;
    base.height = height;
    const c = base.getContext('2d');
    const rect = (x0, x1, z0, z1, color) => {
      c.fillStyle = color;
      c.fillRect(mx(x1), my(z1), (x1 - x0) * M.k, (z1 - z0) * M.k);
    };
    rect(w.X0 - margin, w.X1 + margin, w.Z0 - margin, w.Z1 + margin, '#34373a');
    rect(w.X1 + 9, w.X1 + 78, w.Z0 - margin, w.Z1 + margin, '#6e6249');
    rect(w.X1 + 78, w.X1 + margin, w.Z0 - margin, w.Z1 + margin, '#2b4f70');
    rect(w.X0, w.X1, w.Z0, w.Z1, '#2a2d30');
    for (const s of w.world.shapes) {
      const color = s.type === 'building' ? (s.tall ? '#54585c' : '#45494c') : s.type === 'park' ? '#345231'
        : s.type === 'mosque' ? '#8d7034' : '#222427';
      rect(s.x0, s.x1, s.z0, s.z1, color);
    }
    for (const r of w.roadsX) rect(r.c - r.half, r.c + r.half, w.Z0, w.Z1, '#868a8e');
    for (const r of w.roadsZ) rect(w.X0, w.X1, r.c - r.half, r.c + r.half, '#868a8e');
    for (const r of w.roadsX) if (r.median) rect(r.c - r.median, r.c + r.median, w.Z0 + 16, w.Z1 - 16, '#4a6138');
  }

  function init(worldModule, built) {
    world = worldModule;
    drawBase({ ...worldModule, world: built });
    map = $('map');
    ctx = map.getContext('2d');
  }

  function resizeMap() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(map.clientWidth * dpr), h = Math.round(map.clientHeight * dpr);
    if (w !== size[0] || h !== size[1]) {
      size = [w, h];
      map.width = w;
      map.height = h;
    }
    return dpr;
  }

  // Shortest path over the intersections, from the car to a target point.
  function route(car, target) {
    const { roadsX, roadsZ, NX, NZ } = world;
    const id = (i, j) => i + j * (NX + 1);
    const pos = n => [roadsX[n % (NX + 1)].c, roadsZ[Math.floor(n / (NX + 1))].c];
    const nearest = (list, v) => list.reduce((best, r, i) => (Math.abs(r.c - v) < Math.abs(list[best].c - v) ? i : best), 0);
    const span = (list, v) => {
      let i = 0;
      while (i < list.length - 2 && v > list[i + 1].c) i++;
      return [i, i + 1];
    };
    const ix = nearest(roadsX, car.x), jz = nearest(roadsZ, car.z);
    const onX = Math.abs(car.x - roadsX[ix].c) < roadsX[ix].half + 1, onZ = Math.abs(car.z - roadsZ[jz].c) < roadsZ[jz].half + 1;
    let starts;
    if (onX && !onZ) starts = span(roadsZ, car.z).map(j => id(ix, j));
    else if (onZ && !onX) starts = span(roadsX, car.x).map(i => id(i, jz));
    else starts = [id(ix, jz)];

    const total = (NX + 1) * (NZ + 1);
    const dist = new Array(total).fill(Infinity), prev = new Array(total).fill(-1), done = new Array(total).fill(false);
    const fx = Math.sin(car.h), fz = Math.cos(car.h);
    for (const s of starts) {
      const [x, z] = pos(s);
      const ahead = (x - car.x) * fx + (z - car.z) * fz;
      dist[s] = Math.hypot(x - car.x, z - car.z) + (ahead < 0 ? 40 : 0);
    }
    const goal = id(nearest(roadsX, target.x), nearest(roadsZ, target.z));
    for (;;) {
      let n = -1;
      for (let k = 0; k < total; k++) if (!done[k] && dist[k] < Infinity && (n < 0 || dist[k] < dist[n])) n = k;
      if (n < 0 || n === goal) break;
      done[n] = true;
      const i = n % (NX + 1), j = Math.floor(n / (NX + 1));
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (a < 0 || a > NX || b < 0 || b > NZ) continue;
        const m = id(a, b), [x0, z0] = pos(n), [x1, z1] = pos(m);
        const d = dist[n] + Math.abs(x1 - x0) + Math.abs(z1 - z0);
        if (d < dist[m]) {
          dist[m] = d;
          prev[m] = n;
        }
      }
    }
    const path = [];
    for (let n = goal; n >= 0; n = prev[n]) path.unshift(pos(n));
    path.push([target.x, target.z]);
    path.unshift([car.x, car.z]);
    return path;
  }

  // view: { car, camYaw, target, path, blips, speed }
  function drawMap(view) {
    const dpr = resizeMap();
    const [w, h] = size;
    const { car, camYaw } = view;
    const zoom = dpr * (0.9 - clamp(view.speed / 45, 0, 1) * 0.3) * (map.clientWidth / 250);
    const cx = w / 2, cy = h * 0.62;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#34373a';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(cx, cy);
    ctx.rotate(camYaw);
    ctx.scale(zoom, zoom);
    ctx.translate(-mx(car.x), -my(car.z));
    ctx.drawImage(base, 0, 0);
    if (view.path) {
      ctx.strokeStyle = '#f2c53d';
      ctx.lineWidth = 8;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      view.path.forEach(([x, z], i) => (i ? ctx.lineTo(mx(x), my(z)) : ctx.moveTo(mx(x), my(z))));
      ctx.stroke();
    }
    for (const b of view.blips) {
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(mx(b.x), my(b.z), b.r, 0, TAU);
      ctx.fill();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // The current target stays visible, clamped to the radar edge.
    const rot = (dx, dy) => [dx * Math.cos(camYaw) - dy * Math.sin(camYaw), dx * Math.sin(camYaw) + dy * Math.cos(camYaw)];
    const edge = (dx, dy, pad) => {
      const s = Math.min(1, (cx - pad) / Math.abs(dx || 1e-6), (dy < 0 ? cy - pad : h - cy - pad) / Math.abs(dy || 1e-6));
      return [cx + dx * s, cy + dy * s];
    };
    if (view.target) {
      const [dx, dy] = rot((mx(view.target.x) - mx(car.x)) * zoom, (my(view.target.z) - my(car.z)) * zoom);
      const [px, py] = edge(dx, dy, 9 * dpr);
      ctx.fillStyle = '#f2c53d';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(px, py, 6 * dpr, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    const north = rot(0, -10000);
    const [nx, ny] = edge(north[0], north[1], 10 * dpr);
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.arc(nx, ny, 8 * dpr, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = `bold ${11 * dpr}px Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('N', nx, ny + dpr * 0.5);

    // Player arrow.
    ctx.translate(cx, cy);
    ctx.rotate(camYaw - car.h);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, -10 * dpr);
    ctx.lineTo(7 * dpr, 8 * dpr);
    ctx.lineTo(0, 4 * dpr);
    ctx.lineTo(-7 * dpr, 8 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  const cache = {};
  function set(id, value) {
    if (cache[id] !== value) {
      cache[id] = value;
      $(id).textContent = value;
    }
  }
  function bar(id, v) {
    const w = (clamp(v, 0, 1) * 100).toFixed(0) + '%';
    if (cache[id] !== w) {
      cache[id] = w;
      $(id).style.width = w;
    }
  }

  function fmtTime(t) {
    const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t % 1) * 10);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + d;
  }

  const fmtCash = n => '$' + Math.round(n).toLocaleString('en-US');

  // GTA-style street and area names, shown briefly when they change.
  function street(car, dt) {
    const { roadsX, roadsZ, NX, NZ } = world;
    const onX = roadsX.find(r => Math.abs(car.x - r.c) < r.half);
    const onZ = roadsZ.find(r => Math.abs(car.z - r.c) < r.half);
    const road = onX && onZ ? (Math.abs(Math.cos(car.h)) > 0.7 ? onX : onZ) : onX || onZ;
    let bx = 0, bz = 0;
    while (bx < NX - 1 && car.x > roadsX[bx + 1].c) bx++;
    while (bz < NZ - 1 && car.z > roadsZ[bz + 1].c) bz++;
    let area = DISTRICT_NAMES[world.district(bx, bz)];
    if (car.x > world.X1) area = ['Sahra Beach', 'شاطئ الصحراء'];
    const key = (road ? road.name : '') + '|' + area[0];
    if (road && key !== streetKey) {
      streetKey = key;
      streetTimer = 4;
      $('street-name').textContent = road.name;
      $('area-name').textContent = area[0] + ' · ' + area[1];
    }
    streetTimer -= dt;
    $('street').classList.toggle('show', streetTimer > 0);
  }

  function banner(title, sub, seconds) {
    const el = $('banner');
    $('banner-title').textContent = title;
    $('banner-sub').textContent = sub || '';
    el.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('show'), (seconds || 2.2) * 1000);
  }

  return { init, drawMap, route, set, bar, fmtTime, fmtCash, street, banner };
})();
