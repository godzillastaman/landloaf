import { parseCogHeader, decodeBlock, type CogInfo } from '../cog.js';
import { pool, type Http } from '../http.js';
import { NoCoverageError, type ElevationSource } from '../types.js';

const BASE = 'https://copernicus-dem-30m.s3.amazonaws.com';

export const GLO30_ATTRIBUTION =
  'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 ' +
  'provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the ' +
  'Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.';

export function tileName(lat: number, lon: number): string {
  const la = Math.floor(lat);
  const lo = Math.floor(lon);
  const ns = `${la < 0 ? 'S' : 'N'}${String(Math.abs(la)).padStart(2, '0')}_00`;
  const ew = `${lo < 0 ? 'W' : 'E'}${String(Math.abs(lo)).padStart(3, '0')}_00`;
  return `Copernicus_DSM_COG_10_${ns}_${ew}_DEM`;
}

interface Tile {
  url: string;
  info: CogInfo;
  blocks: Map<number, Float32Array>;
}

/** Copernicus DEM GLO-30 (30 m, land only, surface heights including buildings and trees). No key. */
export function createGlo30(http: Http): ElevationSource {
  return {
    id: 'glo30',
    label: 'Copernicus DEM GLO-30',
    attribution: GLO30_ATTRIBUTION,
    async sample(points) {
      const names = new Set(points.map(([lat, lon]) => tileName(lat, lon)));
      const tiles = new Map<string, Tile>();
      await pool(names, 8, async (name) => {
        const url = `${BASE}/${name}/${name}.tif`;
        const res = await http.get(url, [0, 65535]);
        // A 1° tile that does not exist is sea, or a country whose tiles are not public.
        if (res.status === 404 || res.status === 403) throw new NoCoverageError(`${name} is not available.`);
        if (res.status !== 206 && res.status !== 200) throw new Error(`${url} returned ${res.status}`);
        tiles.set(name, { url, info: parseCogHeader(res.body), blocks: new Map() });
      });
      const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), max);
      const prepared = points.map(([lat, lon]): [Tile, number, number] => {
        const tile = tiles.get(tileName(lat, lon))!;
        const { scale, tiepoint } = tile.info;
        return [tile, (lon - tiepoint[3]!) / scale[0]! - 0.5, (tiepoint[4]! - lat) / scale[1]! - 0.5];
      });
      const place = ({ info }: Tile, c: number, r: number): [number, number] => {
        const col = clamp(c, info.width - 1);
        const row = clamp(r, info.height - 1);
        return [
          Math.floor(row / info.tileHeight) * Math.ceil(info.width / info.tileWidth) + Math.floor(col / info.tileWidth),
          (row % info.tileHeight) * info.tileWidth + (col % info.tileWidth),
        ];
      };
      const wanted = new Map<string, [Tile, number]>();
      for (const [tile, col, row] of prepared)
        for (const dx of [0, 1])
          for (const dy of [0, 1]) {
            const [index] = place(tile, Math.floor(col) + dx, Math.floor(row) + dy);
            wanted.set(`${tile.url} ${index}`, [tile, index]);
          }
      await pool(wanted.values(), 8, async ([tile, index]) => {
        const start = tile.info.offsets[index]!;
        const res = await http.get(tile.url, [start, start + tile.info.counts[index]! - 1]);
        if (res.status !== 206 && res.status !== 200) throw new Error(`${tile.url} returned ${res.status}`);
        tile.blocks.set(index, decodeBlock(res.body, tile.info));
      });
      return Float32Array.from(prepared, ([tile, col, row]) => {
        const c = Math.floor(col);
        const r = Math.floor(row);
        const fc = col - c;
        const fr = row - r;
        const v = (x: number, y: number): number => {
          const [index, i] = place(tile, x, y);
          return tile.blocks.get(index)![i]!;
        };
        return (v(c, r) * (1 - fc) + v(c + 1, r) * fc) * (1 - fr) + (v(c, r + 1) * (1 - fc) + v(c + 1, r + 1) * fc) * fr;
      });
    },
  };
}
