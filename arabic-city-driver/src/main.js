// Sahra City Driver — main application glue.
// Boots the world, owns the game state machine and the fixed-timestep loop.

import {
  clamp, damp, wrapAngle, formatTime, headingVec, mat4FromYaw, mat4Mul, mat4RotX, mat4Translate, mat4Identity,
} from './core/math.js';
import { rngFor, rngRange, rngPick, mulberry32 } from './core/rng.js';
import { t as tr, detectLang } from './core/i18n.js';
import {
  loadSettings, saveSettings, sanitizeSettings, loadBestLap, saveBestLap, loadLanterns, saveLanterns,
} from './core/storage.js';
import { makeLayout, snapToRoad } from './world/layout.js';
import { buildCity } from './world/city.js';
import { CAR, createCarState, stepCar, resetCar, isOffroad } from './sim/car.js';
import {
  createTrialState, startTrial, updateTrial, checkpointBearing, createLanternState, updateLanterns, wrongWay,
} from './sim/timeTrial.js';
import { createTraffic, stepTraffic } from './sim/traffic.js';
import {
  createSignals, stepSignals, signalAt, nextSignal, redLightCrossed, isWrongSide, SIGNAL,
} from './sim/signals.js';
import {
  createPolice, stepPolice, reportCrime, clearWanted, spawnUnitNear, POLICE,
} from './sim/police.js';
import { DAMAGE, damageStage, damageTint, smokes, applyDamage, crashDamage, repair } from './sim/damage.js';
import { createPedestrians, stepPedestrians, pedCasualties } from './sim/pedestrians.js';
import { buildSignalLamps, SIG_VERT_CAP, SIG_VERTS_PER_LAMP } from './render/signal_mesh.js';
import {
  buildPedTemplates, skinPeds, buildPedBlobs, PED_VERTS, PED_ACTIVE, PED_BLOB_VERTS,
} from './render/ped_mesh.js';
import { createCamera, snapCamera, updateCamera, cycleCamera, setCameraMode, CAMERA_MODES } from './sim/camera.js';
import { createEnvironment, stepEnvironment, viewEnvironment } from './render/env.js';
import { Renderer } from './render/renderer.js';
import {
  buildGateModel, buildLanternModel, buildLampModel, buildBlobModel, Particles,
  buildPoliceStrobeModel, buildBlinkerModel,
} from './render/models.js';
import { buildCar, buildWheel } from './render/car_mesh.js';
import { AudioEngine } from './core/audio.js';
import { Minimap, Banner, applyStaticText, show, setText } from './ui/hud.js';

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- boot
const canvas = $('gl');
const settings = loadSettings();
let lang = settings.lang || detectLang();
let bestLap = loadBestLap();

const layout = makeLayout('sahra-v2');
const world = buildCity(layout, 'sahra-v2');

// make the world hash usable by physics (it was built in city.js)
const roadBounds = {
  half: layout.HALF, roadHalf: layout.ROAD / 2, grid: layout.GRID, streetC: layout.streetC,
};

const renderer = new Renderer(canvas, { quality: settings.quality });
let glOk = renderer.init();
if (!glOk) {
  $('nogl').style.display = 'flex';
  $('loading').classList.add('hidden');
} else {
  boot();
}

