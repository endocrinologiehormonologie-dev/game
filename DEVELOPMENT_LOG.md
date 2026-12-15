# DEVELOPMENT LOG — PROJECT HORIZON

Living log. One entry per development phase, updated as work completes.

## Phase 0 — Environment inspection (done)

- Sandbox: Debian 13, 5 cores, 5.9 GB RAM. No game engine preinstalled.
- Decision: **Godot 4.3 (stable)** — real-time 3D, Forward+ rendering, physics,
  navigation, GDScript, headless CLI testing, Windows export. Downloaded and
  verified (`4.3.stable.official.77dcf97d8`).
- Unreal Engine 5 rejected: not installable at usable speed in this sandbox.
- Asset strategy: **all original, procedural**. Audio synthesized to WAV by
  `tools/generate_audio.py` (21 files). 3D content built by world-generation
  code from primitives + custom shaders + the OFL Exo 2 font. **No fake art
  claims:** the character is a primitive-built mannequin with procedural
  animation, not a rigged AAA character. This is stated plainly everywhere.

## Phase 1 — Foundation (done)

- Project structure created (`scenes/ scripts/ assets/ shaders/ tests/ tools/`).
- Audio pipeline: 21 original WAV assets generated.
- Autoload architecture: GameManager, Settings, SaveSystem, AudioManager,
  TimeSystem, WeatherSystem, MissionManager, InventorySystem.

## Phase 2 — World

- Procedural 1 km² deterministic terrain: coastal plain, mountains, valley,
  river, beach; HeightMapShape3D collision.
- Procedural city (street grid + buildings w/ window shader), modern harbor
  (docks, cranes, containers), old town (hilltop houses + bell tower), dense
  forest (MultiMesh), abandoned village (ruins), rural roads, bridge,
  underground bunker, 30 collectibles, landmark waypoints.

## Phase 3 — Gameplay

- Player: walk/run/sprint/jump/crouch, stamina, procedural animation,
  SpringArm camera w/ collision, interaction raycasts.
- 3 drivable vehicles (car/off-road/motorcycle) with VehicleBody3D physics,
  enter/exit, damage, engine audio.
- AI: waypoint citizens (schedules, dialogue, reacting) and hostile raiders
  (patrol → detect → investigate → chase → attack → retreat).
- Missions: 5 main missions + 2 side missions, objective types
  (goto/collect/interact/talk/defeat/drive), journal, waypoint markers.
- Health/stamina/inventory/collectibles/dialogue/save-load (JSON, validated,
  autosave + manual slots).

## Phase 4 — Presentation

- Dynamic day/night (sun/moon, night city lights), 6 weather states with
  gradual transitions (rain, storm w/ lightning, fog), WorldEnvironment with
  volumetric fog/SSAO/glow, water shader, color grading.
- Intro cinematic (letterbox, camera dolly, narration, skippable).
- Full UI: main menu, HUD (health/stamina/objective/minimap/notifications),
  pause, settings (LOW/MEDIUM/ULTRA presets, sensitivity, FOV, volumes),
  inventory, map, journal, dialogue.

## Phase 5 — QA (done)

Executed in this environment (Godot 4.3 headless, Debian 13):

- `godot --headless --import` — clean; zero parse/compile errors.
- `godot --headless --path . -s tests/run_tests.gd` — **49 logic checks, 0 failures**
  (terrain determinism, layout/waypoint data, mission definitions, inventory,
  save serialization + corruption handling, day/night math, weather profiles).
- `godot --headless --path . res://tests/boot_test.tscn` — **39 integration
  checks, 0 failures**. Real in-engine run: boots the full game, starts a New
  Game, skips the intro, simulates input (movement, jump), damages/heals the
  player, exercises inventory, counts spawned NPCs (8) / enemies (6) /
  vehicles (3) / collectibles (35), kills an enemy and asserts mission credit,
  advances time to night and back, forces weather to STORM, enters a vehicle,
  drives it (12.8 km/h reached), completes a goto objective, runs dialogue,
  saves + reloads, validates corrupt-save handling, opens map/inventory/
  journal, pauses/unpauses.
- Smoke run: `--quit-after 300` with **0 script errors**.
- **Windows export executed**: `--export-release "Windows Desktop"` →
  `builds/ProjectHorizon.exe` (89.6 MB, PCK embedded, x86_64).
- **Linux export executed and the shipped binary was run**: 
  `builds/ProjectHorizon.x86_64` boots clean (0 script errors) and passes both
  test suites (49 + 39 checks) from the packaged build.
- Bug found and fixed during QA: single-sided terrain trimesh collision made
  the whole world non-solid (`backface_collision = true` on the terrain shape);
  caught because the automated jump/movement checks failed against real physics.

## Known limitations (honest list)

- Characters/vehicles are primitive-mesh mannequins with procedural animation —
  no external art assets exist in this environment; architecture is ready for
  GLTF drops into `assets/models/`.
- Navigation: NPCs use a hand-built waypoint graph with steering avoidance, not
  a baked navmesh (deterministic + fast for this region).
- Water is swimmable-adjacent but not a full swimming state (deep water respawns
  the player).
- Screen-space reflections are disabled by default (perf); toggle in ULTRA.
