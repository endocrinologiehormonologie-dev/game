# PROJECT HORIZON — THE LOST WORLD

A third-person 3D open-world adventure built with **Godot 4.3** (GDScript).
A catastrophic event — *the Surge* — has cut the Mediterranean coastal region of
**Aurora Bay** off from the world. Explore the city, the harbor, the old town,
the mountains, the abandoned villages — and uncover what happened.

**Status: playable vertical slice.** See `DEVELOPMENT_LOG.md` for the honest
feature/incomplete list.

---

## Bonus: Sahra City Driver (browser game)

`arabic-city-driver/index.html` is a standalone, single-file WebGL 2 driving
game set in a procedural Arabic desert medina — no Godot, no runtime
dependencies. Open the file in a browser, or see
`arabic-city-driver/README.md` for controls, architecture, build and tests.

Version 2.5 adds **live traffic lights** at all 100 intersections (staggered
two-phase signals with glowing lamp faces, green wave, stop-at-line rules,
right-turn on red) and AI traffic that obeys them; **car damage** from
accidents (five stages: darkening paint, lost power, engine smoke, wrecked
car with fire); **police cars** in white/navy livery that patrol, stop at the
lights and chase you with flashing strobes and a two-tone siren when you
break the rules (red lights, wrong side of the road, crashes, hurting
pedestrians) — wanted stars, BUSTED and impound; **pedestrians who can be
knocked down, injured or killed** with a lying pose and respawn; Q/E
indicators; and synthesised sound for all of it. On top of the v2.4 base: a
seeded chunked medina (mosque, souk, parks, walled gates), 120 Hz arcade
physics, four cameras, lofted 3D cars, **your yellow "FADI" taxi** with a
glowing roof sign and door/tailgate lettering, a real sun shadow map, ACES
tone mapping, procedural materials, time-of-day lighting, AI traffic,
**150+ walking pedestrian NPCs** with CPU-skinned walk cycles in one draw
call, lantern collectibles, bilingual EN/AR UI, full settings and synthesised
audio. Two test suites (85 unit + 24 headless-Chromium e2e). Rebuild with
`cd arabic-city-driver && npm run build`; test with `npm test`.

---

## Requirements

- [Godot 4.3](https://godotengine.org/download) (standard build, not .NET) — for running from source or exporting.
- Windows 10/11, keyboard + mouse. Gamepad is auto-detected by Godot if connected.

## Run from source (any OS)

```bash
# option A: open the project folder in the Godot editor and press F5
# option B: command line
godot --path . 
```

## Windows launch script

`run_game.bat` launches the game. By default it looks for Godot on `PATH` or in
`C:\Program Files\Godot`. You can also set `GODOT_EXE`:

```bat
set GODOT_EXE=C:\Tools\Godot_v4.3-stable_win64.exe
run_game.bat
```

## Building a Windows executable

1. Install Godot 4.3.
2. In Godot: **Editor → Manage Export Templates → Download and Install**.
3. Then either use the editor UI (**Project → Export → Windows Desktop**) or:

```bat
godot --headless --path . --export-release "Windows Desktop" builds/ProjectHorizon.exe
```

`builds/ProjectHorizon.exe` (+ `.pck`) is the distributable game. No source
editing required by players.

## Tests

Automated headless tests (project boot, player spawn/movement, AI, missions,
inventory, save/load, weather/time, vehicles, menus):

```bash
godot --headless --path . -s tests/run_tests.gd      # logic tests
godot --headless --path . res://tests/boot_test.tscn # in-engine integration test
```

`run_tests.bat` runs both on Windows. Tests exit non-zero on failure and print
a summary; they never fake success.

## Audio / font licenses

- All audio under `assets/audio/` is **original, synthesized** by
  `tools/generate_audio.py` (regenerate with `python3 tools/generate_audio.py`).
- `assets/fonts/Exo2-Variable.ttf` — SIL Open Font License 1.1 (see `assets/fonts/OFL.txt`).

## Controls

| Input | Action |
|---|---|
| WASD | Move |
| Shift | Sprint |
| Ctrl | Crouch |
| Space | Jump |
| E | Interact / enter vehicle |
| F | Flashlight |
| Tab | Map |
| I | Inventory |
| J | Missions journal |
| Esc | Pause |
| Mouse | Camera (sensitivity in Settings) |
