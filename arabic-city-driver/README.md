# SAHRA CITY DRIVER — سائق مدينة الصحراء

A browser driving game set in a walled desert medina: souk alleys, a golden
mosque, palm courtyards, gatehouses and ring-road traffic. Run the time trial
(7 checkpoint gates + the start/finish line), hunt for 10 hidden lanterns, or
just cruise in free roam.

**Standalone — no external assets, fonts, or libraries.** The shipped
`index.html` is a single self-contained file built from the modular sources in
`src/`.

---

## Run it

Double-click `index.html` (any WebGL 2 browser: Chrome, Edge, Firefox,
Safari 15+), or serve the folder:

```bash
python3 -m http.server 8000 --directory arabic-city-driver
# open http://localhost:8000
```

## Controls

| Input | Action |
|---|---|
| W / S or ↑ / ↓ | Accelerate / brake & reverse |
| A / D or ← / → | Steer |
| Space | Handbrake (drift) |
| C | Camera: chase / hood / high orbit / bumper |
| R | Reset car to the nearest road |
| T | Time trial ⇄ free roam |
| H | Horn |
| M | Mute |
| Esc / P | Pause menu |
| Enter (start screen) | Start time trial |
| F (start screen) | Start free roam |

Gamepad: left stick steers, RT/LT throttle & brake, A handbrake, Y camera,
Start pause. Touch: on-screen controls appear automatically on coarse-pointer
devices (can be forced in Settings).

## Features

- **Procedural, seeded medina** — 9×9 street grid; stone townhouses with
  per-floor window grids (glass + sill slabs), ground-floor shopfronts or
  residential doors with stone surrounds, balconies with railings, cornices,
  parapets, roof clutter (AC units, tanks, solar heaters, dishes); kerbs and
  tiled sidewalks, street trees and date palms, bollards, bins, benches,
  signposts, traffic signals and tapered street lamps; four souk blocks with
  striped-awning stalls and lantern strings; four palm parks with fountains;
  a landmark mosque (golden dome, four minarets, arcaded courtyard); a
  crenellated city wall with four gatehouses and corner towers; desert dunes,
  palms and rocks outside.
- **Real WebGL 2 renderer** — PBR-style world shader with ACES tone mapping,
  a real 2048² sun shadow map (static city + vehicles, 9-tap PCF), hemisphere
  ambient with vertex AO, procedural world-space materials (stone weathering,
  paving tiles, asphalt grain, sand ripples, leaf translucency, painted metal,
  shop glass, animated water), chunked static mesh with frustum culling,
  lofted 3D car meshes in five body styles, soft contact-shadow decals under
  vehicles, gate/lantern/lamp models, GPU particles for dust and tyre smoke.
- **Time-of-day** — noon, golden hour, night, or a 3-minute auto cycle, with a
  layered sky (sun glow, fbm clouds, stars, moon), a real sun shadow map,
  warm window lights and street-lamp light pools at night.
- **Arcade physics** — 120 Hz fixed-step bicycle model: speed-faded steering,
  lateral grip, handbrake drift, collisions against ~1,150 colliders via a spatial
  hash, off-road grip loss, and AI traffic that yields, brakes and honks.
- **FADI taxi** — you drive a yellow cab with a glowing "FADI" roof sign and the
  name lettered on both doors and the tailgate (procedural block letters, no
  fonts or textures).
- **Pedestrian NPCs** — 150+ walkers (in thobes, abayas, casual clothes and as
  children) stroll the sidewalks block by block, pause, use the painted zebra
  crossings to hop to neighbouring blocks, and dodge/hurry when your car comes
  close. Each body is a rigged 786-vertex low-poly human with a CGI walk cycle
  (swinging arms and legs, knee/ankle bend, torso twist and lean, robe sway)
  posed on the CPU; the 48 nearest are packed into one dynamic vertex buffer
  and drawn in a single call, casting real sun shadows and soft contact blobs.
- **Time trial** — direction-aware gate crossing (you must drive through the
  gate the right way), live HUD compass arrow to the active gate, lap timer,
  best lap persisted in `localStorage`, wrong-way warning.
- **10 lantern collectibles** saved between sessions; reset from Settings.
- **Bilingual UI** — English / العربية with automatic RTL, full settings panel
  (volumes, quality, time of day, camera, language, FPS counter, touch), pause
  menu, loading screen, WebGL-fallback and context-loss screens.
