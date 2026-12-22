# PROJECT HORIZON — THE LOST WORLD

A third-person 3D open-world adventure built with **Godot 4.3** (GDScript).
A catastrophic event — *the Surge* — has cut the Mediterranean coastal region of
**Aurora Bay** off from the world. Explore the city, the harbor, the old town,
the mountains, the abandoned villages — and uncover what happened.

**Status: playable vertical slice.** See `DEVELOPMENT_LOG.md` for the honest
feature/incomplete list.

---

## Bonus: Sahra City Driver (browser mini-game)

`arabic-city-driver/` is a WebGL 2 driving game with a GTA-style city: a yellow
taxi, a palm-lined boulevard, a downtown skyline and an ocean drive. No Godot,
no dependencies, no build step. Open `index.html` in a browser (keep the folder
together), or see `arabic-city-driver/README.md`.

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
