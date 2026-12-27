import { pool, type Http } from '../http.js';
import { decodeTerrarium } from '../png.js';
import type { ElevationSource } from '../types.js';

const BASE = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
const TILE = 256;

export const TERRAIN_TILES_ATTRIBUTION =
  'Terrain Tiles (Mapzen) on AWS. ArcticDEM (DigitalGlobe, Inc. imagery, NSF awards 1043681, 1559691, 1542736). ' +
  '© Commonwealth of Australia (Geoscience Australia) 2017. © offene Daten Österreichs – DGM Österreich. Contains information licensed under the Open Government Licence – Canada. ' +
  'Produced using Copernicus data and information funded by the European Union - EU-DEM layers. ETOPO1: DOC/NOAA/NESDIS/NCEI. ' +
  'INEGI, Continental relief, 2016. © Land Information New Zealand. © Kartverket. © Environment Agency 2015. ' +
  '3DEP, SRTM and GMTED2010 data courtesy of the U.S. Geological Survey.';

/** AWS Terrain Tiles: global, land and sea floor (coarse at sea). No key. */
export function createTerrainTiles(http: Http): ElevationSource {
  return {
    id: 'terrain-tiles',
    label: 'AWS Terrain Tiles',
    attribution: TERRAIN_TILES_ATTRIBUTION,
    async sample(points, { spacingM, midLat }) {
      // Pick the zoom whose pixel size is just finer than the sample spacing (capped at 12, ~38 m).
      const z = Math.min(12, Math.max(0, Math.ceil(Math.log2((156543 * Math.cos((midLat * Math.PI) / 180)) / spacingM))));
      const world = TILE * 2 ** z;
      const xy = points.map(([lat, lon]): [number, number] => [
        ((lon + 180) / 360) * world - 0.5,
        ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * world - 0.5,
      ]);
      const keys = new Set<string>();
      for (const [x, y] of xy)
        for (const dx of [0, 1])
          for (const dy of [0, 1]) keys.add(`${Math.floor((Math.floor(x) + dx) / TILE)}/${Math.floor((Math.floor(y) + dy) / TILE)}`);
      const tiles = new Map<string, Float32Array>();
      await pool(keys, 8, async (key) => {
        const [x, y] = key.split('/').map(Number) as [number, number];
        const url = `${BASE}/${z}/${x}/${y}.png`;
        const res = await http.get(url);
        if (res.status !== 200) throw new Error(`${url} returned ${res.status}`);
        tiles.set(key, decodeTerrarium(res.body).meters);
      });
      const at = (x: number, y: number): number =>
        tiles.get(`${Math.floor(x / TILE)}/${Math.floor(y / TILE)}`)![(y % TILE) * TILE + (x % TILE)]!;
      return Float32Array.from(xy, ([x, y]) => {
        const x0 = Math.floor(x);
        const y0 = Math.floor(y);
        const fx = x - x0;
        const fy = y - y0;
        return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy)
          + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      });
    },
  };
}
