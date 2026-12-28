# landloaf

Bake a real place into a small 3D terrain file. No API key. No terrain requests when someone views it.

## Install

```sh
npm install landloaf three
```

`three` is only needed for the viewer.

## Bake

```sh
npx landloaf --center 38.6974,141.1351 --size 7km --name naganuma
```

This writes `naganuma.json`: a grid of heights plus where the data came from. A viewer (three.js and others) draws it without fetching any terrain.

## Pick the area

- `--bounds S,W,N,E` (degrees), or
- `--center LAT,LON --size 7km`. Lengths need a unit (`500m`, `7km`); a bare number is refused.

Other options: `--cells` (16–512, default 128), `--unit` (height step in metres), `--base sea` or `--base 500` (where the sides of the block end), `--water sea|none|6` (whether to draw water, and where), `--geology` (see below), `--name`, `--out`, `--source glo30|terrain-tiles`.

## File size

The size follows `--cells`, not the area. Measured on a 7 km area (Copernicus GLO-30):

| `--cells` | grid | JSON | gzip |
| --- | --- | --- | --- |
| 48 | 49×49 | 8.5 KB | 3.5 KB |
| 96 | 97×97 | 31.3 KB | 10.9 KB |
| 128 (default) | 129×129 | 55.1 KB | 18.0 KB |
| 192 | 193×193 | 122.3 KB | 37.0 KB |
| 256 | 257×257 | 216.3 KB | 62.2 KB |

