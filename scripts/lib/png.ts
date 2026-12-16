import zlib from "node:zlib";

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function hex(value: string): [number, number, number] {
  const clean = value.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Deterministic abstract gradient used for clearly-labelled demo listings.
 * Pure Node: no image library required.
 */
export function demoImage(options: {
  width?: number;
  height?: number;
  from: string;
  to: string;
  accent?: string;
  seed?: number;
}): Buffer {
  const width = options.width ?? 900;
  const height = options.height ?? 1100;
  const [r1, g1, b1] = hex(options.from);
  const [r2, g2, b2] = hex(options.to);
  const [ar, ag, ab] = hex(options.accent ?? "#f0e2c4");
  const seed = options.seed ?? 7;

  const raw = Buffer.alloc((width * 3 + 1) * height);
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset++] = 0;
    const ty = y / (height - 1);
    for (let x = 0; x < width; x += 1) {
      const tx = x / (width - 1);
      const base = ty * 0.75 + Math.sin((tx + seed * 0.13) * Math.PI) * 0.18;
      const t = Math.min(1, Math.max(0, base));
      const dx = tx - 0.35 - Math.sin(seed) * 0.08;
      const dy = ty - 0.3;
      const glow = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) * 1.9) ** 2;
      const grain = (((x * 73856093) ^ (y * 19349663) ^ (seed * 83492791)) & 7) / 255;
      raw[offset++] = Math.min(255, Math.round(r1 + (r2 - r1) * t + (ar - r1) * glow * 0.35 + grain));
      raw[offset++] = Math.min(255, Math.round(g1 + (g2 - g1) * t + (ag - g1) * glow * 0.35 + grain));
      raw[offset++] = Math.min(255, Math.round(b1 + (b2 - b1) * t + (ab - b1) * glow * 0.35 + grain));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
