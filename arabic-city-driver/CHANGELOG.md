# Changelog — Sahra City Driver

## 2.0.0 — professional rebuild

### Fixed defects from 1.0.0 (verified before/after)
- **Mirrored checkpoint arrow**: `rotate(-delta)` drew the left/right inverted;
  now `rotate(+delta)` and unit-tested (`checkpointBearing`).
- **Non-deterministic city**: `Math.random()` per load produced a different
  map every run; now a seeded PRNG (`sahra-v2`), identical for everyone.
- **Esc on the start screen did nothing / overlays conflicted**: there is now a
  proper state machine (`start → playing → paused → settings`), and Esc only
  pauses during play.
- **Pause froze the lap clock inconsistently** and the timer kept running when
  the tab was hidden: gameplay timers use real frame dt, pause is explicit.
- **Start-screen overlay showed the HUD underneath** (stale values); HUD now
  initialises correctly before play.
- **HUD hint bar overlapped the mode tag** (and the mode tag overlapped the
  minimap on narrow windows); layout is responsive.
- **Wrong-geometry gates**: gates were boxes with no opening and were rotated
  90°, so a post sat on the road; now a real arch with the opening across the
  road, aligned to the driving direction.
- **Checkpoint triggering by mere proximity (and from the wrong side)**:
  crossing is now a plane test in the intended direction.
- **1,072,506-vertex single draw call** at ~3 fps in software: chunked mesh with
  frustum culling, flat window quads, ~585k vertices, 11/13 chunks in view.
- **Roads disappearing at grazing angles** (z-fighting with the ground quad):
  ground is now a gridded sand mesh with holes cut around buildings.
- **"★ BEST" could show on a slow lap**: only shown when the lap truly beats the
  stored best.
- **Mute/volume settings did not exist**; sound was a 2-oscillator hum only.

### Added
- Modular ES-module source tree (`src/core`, `src/world`, `src/sim`,
  `src/render`, `src/ui`) with a single-command esbuild bundle to `index.html`.
- Seeded, chunked city generator: 81 blocks, 4 souk plazas, 4 palm parks with
  fountains, landmark mosque (dome, minarets, arcade), crenellated wall, four
  gatehouses, desert outskirts with dunes and rocks; 759 colliders in a spatial
  hash.
- 120 Hz fixed-step arcade physics: speed-faded steering, grip/drift,
  handbrake, collision response, off-road grip loss; four cameras (chase, hood,
  high orbit, bumper) with speed FOV and impact shake.
- Time-of-day system: noon / golden / night / auto cycle, sky shader with sun,
  stars and moon, night window lights, baked skyline-shadow field, street lamps.
- Traffic AI on closed loops: right-hand lanes, braking, yielding and honking
  at the player, soft collisions.
- 10 collectible lanterns, 7 direction-aware gates + start/finish line, lap
  stats, wrong-way warning, minimap with checkpoints/lanterns/traffic.
- Full bilingual UI (English/العربية, RTL), pause menu, settings overlay
  (volumes, quality, time of day, camera, language, FPS, touch), loading
  screen, WebGL fallback and context-loss screens, touch controls, gamepad.
- WebAudio synthesis: engine with gear shifts, tyre noise, skid, impacts, horn,
  chimes, ambient wind.
- 57 pure-logic unit tests (`tests/run_tests.mjs`, zero dependencies) and an
  18-check headless-Chromium end-to-end suite (`tests/e2e.mjs`).
- README rewritten with controls, architecture, build and test instructions.

## 1.0.0 — initial mini-game
- Single-file WebGL 2 driving demo: procedural city (`Math.random`), one
  shader pair, AABB collisions, checkpoint time trial, minimap, engine hum.
