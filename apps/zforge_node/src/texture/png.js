// ZFORGE 3D — Encoder PNG nativo (ZTEX/png)
// Zero dependências: zlib embutido do Node + CRC32 próprio.
// Suporta RGBA 8-bit sem filtro (filter 0) — suficiente p/ texturas PBR.

import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/**
 * Codifica RGBA (Uint8Array, 4 bytes/px) em PNG.
 * @param {number} width  @param {number} height
 * @param {Uint8Array|Buffer} rgba  dados linha-a-linha (top-first)
 */
export function encodePNG(width, height, rgba) {
  if (rgba.length !== width * height * 4) {
    throw new Error(`encodePNG: esperados ${width * height * 4} bytes, recebidos ${rgba.length}`);
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace
  // scanlines com byte de filtro 0
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * width * 4, width * 4)
      .copy(raw, y * (width * 4 + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/** Parser mínimo (validação própria + testes): devolve chunks e pixels. */
export function decodePNG(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  if (b.readUInt32BE(0) !== 0x89504e47) throw new Error('decodePNG: assinatura inválida');
  let off = 8;
  let width = 0, height = 0, colorType = -1, idat = Buffer.alloc(0);
  while (off < b.length) {
    const len = b.readUInt32BE(off);
    const type = b.toString('ascii', off + 4, off + 8);
    const data = b.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat = Buffer.concat([idat, data]);
    }
    off += 12 + len;
    if (type === 'IEND') break;
  }
  if (colorType !== 6) throw new Error(`decodePNG: colorType ${colorType} não suportado`);
  const raw = zlib.inflateSync(idat);
  const rgba = new Uint8Array(width * height * 4);
  const stride = width * 4 + 1;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride];
    if (filter !== 0) throw new Error(`decodePNG: filtro ${filter} não suportado (encoder usa 0)`);
    for (let x = 0; x < width * 4; x++) rgba[y * width * 4 + x] = raw[y * stride + 1 + x];
  }
  return { width, height, rgba };
}
