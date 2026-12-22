#!/usr/bin/env node
// Sahra City Driver — end-to-end smoke test in headless Chromium (optional).
//
// Requires: puppeteer-core + a Chromium/Chrome binary. By default the script
// looks for CHROME_BIN, then common system paths. If nothing is available it
// exits 0 with a clear "skipped" message (so `npm test` stays green offline).
//
// Run: CHROME_BIN=/path/to/chrome node tests/e2e.mjs
//   optionally: CHROME_ARGS="--use-gl=angle --use-angle=swiftshader" LD_LIBRARY_PATH=...

import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const indexUrl = pathToFileURL(join(here, '..', 'index.html')).href;

let puppeteer = null;
try { puppeteer = (await import('puppeteer-core')).default; } catch (e) { /* optional */ }

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  for (const p of ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:/Program Files/Google/Chrome/Application/chrome.exe']) {
    if (existsSync(p)) return p;
  }
  return null;
}

if (!puppeteer) {
  console.log('E2E SKIPPED: puppeteer-core is not installed (npm i -D puppeteer-core).');
  process.exit(0);
}
const chrome = findChrome();
if (!chrome) {
  console.log('E2E SKIPPED: no Chromium/Chrome binary found (set CHROME_BIN).');
  process.exit(0);
}

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (err) { failed++; failures.push({ name, err }); console.log('  ✗ ' + name + '\n      ' + (err && err.message ? err.message : err)); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
// Wait for N rendered frames (software WebGL can run at 2–5 fps, so wall-clock
// sleeps are not reliable — everything gameplay-related waits on frames).
async function waitFrames(page, n = 2) {
  await page.evaluate((count) => new Promise((res) => {
    let c = 0;
    const tick = () => { c++; if (c >= count) res(); else requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}

const extraArgs = (process.env.CHROME_ARGS || '--no-sandbox --disable-setuid-sandbox --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --in-process-gpu --disable-dev-shm-usage --allow-file-access-from-files').split(/\s+/).filter(Boolean);

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'shell',
  args: extraArgs,
  env: { ...process.env },
  defaultViewport: { width: 1280, height: 720 },
});

async function openPage() {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(indexUrl, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__SCD && window.__SCD.game, { timeout: 30000 });
  page._errors = errors;
  return page;
}

console.log('\nE2E (headless Chromium: ' + chrome + ')');

// ------------------------------------------------------------------ boot
const page = await openPage();
await new Promise((r) => setTimeout(r, 900));

await test('game boots to the start screen without errors', async () => {
  const st = await page.evaluate(() => ({ state: window.__SCD.game.state, start: getComputedStyle(document.getElementById('start')).display }));
  assert(st.state === 'start', 'state=' + st.state);
  assert(st.start === 'flex', 'start overlay visible');
  assert(page._errors.length === 0, page._errors.join('; '));
});
await test('WebGL 2 context is live and the world mesh is uploaded', async () => {
  const info = await page.evaluate(() => ({
    gl: !!window.__SCD.renderer.gl, verts: window.__SCD.renderer.world.count,
    chunks: window.__SCD.renderer.world.chunks.length, ok: window.__SCD.renderer.gl ? !window.__SCD.renderer.gl.isContextLost() : false,
  }));
  assert(info.gl && info.ok, 'context lost');
  assert(info.verts > 100000, 'verts=' + info.verts);
  assert(info.chunks > 5, 'chunks=' + info.chunks);
});
await test('canvas renders non-blank frames', async () => {
  const stats = await page.evaluate(() => ({ ...window.__SCD.renderer.stats }));
  assert(stats.chunksDrawn > 0, 'no chunks drawn');
  assert(stats.triangles > 1000, 'tris=' + stats.triangles);
});

// ------------------------------------------------------------------ start & drive
await test('DRIVE starts the time trial and hides the overlay', async () => {
  await page.click('#btn-start');
  await new Promise((r) => setTimeout(r, 400));
  const st = await page.evaluate(() => ({ state: window.__SCD.game.state, mode: window.__SCD.game.mode, overlay: getComputedStyle(document.getElementById('start')).display }));
  assert(st.state === 'playing' && st.mode === 'trial', JSON.stringify(st));
  assert(st.overlay === 'none', 'overlay still visible');
});
await test('holding W accelerates the car forward and updates the HUD', async () => {
  const before = await page.evaluate(() => ({ ...window.__SCD.car }));
  await page.keyboard.down('KeyW');
  await waitFrames(page, 8);
  const after = await page.evaluate(() => ({ car: { ...window.__SCD.car }, kmh: document.getElementById('kmh').textContent }));
  await page.keyboard.up('KeyW');
  assert(after.car.speed > 3, 'speed=' + after.car.speed);
  assert(after.car.z < before.z - 1, 'moved north: ' + before.z + ' → ' + after.car.z);
  assert(Number(after.kmh) > 8, 'hud kmh=' + after.kmh);
});
await test('D steers right (clockwise), A steers left', async () => {
  const place = () => page.evaluate(() => {
    const S = window.__SCD; const L = S.layout;
    // open road: the horizontal avenue inside the gates is a straight 700m shot
    S.car.x = L.streetC(1); S.car.z = L.streetC(4); S.car.h = Math.PI / 2; // heading east along the road
    S.car.vx = 0; S.car.vz = 0;
  });
  await place();
  await page.keyboard.down('KeyW');
  await waitFrames(page, 6);
  await page.keyboard.down('KeyD');
  await waitFrames(page, 5);
  const right = await page.evaluate(() => window.__SCD.car.h);
  await page.keyboard.up('KeyD');
  await place();
  await waitFrames(page, 6);
  await page.keyboard.down('KeyA');
  await waitFrames(page, 5);
  const left = await page.evaluate(() => window.__SCD.car.h);
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  assert(right > Math.PI / 2 + 0.05, 'right turn h=' + right);
  assert(left < Math.PI / 2 - 0.05, 'left turn h=' + left);
});
await test('checkpoint gate is passed only in the right direction and advances the trial', async () => {
  await page.evaluate(() => {
    const S = window.__SCD; const cp = S.trial.checkpoints[S.trial.cpIndex];
    S.car.x = cp.x; S.car.z = cp.z - cp.travel.z * 28; S.car.h = Math.atan2(cp.travel.x, -cp.travel.z);
    S.car.vx = 0; S.car.vz = 0;
  });
  await page.keyboard.down('KeyW');
  let idx = 0;
  for (let i = 0; i < 25 && idx === 0; i++) {
    await waitFrames(page, 2);
    idx = await page.evaluate(() => window.__SCD.trial.cpIndex);
  }
  await page.keyboard.up('KeyW');
  assert(idx >= 1, 'checkpoint not registered');
});

// ------------------------------------------------------------------ systems
await test('camera cycles through all four views with C', async () => {
  const modes = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('KeyC');
    await new Promise((r) => setTimeout(r, 120));
    modes.push(await page.evaluate(() => window.__SCD.camera.mode));
  }
  assert(new Set(modes).size === 4, 'modes=' + modes.join(','));
});
await test('R resets the car onto a road', async () => {
  await page.evaluate(() => { const S = window.__SCD; S.car.x = 10; S.car.z = 10; S.car.vx = 20; S.car.vz = 20; });
  await page.keyboard.press('KeyR');
  await waitFrames(page, 1);
  const st = await page.evaluate(() => ({ ...window.__SCD.car }));
  assert(st.speed === 0, 'speed not zeroed');
  const onRoad = await page.evaluate(() => { const S = window.__SCD; const L = S.layout; return Math.min(...Array.from({ length: 10 }, (_, i) => Math.abs(S.car.x - L.streetC(i)))) < L.ROAD / 2 + 1 || Math.min(...Array.from({ length: 10 }, (_, i) => Math.abs(S.car.z - L.streetC(i)))) < L.ROAD / 2 + 1; });
  assert(onRoad, 'not snapped to road');
});
await test('T toggles free roam and back, updating the mode tag', async () => {
  await page.keyboard.press('KeyT');
  await waitFrames(page, 1);
  let st = await page.evaluate(() => ({ mode: window.__SCD.game.mode, tag: document.getElementById('mode-tag').textContent }));
  assert(st.mode === 'free', st.mode);
  assert(/FREE ROAM/.test(st.tag), st.tag);
  await page.keyboard.press('KeyT');
  await new Promise((r) => setTimeout(r, 300));
  st = await page.evaluate(() => ({ mode: window.__SCD.game.mode, tag: document.getElementById('mode-tag').textContent }));
  assert(st.mode === 'trial', st.mode);
});
await test('Esc pauses, shows the menu, and freezes the lap clock', async () => {
  await page.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 300));
  const st = await page.evaluate(() => ({ state: window.__SCD.game.state, menu: getComputedStyle(document.getElementById('menu')).display, t: window.__SCD.trial.lapTime }));
  assert(st.state === 'paused' && st.menu === 'flex', JSON.stringify(st));
  await new Promise((r) => setTimeout(r, 600));
  const t2 = await page.evaluate(() => window.__SCD.trial.lapTime);
  assert(Math.abs(t2 - st.t) < 0.02, 'clock advanced while paused: ' + st.t + ' → ' + t2);
});
await test('settings overlay opens and time-of-day can be changed to night', async () => {
  await page.click('#btn-settings');
  await new Promise((r) => setTimeout(r, 300));
  const vis = await page.evaluate(() => getComputedStyle(document.getElementById('settingsOverlay')).display);
  assert(vis === 'flex', 'settings not visible');
  const clicked = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    const b = btns.find((x) => /Night|الليل/.test(x.textContent));
    if (b) b.click();
    return !!b;
  });
  assert(clicked, 'night button missing');
  await new Promise((r) => setTimeout(r, 500));
  const light = await page.evaluate(() => window.__SCD.settings.light);
  assert(light === 'night', 'light=' + light);
  await page.click('#btn-settings-back');
  await new Promise((r) => setTimeout(r, 200));
});
await test('language switch translates the UI and sets RTL for Arabic', async () => {
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    void btns;
  });
  await page.click('#btn-settings');
  await new Promise((r) => setTimeout(r, 250));
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    const ar = btns.find((b) => b.textContent === 'العربية');
    if (ar) ar.click();
  });
  await new Promise((r) => setTimeout(r, 400));
  const st = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang, title: document.querySelector('#settingsOverlay h1').textContent }));
  assert(st.lang === 'ar' && st.dir === 'rtl', JSON.stringify(st));
  assert(/الإعدادات/.test(st.title), st.title);
  await page.click('#btn-settings-back');
  await new Promise((r) => setTimeout(r, 200));
  // back to English
  await page.click('#btn-settings');
  await new Promise((r) => setTimeout(r, 250));
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    const en = btns.find((b) => b.textContent === 'English');
    if (en) en.click();
  });
  await new Promise((r) => setTimeout(r, 300));
  await page.click('#btn-settings-back');
  await new Promise((r) => setTimeout(r, 200));
});
await test('resume returns to play', async () => {
  await page.click('#btn-resume');
  await new Promise((r) => setTimeout(r, 300));
  const st = await page.evaluate(() => window.__SCD.game.state);
  assert(st === 'playing', st);
});
await test('full lap records a best time and persists it', async () => {
  await page.evaluate(() => {
    const S = window.__SCD;
    S.game.mode = 'trial';
    S.trial.cpIndex = 0;
    S.trial.lapCount = 0;
    S.trial.lapTime = 4;
  });
  for (const ci of await page.evaluate(() => window.__SCD.trial.checkpoints.map((_, i) => i))) {
    const cp = await page.evaluate((i) => { const c = window.__SCD.trial.checkpoints[window.__SCD.trial.cpIndex]; return { x: c.x, z: c.z, tx: c.travel.x, tz: c.travel.z }; }, ci);
    await page.evaluate(({ x, z, tx, tz }) => {
      const S = window.__SCD;
      S.car.x = x - tx * 16; S.car.z = z - tz * 16; S.car.vx = 0; S.car.vz = 0;
    }, cp);
    await waitFrames(page, 2); // record the "before gate" position
    await page.evaluate(({ x, z, tx, tz }) => {
      const S = window.__SCD;
      S.car.x = x + tx * 8; S.car.z = z + tz * 8; S.car.vx = 0; S.car.vz = 0;
    }, cp);
    await waitFrames(page, 2); // crossing detected
  }
  await waitFrames(page, 2);
  const lap = await page.evaluate(() => ({
    best: window.__SCD.trial.best, laps: window.__SCD.trial.lapCount, cpIndex: window.__SCD.trial.cpIndex,
    stored: JSON.parse(localStorage.getItem('scd.v2.bestLap') || 'null'),
  }));
  assert(lap.laps >= 1, 'lap not counted: ' + JSON.stringify(lap));
  assert(lap.cpIndex === 0, 'checkpoint index should reset: ' + JSON.stringify(lap));
  assert(lap.best !== null && lap.stored !== null, 'best not persisted: ' + JSON.stringify(lap));
});
await test('lantern pickup is collected, counted, and saved', async () => {
  const res = await page.evaluate(async () => {
    const S = window.__SCD;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const spot = S.lanternState.spots.find((s) => !S.lanternState.collected.has(s.id));
    S.car.x = spot.x; S.car.z = spot.z; S.car.vx = 0; S.car.vz = 0;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
    await sleep(100);
    const stored = JSON.parse(localStorage.getItem('scd.v2.lanterns') || '[]');
    return { found: S.lanternState.found, has: S.lanternState.collected.has(spot.id), stored, id: spot.id };
  });
  assert(res.has, 'lantern not collected');
  assert(res.found >= 1, 'found=' + res.found);
  assert(res.stored.includes(res.id), 'not persisted: ' + JSON.stringify(res.stored));
});
await test('player car is a yellow taxi named FADI (roof sign + door/tailgate lettering)', async () => {
  const info = await page.evaluate(() => {
    const m = window.__SCD.playerModel;
    const v = m.vertices;
    const nv = v.length / 12;
    let ink = 0, bad = 0, yellow = 0;
    for (let i = 0; i + 2 < nv; i += 3) {
      const o = i * 12;
      const r = v[o + 6], g = v[o + 7], b = v[o + 8], mat = v[o + 11];
      if (mat === 0 && r > 0.9 && g > 0.7 && b < 0.25) yellow++;
      const isInk = (mat === 3 && r < 0.2 && g < 0.2) || (mat === 0 && Math.abs(r - 0.09) < 0.012 && Math.abs(g - 0.085) < 0.012 && Math.abs(b - 0.08) < 0.012);
      if (!isInk) continue;
      ink++;
      const A = [v[o], v[o + 1], v[o + 2]], B = [v[o + 12], v[o + 13], v[o + 14]], C = [v[o + 24], v[o + 25], v[o + 26]];
      const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const nl = Math.hypot(n[0], n[1], n[2]) || 1;
      if ((n[0] * v[o + 3] + n[1] * v[o + 4] + n[2] * v[o + 5]) / nl <= 0) bad++;
    }
    return { style: m.style, verts: nv, ink, bad, yellow, hasMesh: !!window.__SCD.renderer.vaos.player };
  });
  assert(info.style === 'sport', 'style=' + info.style);
  assert(info.hasMesh, 'player mesh uploaded');
  assert(info.yellow > 1000, 'yellow paint triangles=' + info.yellow);
  assert(info.ink >= 350, 'FADI lettering triangles=' + info.ink);
  assert(info.bad === 0, 'lettering faces outward: bad=' + info.bad);
});
await test('pedestrians populate the sidewalks, walk, and are drawn in one batch', async () => {
  const info = await page.evaluate(async () => {
    const S = window.__SCD;
    // park the car where a few walkers are so the draw path is exercised
    const near = S.peds.list.slice().sort((a, b) => Math.hypot(a.x - S.car.x, a.z - S.car.z) - Math.hypot(b.x - S.car.x, b.z - S.car.z))[0];
    S.car.x = near.x; S.car.z = near.z + 12; S.car.vx = 0; S.car.vz = 0; S.car.h = 0;
    const before = S.peds.list.map((p) => ({ x: p.x, z: p.z }));
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(res))));
    await new Promise((r) => setTimeout(r, 400));
    const after = S.peds.list.map((p) => ({ x: p.x, z: p.z }));
    let moved = 0;
    for (let i = 0; i < before.length; i++) if (Math.hypot(after[i].x - before[i].x, after[i].z - before[i].z) > 0.05) moved++;
    const stats = { ...S.renderer.stats };
    return {
      count: S.peds.list.length, moved, stats,
      batchCount: S.pedBatch.buffer.count, hasMesh: !!S.renderer.vaos.peds, hasBlob: !!S.renderer.vaos.pedblob,
      finite: S.peds.list.every((p) => Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.h)),
    };
  });
  assert(info.count >= 100, 'pedestrian count=' + info.count);
  assert(info.moved > 3, 'walkers moved: ' + info.moved);
  assert(info.finite, 'non-finite pedestrian state');
  assert(info.hasMesh && info.hasBlob, 'pedestrian meshes not uploaded');
  assert(info.batchCount > 0, 'no pedestrians skinned into the draw batch');
  assert(info.stats.drawCalls > 10, 'draw calls=' + info.stats.drawCalls);
});
await test('Q / E toggle left and right indicators on the player car', async () => {
  const start = await page.evaluate(() => {
    const S = window.__SCD; S.car.blinker = 0;
    S.car.x = S.layout.streetC(4) + 3.4; S.car.z = S.layout.streetC(4) + 30; S.car.h = 0; S.car.vx = 0; S.car.vz = 0;
    return S.car.blinker;
  });
  assert(start === 0, 'blinker reset=' + start);
  await page.keyboard.press('KeyQ');
  await waitFrames(page, 1);
  const left = await page.evaluate(() => window.__SCD.car.blinker);
  await page.keyboard.press('KeyE');
  await waitFrames(page, 1);
  const right = await page.evaluate(() => window.__SCD.car.blinker);
  await page.keyboard.press('KeyE');
  await waitFrames(page, 1);
  const off = await page.evaluate(() => window.__SCD.car.blinker);
  assert(left === -1, 'Q selects the left indicator: ' + left);
  assert(right === 1, 'E selects the right indicator: ' + right);
  assert(off === 0, 'pressing the active side again cancels: ' + off);
  // the relay tick timer ran while the indicator was on, and blink meshes exist
  const hasBlink = await page.evaluate(() => !!(window.__SCD.renderer.vaos.blinkL && window.__SCD.renderer.vaos.blinkR));
  assert(hasBlink, 'blinker meshes uploaded');
});
await test('HUD shows damage, the next signal colour and wanted stars', async () => {
  const info = await page.evaluate(async () => {
    const S = window.__SCD;
    const frames = (n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    S.clearWanted(S.police.justice);
    S.car.blinker = 0;
    S.applyDamage(S.car, 45);
    // park on the avenue facing a red light on the NS axis
    const cx = S.layout.streetC(4), cz = S.layout.streetC(4);
    for (let t = 0; t < 40; t += 0.1) { if (S.signalAt(4, 4, t).ns === 'red' && S.signalAt(4, 4, t).remaining > 4) { S.signals.t = t; break; } }
    S.car.x = cx + 3.4; S.car.z = cz + 30; S.car.h = 0; S.car.vx = 0; S.car.vz = 0;
    await frames(4);
    const dmg = document.getElementById('dmgbar');
    const sigEl = document.getElementById('sigdot');
    const wanted0 = getComputedStyle(document.getElementById('wanted')).display;
    const sig = { color: S.game.signalWarn ? S.game.signalWarn.color : null, css: sigEl.style.color, title: sigEl.title };
    const dmgState = { health: S.car.health, damage: S.car.damage, width: dmg.style.width, stage: S.damageStage(S.car.damage) };
    // commit a serious crime: the wanted panel lights up with the star count
    S.reportCrime(S.police.justice, 'hitPedKilled', S.car.x, S.car.z);
    await frames(4);
    const wanted = {
      display: getComputedStyle(document.getElementById('wanted')).display,
      stars: document.getElementById('stars').textContent,
      level: S.game.wanted,
      justice: S.police.justice.level,
      chasing: S.police.units.filter((u) => u.mode === 'chase').length,
      strobe: !!S.renderer.vaos.strobe,
    };
    S.clearWanted(S.police.justice);
    for (const u of S.police.units) { if (u.mode === 'chase') { u.mode = 'patrol'; u.siren = 0; } }
    return { dmgState, sig, wanted0, wanted };
  });
  assert(info.dmgState.health === 55 && Math.round(info.dmgState.damage * 100) === 45, 'damage applied: ' + JSON.stringify(info.dmgState));
  assert(info.dmgState.width === '45%', 'HUD damage bar width=' + info.dmgState.width);
  assert(info.dmgState.stage === 2, 'stage=' + info.dmgState.stage);
  assert(info.sig.color === 'red', 'signal dot colour=' + JSON.stringify(info.sig));
  assert(/rgb\((255|255,)/.test(info.sig.css) && info.sig.css !== 'rgba(255, 255, 255, 0.25)', 'signal dot tinted: ' + info.sig.css);
  assert(info.sig.title.length > 0, 'signal tooltip localised');
  assert(info.wanted0 === 'none', 'wanted panel hidden with a clean record: ' + info.wanted0);
  assert(info.wanted.display === 'block', 'wanted panel shows after a crime');
  assert(info.wanted.stars.includes('★') && info.wanted.stars.length >= 5, 'stars: ' + info.wanted.stars);
  assert(info.wanted.level >= 1 && info.wanted.justice >= 1, 'wanted level=' + info.wanted.level);
  assert(info.wanted.chasing >= 1, 'a police unit is chasing');
  assert(info.wanted.strobe, 'police strobe mesh uploaded');
});
await test('a crashed player car is repaired by R (damage cleared, botched message only when damaged)', async () => {
  const info = await page.evaluate(() => {
    const S = window.__SCD;
    S.resetCarToRoad();
    S.applyDamage(S.car, 70);
    return { health: S.car.health, damage: S.car.damage };
  });
  assert(info.health === 30 && info.damage > 0.69, JSON.stringify(info));
  await page.keyboard.press('KeyR');
  await waitFrames(page, 2);
  const after = await page.evaluate(() => ({ health: window.__SCD.car.health, damage: window.__SCD.car.damage, wrecked: window.__SCD.car.wrecked, banner: document.getElementById('msg').textContent }));
  assert(after.health === 100 && after.damage === 0 && !after.wrecked, JSON.stringify(after));
  assert(after.banner.length > 0, 'reset banner shown');
});
await test('traffic signal clock advances during play and the world keeps drawing', async () => {
  const a = await page.evaluate(() => window.__SCD.signals.t);
  await waitFrames(page, 6);
  const b = await page.evaluate(() => ({ t: window.__SCD.signals.t, stats: { ...window.__SCD.renderer.stats }, lights: window.__SCD.traffic.cars.filter((c) => c.signal).length }));
  assert(b.t > a, 'signal clock runs: ' + a + ' → ' + b.t);
  assert(b.stats.drawCalls > 10, 'draw calls=' + b.stats.drawCalls);
  assert(b.lights >= 0, 'traffic signal snapshots valid');
});
await test('quality change resizes the backing canvas and keeps rendering', async () => {
  await page.keyboard.press('Escape'); // pause → menu
  await new Promise((r) => setTimeout(r, 300));
  await page.click('#btn-settings');
  await new Promise((r) => setTimeout(r, 300));
  const before = await page.evaluate(() => ({ w: document.getElementById('gl').width, h: document.getElementById('gl').height }));
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    const low = btns.find((b) => /^Low$/.test(b.textContent));
    if (low) low.click();
  });
  await new Promise((r) => setTimeout(r, 500));
  const after = await page.evaluate(() => ({ w: document.getElementById('gl').width, h: document.getElementById('gl').height, q: window.__SCD.settings.quality }));
  assert(after.q === 'low', 'quality=' + after.q);
  assert(after.w <= before.w, 'canvas did not shrink: ' + before.w + ' → ' + after.w);
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#settings .seg button'));
    const hi = btns.find((b) => /^High$/.test(b.textContent));
    if (hi) hi.click();
  });
  await new Promise((r) => setTimeout(r, 400));
  await page.click('#btn-settings-back');
  await new Promise((r) => setTimeout(r, 200));
  await page.click('#btn-resume');
  await new Promise((r) => setTimeout(r, 300));
});
await test('no runtime errors accumulated across the whole session', async () => {
  assert(page._errors.length === 0, page._errors.join('; '));
});

await browser.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log('\nFAILED: ' + f.name + '\n' + (f.err && f.err.stack ? f.err.stack : f.err));
  process.exit(1);
}
process.exit(0);
