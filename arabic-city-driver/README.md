# SAHRA CITY DRIVER — سائق مدينة الصحراء

A browser driving mini-game set in a walled desert city: souk streets, a golden
mosque, palm courtyards and ring-road traffic. Pass the checkpoints in order
and set a best lap — or just cruise in free roam.

Single self-contained file, no dependencies, no build step.

## Run

Open `index.html` in any WebGL 2-capable browser (Chrome, Edge, Firefox,
Safari 15+). Or serve the folder:

```bash
python3 -m http.server 8000 --directory arabic-city-driver
# then open http://localhost:8000
```

## Controls

| Input | Action |
|---|---|
| W / S | Accelerate / brake & reverse |
| A / D | Steer |
| Space | Handbrake (drift) |
| C | Camera: chase / hood / orbit |
| R | Reset car to the nearest street |
| T | Time trial ⇄ free roam |
| M | Mute engine sound |
| Esc | Pause menu |

## Features

- Procedurally generated medina: ~300 sandstone buildings with windows,
  a central mosque with golden dome and minarets, souk stalls with colored
  awnings, palm parks, street markings and sidewalks.
- Arcade car physics with grip/drift model, building collisions and
  ambient traffic on the street grid.
- Checkpoint time trial with lap timer, persistent best lap
  (localStorage), and a driver-facing checkpoint arrow.
- North-up minimap with traffic, chase/hood/orbit cameras, distance fog,
  and a WebAudio engine hum.

## Implementation notes

Everything lives in `index.html` (~700 lines): a minimal WebGL 2 renderer
(one shader pair, interleaved position/normal/color buffers, one static
draw call for the whole city), hand-rolled mat4 math, and baked geometry
generated at load. No external assets, fonts, or libraries.
