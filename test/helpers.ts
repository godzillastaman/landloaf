import { deflateSync } from 'node:zlib';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type: string, body: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, 'latin1');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
  return Buffer.concat([head, body, tail]);
}

/** A Terrarium PNG (8-bit RGB, no filter) whose pixel (x, y) holds metres(x, y). */
export function terrariumPng(size: number, metres: (x: number, y: number) => number): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      const v = Math.round((metres(x, y) + 32768) * 256);
      row[1 + x * 3] = (v >> 16) & 255;
      row[2 + x * 3] = (v >> 8) & 255;
      row[3 + x * 3] = v & 255;
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * A little-endian GeoTIFF of 32-bit floats, deflate-compressed in tiles, covering one degree
 * from (lat0, lon0) going south and east. `metres(col, row)` gives each pixel.
 */
export function cog(opts: {
  size: number;
  tile: number;
  lat0: number;
  lon0: number;
  predictor: 1 | 3;
  metres: (col: number, row: number) => number;
}): Buffer {
  const { size, tile, predictor } = opts;
  const perRow = Math.ceil(size / tile);
  const blocks: Buffer[] = [];
  for (let ty = 0; ty < perRow; ty++)
    for (let tx = 0; tx < perRow; tx++) {
      const rows: Buffer[] = [];
      for (let y = 0; y < tile; y++) {
        const floats = Buffer.alloc(tile * 4);
        for (let x = 0; x < tile; x++) {
          const c = tx * tile + x;
          const r = ty * tile + y;
          const v = c < size && r < size ? opts.metres(c, r) : 0;
          if (predictor === 1) floats.writeFloatLE(v, x * 4);
          else floats.writeFloatBE(v, x * 4);
        }
        if (predictor === 3) {
          // Four byte planes (most significant first), then delta-coded.
          const planes = Buffer.alloc(tile * 4);
          for (let x = 0; x < tile; x++) for (let b = 0; b < 4; b++) planes[b * tile + x] = floats[x * 4 + b]!;
          for (let i = planes.length - 1; i >= 1; i--) planes[i] = (planes[i]! - planes[i - 1]!) & 255;
          rows.push(planes);
        } else rows.push(floats);
      }
      blocks.push(deflateSync(Buffer.concat(rows)));
    }

  const entries: { tag: number; type: number; values: number[] }[] = [
    { tag: 256, type: 4, values: [size] },
    { tag: 257, type: 4, values: [size] },
    { tag: 258, type: 3, values: [32] },
    { tag: 259, type: 3, values: [8] },
    { tag: 317, type: 3, values: [predictor] },
    { tag: 322, type: 4, values: [tile] },
    { tag: 323, type: 4, values: [tile] },
    { tag: 339, type: 3, values: [3] },
    { tag: 33550, type: 12, values: [1 / size, 1 / size, 0] },
    { tag: 33922, type: 12, values: [0, 0, 0, opts.lon0, opts.lat0, 0] },
    { tag: 324, type: 4, values: [] },
    { tag: 325, type: 4, values: blocks.map((b) => b.length) },
  ];
  const ifdSize = 2 + entries.length * 12 + 4;
  let extra = 8 + ifdSize;
  const sizeOf = (type: number): number => ({ 3: 2, 4: 4, 12: 8 } as Record<number, number>)[type]!;
  const offsetsExtraLen = blocks.length * 4;
  const layout = entries.map((e) => {
    const n = e.tag === 324 ? blocks.length : e.values.length;
    const bytes = n * sizeOf(e.type);
    const at = bytes <= 4 ? -1 : extra;
    if (bytes > 4) extra += bytes;
    return { ...e, n, bytes, at };
  });
  const dataStart = extra;
  let cursor = dataStart;
  const offsets = blocks.map((b) => {
    const o = cursor;
    cursor += b.length;
    return o;
  });
  const head = Buffer.alloc(dataStart);
  head.write('II', 0, 'latin1');
  head.writeUInt16LE(42, 2);
  head.writeUInt32LE(8, 4);
  head.writeUInt16LE(entries.length, 8);
  layout.forEach((e, i) => {
    const o = 10 + i * 12;
    head.writeUInt16LE(e.tag, o);
    head.writeUInt16LE(e.type, o + 2);
    head.writeUInt32LE(e.n, o + 4);
    const values = e.tag === 324 ? offsets : e.values;
    const where = e.at === -1 ? o + 8 : e.at;
    if (e.at !== -1) head.writeUInt32LE(e.at, o + 8);
    values.forEach((v, j) => {
      if (e.type === 3) head.writeUInt16LE(v, where + j * 2);
      else if (e.type === 4) head.writeUInt32LE(v, where + j * 4);
      else head.writeDoubleLE(v, where + j * 8);
    });
  });
  void offsetsExtraLen;
  return Buffer.concat([head, ...blocks]);
}

/** A fake fetch that serves `files` by URL and honours Range requests. Unknown URLs return 404. */
export function fakeFetch(files: Map<string, Buffer> | ((url: string) => Buffer | undefined)): typeof fetch {
  const find = (url: string): Buffer | undefined => (typeof files === 'function' ? files(url) : files.get(url));
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = find(url);
    if (!body) return new Response('not found', { status: 404 });
    const range = /bytes=(\d+)-(\d+)/.exec((init?.headers as Record<string, string> | undefined)?.Range ?? '');
    if (range) {
      const slice = body.subarray(Number(range[1]), Number(range[2]) + 1);
      return new Response(new Uint8Array(slice), { status: 206 });
    }
    return new Response(new Uint8Array(body), { status: 200 });
  }) as typeof fetch;
}
