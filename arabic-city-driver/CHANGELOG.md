# Changelog — Sahra City Driver

## 2.4.0 — Fadi's taxi

### Changed
- **The player now drives "FADI", a yellow taxi**: the car is the `sport` body
  in taxi yellow with a glowing roof sign and **FADI** lettering on all four
  sides — both faces of the roof sign (lit panel, black lettering), both doors
  (dark lettering wrapped onto the body skin) and the tailgate between the
  plate and the tail light bar. Everything is emitted as geometry from a tiny
  built-in 5×7 block-capital font (`emitLettering` in `src/render/car_mesh.js`)
  — no fonts, textures or extra draw calls: the car is still one mesh.
- `buildCar({ taxi: true, name: 'Fadi' })` adds the named sign + lettering;
  `buildCar({ taxi: true })` still builds the plain sign used on traffic cabs.
  Only the characters needed for block lettering are in the font (`A–Z`,
  space; unknown characters are skipped).

### Tests
- 67 unit tests (new: named-taxi geometry — sign taller than the roof, lit
  panel, lettering on roof sign front/back, both doors and the tailgate, every
  glyph face wound outward) and 20 end-to-end checks (new: the player model is
  the yellow `FADI` taxi and is uploaded as the `player` mesh).

## 2.3.0 — walking pedestrians

### Added
- **Pedestrian NPCs** (`src/sim/pedestrians.js`, pure sim): 1–3 walkers per
  block (156 in total, deterministic from a fixed seed). Each one owns a
  sidewalk ring inset 0.7–0.9 m from the kerb on their block's 64 m perimeter
  and strolls around it at 0.95–1.75 m/s in either direction, pausing now and
  then to look around. They are generated with varied outfits (white thobe +
  ghutra or cap, casual shirt/trousers, dark jacket, black abaya + hijab,
  dresses, children at ~0.7 scale, several skin tones and headwear choices).
- **Zebra crossings**: every block has 8 crosswalk links (two per edge, 2.6 m
  from each corner). Walkers may step off the kerb, cross the 16 m street on a
  straight line along the painted zebra, drop from sidewalk height (0.14 m) to
  road height (0.05 m) and rejoin the opposite block's ring, reversing ring
  direction so they keep heading the same way geographically. Border blocks
  only link to existing neighbours.
- **Car awareness**: when the player drive close (4.6 m radius) walkers become
  alert, dodge sideways up to 0.20 m away from the car (with a spring-back),
  and hurry (×1.5 speed) if the car is fast and near.
- **Rigged low-poly humans** (`src/render/ped_mesh.js`): each pedestrian gets
  a 786-vertex humanoid built once at boot from their look (tapered torso,
  skirt/thobe/abaya/dress hem, head with brow line, crown + hair/cap/hijab/
  ghutra drape, two-piece arms with hands, two-piece legs with shoes) in the
  shared 12-float material-0 vertex layout. Every frame the limbs are posed
  on the CPU (hip→knee→ankle, shoulder→elbow→wrist forward kinematics) from
  the walk-cycle phase: opposite leg/arm swing, knee bend on the swing leg,
  ankle roll, slight torso twist and lean, robe hem sway and a small hip drop
  so the planted foot stays on the ground. Long robes slow the visible stride.
- **One draw call for the whole crowd**: the 48 pedestrians nearest the camera
  (within 92 m, front-weighted) are skinned into a single dynamic vertex buffer
  (`renderer.updateMesh`) and drawn in world space with the identity model
  matrix. The same vertices are used by the sun shadow pass
  (`shadowExtras` range entries), and each draw also writes its soft
  contact-shadow quad into a second dynamic batch (`pedblob`, `MAT_BLOB`).
- Minimap shows a tiny warm dot per pedestrian; `window.__SCD.peds` exposes the
  simulation for debugging.

### Engine
- `Renderer.uploadMesh(name, vertices, indices, dynamic)` gained a `dynamic`
  flag (`gl.DYNAMIC_DRAW`) and a new `Renderer.updateMesh(name, vertices)`
  that streams new vertex data into an existing VBO.
- `Renderer.drawMesh(name, model, { first, count })` and `shadowExtras`
  entries with `first`/`count` draw sub-ranges of a mesh — used by the
  pedestrian batch, which packs many bodies into one buffer.

### Tests
- 66 unit tests (new: pedestrian population/determinism/per-block counts,
  sidewalk + crossing containment, crosswalk link geometry, car dodge/hurry,
  template vertex budget + normals + winding, CPU skinning stride and batch
  packing, contact-shadow packing) and 19 end-to-end browser checks (new:
  pedestrians walk, are skinned into the draw batch and render without
  errors). Single-file `index.html` still runs from `file://`.

