// Draws the app icon in code (no image files). Returns a PNG as a Buffer.
const zlib = require('zlib');
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type), out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length, 0); t.copy(out, 4); data.copy(out, 8); out.writeUInt32BE(crc(Buffer.concat([t, data])), 8 + data.length); return out; };
const clamp = (v) => Math.max(0, Math.min(1, v));
const box = (x, y, cx, cy, hw, hh, r) => { const dx = Math.max(Math.abs(x - cx) - (hw - r), 0), dy = Math.max(Math.abs(y - cy) - (hh - r), 0); return Math.hypot(dx, dy) - r; };
const seg = (x, y, ax, ay, bx, by) => { const px = x - ax, py = y - ay, qx = bx - ax, qy = by - ay, h = clamp((px * qx + py * qy) / (qx * qx + qy * qy)); return Math.hypot(px - qx * h, py - qy * h); };
const mix = (base, col, a) => base.map((v, i) => v + (col[i] - v) * a);

module.exports = (n) => {
  const raw = Buffer.alloc(n * (n * 3 + 1)), px = 1 / n; let o = 0;
  for (let j = 0; j < n; j++) {
    raw[o++] = 0;
    for (let i = 0; i < n; i++) {
      const x = (i + .5) / n, y = (j + .5) / n;
      let c = [47 - 20 * y, 75 - 35 * y, 255 - 120 * y];
      c = mix(c, [255, 255, 255], clamp(.5 - box(x, y, .5, .5, .24, .33, .04) / px));            // receipt
      for (let k = 0; k < 4; k++) c = mix(c, [70, 100, 255], clamp(.5 - box(x, y, k === 3 ? .45 : .5, .325 + k * .11, k === 3 ? .1 : .17, .015, .015) / px)); // lines
      c = mix(c, [46, 224, 143], clamp(.5 - (Math.hypot(x - .66, y - .75) - .12) / px));         // green badge
      const d = Math.min(seg(x, y, .59, .75, .64, .8), seg(x, y, .64, .8, .71, .7)) - .015;     // check mark
      c = mix(c, [255, 255, 255], clamp(.5 - d / px) * clamp(.5 - (Math.hypot(x - .66, y - .75) - .115) / px));
      raw[o++] = c[0]; raw[o++] = c[1]; raw[o++] = c[2];
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
};
