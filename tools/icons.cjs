'use strict';
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
function crc(buffer) { let c = 0xffffffff; for (const b of buffer) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const t = Buffer.from(type), b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length); t.copy(b, 4); data.copy(b, 8); b.writeUInt32BE(crc(Buffer.concat([t, data])), 8 + data.length); return b; }
function icon(size, filename) {
  const pixels = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * 512, v = y / size * 512, r = Math.hypot(u - 256, v - 256), glow = Math.max(0, 1 - r / 350);
    let c = [16 + glow * 30, 13 + glow * 20, 38 + glow * 43];
    if (Math.abs(r - 142) < 3.5 || Math.abs(r - 115) < 1.2) c = [182, 148, 255];
    if (Math.hypot(u - 356, v - 155) < 18) c = [46, 230, 200];
    if ((Math.abs(u - 256) < 6 && v > 176 && v < 260) || (u >= 256 && u <= 310 && Math.abs(v - (260 + (u - 256) * 33 / 54)) < 6)) c = [255, 243, 255];
    if (Math.hypot(u - 153, v - 145) < 4) c = [255, 200, 87];
    const i = y * (size * 4 + 1) + 1 + x * 4; pixels[i] = c[0]; pixels[i + 1] = c[1]; pixels[i + 2] = c[2]; pixels[i + 3] = 255;
  }
  const header = Buffer.alloc(13); header.writeUInt32BE(size); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 6;
  fs.writeFileSync(path.join(root, 'icons', filename), Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(pixels)), chunk('IEND', Buffer.alloc(0))]));
}
icon(192, 'icon-192.png'); icon(512, 'icon-512.png'); icon(180, 'apple-touch-icon.png'); console.log('PNG icons generated');