- **Synthesised audio** — WebAudio engine with fake gear shifts, tyre noise,
  skid squeal, impacts, horn, checkpoint chimes, ambient wind. No audio files.
- **Progressive font** — uses the repository's OFL Exo 2 variable font when the
  page is served from the repo root (falls back to system fonts when opened as
  a single file elsewhere).

## Project layout

```
arabic-city-driver/
├── index.html            ← built, standalone game (open this)
├── index.template.html   ← HTML/CSS shell with /*__APP__*/ placeholder
├── build.mjs             ← esbuild bundler: src/main.js → index.html
├── src/
│   ├── main.js           ← game loop, state machine, input, glue
│   ├── core/             ← math, rng, i18n, storage, audio (pure, tested)
│   ├── world/            ← layout, city generator, skyline field (pure, tested)
│   ├── sim/              ← car physics, time trial, traffic, pedestrians, camera (pure, tested)
│   ├── render/           ← shaders, renderer, mesh builder, models, ped_mesh, env
│   └── ui/hud.js         ← HUD, minimap, banner
└── tests/
    ├── run_tests.mjs     ← 67 pure-logic tests (Node, no browser)
    └── e2e.mjs           ← 20 end-to-end checks in headless Chromium (optional)
```

## Build & test

```bash
npm install          # esbuild (+ puppeteer-core for the optional e2e suite)
npm run build        # rebuild index.html from src/
npm run build:min    # minified build
npm test             # pure-logic suite (Node only, no dependencies needed)
npm run test:e2e     # headless-Chromium e2e (needs CHROME_BIN; skipped if absent)
```

`npm test` only needs Node 18+ — no packages. The e2e suite drives the real
bundled game (boots WebGL 2, clicks DRIVE, steers, passes a checkpoint,
completes a lap, collects a lantern, switches language and quality, checks for
zero console errors) and **skips with exit code 0** when no Chromium binary is
available; set `CHROME_BIN` to run it:

```bash
CHROME_BIN=/usr/bin/chromium node tests/e2e.mjs
# software-GL sandboxes: CHROME_ARGS="--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader"
```

## Implementation notes

- **Conventions**: +X east, +Z south, +Y up; heading `h` is a compass bearing
  (0 = north = −Z, +π/2 = east). Increasing `h` turns right, matching D.
- **Vertex layout** (12 floats): position, normal, colour, uv, material flag
  (`0` lit, `1` window, `2` asphalt, `3` emissive, `4` car glass, `5` paving,
  `6` stone, `7` sand, `8` foliage, `9` metal, `10` shop glass, `11` water,
  `12` contact-shadow blob). Materials 5..11 store `(AO, seed)` in the uv
  channel; detail is procedural in the shader, so no textures are loaded.
- **Ground**: a 10 m sand grid with holes cut around every collider — roads are
  drawn above it without z-fighting at grazing angles.
- **Pedestrians**: `sim/pedestrians.js` keeps the pure walking simulation
  (ring arc-length + crosswalk mode + car dodge); `render/ped_mesh.js` builds
  one rest-pose template per look and poses rigid parts with 3×3 rotations
  into a `Float32Array` each frame. The batch is uploaded with
  `renderer.updateMesh('peds', …)` and drawn with `drawMesh('peds', identity,
  { first, count })`; the shadow pass draws the same range via `shadowExtras`.
- **Shadows**: `renderer.renderShadowPass` renders the city chunks (and the
  vehicles and pedestrians registered in `renderer.shadowExtras`) into a 2048² depth texture
  from an orthographic light camera that follows the view target; the world
  shader samples it with 9-tap PCF. The baked 96×96 skyline height field is
  still used for distant ambient occlusion toward the sun.
- **Far terrain** outside the ±420 m ground grid is a single sand apron; dunes
  and palms sit on top of it.
- **Persistence**: `localStorage` under the `scd.v2.` prefix (settings, best
  lap, lanterns); all reads are guarded and validated.
- **Determinism**: the city is generated from the seed string `sahra-v2` with a
  seeded PRNG, so every player and every test sees the same Sahra.

## Credits & licences

All code, generated geometry and synthesised audio are original to this
repository. `assets/fonts/Exo2-Variable.ttf` (optional) is SIL Open Font
License 1.1 — see `assets/fonts/OFL.txt`.
