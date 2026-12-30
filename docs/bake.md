# Baking

`npx landloaf` reads the heights of an area once and writes them to one JSON file.

## Pick the area

- `--bounds S,W,N,E` (degrees), or
- `--center LAT,LON --size 7km`. Lengths need a unit (`500m`, `7km`); a bare number is refused.

Other options: `--cells` (16–512, default 128), `--unit` (height step in metres), `--base sea` or `--base 500` (where the sides of the block end), `--water sea|none|6` (whether to draw water, and where), `--geology` ([see below](#surface-geology)), `--name`, `--out`, `--source glo30|terrain-tiles`.

## File size

The size follows `--cells`, not the area. Measured on a 7 km area (Copernicus GLO-30):

| `--cells` | grid | JSON | gzip |
| --- | --- | --- | --- |
| 48 | 49×49 | 8.5 KB | 3.5 KB |
| 96 | 97×97 | 31.3 KB | 10.9 KB |
| 128 (default) | 129×129 | 55.1 KB | 18.0 KB |
| 192 | 193×193 | 122.3 KB | 37.0 KB |
| 256 | 257×257 | 216.3 KB | 62.2 KB |

GLO-30 has a point about every 30 m, so more cells than the width in metres divided by 30 add size, not detail ([compared up close](close-up.md)). A few KB needs about 48 cells. The default gives tens of KB. Binary packing or delta coding saved only 5–15% in a test, so the file stays plain JSON.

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

## Your own source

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

## Where it does not work

- Lake, river and harbour **beds** are flat at the water surface. Both sources lack them.
- Sea floor is coarse (about 2.5 km) in Terrain Tiles.
- GLO-30 is a **surface** model: buildings and trees are included.
- The automatic sea check treats anything below −10 m as sea, so low ground such as the Caspian shore also goes to Terrain Tiles.
- Antarctica and ice sheets: not checked.