GLO-30 has a point about every 30 m, so more cells than the width in metres divided by 30 add size, not detail ([compared up close](https://github.com/godzillastaman/landloaf/blob/main/docs/close-up.md)). A few KB needs about 48 cells. The default gives tens of KB. Binary packing or delta coding saved only 5–15% in a test, so the file stays plain JSON.

## Where the heights come from

Two free sources, picked automatically and recorded in the file:

| Source | Used for |
| --- | --- |
| Copernicus DEM GLO-30 | small land areas (30 m) |
| AWS Terrain Tiles | sea, wide areas, and places GLO-30 does not publish |

Each file carries the attribution text you must show. Copernicus asks you to pass its notice on to your users.

## Surface geology

`--geology` also records what rock is at the surface along the four edges, and the viewer colours the sides of the block with it. The block gets thicker so the colours can be read. Nothing else on screen changes, and files baked without it look as before (`geology: false` turns it off in the viewer).

| Colour | Class |
| --- | --- |
| blue | limestone and dolomite |
| tan | sandstone, mudstone and other sedimentary rock |
| pale yellow | loose sediment: alluvium, sand, clay, peat |
| brick | volcanic rock |
| rose | granite and other plutonic rock |
| violet | metamorphic rock |
| grey-brown | sedimentary and volcanic rock mapped together |
| theme's side colour | not mapped, or not recognised |

The screen has no legend. If your users need one, the colours are in `GEOLOGY_COLORS`.

- This is the rock **at the surface**. It is not a cross-section, not layers underground and not soil: the same colour runs from top to bottom.
- The data is [Macrostrat](https://macrostrat.org) (CC BY 4.0). Baking asks it 64 times, once per point on the edge.
- Detail depends on the place. Some areas have only a world-scale map (Everest is one rock all round); open ocean has nothing.

### Attribution

If you use `--geology`, add `geology.attribution` from the baked file to your site's credits or policy page. It names Macrostrat and the original maps.

## Viewer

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

### Themes

`frost` (the default, dark), `paper` (light), `signal` and `rcc` take their colours from a page: `surfaceTheme({ background, foreground, low, mid, high })` makes the same look from yours. `shore`, `canyon`, `sunset`, `elevation` (low blue, middle green, high red) and `hujiyama` (green foot, blue, white top) and `himalaya` (rock, ice, snow) colour the ground by height. `rcc` keeps the ground grey and colours a route blue, amber, red.

### Options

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

### Shadows of your objects

With `receiveShadow: true`, trees and buildings you add to the scene cast shadows on the ground. The rest is plain three.js:

```ts
renderer.shadowMap.enabled = true;
building.castShadow = true;
sunLight.castShadow = true; // size sunLight.shadow.camera to cover the terrain
```

`sun` shades the slopes only. It does not move your lights.

### Lining it up with your own drawing

- `toScene(lat, lon)` and `yPerM` put the terrain in your coordinates. `zeroM` sets the height that sits at y = 0.
- `handle.sample(x, z)` gives the ground height under a scene point, and `handle.project(lat, lon)` the scene position of a place.
- `line` draws a soft shadow on the ground under your route. `overlayOnTop` keeps what you draw next in front of the hills.
- Already have a height grid in scene units? Pass it instead of a file (`HeightGrid`).

### Notes

- `three` is a peer dependency (optional). Developed and tested against 0.186.
- Water is a flat transparent surface at one level. `'auto'` guesses it, so pass a number when you know the level. A lake covers only its own flat area, a GLO-30 sea only the flat areas at 0 m, and anything else everything at or under the level (`waterExtent` chooses). Turn it off with `water: false`.
- GLO-30 is noisy over open water (about ±1 m). With a strong vertical exaggeration a lake can look speckled.
- Needs WebGL 2. The GLSL material does not run on the WebGPU renderer yet.

To try it: `npm run demo` writes `demo/dist/index.html`, one file with six baked places inside. Open it by double-click.

## Route

`landloaf/route` draws roads and paths on the terrain, coloured by height. Call it once for each one, or draw a whole file with `addRoutes`.

```ts
import { addRoute } from 'landloaf/route';

const route = addRoute(viewer.terrain, geojson, { style: 'casing' });
```

`geojson` is a LineString. A third value in a coordinate is used as its height in metres; without it the line lies on the ground. With your own grid, pass `{ x, z, heightM }` points instead.

| Option | Default | What it does |
| --- | --- | --- |
| `style` | `'raised'` | `'raised'`, `'flat'`, `'casing'`, `'dashed'`, `'line'` or `'tube'` |
| `glow` | `'none'` | `'curtain'` below the road or `'rise'` above it, for any style. Set it road by road |
| `glowStrength` | `1` | 0 off, 1 the usual, 1.8 strong. `route.setGlowStrength()` changes it |
| `heightRange` | the area's | `[minM, maxM]` for the first and last colour |
| `order` | `0` | Routes with the same number merge where they cross; a higher one is drawn over |
| `width` | `1.8` | Width of the band, in scene units. `'auto'` makes it narrower, down to 0.6, for a long road with many bends; `route.width` tells you what it picked. `addRoutes` picks one width for all its `'auto'` roads |
| `colors` | the theme's `route` | From the lowest point to the highest |
| `edge` | black pearl | `false`, or `{ color, finish: 'pearl' \| 'matte' }` |
| `closed` | if the ends meet | Whether it is a loop |
| `ends` | `false` | `true` or `{ color }` puts a bar across the start and the end |
| `widthPx` | none | For `style: 'line'`: the width in CSS pixels, the same at any distance |
| `effect` | none | Movement, see below |
| `onTop` | `true` | Keep the route in front of the hills. With `false` hills hide it, and it is lifted clear of the slope beside it. One `true` on a terrain counts for all its routes |
| `smoothing` | `4` | Points added between each pair |

`route.setDraw(0…1)` draws it from the start, `route.setLight(0…1)` puts a light at a height, `route.recolor()` follows a new theme. Routes keep the heights they were drawn with, so draw them again after changing `exaggeration`.

### Movement

```ts
addRoute(viewer.terrain, geojson, { effect: 'comet' });
route.setEffect({ type: 'flow', color: '#7dd3fc', speed: 2 });
route.setEffect(null);
```

`flow` lights run along the route, `comet` one light with a tail, `pulse` all of it brightens and dims, `climb` a light goes from the lowest point to the highest, `draw` the route appears once from its start, `dot` a point travels along it.

They run while your scene is being drawn; there is nothing to call. For people who ask their system for less motion (`prefers-reduced-motion`) the route stays still. `route.setTime(seconds)` holds a moment, for recording.

To make your own, `route.ribbon(width)` gives a plain ribbon with `uv` (along, across) for any material, and `route.pointAt(0…1)`, `route.points`, `route.highest` and `route.lowest` give places on it.

### Many roads at once

```ts
import { addRoutes } from 'landloaf/route';

const roads = addRoutes(viewer.terrain, featureCollection, {
  style: 'casing',
  width: 1.2,
  rules: [
    { where: { name: 'Main Street' }, glow: 'rise', glowStrength: 1.8 },
    { where: { ref: ['36', '198'] }, colors: ['#94a3b8'] },
    { where: (p) => p.kind === 'track', hidden: true },
  ],
});
roads.setEffect('comet', { name: 'Main Street' });
roads.update({ width: 2 });
roads.dispose();
```

The options are for every road; a rule changes them for the roads whose `properties` match. No road glows unless you say so. Roads are cut at the sides of the block.

### Roads and circuits from OpenStreetMap

```sh
npx landloaf route --way 43598473 --direction counterclockwise --out course.geojson
```

Give the ids of the ways, with commas, in any order (click a road on openstreetmap.org to see its id). They are joined into one line, and a circuit is closed. If they do not meet, the command says where and stops. `--direction` is `forward` (as the first way), `reverse`, or for a loop `clockwise` or `counterclockwise`.

The data is **© OpenStreetMap contributors**, under the [ODbL](https://www.openstreetmap.org/copyright). Wherever you show the line you must show that notice with the link. It is also in the file, as `properties.attribution` and `properties.licenseUrl`. The page that shows the line sends no requests; only the command does (to the public Overpass server).

## Marks

`landloaf/marks` puts dots, numbers and bubbles on the terrain. They stay at their place when the view turns.

```ts
import { addMarks } from 'landloaf/marks';

const marks = addMarks(viewer, [
  { lat: 38.6974, lon: 141.1351, text: 'Naganuma' },
  { route, at: 0.25, kind: 'number', text: 1 },
  { route, at: 'highest', text: 'Highest' },
  { route, at: 'lowest', kind: 'dot' },
]);
marks.dispose();
```

The words are HTML. Restyle them with `.landloaf-dot`, `.landloaf-number`, `.landloaf-bubble` or your own `className`, or pass an `element`. With your own scene, pass `{ terrain, renderer, scene, camera }` instead of the viewer; the canvas must be in the page. Marks are drawn over the hills.

## Where it does not work

- Lake, river and harbour **beds** are flat at the water surface. Both sources lack them.
- Sea floor is coarse (about 2.5 km) in Terrain Tiles.
- GLO-30 is a **surface** model: buildings and trees are included.
- The automatic sea check treats anything below −10 m as sea, so low ground such as the Caspian shore also goes to Terrain Tiles.
- Antarctica and ice sheets: not checked.

### Your own source

Implement `ElevationSource` (one `sample()` function) and pass it as `source`:

```ts
import { bake, type ElevationSource } from 'landloaf';

const source: ElevationSource = {
  id: 'my-survey',
  label: 'My survey',
  attribution: 'Text you must show',
  async sample(points) {
    return Float32Array.from(points, ([lat, lon]) => heightAt(lat, lon)); // metres
  },
};

const terrain = await bake({ bounds: [38.66, 141.09, 38.73, 141.18], source });
```

Check that the terms of your data let you redistribute a baked file. MIT licensed, so fork it freely.

## Requirements

Node.js 22 or later.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
```

## Status

Early. The options and the file format (`version: 1`) may still change before 1.0; the changelog says when they do.
