<h1 align="center">landloaf</h1>

<p align="center">Real terrain for three.js, baked into one small JSON file.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/landloaf"><img alt="npm version" src="https://img.shields.io/npm/v/landloaf?style=flat&colorA=000000&colorB=000000"></a>
  <a href="https://github.com/godzillastaman/landloaf/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/godzillastaman/landloaf/ci.yml?branch=main&style=flat&label=CI&colorA=000000&colorB=000000"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/npm/l/landloaf?style=flat&colorA=000000&colorB=000000"></a>
</p>

<p align="center">
  <img src="docs/demo.webp" width="960" alt="One command bakes Mount Fuji into a 71 KB file and three.js draws it. Then a road up Pikes Peak, and Hawaii down to the sea floor.">
</p>

- **One command.** Give it a place and a size, get a JSON file. The default is tens of KB.
- **No API key, no tile requests.** Your page reads only the file you ship.
- **Plain three.js.** Mount it in a `div`, or add it to a scene you already have.
- **Ten themes, or your own.** With contour lines, water and shading.
- **Roads from OpenStreetMap**, coloured by height, in six styles.
- **Sea floor and rock types**, where the data has them.

## Install

```sh
npm install landloaf three
```

`three` is only needed for the viewer. Baking needs Node.js 22 or later.

## Quick start

Bake a place:

```sh
npx landloaf --center 35.3606,138.7274 --size 40km --name fuji
```

This writes `fuji.json`. Put it where your site can serve it, and draw it in an element that has a size:

```ts
import { mountTerrain } from 'landloaf/viewer';

const terrain = await (await fetch('/fuji.json')).json();

mountTerrain(document.querySelector('#stage')!, terrain, {
  theme: 'hujiyama',
  exaggeration: 2,
});
```

Already have a scene?

```ts
import { createTerrain } from 'landloaf/viewer';

scene.add(createTerrain(terrain, { theme: 'hujiyama' }).object);
```

## Add a road

Write a road from OpenStreetMap as GeoJSON, by the ids of its ways:

```sh
npx landloaf route --way 43598473 --direction counterclockwise --out course.geojson
```

```ts
import { addRoute } from 'landloaf/route';

const viewer = mountTerrain(stage, terrain);
addRoute(viewer.terrain, geojson, { style: 'casing', effect: 'comet' });
```

## Documentation

- [Baking](docs/bake.md): area, file size, height sources, geology, your own source, where it does not work
- [Viewer](docs/viewer.md): themes, water, light, every option, lining it up with your own scene
- [Routes](docs/route.md): styles, movement, many roads at once, OpenStreetMap
- [Marks](docs/marks.md): dots, numbers and bubbles on the terrain
- [Changelog](CHANGELOG.md)

## Show the credits

The code is MIT. The data has its own terms, and each baked file carries the text you must show:

- **Heights:** `source.attribution` in the file (Copernicus DEM GLO-30, or Terrain Tiles on AWS)
- **Rock types:** `geology.attribution` in the file ([Macrostrat](https://macrostrat.org), CC BY 4.0)
- **Roads:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL

## Status

Early. The options and the file format (`version: 1`) may still change before 1.0; the [changelog](CHANGELOG.md) says when they do.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run demo   # writes demo/dist/index.html, six places in one file
```

## License

[MIT](LICENSE)

<sub>Picture above: heights produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. Hawaii from Terrain Tiles on AWS (ETOPO1: DOC/NOAA/NESDIS/NCEI; USGS 3DEP, SRTM, GMTED2010). Road © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>.</sub>
