# SAHRA CITY DRIVER — سائق مدينة الصحراء

A browser driving game in a GTA-style city. Take the yellow taxi down palm-lined
Sahra Boulevard, past downtown towers, shop streets, the golden mosque, the
ocean drive and the hills with the SAHRA sign. Race the checkpoint route for a
best lap, or cruise in free roam.

Plain HTML, JavaScript and WebGL 2: no dependencies, no build step.

## Run

Open `index.html` in a current Chrome, Edge, Firefox or Safari. Keep the folder
together, because the page loads `textures.js` and `js/`. Or serve it from
inside the game folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Controls

| Input | Action |
|---|---|
| W / S (or arrows) | Accelerate / brake and reverse |
| A / D | Steer |
| Space | Handbrake (drift) |
| Shift | Boost |
| C / V | Camera: near, far, hood, aerial |
| Mouse drag / B | Look around / look back |
| E | Horn |
| R | Reset the car onto the nearest road |
| T | Time trial ⇄ free roam |
| M | Mute |
| H | Show or hide the help box |
| Esc / P | Pause menu (graphics quality, sound, mode) |

## What's in the city

- **Trees from image textures.** Date, tall and fan palms built from a
  palm-frond image, leafy and round street trees from canopy images, shrubs and
  agaves, all with bark-textured trunks, wind sway, sunlight through the leaves
  and shadows.
- **Map.** A 9 × 10 block grid with a planted boulevard, a wide cross avenue,
  glass towers downtown, shop streets with awnings and English/Arabic signs,
  Spanish-style houses, parks, parking lots, a gas station, a mosque, a beach
  and ocean, and hills.
- **Street life.** Cars and buses that drive on the right and stop at traffic
  lights, pedestrians who jump out of the way, parked cars, street lamps,
  benches, hydrants and bus stops.
- **GTA-style view.** Low chase camera, golden-hour sun with shadows, haze,
  bloom and speed blur. The radar shows a GPS route and north marker, with
  bars for car condition, boost and drift, plus cash and street names.

The time trial has 8 checkpoints. Checkpoints, laps, best laps and drifts earn
cash; your cash and best lap are saved in the browser.

## Files

| Path | Contents |
|---|---|
| `index.html` | Page, HUD and menus |
| `js/world.js` | City generator |
| `js/renderer.js` | WebGL 2 renderer: textures, shadows, sky, post-processing |
| `js/props.js` | Tree and street-furniture meshes |
| `js/vehicles.js` | Cars, pedestrians, traffic |
| `js/game.js` | Physics, camera, modes, input |
| `js/hud.js`, `js/audio.js` | Radar and HUD; synthesised sound |
| `js/canvas-textures.js` | Shop fronts, signs and decals drawn at load |
| `js/math.js`, `js/geometry.js` | Vector/matrix math and mesh building |
| `textures.js` | Photo textures embedded as data URIs (generated) |
| `textures/source/`, `tools/build_textures.py` | Source images and the script that builds `textures.js` |

## Changing the tree images

The palm frond and leafy canopy are supplied images; the round crown, bark,
ground and facade images were AI-generated. To swap one, replace the file in
`textures/source/` (foliage must be on a plain white background), then run this
from inside the game folder:

```bash
pip install pillow numpy
python3 tools/build_textures.py
```

A new frond image may need `FROND_TILT` adjusted at the top of the script.
