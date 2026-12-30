# Viewer

`landloaf/viewer` draws a baked file with three.js. It makes no terrain or tile requests: it only reads the file you give it.

```ts
import { mountTerrain } from 'landloaf/viewer';

const terrain = await (await fetch('/naganuma.json')).json();
const viewer = mountTerrain(document.querySelector('#stage')!, terrain, {
  theme: 'frost',   // frost | paper | signal | shore | canyon | sunset, or your own Theme
  water: 'auto',    // 'auto' | metres | false
});
viewer.terrain.update({ theme: 'paper' });
```

Already have a scene? Use `createTerrain(terrain, options)` and add `handle.object` to it.

## Themes

`frost` (the default, dark), `paper` (light), `signal` and `rcc` take their colours from a page: `surfaceTheme({ background, foreground, low, mid, high })` makes the same look from yours. `shore`, `canyon`, `sunset`, `elevation` (low blue, middle green, high red) and `hujiyama` (green foot, blue, white top) and `himalaya` (rock, ice, snow) colour the ground by height. `rcc` keeps the ground grey and colours a route blue, amber, red.

## Options

All optional. They work with `mountTerrain` and `createTerrain`, and `handle.update()` changes them later.

| Option | Default | What it does |
| --- | --- | --- |
| `theme` | `'frost'` | A built-in name or your own `Theme` |
| `color` | `true` | Colour the ground by height |
| `contours` | `true` | `false`, or `{ stepM, maxLevels, baseM, floorM, ceilM }` |
| `water` | from the file, else none (`mountTerrain`: `'auto'`) | `'auto'`, a level in metres, or `false` |
| `waterStyle` | `'flat'` | `'flat'` is glossy, `'plain'` is one even tint, `'resin'` also closes the sides of the water down to a real sea floor |
| `waterExtent` | chosen for you | `'lake'`, `'sea'` or `'below'` |
| `exaggeration` | from the file | Vertical exaggeration |
| `sun` | `{ azimuth: 315, altitude: 45 }` | Where the light comes from, in degrees. Azimuth is clockwise from north, as in GDAL's hillshade |
| `shade` | `{ min: 0.55, max: 1.35 }` | Darkest and brightest a slope gets |
| `quality` | `'high'` | `'low'` turns off smoothing and soft shadows and draws fewer lines |
| `upsample` | `3` (`1` when low) | Points drawn per grid cell along each side, 1 to 8. A 257×257 grid at 3 is about 590,000 vertices |
| `receiveShadow` | `false` | Show the shadows your objects cast. See below |
| `geology` | `true` | Colour the sides by rock, if the file has it |
| `baseM` | from the file | Height where the sides end |
| `baseThickness` | `1.5`, or `6` with geology | How far the sides reach under the lowest point |

`mountTerrain` also takes `background`, `autoRotate` and `preserveDrawingBuffer`.

To line the terrain up with your own drawing:

| Option | Default | What it does |
| --- | --- | --- |
| `widthUnits` | `100` | Width of the area in your scene |
| `toScene` | a straight stretch | Your own `(lat, lon)` to `{ x, z }` projection |
| `yPerM` | from `exaggeration` | Height in scene units per metre |
| `zeroM` | lowest point | Height that sits at y = 0 |
| `rampTopM` | highest point | Height at the end of the colour ramp |
| `line` | none | A soft shadow under your route |
| `overlayOnTop` | `false` | Keep what you draw next in front of the hills |
| `pixelRatio` | `1` (`mountTerrain`: the screen's, up to 2) | Keeps lines their width on sharp screens |

`light: true` still works and means `quality: 'low'`.

## Shadows of your objects

With `receiveShadow: true`, trees and buildings you add to the scene cast shadows on the ground. The rest is plain three.js:

```ts
renderer.shadowMap.enabled = true;
building.castShadow = true;
sunLight.castShadow = true; // size sunLight.shadow.camera to cover the terrain
```

`sun` shades the slopes only. It does not move your lights.

## Lining it up with your own drawing

- `toScene(lat, lon)` and `yPerM` put the terrain in your coordinates. `zeroM` sets the height that sits at y = 0.
- `handle.sample(x, z)` gives the ground height under a scene point, and `handle.project(lat, lon)` the scene position of a place.
- `line` draws a soft shadow on the ground under your route. `overlayOnTop` keeps what you draw next in front of the hills.
- Already have a height grid in scene units? Pass it instead of a file (`HeightGrid`).

## Notes

- `three` is a peer dependency (optional). Developed and tested against 0.186.
- Water is a flat transparent surface at one level. `'auto'` guesses it, so pass a number when you know the level. A lake covers only its own flat area, a GLO-30 sea only the flat areas at 0 m, and anything else everything at or under the level (`waterExtent` chooses). Turn it off with `water: false`.
- GLO-30 is noisy over open water (about ±1 m). With a strong vertical exaggeration a lake can look speckled.
- Needs WebGL 2. The GLSL material does not run on the WebGPU renderer yet.

To try it: `npm run demo` writes `demo/dist/index.html`, one file with six baked places inside. Open it by double-click.