function boot() {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  renderer.uploadWorld(world);
  renderer.uploadSkyline(world.skyline, world.skyline ? world.skyline.extent : 820);

  // ---- models (smooth lofted cars — see render/car_mesh.js)
  const PLAYER_STYLE = 'sport';
  // the player drives Fadi's modern 2026 yellow taxi: black panoramic roof,
  // L-shaped DRLs, aero splitter/diffuser, checker stripe, aero roof sign & turbine wheels
  const playerModel = buildCar({ style: PLAYER_STYLE, color: [0.97, 0.79, 0.13], taxi: true, name: 'Fadi', modern: true });
  renderer.uploadMesh('player', playerModel.vertices);
  const wheelM = buildWheel(playerModel.spec.wheelR, playerModel.spec.wheelW, { modern: true });
  renderer.uploadMesh('wheel', wheelM.vertices);
  const gateM = buildGateModel(14, 7.2);
  renderer.uploadMesh('gate', gateM.vertices);
  const lanternM = buildLanternModel();
  renderer.uploadMesh('lantern', lanternM.vertices);
  const lampM = buildLampModel();
  renderer.uploadMesh('lamp', lampM.vertices);
  const blobM = buildBlobModel(1.5, 3.1);
  renderer.uploadMesh('blob', blobM.vertices);

  // traffic meshes: a mix of modern body styles, wheels baked in (1 draw call)
  const trafficColors = [
    [0.88, 0.88, 0.86], // white sedan
    [0.58, 0.61, 0.66], // silver SUV
    [0.16, 0.28, 0.50], // blue hatch
    [0.60, 0.16, 0.13], // red sport
    [0.22, 0.40, 0.28], // green SUV
    [0.93, 0.80, 0.28], // yellow taxi (van)
    [0.90, 0.74, 0.20], // yellow taxi (sedan)
    [0.70, 0.64, 0.54], // beige van
  ];
  const trafficStyles = ['sedan', 'suv', 'hatch', 'sport', 'suv', 'van', 'sedan', 'van'];
  for (let i = 0; i < 8; i++) {
    const m = buildCar({ style: trafficStyles[i], color: trafficColors[i], taxi: i === 5 || i === 6, bakeWheels: true });
    renderer.uploadMesh('traffic' + i, m.vertices);
  }
  // police interceptor (white/blue livery, light bar, push bar) + dynamic lamps
  const policeM = buildCar({ style: 'sedan', color: [0.93, 0.94, 0.96], police: true, bakeWheels: true });
  renderer.uploadMesh('police', policeM.vertices);
  renderer.uploadMesh('strobe', buildPoliceStrobeModel().vertices);
  renderer.uploadMesh('blinkL', buildBlinkerModel(-1).vertices);
  renderer.uploadMesh('blinkR', buildBlinkerModel(1).vertices);
  // traffic-signal lamp faces streamed every frame (one draw call for all signals near)
  renderer.uploadMesh('signals', new Float32Array(12), null, true);
  {
    const gl = renderer.gl, m = renderer.vaos.signals;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, SIG_VERT_CAP * SIG_VERTS_PER_LAMP * 12 * 4, gl.DYNAMIC_DRAW);
    m.cap = SIG_VERT_CAP * SIG_VERTS_PER_LAMP * 12 * 4;
  }
  const sigLampData = new Float32Array(SIG_VERT_CAP * SIG_VERTS_PER_LAMP * 12);

  // street lamps along the main avenues (dynamic batch as individual draws is
  // expensive — bake as static extra mesh uploaded at the end of the world)
  // (Skipped for now; visual focus is the city itself.)

  // ---- particles
  const particles = new Particles(700);
  const pVAO = renderer.gl.createVertexArray();
  const pVBO = renderer.gl.createBuffer();
  renderer.gl.bindVertexArray(pVAO);
  renderer.gl.bindBuffer(renderer.gl.ARRAY_BUFFER, pVBO);
  renderer.gl.bufferData(renderer.gl.ARRAY_BUFFER, particles.data.byteLength, renderer.gl.DYNAMIC_DRAW);
  renderer.gl.enableVertexAttribArray(0); renderer.gl.vertexAttribPointer(0, 3, renderer.gl.FLOAT, false, 32, 0);
  renderer.gl.enableVertexAttribArray(1); renderer.gl.vertexAttribPointer(1, 1, renderer.gl.FLOAT, false, 32, 12);
  renderer.gl.enableVertexAttribArray(2); renderer.gl.vertexAttribPointer(2, 4, renderer.gl.FLOAT, false, 32, 16);
  renderer.gl.bindVertexArray(null);
  const particleBatch = { vao: pVAO, vbo: pVBO, count: 0 };

  // ---- simulation state
  const worldForSim = { hash: world.hash, bound: 880, roadBounds };
  const car = createCarState(layout.spawn.x, layout.spawn.z, layout.spawn.h);
  const signals = createSignals(layout.GRID);
  const traffic = createTraffic(world.lanes, rngFor('traffic', 7), { layout, signals });
  const police = createPolice(layout, worldForSim, rngFor('police', 3), { count: POLICE.startUnits, signals });
  // ---- pedestrians: 1-3 walkers per block, skinned on the CPU into one
  // dynamic vertex buffer (single draw call + single sun-shadow draw).
  const peds = createPedestrians(layout, rngFor('peds', 11), mulberry32(0x5eed));
  const pedTemplates = buildPedTemplates(peds.list);
  const pedBatch = {
    data: new Float32Array(PED_ACTIVE * PED_VERTS * 12),
    buffer: { vao: null, vbo: null, count: 0 },
  };
  {
    const gl = renderer.gl;
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, pedBatch.data.byteLength, gl.DYNAMIC_DRAW);
    const S = 12 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, S, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, S, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, S, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, S, 36);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, S, 44);
    gl.bindVertexArray(null);
    // zero-length placeholder upload so the renderer VAO exists; real data is
    // streamed with updateMesh every frame.
    renderer.uploadMesh('peds', new Float32Array(12), null, true);
    const m = renderer.vaos.peds;
    gl.deleteVertexArray(m.vao);
    m.vao = vao; m.vbo = vbo; m.cap = pedBatch.data.byteLength; m.count = 0;
    pedBatch.buffer.vao = vao; pedBatch.buffer.vbo = vbo;
    // per-pedestrian soft contact-shadow quads: a dynamic mesh in the world
    // vertex format (MAT_BLOB), streamed every frame and drawn with drawMesh
    pedBatch.blob = {
      data: new Float32Array(PED_ACTIVE * PED_BLOB_VERTS * 12),
      buffer: { vao: null, vbo: null, count: 0 },
    };
    renderer.uploadMesh('pedblob', new Float32Array(12), null, true);
    const bm = renderer.vaos.pedblob;
    gl.bindBuffer(gl.ARRAY_BUFFER, bm.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, pedBatch.blob.data.byteLength, gl.DYNAMIC_DRAW);
    bm.cap = pedBatch.blob.data.byteLength; bm.count = 0;
    pedBatch.blob.buffer = bm;
  }
  const pedActive = new Int32Array(PED_ACTIVE);
  let pedDrawn = 0;
  // camera info for pedestrian selection, filled in each frame before skinning
  const pedCam = { eye: [layout.spawn.x, 3, layout.spawn.z + 8], fwd: { x: 0, z: -1 } };
  const trial = createTrialState(layout);
  trial.best = bestLap;
  const lanternState = createLanternState(layout, loadLanterns());
  const camera = createCamera();
  setCameraMode(camera, settings.camera || 0);
  snapCamera(camera, car);
  const env = createEnvironment(settings.light || 'golden');
  const audio = new AudioEngine();
  audio.applySettings(settings);
  const minimap = new Minimap($('map'), layout);
  const banner = new Banner('msg');

  // ---- game state machine
  const game = {
    mode: 'trial',            // trial | free
    state: 'start',           // start | playing | paused | settings
    paused: false,
    started: false,
    kmDriven: 0,
    time: 0,
    fps: 60,
    fpsAccum: 0, fpsFrames: 0,
    wrongWayTimer: 0,
    camTagTimer: 0,
    quality: settings.quality,
    wanted: 0,             // current police wanted level 0..5
    bustedTimer: 0,
    sirenVol: 0,           // nearest chasing unit's volume 0..1
    sirenHigh: false,
    sirenPulseT: 0,
    blinkerTickT: 0,
    signalWarn: null,      // { i, j, color, t } highlighted on the minimap
    redLightTimer: 0,
    wrongSideTimer: 0,
    damageWarnT: 0,
    wrecksSeen: 0,
  };

  const input = {
    up: false, down: false, left: false, right: false, handbrake: false,
    steerAxis: 0, throttleAxis: 0,
    touch: { gas: false, brake: false, left: false, right: false, handbrake: false },
    orbitInput: 0,
  };

  // ------------------------------------------------------------ UI wiring
  function refreshLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    applyStaticText(lang);
    // dynamic buttons
    const modeFree = tr(lang, 'btnStartFree');
    const modeTrial = tr(lang, 'btnStartTrial');
    $('btn-toggle-mode').textContent = game.mode === 'trial' ? modeFree : modeTrial;
    $('pause-mode-tag').textContent = game.mode === 'trial' ? tr(lang, 'modeTrial') : tr(lang, 'modeFree');
    $('btn-mute').textContent = tr(lang, 'btnResetBest');
    updateModeTag();
    buildSettingsUI();
  }

  function updateModeTag() {
    const tag = game.mode === 'trial' ? 'TIME TRIAL · حلقة الزمن' : 'FREE ROAM · جولة حرّة';
    setText('mode-tag', tag);
  }

  function showOverlay(which) {
    show('start', which === 'start');
    show('menu', which === 'menu');
    show('settingsOverlay', which === 'settings');
  }

  function enterPaused(openMenu) {
    if (game.state !== 'playing') return;
    game.state = 'paused';
    game.paused = true;
    showOverlay('menu');
    refreshPauseInfo();
    audio.setPaused(true);
    void openMenu;
  }
  function resumeGame() {
    game.state = 'playing';
    game.paused = false;
    showOverlay(null);
    audio.setPaused(false);
  }

  function refreshPauseInfo() {
    setText('pause-best', bestLap === null ? '—' : formatTime(bestLap));
    setText('pause-laps', String(trial.lapCount));
  }

  function startGame(freeRoam) {
    game.started = true;
    game.mode = freeRoam ? 'free' : 'trial';
    resetCar(car, layout.spawn.x, layout.spawn.z, layout.spawn.h);
    clearWanted(police.justice);
    police.units.forEach((u) => { u.mode = 'patrol'; u.siren = 0; });
    game.wanted = 0;
    snapCamera(camera, car);
    if (game.mode === 'trial') {
      trial.best = bestLap;
      startTrial(trial);
      banner.flash(tr(lang, 'msgGo'), 1500);
    } else {
      trial.lapRunning = false;
      banner.flash(tr(lang, 'msgFreeRoam'), 2400);
    }
    updateModeTag();
    showOverlay(null);
    game.state = 'playing';
    game.paused = false;
    last = performance.now();
    audio.unlock();
    audio.applySettings(settings);
    audio.uiClick();
  }

  function toggleMode() {
    if (game.mode === 'trial') {
      game.mode = 'free';
      trial.lapRunning = false;
      banner.flash(tr(lang, 'msgFreeRoam'), 2200);
    } else {
      game.mode = 'trial';
      resetCar(car, layout.spawn.x, layout.spawn.z, layout.spawn.h);
      snapCamera(camera, car);
      trial.best = bestLap;
      startTrial(trial);
      banner.flash(tr(lang, 'msgTrial'), 2200);
    }
    updateModeTag();
    refreshLang();
    audio.uiClick();
  }

  function restartLap() {
    resetCar(car, layout.spawn.x, layout.spawn.z, layout.spawn.h);
    snapCamera(camera, car);
    game.mode = 'trial';
    trial.best = bestLap;
    startTrial(trial);
    banner.flash(tr(lang, 'msgGo'), 1400);
    updateModeTag();
    resumeGame();
  }

  function resetCarToRoad() {
    const snapped = (car.damage || 0) > 0.02 || car.wrecked;
    const snap = snapToRoad(layout, car.x, car.z);
    resetCar(car, snap.x, snap.z, snap.h);
    snapCamera(camera, car);
    banner.flash(snapped ? tr(lang, 'msgRepaired') : tr(lang, 'msgReset'), 1200);
    audio.uiBack();
  }

  $('btn-start').onclick = () => startGame(false);
  $('btn-free').onclick = () => startGame(true);
  $('btn-resume').onclick = () => { audio.uiClick(); resumeGame(); };
  $('btn-restart').onclick = () => { audio.uiClick(); restartLap(); };
  $('btn-toggle-mode').onclick = () => { toggleMode(); refreshPauseInfo(); };
  $('btn-settings').onclick = () => { audio.uiClick(); openSettings(); };
  $('btn-settings-start').onclick = () => { audio.uiClick(); openSettings(); };
  $('btn-settings-back').onclick = () => { audio.uiBack(); closeSettings(); };
  $('btn-mute').onclick = () => {
    // reset best lap (button label is data-i18n btnResetBest)
    bestLap = null; trial.best = null;
    saveBestLap(null);
    refreshPauseInfo();
    banner.flash(tr(lang, 'btnResetBest'), 1200);
    audio.uiClick();
  };
  $('btn-lang-start').onclick = () => { lang = lang === 'en' ? 'ar' : 'en'; settings.lang = lang; saveSettings(settings); refreshLang(); audio.uiClick(); };
  $('btn-fullscreen').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };
  $('btn-reload').onclick = () => location.reload();

  function openSettings() { showOverlay('settings'); game.settingsOpen = true; }
  function closeSettings() {
    game.settingsOpen = false;
    showOverlay(game.state === 'paused' ? 'menu' : (game.state === 'start' ? 'start' : null));
  }

  // ------------------------------------------------------------ settings UI
  function buildSettingsUI() {
    const root = $('settings');
    if (!root) return;
    root.innerHTML = '';
    const section = (title) => {
      const h = document.createElement('h3'); h.textContent = title; root.appendChild(h);
    };
    const row = (label, control) => {
      const r = document.createElement('div'); r.className = 'row';
      const l = document.createElement('label'); l.textContent = label;
      r.appendChild(l); r.appendChild(control); root.appendChild(r);
      return r;
    };
    const seg = (options, current, onPick) => {
      const wrap = document.createElement('div'); wrap.className = 'seg';
      for (const o of options) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = o.label;
        if (o.value === current) b.classList.add('on');
        b.onclick = () => { onPick(o.value); audio.uiClick(); buildSettingsUI(); };
        wrap.appendChild(b);
      }
      return wrap;
    };
    const slider = (value, onInput) => {
      const s = document.createElement('input');
      s.type = 'range'; s.min = '0'; s.max = '1'; s.step = '0.02'; s.value = String(value);
      s.oninput = () => onInput(parseFloat(s.value));
      s.onchange = () => { saveSettings(settings); };
      return s;
    };

    section(tr(lang, 'secAudio'));
    row(tr(lang, 'lblMaster'), slider(settings.masterVol, (v) => { settings.masterVol = v; audio.applySettings(settings); }));
    row(tr(lang, 'lblEngine'), slider(settings.engineVol, (v) => { settings.engineVol = v; audio.applySettings(settings); }));
    row(tr(lang, 'lblSfx'), slider(settings.sfxVol, (v) => { settings.sfxVol = v; audio.applySettings(settings); }));
    row(tr(lang, 'lblSound'), seg([
      { label: tr(lang, 'on'), value: false }, { label: tr(lang, 'off'), value: true },
    ], settings.muted, (v) => { settings.muted = v; audio.applySettings(settings); saveSettings(settings); }));

    section(tr(lang, 'secVideo'));
    row(tr(lang, 'lblQuality'), seg([
      { label: tr(lang, 'qLow'), value: 'low' }, { label: tr(lang, 'qMed'), value: 'medium' }, { label: tr(lang, 'qHigh'), value: 'high' },
    ], settings.quality, (v) => {
      settings.quality = v; saveSettings(settings);
      renderer.setQuality(v); game.quality = v;
      renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    }));
    row(tr(lang, 'lblLight'), seg([
      { label: tr(lang, 'lNoon'), value: 'noon' }, { label: tr(lang, 'lGolden'), value: 'golden' },
      { label: tr(lang, 'lNight'), value: 'night' }, { label: tr(lang, 'lAuto'), value: 'auto' },
    ], settings.light, (v) => { settings.light = v; saveSettings(settings); }));
    row(tr(lang, 'lblFps'), seg([
      { label: tr(lang, 'on'), value: true }, { label: tr(lang, 'off'), value: false },
    ], settings.showFps, (v) => { settings.showFps = v; saveSettings(settings); $('fps').style.display = v ? 'block' : 'none'; }));

    section(tr(lang, 'secGame'));
    row(tr(lang, 'lblCamera'), seg(CAMERA_MODES.map((m, i) => ({
      label: [tr(lang, 'camChase'), tr(lang, 'camHood'), tr(lang, 'camOrbit'), tr(lang, 'camBumper')][i], value: i,
    })), camera.mode, (v) => { settings.camera = v; saveSettings(settings); setCameraMode(camera, v); }));
    row(tr(lang, 'lblLang'), seg([
      { label: 'English', value: 'en' }, { label: 'العربية', value: 'ar' },
    ], lang, (v) => { lang = v; settings.lang = v; saveSettings(settings); refreshLang(); }));
    row(tr(lang, 'lblTouch'), seg([
      { label: tr(lang, 'on'), value: true }, { label: tr(lang, 'off'), value: false },
    ], touchEnabled(), (v) => { settings.touch = v; saveSettings(settings); applyTouchVisibility(); }));

    const actions = document.createElement('div');
    actions.style.marginTop = '8px';
    const bL = document.createElement('button'); bL.type = 'button'; bL.className = 'ghost'; bL.style.fontSize = '12px';
    bL.textContent = tr(lang, 'btnResetLanterns');
    bL.onclick = () => {
      lanternState.collected.clear(); lanternState.found = 0; saveLanterns([]);
      banner.flash(tr(lang, 'btnResetLanterns'), 1100); audio.uiClick();
    };
    actions.appendChild(bL);
    root.appendChild(actions);
  }

  function isTouchDevice() {
    return (typeof window !== 'undefined') && ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }
  function touchEnabled() {
    // settings.touch: true/false = explicit user choice; null = auto-detect
    return settings.touch === true || (settings.touch === null && isTouchDevice());
  }
  function applyTouchVisibility() {
    $('touch').style.display = touchEnabled() ? 'block' : 'none';
  }

  // ------------------------------------------------------------ input
  const KEYMAP = {
    KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  };
  window.addEventListener('keydown', (e) => {
    if (e.repeat) {
      if (KEYMAP[e.code] || e.code === 'Space') e.preventDefault();
      return;
    }
    if (KEYMAP[e.code]) { input[KEYMAP[e.code]] = true; e.preventDefault(); }
    if (e.code === 'Space') { input.handbrake = true; e.preventDefault(); }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      if (game.state === 'playing') enterPaused(true);
      else if (game.state === 'paused') resumeGame();
      else if (game.state === 'settings' || game.settingsOpen) closeSettings();
      return;
    }
    if (game.state === 'start') {
      if (e.code === 'Enter') startGame(false);
      if (e.code === 'KeyF') startGame(true);
      return;
    }
    if (game.state !== 'playing') return;
    audio.unlock();
    if (e.code === 'KeyC') { cycleCamera(camera); showCamTag(); audio.uiClick(); }
    if (e.code === 'KeyR') resetCarToRoad();
    if (e.code === 'KeyT') toggleMode();
    if (e.code === 'KeyM') { settings.muted = !settings.muted; saveSettings(settings); audio.applySettings(settings); }
    if (e.code === 'KeyH') audio.horn();
    if (e.code === 'KeyQ') { car.blinker = car.blinker === -1 ? 0 : -1; audio.blinkerTick(false); }
    if (e.code === 'KeyE') { car.blinker = car.blinker === 1 ? 0 : 1; audio.blinkerTick(true); }
    if (e.code === 'KeyV') { settings.light = ({ noon: 'golden', golden: 'night', night: 'auto', auto: 'noon' })[settings.light] || 'golden'; saveSettings(settings); }
  });
  window.addEventListener('keyup', (e) => {
    if (KEYMAP[e.code]) input[KEYMAP[e.code]] = false;
    if (e.code === 'Space') input.handbrake = false;
  });
  window.addEventListener('blur', () => {
    input.up = input.down = input.left = input.right = input.handbrake = false;
    if (game.state === 'playing') enterPaused(true);
  });

  function showCamTag() {
    const names = [tr(lang, 'camChase'), tr(lang, 'camHood'), tr(lang, 'camOrbit'), tr(lang, 'camBumper')];
    const el = $('camtag');
    el.textContent = names[camera.mode % 4];
    el.style.display = 'block';
    game.camTagTimer = 1.4;
  }

  // touch controls
  document.querySelectorAll('#touch [data-touch]').forEach((btn) => {
    const action = btn.getAttribute('data-touch');
    const set = (down) => (e) => {
      e.preventDefault();
      btn.classList.toggle('down', down);
      if (action === 'gas') input.touch.gas = down;
      if (action === 'brake') input.touch.brake = down;
      if (action === 'left') input.touch.left = down;
      if (action === 'right') input.touch.right = down;
      if (action === 'handbrake') input.touch.handbrake = down;
      if (action === 'reset' && down) resetCarToRoad();
      if (action === 'pause' && down) { if (game.state === 'playing') enterPaused(true); else if (game.state === 'paused') resumeGame(); }
      if (down) audio.unlock();
    };
    btn.addEventListener('pointerdown', set(true));
    btn.addEventListener('pointerup', set(false));
    btn.addEventListener('pointercancel', set(false));
    btn.addEventListener('pointerleave', set(false));
  });

  // gamepad polling
  let padPrev = {};
  function pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }
    if (!pad) { input.steerAxis = 0; input.throttleAxis = 0; return; }
    const ax = pad.axes[0] || 0;
    input.steerAxis = Math.abs(ax) > 0.18 ? ax : 0;
    const rt = pad.buttons[7] ? pad.buttons[7].value : 0;
    const lt = pad.buttons[6] ? pad.buttons[6].value : 0;
    input.throttleAxis = rt - lt;
    const a = pad.buttons[0] && pad.buttons[0].pressed;
    input.handbrake = input.handbrake || a;
    if (pad.buttons[3] && pad.buttons[3].pressed && !padPrev[3]) { cycleCamera(camera); showCamTag(); }
    if (pad.buttons[9] && pad.buttons[9].pressed && !padPrev[9]) {
      if (game.state === 'playing') enterPaused(true); else if (game.state === 'paused') resumeGame();
    }
    padPrev = {};
    if (pad.buttons[3]) padPrev[3] = pad.buttons[3].pressed;
    if (pad.buttons[9]) padPrev[9] = pad.buttons[9].pressed;
  }

  canvas.addEventListener('pointerdown', () => audio.unlock());
  window.addEventListener('resize', () => renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1));

  // ------------------------------------------------------------ HUD updates
  const arrowEl = $('arrow');
  function updateHud(dt) {
    setText('kmh', String(Math.round(car.speed * 3.6)));
    const bar = $('speedbar');
    if (bar) bar.style.width = Math.min(100, car.speed / CAR.maxSpeed * 100).toFixed(1) + '%';
    setText('km', game.kmDriven.toFixed(1) + ' km');
    setText('ctot', String(trial.checkpoints.length));
    if (game.mode === 'trial') {
      setText('clock', formatTime(trial.lapTime));
      setText('cnum', String(trial.cpIndex));
      const cp = trial.checkpoints[trial.cpIndex];
      if (cp) {
        const rel = checkpointBearing(cp, car);
        arrowEl.style.transform = 'rotate(' + (rel * 180 / Math.PI).toFixed(0) + 'deg)';
        arrowEl.style.display = 'inline-block';
      }
    } else {
      setText('clock', '--:--.-');
      setText('cnum', '—');
      arrowEl.style.transform = 'rotate(0deg)';
    }
    // damage bar (0..100% broken) and next-signal dot
    const dmgEl = $('dmgbar');
    if (dmgEl) dmgEl.style.width = Math.min(100, Math.round(car.damage * 100)) + '%';
    const sigEl = $('sigdot');
    if (sigEl && game.signalWarn) {
      const c = game.signalWarn.color;
      sigEl.style.color = c === 'green' ? '#7fe08a' : c === 'yellow' ? '#ffc94a' : '#ff5a45';
      sigEl.title = tr(lang, 'lblSignal') + ': ' + tr(lang, c === 'green' ? 'sigGreen' : c === 'yellow' ? 'sigYellow' : 'sigRed');
    } else if (sigEl) { sigEl.style.color = 'rgba(255,255,255,.25)'; }
    // wanted stars
    const wEl = $('wanted');
    if (wEl) {
      const showW = game.wanted > 0;
      wEl.style.display = showW ? 'block' : 'none';
      if (showW) {
        const st = $('stars');
        if (st) st.innerHTML = '★'.repeat(game.wanted) + '<span class="off">' + '★'.repeat(Math.max(0, 5 - game.wanted)) + '</span>';
      }
    }
    const bestTxt = bestLap === null ? tr(lang, 'bestNone') : formatTime(bestLap);
    setText('best', tr(lang, 'lblBest') + ' ' + bestTxt + ' · ' + tr(lang, 'lblLap') + ' ' + trial.lapCount);
    setText('lfound', String(lanternState.found));
    setText('ltot', String(lanternState.total));
    if (settings.showFps) setText('fps', Math.round(game.fps) + ' FPS');
    if (game.camTagTimer > 0) {
      game.camTagTimer -= dt;
      if (game.camTagTimer <= 0) $('camtag').style.display = 'none';
    }
    minimap.draw({
      mode: game.mode, checkpoints: trial.checkpoints, cpIndex: trial.cpIndex,
      lanterns: lanternState.spots.map((s) => ({ x: s.x, z: s.z, collected: lanternState.collected.has(s.id) })),
      traffic: traffic.cars, peds: peds.list, car,
      police: police.units, signals, layout,
    });
  }

  // ------------------------------------------------------------ world events
  function onTrailEvent(ev) {
    if (ev.type === 'checkpoint') {
      banner.flash(tr(lang, 'msgCheckpoint') + ' ' + ev.index + '/' + ev.total, 1100);
      audio.checkpoint();
    } else if (ev.type === 'lap') {
      const isRecord = ev.isBest && bestLap !== null; // strictly better than stored best
      if (ev.isBest) { bestLap = ev.time; saveBestLap(bestLap); }
      const msg = tr(lang, 'msgLap') + ' ' + ev.lap + ' — ' + formatTime(ev.time) + (ev.isBest ? ' ★ ' + tr(lang, 'msgNewBest') : '');
      banner.flash(msg, 2600);
      audio.lapComplete(ev.isBest);
      void isRecord;
    }
  }
  function onLanternEvents(evs) {
    for (const ev of evs) {
      if (ev.type === 'lantern') {
        saveLanterns(Array.from(lanternState.collected));
        banner.flash(tr(lang, 'msgLantern') + ' ' + ev.found + '/' + ev.total, 1300);
        audio.lantern();
        for (let i = 0; i < 24; i++) {
          const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 3;
          particles.spawn(car.x, 0.4 + Math.random(), car.z, Math.cos(a) * sp, 2 + Math.random() * 3, Math.sin(a) * sp, 0.8 + Math.random() * 0.6, 0.5, [1, 0.85, 0.4, 1], 0.6);
        }
      } else if (ev.type === 'lanternsComplete') {
        banner.flash(tr(lang, 'msgLanternAll'), 2600);
        audio.lapComplete(true);
      }
    }
  }

  const sessionStats = { crashes: 0, wrecks: 0, damageDone: 0, pedHits: 0, pedInjured: 0, pedKilled: 0, redLights: 0, wrongSide: 0, busts: 0 };
  let crimeCooldown = 0;
  function reportCrimeIf(justiceState, kind, x, z) {
    if (crimeCooldown > 0) return;
    crimeCooldown = 0.45;
    reportCrime(justiceState.justice, kind, x, z, game.time);
    game.wanted = justiceState.justice.level;
  }
  window.__SCDStats = () => sessionStats;

  // ------------------------------------------------------------ main loop
  const tmpModel = mat4Identity();
  const tmpId = mat4Identity();
  const tmpBase = mat4Identity();
  const tmpWheel = mat4Identity();
  const tmpPart = mat4Identity();
  let last = performance.now();
  let accumulator = 0;
  const FIXED = 1 / 120;

  function consumeAndStep(dt) {
    if (crimeCooldown > 0) crimeCooldown -= dt;
    // gather input
    const throttle = clamp((input.up ? 1 : 0) - (input.down ? 1 : 0) + input.throttleAxis + (input.touch.gas ? 1 : 0) - (input.touch.brake ? 1 : 0), -1, 1);
    const steer = clamp((input.right ? 1 : 0) - (input.left ? 1 : 0) + input.steerAxis + (input.touch.right ? 1 : 0) - (input.touch.left ? 1 : 0), -1, 1);
    const hb = input.handbrake || input.touch.handbrake;
    // sub-step the world physics in fixed chunks for stability
    accumulator += dt;
    let steps = 0;
    while (accumulator >= FIXED && steps < 20) {
      stepCar(car, { throttle, steer, handbrake: hb }, worldForSim, FIXED);
      accumulator -= FIXED;
      steps++;
    }
    if (steps === 20) accumulator = 0;

    game.kmDriven += car.speed * dt / 1000;

    // time trial & lanterns
    if (game.mode === 'trial') {
      const evs = updateTrial(trial, car, dt);
      for (const e of evs) onTrailEvent(e);
      // wrong-way warning
      const cp = trial.checkpoints[trial.cpIndex];
      if (cp && wrongWay(cp, car)) {
        game.wrongWayTimer += dt;
        if (game.wrongWayTimer > 1.6) {
          banner.flash('⚠ ' + tr(lang, 'msgWrongWay'), 900);
          audio.wrongWay();
          game.wrongWayTimer = -1.6;
        }
      } else if (game.wrongWayTimer > 0) game.wrongWayTimer = 0;
    }
    const levs = updateLanterns(lanternState, car, dt);
    if (levs.length) onLanternEvents(levs);

    // ---- signals, traffic, police, pedestrians (the world keeps running)
    stepSignals(signals, dt);
    const tevs = stepTraffic(traffic, car, dt);
    for (const e of tevs) {
      if (e.type === 'horn') { const d = Math.hypot(e.x - car.x, e.z - car.z); if (d < 120) audio.trafficHorn(clamp(1 - d / 120, 0.1, 1)); }
      if (e.type === 'bump') {
        const rel = e.rel || 0;
        if (rel > 6) { audio.crunch(Math.min(1, rel / 16)); audio.metalRattle(Math.min(1, rel / 20)); }
        else audio.impact(4 + rel);
        if (rel > 3.2 && e.player > 0) {
          reportCrimeIf(police, 'hitCar', car.x, car.z);
          sessionStats.crashes++;
          sessionStats.damageDone += e.player;
        }
      }
      if (e.type === 'wreck') {
        sessionStats.wrecks++;
        banner.flash(tr(lang, 'msgWrecked'), 1400);
        for (let k = 0; k < 14; k++) particles.spawn(e.x + (Math.random() - 0.5) * 2, 0.9 + Math.random() * 0.8, e.z + (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 4, 1.6 + Math.random() * 2.6, (Math.random() - 0.5) * 4, 1.1 + Math.random(), 0.8, k % 2 ? [0.22, 0.22, 0.24, 0.8] : [1.0, 0.55, 0.15, 0.85], 1.6);
      }
    }
    // player damage feedback: wall hits, engine smoke, breakdown
    if (car.impact > 2.5) {
      const rel = car.impact;
      if (rel > 6) { audio.crunch(Math.min(1, rel / 16)); audio.metalRattle(Math.min(1, rel / 20)); }
      else audio.impact(rel);
      if (rel > 5) {
        for (let k = 0; k < 8; k++) particles.spawn(car.x + (Math.random() - 0.5) * 1.6, 0.7 + Math.random(), car.z + (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 5, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 5, 0.6 + Math.random() * 0.5, 0.35, [1, 0.82, 0.45, 0.9], 1.8);
      }
    }
    if (car.wrecked && game.damageWarnT <= 0) {
      game.damageWarnT = 3;
      banner.flash(tr(lang, 'msgWreckedPlayer'), 1600);
    }
    if (game.damageWarnT > 0) game.damageWarnT -= dt;

    // ---- police: chase, wanted level, busted
    police.others = traffic.cars.concat([car]);
    const pevs = stepPolice(police, car, dt);
    for (const e of pevs) {
      if (e.type === 'wanted') {
        game.wanted = e.level;
        if (e.level > 0) { audio.wanted(e.level); banner.flash(tr(lang, 'msgWanted') + ' ' + '★'.repeat(e.level), 1500); }
        else { banner.flash(tr(lang, 'msgCleared'), 1300); audio.cleared(); }
      } else if (e.type === 'busted') {
        banner.flash(tr(lang, 'msgBusted'), 1800);
        audio.policeHorn();
        sessionStats.busts++;
        game.bustedTimer = 2.4;
      } else if (e.type === 'bump') {
        const rel = e.rel || 0;
        if (rel > 4) { audio.crunch(Math.min(1, rel / 14)); audio.metalRattle(0.5); }
        else audio.thud(0.4);
      }
    }
    game.wanted = police.justice.level;
    if (game.bustedTimer > 0) {
      game.bustedTimer -= dt;
      // impound: the car is towed back to the nearest road, good as new
      if (game.bustedTimer <= 0) { resetCarToRoad(); game.bustedTimer = 0; }
    }
    // the siren: distance-weighted two-tone wail from the closest chasing unit
    let sirenVol = 0, sirenHigh = false;
    for (const u of police.units) {
      if (u.mode !== 'chase' || u.wrecked) continue;
      const d = Math.hypot(u.x - car.x, u.z - car.z);
      const v = clamp(1 - d / 150, 0, 1);
      if (v > sirenVol) { sirenVol = v; sirenHigh = (Math.floor(game.time * 2.2) % 2) === 1; }
    }
    game.sirenVol = sirenVol; game.sirenHigh = sirenHigh;
    if (sirenVol > 0.03) {
      game.sirenPulseT -= dt;
      if (game.sirenPulseT <= 0) { game.sirenPulseT = 0.42; audio.sirenPulse(sirenVol, sirenHigh); }
    }

    // ---- player's own traffic-rule checks: red lights + wrong side of the road
    const sig = nextSignal(layout, signals, car.x, car.z, car.h, 64);
    if (sig) {
      if (game.lastStopLine && game.lastStopLine.i === sig.i && game.lastStopLine.j === sig.j) {
        const crossed = redLightCrossed(sig, game.lastStopLine.along, car.speed);
        if (crossed) {
          reportCrimeIf(police, 'redLight', car.x, car.z);
          banner.flash('⚠ ' + tr(lang, 'msgRedLight'), 1200);
          audio.warnBeep();
          sessionStats.redLights++;
        }
      }
      game.lastStopLine = { i: sig.i, j: sig.j, along: sig.along, color: sig.color };
      game.signalWarn = { i: sig.i, j: sig.j, color: sig.color, remaining: sig.remaining, dist: sig.along - sig.stopAt };
    } else {
      game.lastStopLine = null; game.signalWarn = null;
    }
    // wrong side of the road (against the flow) at speed
    if (car.speed > 4 && isWrongSide(layout, car.x, car.z, car.h)) {
      game.wrongSideTimer += dt;
      if (game.wrongSideTimer > 1.4) {
        banner.flash('⚠ ' + tr(lang, 'msgWrongSide'), 1000);
        audio.warnBeep();
        reportCrimeIf(police, 'wrongSide', car.x, car.z);
        sessionStats.wrongSide++;
        game.wrongSideTimer = -3.0;
      }
    } else if (game.wrongSideTimer > 0) {
      game.wrongSideTimer = Math.max(0, game.wrongSideTimer - dt);
    }

    // ---- pedestrians: can be knocked down, injured or killed by any car
    const pedEvs = stepPedestrians(peds, car, dt, { cars: traffic.cars.concat(police.units.map((u) => ({ x: u.x, z: u.z, h: u.h, vx: u.vx, vz: u.vz, speed: u.speed, radius: 1.6 }))) });
    for (const e of pedEvs) {
      if (e.type === 'hit') {
        const byPlayer = e.by === car;
        audio.thud(clamp(e.speed / 14, 0.3, 1));
        if (byPlayer) {
          for (let k = 0; k < 8; k++) particles.spawn(e.x, 0.5 + Math.random() * 0.4, e.z,
            (Math.random() - 0.5) * 3, 1 + Math.random() * 2, (Math.random() - 0.5) * 3, 0.6 + Math.random() * 0.5, 0.28, [0.75, 0.08, 0.06, 0.8], 1.2);
          sessionStats.pedHits++;
          audio.metalRattle(0.3);
          // hitting a walker knocks the car's nose and costs a little speed
          car.vx *= 0.9; car.vz *= 0.9;
        }
      } else if (e.type === 'injured') {
        if (e.by === car) {
          reportCrimeIf(police, 'hitPedInjured', e.x, e.z);
          banner.flash(tr(lang, 'msgPedInjured'), 1300);
          sessionStats.pedInjured++;
        } else { sessionStats.pedInjuredOther = (sessionStats.pedInjuredOther || 0) + 1; }
      } else if (e.type === 'dead') {
        if (e.by === car) {
          reportCrimeIf(police, 'hitPedKilled', e.x, e.z);
          banner.flash(tr(lang, 'msgPedKilled'), 1700);
          audio.crunch(0.5);
          sessionStats.pedKilled++;
        } else { sessionStats.pedKilledOther = (sessionStats.pedKilledOther || 0) + 1; }
      }
    }

    // particles: dust off-road, tyre smoke on drift
    if (car.offroad && car.speed > 4 && Math.random() < 0.7) {
      const back = headingVec(car.h);
      particles.spawn(car.x - back.x * 2, 0.25, car.z - back.z * 2, (Math.random() - 0.5) * 2 - back.x * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2 - back.z * 2, 0.9, 0.8, [0.82, 0.72, 0.55, 0.5], 1.2);
    }
    if ((car.slip > 5 || (hb && car.speed > 8)) && Math.random() < 0.8) {
      for (const sx of [-0.55, 0.55]) {
        const right = headingVec(car.h + Math.PI / 2);
        particles.spawn(car.x - headingVec(car.h).x * 1.6 + right.x * sx, 0.3, car.z - headingVec(car.h).z * 1.6 + right.z * sx,
          (Math.random() - 0.5) * 1.5, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 1.5, 0.7, 0.65, [0.9, 0.9, 0.9, 0.42], 1.4);
      }
    }
    // damaged engines smoke; wrecks burn (dark smoke + flame)
    const smokeFor = (sx, sz, dmg, wrecked, scale) => {
      if (!smokes(dmg, wrecked)) return;
      if (Math.random() > (wrecked ? 0.95 : 0.35)) return;
      particles.spawn(sx + (Math.random() - 0.5) * 0.5, 1.0 + Math.random() * 0.3, sz + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 1.2, 1.4 + Math.random() * 1.6, (Math.random() - 0.5) * 1.2,
        1.0 + Math.random() * 0.8, (wrecked ? 0.9 : 0.55) * scale, wrecked ? [0.16, 0.15, 0.15, 0.8] : [0.42, 0.42, 0.44, 0.5], 2.2);
      if (wrecked && Math.random() < 0.6) {
        particles.spawn(sx + (Math.random() - 0.5) * 0.4, 1.15, sz + (Math.random() - 0.5) * 0.4,
          (Math.random() - 0.5) * 0.8, 1.8 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8,
          0.45 + Math.random() * 0.3, 0.5, [1.0, 0.55, 0.12, 0.95], 1.6);
      }
    };
    smokeFor(car.x, car.z, car.damage, car.wrecked, 1);
    for (const c of traffic.cars) smokeFor(c.x, c.z, c.damage, c.wrecked, 1);
    for (const u of police.units) smokeFor(u.x, u.z, u.damage, u.wrecked, 1);
    // blue/red light spill on the ground for a nearby siren (cheap particles)
    if (game.sirenVol > 0.2 && Math.random() < 0.6) {
      for (const u of police.units) {
        if (u.mode !== 'chase' || u.wrecked) continue;
        const dd = Math.hypot(u.x - car.x, u.z - car.z);
        if (dd > 46) continue;
        const hi = (Math.floor(game.time * 2.6) % 2) === 0;
        particles.spawn(u.x + (Math.random() - 0.5) * 1.6, 1.75, u.z + (Math.random() - 0.5) * 1.6,
          (Math.random() - 0.5) * 1.2, 0.8 + Math.random(), (Math.random() - 0.5) * 1.2, 0.35, 0.7,
          hi ? [1.0, 0.18, 0.12, 0.75] : [0.16, 0.38, 1.0, 0.75], 1.2);
      }
    }
    // turn-signal relay tick (player)
    if (car.blinker) {
      game.blinkerTickT -= dt;
      if (game.blinkerTickT <= 0) { game.blinkerTickT = 0.38; audio.blinkerTick(car.blinker > 0); }
    } else game.blinkerTickT = 0;

    particles.step(dt);
  }

  function render(now, dt) {
    // environment
    stepEnvironment(env, dt, settings.light || 'golden');
    const view = viewEnvironment(env);
    // camera
    const orbitInput = 0;
    const camView = updateCamera(camera, car, dt, orbitInput);

    // vehicles cast sun shadows: collect their matrices for the shadow pre-pass
    const su = renderer.shadowExtras;
    su.length = 0;
    // (each entry owns its matrix: the pre-pass runs before the main pass)
    su.push({ name: 'player', model: mat4FromYaw(new Float32Array(16), car.x, 0, car.z, car.h) });
    for (const c of traffic.cars) {
      su.push({ name: 'traffic' + c.meshIdx, model: mat4FromYaw(new Float32Array(16), c.x, 0, c.z, c.h) });
    }
    for (const u of police.units) {
      su.push({ name: 'police', model: mat4FromYaw(new Float32Array(16), u.x, 0, u.z, u.h) });
    }
    // pedestrians: pick the ones near the camera, skin them into one world-space
    // batch (identity model matrix) and cast sun shadows from the same vertices
    pedCam.eye[0] = camView.eye[0]; pedCam.eye[1] = camView.eye[1]; pedCam.eye[2] = camView.eye[2];
    const cf = headingVec((camera.yaw !== undefined && camera.mode % 4 !== 2) ? camera.yaw : car.h);
    pedCam.fwd.x = cf.x; pedCam.fwd.z = cf.z;
    pedDrawn = skinPeds(pedBatch, pedTemplates, peds.list, pedCam, pedActive);
    if (pedDrawn > 0) {
      renderer.updateMesh('peds', pedBatch.data.subarray(0, pedDrawn * PED_VERTS * 12));
      su.push({ name: 'peds', model: mat4Identity(), first: 0, count: pedDrawn * PED_VERTS });
    }
    renderer.beginFrame({
      eye: camView.eye, target: camView.target, fov: camView.fov,
      sunDir: view.sunDir, sunColor: view.sunColor, skyColor: view.skyColor, groundColor: view.groundColor,
      zenith: view.zenith, horizon: view.horizon, fogColor: view.fogColor, fogDensity: view.fogDensity, night: view.night,
      time: game.time,
    });
    renderer.drawSky(renderer._env, game.time);
    renderer.drawWorld();
    // traffic signal lamps (live red/amber/green faces, one dynamic draw call)
    {
      const nLamp = buildSignalLamps(sigLampData, layout, signals, camView.eye, 170);
      if (nLamp > 0) {
        renderer.updateMesh('signals', sigLampData.subarray(0, nLamp * 12));
        renderer.drawMesh('signals', tmpId, {});
      }
    }
    // soft contact-shadow blobs under every vehicle (grounds them even at noon)
    for (const c of traffic.cars) {
      mat4FromYaw(tmpModel, c.x, 0.045, c.z, c.h);
      renderer.drawMesh('blob', tmpModel, { blend: true });
    }
    for (const u of police.units) {
      mat4FromYaw(tmpModel, u.x, 0.045, u.z, u.h);
      renderer.drawMesh('blob', tmpModel, { blend: true });
    }
    mat4FromYaw(tmpModel, car.x, 0.045, car.z, car.h);
    renderer.drawMesh('blob', tmpModel, { blend: true });

    // checkpoints
    if (game.mode === 'trial') {
      for (let i = 0; i < trial.checkpoints.length; i++) {
        const cp = trial.checkpoints[i];
        let tint = [0.72, 0.74, 0.8], em = 0.0;
        if (i === trial.cpIndex) {
          const pulse = 0.75 + 0.25 * Math.sin(now / 180);
          tint = [1.0, 0.76, 0.22]; em = 0.8 + 0.6 * pulse;
        } else if (i < trial.cpIndex) { tint = [0.45, 0.85, 0.5]; em = 0.35; }
        // gate model: posts on ±X, opening along Z. cp.yaw is the driving heading,
        // so a gate on a north–south road (yaw 0/PI) keeps that default layout.
        mat4FromYaw(tmpModel, cp.x, 0, cp.z, cp.yaw);
        renderer.drawMesh('gate', tmpModel, { tint, emissive: em });
      }
    }
    // lanterns
    for (const s of lanternState.spots) {
      if (lanternState.collected.has(s.id)) continue;
      const bob = 1.9 + Math.sin(now / 400 + s.id) * 0.25;
      const spin = now / 900 + s.id;
      mat4FromYaw(tmpModel, s.x, bob, s.z, spin);
      renderer.drawMesh('lantern', tmpModel, { tint: [1.2, 1.0, 0.55], emissive: 1.1 + 0.35 * Math.sin(now / 250 + s.id) });
    }
    // player car (body + wheels) — hidden in bumper view
    mat4FromYaw(tmpBase, car.x, 0, car.z, car.h);
    const playerTint = damageTint(car.damage);
    if (camera.mode % 4 !== 3) renderer.drawMesh('player', tmpBase, car.damage > 0.02 ? { tint: playerTint } : {});
    // turn indicators (player): amber lamps blinking on the active side
    if (car.blinker !== 0 && (Math.floor(game.time * 2.6) % 2) === 0) {
      renderer.drawMesh(car.blinker > 0 ? 'blinkR' : 'blinkL', tmpBase, {});
    }
    for (const w of playerModel.wheels) {
      // part matrix = base * translate(wheel) * rotateX(spin) ; steering on front wheels
      const steer = w.z < 0 ? car.steer * CAR.steerMax : 0;
      mat4Translate(tmpPart, w.x, w.y, w.z);
      mat4RotX(tmpWheel, car.wheelSpin * (w.r ? 1 : 1));
      mat4Mul(tmpPart, tmpPart, tmpWheel);
      mat4Mul(tmpWheel, tmpBase, tmpPart);
      // apply front steering around Y: rebuild with yaw
      if (steer !== 0) {
        mat4FromYaw(tmpPart, w.x, w.y, w.z, steer);
        mat4RotX(tmpWheel, car.wheelSpin);
        mat4Mul(tmpPart, tmpPart, tmpWheel);
        mat4Mul(tmpWheel, tmpBase, tmpPart);
      }
      renderer.drawMesh('wheel', tmpWheel, {});
    }
    // traffic
    const blinkOn = (Math.floor(game.time * 2.6) % 2) === 0;
    for (const c of traffic.cars) {
      mat4FromYaw(tmpModel, c.x, 0, c.z, c.h);
      renderer.drawMesh('traffic' + c.meshIdx, tmpModel, c.damage > 0.02 ? { tint: damageTint(c.damage) } : {});
      if (c.blinker !== 0 && blinkOn) renderer.drawMesh(c.blinker > 0 ? 'blinkR' : 'blinkL', tmpModel, {});
    }
    // police patrols + flashing light bars while the siren is on
    for (const u of police.units) {
      mat4FromYaw(tmpModel, u.x, 0, u.z, u.h);
      renderer.drawMesh('police', tmpModel, u.damage > 0.02 ? { tint: damageTint(u.damage) } : {});
      if (u.mode === 'chase') renderer.drawMesh('strobe', tmpModel, {});
      else if (u.blinker !== 0 && blinkOn) renderer.drawMesh('blinkR', tmpModel, {});
    }
    // pedestrians (already in world space)
    const pedN = pedDrawn;
    if (pedN > 0) {
      renderer.drawMesh('peds', tmpId, { first: 0, count: pedN * PED_VERTS });
      const bcount = buildPedBlobs(pedBatch.blob, peds.list, pedActive, pedN);
      renderer.updateMesh('pedblob', pedBatch.blob.data.subarray(0, bcount * 12));
      renderer.drawMesh('pedblob', tmpId, { blend: true });
    }
    // particles
    if (particles.count > 0) {
      const packed = particles.pack();
      const gl = renderer.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, pVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, packed);
      particleBatch.count = particles.count;
      renderer.drawParticles(particleBatch, renderer.height / 600);
    }
    renderer.endFrame();
  }

  function frame(now) {
    // real frame time, capped only to avoid huge jumps after tab switches;
    // gameplay timers (lap clock, environment, camera) use real time, while
    // the physics solver sub-steps at a fixed 120 Hz.
    const rawDt = Math.min(0.2, Math.max(0.0001, (now - last) / 1000));
    last = now;
    game.time += rawDt;
    // fps
    game.fpsAccum += rawDt; game.fpsFrames++;
    if (game.fpsAccum > 0.5) { game.fps = game.fpsFrames / game.fpsAccum; game.fpsAccum = 0; game.fpsFrames = 0; }

    pollGamepad();
    if (game.state === 'playing') {
      consumeAndStep(rawDt);
      // audio updates
      const throttleNow = clamp((input.up ? 1 : 0) - (input.down ? 1 : 0), -1, 1);
      audio.updateEngine(car.speed, Math.abs(throttleNow), car.slip, car.offroad, true);
    } else {
      audio.updateEngine(0, 0, 0, false, false);
      // idle sky drift for the start screen
      particles.step(rawDt);
    }
    updateHud(rawDt);
    render(now, rawDt);
    requestAnimationFrame(frame);
  }

  // context-loss handling
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    game.state = 'lost';
    $('lost').style.display = 'flex';
  });
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  // ------------------------------------------------------------ initial state
  refreshLang();
  applyTouchVisibility();
  if (settings.showFps) $('fps').style.display = 'block';
  $('best').textContent = tr(lang, 'lblBest') + ' ' + (bestLap === null ? tr(lang, 'bestNone') : formatTime(bestLap)) + ' · ' + tr(lang, 'lblLap') + ' 0';
  $('loading').style.opacity = '0';
  setTimeout(() => $('loading').classList.add('hidden'), 420);
  showOverlay('start');
  last = performance.now();
  requestAnimationFrame(frame);
  audio.applySettings(settings);

  // expose for debugging / automated tests
  window.__SCD = {
    game, car, trial, camera, env, settings, layout, world, renderer, traffic, peds, pedBatch, playerModel, lanternState, input,
    startGame, toggleMode, resetCarToRoad, snapToRoad,
    signals, police, sessionStats, stepSignals, signalAt, nextSignal, reportCrime, clearWanted, spawnUnitNear, applyDamage, damageStage,
  };
}
