import { inflateSync } from 'node:zlib';

export interface CogInfo {
  width: number;
  height: number;
  predictor: number;
  tileWidth: number;
  tileHeight: number;
  offsets: number[];
  counts: number[];
  scale: number[];
  tiepoint: number[];
}

/**
 * Reads the first image's layout of a Cloud Optimized GeoTIFF.
 * Only little-endian classic TIFF, deflate, 32-bit float is supported (that is what Copernicus GLO-30 uses).
 */
export function parseCogHeader(buf: Buffer): CogInfo {
  if (buf.toString('latin1', 0, 2) !== 'II' || buf.readUInt16LE(2) !== 42) throw new Error('Unexpected TIFF layout.');
  const ifd = buf.readUInt32LE(4);
  const tags: Record<number, number[]> = {};
  for (let i = 0; i < buf.readUInt16LE(ifd); i++) {
    const o = ifd + 2 + i * 12;
    const type = buf.readUInt16LE(o + 2);
    const n = buf.readUInt32LE(o + 4);
    const size = ({ 3: 2, 4: 4, 12: 8 } as Record<number, number>)[type] ?? 1;
    const bytes = size * n;
    const at = bytes <= 4 ? o + 8 : buf.readUInt32LE(o + 8);
    // Tag data that lies beyond the bytes we fetched is skipped; the checks below catch a missing one.
    if (at + bytes > buf.length) continue;
    tags[buf.readUInt16LE(o)] = Array.from({ length: n }, (_, j) =>
      type === 3 ? buf.readUInt16LE(at + j * 2)
        : type === 4 ? buf.readUInt32LE(at + j * 4)
          : type === 12 ? buf.readDoubleLE(at + j * 8)
            : buf.readUInt8(at + j));
  }
  const need = (tag: number): number[] => {
    const v = tags[tag];
    if (!v) throw new Error(`The TIFF header is missing tag ${tag} (read more bytes?).`);
    return v;
  };
  if (need(259)[0] !== 8 || need(258)[0] !== 32 || (tags[339]?.[0] ?? 1) !== 3)
    throw new Error('Unexpected TIFF layout (only deflate, 32-bit float is supported).');
  return {
    width: need(256)[0]!,
    height: need(257)[0]!,
    predictor: tags[317]?.[0] ?? 1,
    tileWidth: need(322)[0]!,
    tileHeight: need(323)[0]!,
    offsets: need(324),
    counts: need(325),
    scale: need(33550),
    tiepoint: need(33922),
  };
}

/** Decompresses one tile of the image into heights, row by row. */
export function decodeBlock(compressed: Buffer, info: Pick<CogInfo, 'tileWidth' | 'tileHeight' | 'predictor'>): Float32Array {
  const { tileWidth: w, tileHeight: h, predictor } = info;
  const raw = inflateSync(compressed);
  const rowBytes = w * 4;
  const out = new Float32Array(w * h);
  const px = Buffer.alloc(4);
  for (let y = 0; y < h; y++) {
    const row = Buffer.from(raw.subarray(y * rowBytes, (y + 1) * rowBytes));
    if (predictor === 3) {
      // Floating-point predictor: bytes are delta-coded and stored as four planes (most significant first).
      for (let i = 1; i < rowBytes; i++) row[i] = (row[i]! + row[i - 1]!) & 255;
      for (let x = 0; x < w; x++) {
        for (let b = 0; b < 4; b++) px[b] = row[b * w + x]!;
        out[y * w + x] = px.readFloatBE(0);
      }
    } else if (predictor === 1) {
      for (let x = 0; x < w; x++) out[y * w + x] = row.readFloatLE(x * 4);
    } else throw new Error(`Unsupported TIFF predictor ${predictor}.`);
  }
  return out;
}