## 2.2.0 — realistic lighting, shadows, materials & city detail

### Rendering
- **Real sun shadow map**: a 2048² depth-texture pass (`renderer.renderShadowPass`)
  renders the static city chunks (and every vehicle, via `renderer.shadowExtras`)
  into a light-space orthographic map centred on the view target, sampled with a
  9-tap PCF kernel and normal-offset bias. Low sun raises contrast; the map
  follows the camera. Toggle with `renderer.shadowsEnabled`.
- **PBR-style world shader** (`src/render/shaders.js`): hemisphere ambient with
  vertex AO, sun diffuse × shadow, GGX-ish specular lobe with Schlick Fresnel,
  sky-reflection hint on glossy surfaces, rim light, foliage wrap/translucency,
  and ACES filmic tone mapping (single-pass, display-referred).
- **Procedural materials** keyed by the per-vertex material flag (no textures):
  plaster/stone weathering + vertical streaks + ground dirt (6), paving tile
  joints (5), asphalt grain/patches/night sheen (2), desert sand ripples (7),
  leaf translucency (8), painted metal (9), shopfront glass with warm interior
  glow at night (10), animated water ripples (11), soft contact-shadow decal
  (12), building windows with mullion/transom lines and lit-window hashes (1).
- **Night lighting**: street-lamp light pools computed analytically in the
  shader from the lamp layout (warm, ground-weighted), plus brighter emissive
  lamps and lens flare-free stars/moon. Sky got a layered sun glow, drifting fbm
  clouds and a warm scattering band toward the sun.
- Weather presets retuned (`env.js`): higher golden-hour sun for lit/shadowed
  facade contrast, deeper zenith blue, lower fog density.
- **Contact shadows** under every vehicle (blended `MAT_BLOB` decal).

### City geometry (`src/world/city.js`, ~789k vertices)
- **Buildings**: stone walls (material 6) with cornice band, parapet + coping,
  bitumen roof deck, per-floor window grids (glass, sill slabs), ground-floor
  shopfronts (glass, metal frame bars, sign band, awning, shutter box) or
  residential doors with stone surrounds and steps, balconies with metal
  railings, AC condensers, water tanks, solar heaters, vents, satellite dishes,
  wall sconces, plus a wider modern accent palette.
- **Streets**: raised kerbs with a visible step against the paving, tiled
  sidewalks, double-yellow avenue markings, stop bars, zebra crossings, street
  trees + date palms (smooth-shaded foliage via `MAT_LEAF`), bollards, bins,
  benches, signposts, three-lamp traffic signals, tapered street lamps with
  hoods and emissive lenses.
- **Park**: paved paths, lawn, stone fountain with animated `MAT_WATER`,
  trees and benches. **Souk**: striped awnings on posts, lantern strings.
- Determinism kept; colliders 1,149; chunk layout and vertex budget unchanged
  in shape (13 chunks, <800k vertices).

### Tests
- 59 unit tests and 18 end-to-end browser checks still pass; single-file
  `index.html` still runs from `file://`.

## 2.1.0 — modern 3D cars

### Changed
- **Vehicles are now lofted 3D car meshes** (`src/render/car_mesh.js`) instead of
  stacked boxes: sculpted nose → bonnet → beltline → boot profile, shoulder
  tumblehome, tucked rocker, circular wheel arches cut into the body with a
  dark inner rim, and a separate lofted cabin with raked windscreen, inset side
  glass, domed painted roof and B pillars.
- **Five body styles** — `sedan`, `sport` (rear spoiler), `hatch`, `suv`
  (roof rails, taller stance), `van` (roof rails, long glass) — each with its
  own proportions, wheel size and track.
- **Lighting**: slim LED headlight blades, amber corner markers, slatted grille
  with chrome bars, full-width LED tail bar with corner clusters, plate and
  diffuser; lamps are emissive and brighten at night.
- **New `MAT_CARGLASS` (material 4)**: glossy dark vehicle glass with a sharp
  sun glint; it never picks up the night window-light pattern used on buildings.
- **New wheels**: chamfered tyre profile, bright rim lip, dark dish, five
  spokes, hub cap and centre bolt.
- **Traffic** is a mix of all five styles (including two yellow taxis with roof
  signs); traffic wheels are baked into the mesh so each car still costs one
  draw call. The player car is the `sport` style in red with separately
  rendered, spinning and steering wheels.
- `models.js` keeps `buildCarModel` / `buildWheelMesh` as compatibility aliases
  for `car_mesh.js`; `buildCar({ lod: 1 })` builds a lighter variant.

### Tests
- 59 unit tests (new coverage: style footprints, glass + emissive materials,
  baked-wheel geometry, wheel track inside the body) and the same 18
  end-to-end browser checks.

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
