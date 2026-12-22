# landloaf (working name)

Bake a real place into a small 3D terrain file. No API key. No terrain requests when someone views it.

```sh
npx landloaf --center 38.6974,141.1351 --size 7km --name naganuma
```

This writes `naganuma.json`: a grid of heights plus where the data came from. A viewer (three.js and others) draws it without fetching any terrain.

## Pick the area

- `--bounds S,W,N,E` (degrees), or
- `--center LAT,LON --size 7km`. Lengths need a unit (`500m`, `7km`); a bare number is refused.

Other options: `--cells` (16–512, default 128), `--name`, `--out`, `--source glo30|terrain-tiles`.

## File size

The size follows `--cells`, not the area. Measured on a 7 km area (Copernicus GLO-30):

| `--cells` | grid | JSON | gzip |
| --- | --- | --- | --- |
| 48 | 49×49 | 8.5 KB | 3.5 KB |
| 96 | 97×97 | 31.4 KB | 10.9 KB |
| 128 (default) | 129×129 | 55.1 KB | 18.0 KB |
| 192 | 193×193 | 122.3 KB | 37.0 KB |
| 256 | 257×257 | 216.3 KB | 62.0 KB |

A few KB needs about 48 cells. The default gives tens of KB. Binary packing or delta coding saved only 5–15% in a test, so the file stays plain JSON.

## Where the heights come from

Two free sources, picked automatically and recorded in the file:

| Source | Used for |
| --- | --- |
| Copernicus DEM GLO-30 | small land areas (30 m) |
| AWS Terrain Tiles | sea, wide areas, and places GLO-30 does not publish |

Each file carries the attribution text you must show. Copernicus asks you to pass its notice on to your users.

## Viewer

`/viewer` draws a baked file with three.js. It makes no terrain or tile requests: it only reads the file you give it.

```ts
import { mountTerrain } from 'landloaf/viewer';

const terrain = await (await fetch('/naganuma.json')).json();
const viewer = mountTerrain(document.querySelector('#stage')!, terrain, {
  theme: 'shore',      // shore | canyon | sunset | rcc | mono, or your own Theme
  contours: true,      // lines drawn in the fragment shader, same width at any angle
  water: 'auto',       // 'auto' | metres | false
});
viewer.terrain.update({ theme: 'mono' });  // change options without rebuilding
```

Already have a scene? Use `createTerrain(terrain, options)` and add `handle.object` to it.

- `three` is a peer dependency (optional). Developed and tested against 0.186.
- Colours are plain hex values in `THEMES`. Passing your own `Theme` object works; reading them from CSS variables is not built yet.
- Water is a flat transparent surface at one level. `'auto'` guesses it: the most common height if it covers at least 8% of the area, else 0 m if the area crosses sea level. It is a guess, so pass a number when you know the level (`autoWaterLevelM` tells you what it found, or `null`).
- GLO-30 is noisy over open water (about ±1 m). With a strong vertical exaggeration a lake can look speckled. Lower the exaggeration or set `water` to a level a little above the surface.
- The frosted-glass look from the early demos is not included.
- Needs WebGL 2. The GLSL material does not run on the WebGPU renderer yet.

To try it: `npm run demo` writes `demo/dist/index.html`, one file with five baked places inside. Open it by double-click.

## Where it does not work

- Lake, river and harbour **beds** are flat at the water surface. Both sources lack them.
- Sea floor is coarse (about 2.5 km) in Terrain Tiles.
- GLO-30 is a **surface** model: buildings and trees are included.
- The automatic sea check treats anything below −10 m as sea, so low ground such as the Caspian shore also goes to Terrain Tiles.
- Antarctica and ice sheets: not checked.

You can add your own source: implement `ElevationSource` (one `sample()` function) and pass it to `bake()`. MIT licensed, so fork it freely.

## Requirements

Node.js 22 or later. Tests and a real bake pass on 22, 24 and 26. The code also ran on 20.19, but Node 20 reached end of life on 2026-04-30, so it is not supported.

## Status

Early. The format (`version: 1`) may change before 0.1.
