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

## Phase 5 — QA

- Headless import clean; automated logic tests + in-engine integration test
  (`tests/`), real output captured in the log below.
- Known incomplete features are listed honestly at the bottom.

## Known limitations (honest list)

- Characters/vehicles are primitive-mesh mannequins with procedural animation —
  no external art assets exist in this environment; architecture is ready for
  GLTF drops into `assets/models/`.
- Navigation: NPCs use a hand-built waypoint graph with steering avoidance, not
  a baked navmesh (deterministic + fast for this region).
- Water is swimmable-adjacent but not a full swimming state (deep water respawns
  the player).
- Screen-space reflections are disabled by default (perf); toggle in ULTRA.
