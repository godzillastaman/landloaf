import { inflateSync } from 'node:zlib';

/** Reads an 8-bit RGB or RGBA PNG and returns pixels as bytes (channels interleaved). */
export function decodePng(buf: Buffer): { width: number; height: number; channels: number; data: Buffer } {
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    const body = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = ({ 2: 3, 6: 4 } as Record<number, number>)[body[9]!] ?? 0;
      if (body[8] !== 8 || !channels || body[12] !== 0) throw new Error('Unsupported PNG (need 8-bit RGB or RGBA, not interlaced).');
    } else if (type === 'IDAT') idat.push(body);
    o += 12 + len;
  }
  if (!width || !height) throw new Error('Not a PNG.');
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    if (filter > 4) throw new Error(`Unsupported PNG filter ${filter}.`);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? out[y * stride + x - channels]! : 0;
      const b = y > 0 ? out[(y - 1) * stride + x]! : 0;
      const c = x >= channels && y > 0 ? out[(y - 1) * stride + x - channels]! : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      const add = [0, a, b, (a + b) >> 1, paeth][filter]!;
      out[y * stride + x] = (raw[y * (stride + 1) + 1 + x]! + add) & 255;
    }
  }
  return { width, height, channels, data: out };
}

/** Terrarium tiles store metres as (R * 256 + G + B / 256) - 32768. */
export function decodeTerrarium(buf: Buffer): { size: number; meters: Float32Array } {
  const { width, height, channels, data } = decodePng(buf);
  if (width !== height) throw new Error('Terrain tile is not square.');
  const meters = new Float32Array(width * height);
  for (let i = 0; i < meters.length; i++) {
    const p = i * channels;
    meters[i] = data[p]! * 256 + data[p + 1]! + data[p + 2]! / 256 - 32768;
  }
  return { size: width, meters };
}
