# Routes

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

## Movement

```ts
addRoute(viewer.terrain, geojson, { effect: 'comet' });
route.setEffect({ type: 'flow', color: '#7dd3fc', speed: 2 });
route.setEffect(null);
```

`flow` lights run along the route, `comet` one light with a tail, `pulse` all of it brightens and dims, `climb` a light goes from the lowest point to the highest, `draw` the route appears once from its start, `dot` a point travels along it.

They run while your scene is being drawn; there is nothing to call. For people who ask their system for less motion (`prefers-reduced-motion`) the route stays still. `route.setTime(seconds)` holds a moment, for recording.

To make your own, `route.ribbon(width)` gives a plain ribbon with `uv` (along, across) for any material, and `route.pointAt(0…1)`, `route.points`, `route.highest` and `route.lowest` give places on it.

## Many roads at once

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

## Roads and circuits from OpenStreetMap

```sh
npx landloaf route --way 43598473 --direction counterclockwise --out course.geojson
```

Give the ids of the ways, with commas, in any order (click a road on openstreetmap.org to see its id). They are joined into one line, and a circuit is closed. If they do not meet, the command says where and stops. `--direction` is `forward` (as the first way), `reverse`, or for a loop `clockwise` or `counterclockwise`.

The data is **© OpenStreetMap contributors**, under the [ODbL](https://www.openstreetmap.org/copyright). Wherever you show the line you must show that notice with the link. It is also in the file, as `properties.attribution` and `properties.licenseUrl`. The page that shows the line sends no requests; only the command does (to the public Overpass server).
