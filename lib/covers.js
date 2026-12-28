// Finds covers that are too big for the Disc and shrinks them inside the song file.
// The file keeps its exact size: the space saved becomes padding, so the audio never moves.
const fsp = require('fs').promises;
const path = require('path');

// Limits of Disco's cover decoder.
const MAX_PIXELS = 4194304, MAX_SIDE = 4096, MAX_BYTES = 8 << 20, MAX_MEMORY = 30 << 20;

function measure(b, total = b.length) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), memory: 12 * b.readUInt32BE(16) * b.readUInt32BE(20) + total };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 10 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7), n = b[i + 9];
      let planes = 0, hv = 1;
      for (let c = 0; c < n && i + 11 + c * 3 < b.length; c++) { const s = (b[i + 11 + c * 3] >> 4) * (b[i + 11 + c * 3] & 15); planes += s; hv = Math.max(hv, s); }
      return { w, h, memory: total + w * h * ((planes / hv) * (m === 0xc2 ? 3 : 1) + 3) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
const tooBig = (m, bytes) => bytes > MAX_BYTES || !!m && (m.w > MAX_SIDE || m.h > MAX_SIDE || m.w * m.h > MAX_PIXELS || m.memory > MAX_MEMORY);

async function read(fh, pos, len) {
  const b = Buffer.alloc(len), { bytesRead } = await fh.read(b, 0, len, pos);
  return b.subarray(0, bytesRead);
}

async function flacCovers(fh) {
  const out = [];
  for (let pos = 4, n = 0; n < 200; n++) {
    const h = await read(fh, pos, 4);
    if (h.length < 4) break;
    const len = h.readUIntBE(1, 3);
    if ((h[0] & 127) === 6 && len > 32) {
      const mimeAt = await read(fh, pos + 4, 8), mime = mimeAt.readUInt32BE(4);
      const desc = mime < 256 && (await read(fh, pos + 12 + mime, 4)).readUInt32BE(0);
      const head = 32 + mime + desc;
      if (mime < 256 && desc < 65536 && head < len) out.push({ kind: 'flac', pos, len, head, last: h[0] & 128, data: pos + 4 + head, bytes: len - head });
    }
    if (h[0] & 128) break;
    pos += 4 + len;
  }
  return out;
}

const syncsafe = b => (b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3];
async function id3Covers(fh) {
  const h = await read(fh, 0, 10);
  if (h.toString('latin1', 0, 3) !== 'ID3' || ![3, 4].includes(h[3])) return [];
  const end = 10 + syncsafe(h.subarray(6)), out = [];
  for (let pos = 10; pos + 10 < end;) {
    const f = await read(fh, pos, 10), id = f.toString('latin1', 0, 4);
    if (!/^[A-Z0-9]{4}$/.test(id)) break;
    const len = h[3] === 4 ? syncsafe(f.subarray(4)) : f.readUInt32BE(4);
    if (!len || pos + 10 + len > end) break;
    if (id === 'APIC') {
      const b = await read(fh, pos + 10, Math.min(len, 2048)), mimeEnd = b.indexOf(0, 1);
      let d = mimeEnd + 2;
      if (b[0] === 1 || b[0] === 2) { while (d + 1 < b.length && (b[d] || b[d + 1])) d += 2; d += 2; } else d = b.indexOf(0, d) + 1;
      // Tags using rare encodings (unsynchronised, compressed or extended) are left alone.
      if (mimeEnd > 0 && d > mimeEnd + 2 && d < len) out.push({ kind: 'id3', v: h[3], pos, len, head: d, end, data: pos + 10 + d, bytes: len - d, odd: !!(h[5] || f[9]) });
    }
    pos += 10 + len;
  }
  return out;
}

// All oversized covers in a song. Goes by content, not file name, so it also works on a copy in progress.
async function check(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const sig = (await read(fh, 0, 4)).toString('latin1');
    const list = sig === 'fLaC' ? await flacCovers(fh) : sig.startsWith('ID3') ? await id3Covers(fh) : [], big = [];
    for (const c of list) {
      let b = await read(fh, c.data, Math.min(c.bytes, 65536)), m = measure(b, c.bytes);
      if (!m && c.bytes > 65536) m = measure(await read(fh, c.data, Math.min(c.bytes, 1 << 20)), c.bytes); // long EXIF first
      if (tooBig(m, c.bytes)) big.push({ ...c, w: m?.w, h: m?.h });
    }
    return big;
  } finally { await fh.close(); }
}

// shrink(Buffer) -> { data, w, h } JPEG, or null. Returns how many covers were replaced.
async function fix(file, shrink) {
  let done = 0;
  for (let round = 0; round < 8; round++) {
    const c = (await check(file)).find(x => !x.odd);
    if (!c) break;
    const fh = await fsp.open(file, 'r+');
    try {
      const small = await shrink(await read(fh, c.data, c.bytes));
      if (!small || small.data.length + 64 > c.bytes) break;
      const mime = Buffer.from('image/jpeg');
      if (c.kind === 'flac') {
        const old = await read(fh, c.pos + 4, c.head), oldMime = old.readUInt32BE(4), d = 8 + oldMime, descLen = old.readUInt32BE(d);
        const u = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x, i * 4)); return b; };
        const body = Buffer.concat([old.subarray(0, 4), u(mime.length), mime, old.subarray(d, d + 4 + descLen), u(small.w, small.h, 24, 0, small.data.length), small.data]);
        const pad = c.len - body.length - 4;
        if (pad < 0) break;
        const h = Buffer.alloc(4), p = Buffer.alloc(4);
        h.writeUInt32BE(body.length); h[0] = 6; p.writeUInt32BE(pad); p[0] = 1 | c.last;
        // The leftover bytes sit inside a padding block, zeroed as the format asks.
        const all = Buffer.concat([h, body, p, Buffer.alloc(pad)]);
        await fh.write(all, 0, all.length, c.pos);
      } else {
        const old = await read(fh, c.pos + 10, c.head), body = Buffer.concat([old.subarray(0, 1), mime, old.subarray(old.indexOf(0, 1)), small.data]);
        const h = Buffer.from(await read(fh, c.pos, 10)), n = body.length;
        if (n > c.len) break;
        if (c.v === 4) for (let i = 0; i < 4; i++) h[4 + i] = (n >> (7 * (3 - i))) & 127; else h.writeUInt32BE(n, 4);
        const after = c.pos + 10 + c.len, rest = await read(fh, after, c.end - after);
        const all = Buffer.concat([h, body, rest, Buffer.alloc(c.len - n)]);
        await fh.write(all, 0, all.length, c.pos);
      }
      await fh.sync(); done++;
    } finally { await fh.close(); }
  }
  return done;
}

// Every song on the card, skipping hidden and system folders.
async function songs(root) {
  const out = [], dirs = [root];
  while (dirs.length) {
    const d = dirs.pop();
    for (const e of await fsp.readdir(d, { withFileTypes: true })) {
      if (/^[.$]|^System Volume/.test(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) dirs.push(p); else if (/\.(flac|mp3)$/i.test(e.name)) out.push(p);
    }
  }
  return out;
}

module.exports = { check, fix, songs, measure, tooBig };
