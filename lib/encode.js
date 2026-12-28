// FLAC encoder and tag writers. Works on 16-bit samples: channels is an array of one or two Int16Array/Int32Array.
const Encode = (() => {
  const crc8t = new Uint8Array(256), crc16t = new Uint16Array(256);
  for (let i = 0; i < 256; i++) { let a = i, b = i << 8; for (let k = 0; k < 8; k++) { a = a & 128 ? (a << 1) ^ 7 : a << 1; b = b & 0x8000 ? (b << 1) ^ 0x8005 : b << 1; } crc8t[i] = a; crc16t[i] = b; }
  class Bits {
    constructor(n) { this.b = new Uint8Array(n); this.n = 0; this.acc = 0; this.k = 0; }
    byte(v) { if (this.n === this.b.length) { const b = new Uint8Array(this.n * 2); b.set(this.b); this.b = b; } this.b[this.n++] = v; }
    put(v, bits) { while (bits > 0) { const take = Math.min(8 - this.k, bits); this.acc = (this.acc << take) | ((v >>> (bits - take)) & ((1 << take) - 1)); this.k += take; bits -= take; if (this.k === 8) { this.byte(this.acc); this.acc = 0; this.k = 0; } } }
    zeros(q) { while (q > 24) { this.put(0, 24); q -= 24; } this.put(0, q); }
    align() { if (this.k) this.put(0, 8 - this.k); }
  }
  const BLOCK = 4096;
  const cost = (sum, n) => { let k = 0; while (k < 14 && (n << (k + 1)) < sum) k++; return [k, n * (k + 1) + Math.floor(sum / 2 ** k)]; };

  // Picks the best simple predictor for a block and how to store what is left over.
  function plan(x, n, bps) {
    let same = true; for (let i = 1; i < n; i++) if (x[i] !== x[0]) { same = false; break; }
    if (same) return { type: 0, x, n, bps, bits: 8 + bps };
    let best = { type: 1, x, n, bps, bits: 8 + n * bps }, r = Int32Array.from(x.subarray(0, n));
    for (let o = 0; o <= 4 && o < n; o++) {
      if (o) { const d = new Int32Array(n); for (let i = o; i < n; i++) d[i] = r[i] - r[i - 1]; r = d; }
      let po = 0; while (po < 6 && n % (2 << po) === 0 && (n >> (po + 1)) > o) po++;
      let sums = new Float64Array(1 << po), size = n >> po;
      for (let p = 0, i = o; p < sums.length; p++) { let s = 0; for (const e = (p + 1) * size; i < e; i++) s += ((r[i] << 1) ^ (r[i] >> 31)) >>> 0; sums[p] = s; }
      for (;; po--) {
        let bits = 14 + o * bps; const ks = [];
        for (let p = 0; p < sums.length; p++) { const [k, c] = cost(sums[p], size - (p ? 0 : o)); ks.push(k); bits += 4 + c; }
        if (bits < best.bits) best = { type: 8 | o, o, x, n, bps, bits, r, po, ks };
        if (!po) break;
        const h = new Float64Array(sums.length / 2); for (let i = 0; i < h.length; i++) h[i] = sums[2 * i] + sums[2 * i + 1]; sums = h; size *= 2;
      }
    }
    return best;
  }
  function write(w, s) {
    w.put(s.type << 1, 8);
    if (s.type === 0) return w.put(s.x[0], s.bps);
    if (s.type === 1) { for (let i = 0; i < s.n; i++) w.put(s.x[i], s.bps); return; }
    for (let i = 0; i < s.o; i++) w.put(s.x[i], s.bps);
    w.put(0, 2); w.put(s.po, 4);
    const size = s.n >> s.po;
    for (let p = 0, i = s.o; p < s.ks.length; p++) {
      const k = s.ks[p]; w.put(k, 4);
      for (const e = (p + 1) * size; i < e; i++) { const u = ((s.r[i] << 1) ^ (s.r[i] >> 31)) >>> 0; w.zeros(u >>> k); w.put((1 << k) | (u & ((1 << k) - 1)), k + 1); }
    }
  }
  const join = l => { const o = new Uint8Array(l.reduce((n, b) => n + b.length, 0)); let i = 0; for (const b of l) { o.set(b, i); i += b.length; } return o; };
  const utf8 = s => new TextEncoder().encode(s);
  const be = (v, n) => Uint8Array.from({ length: n }, (_, i) => (v / 2 ** (8 * (n - 1 - i))) & 255);
  const le = v => be(v, 4).reverse();

  function flac(ch, rate, tags = {}, cover) {
    const total = ch[0].length, w = new Bits(Math.max(65536, total * ch.length)); let min = 1 << 24, max = 0;
    const L = new Int32Array(BLOCK), R = new Int32Array(BLOCK), M = new Int32Array(BLOCK), S = new Int32Array(BLOCK);
    for (let at = 0, f = 0; at < total; at += BLOCK, f++) {
      const n = Math.min(BLOCK, total - at), from = w.n; let subs, mode;
      for (let i = 0; i < n; i++) { L[i] = ch[0][at + i]; if (ch[1]) { R[i] = ch[1][at + i]; M[i] = (L[i] + R[i]) >> 1; S[i] = L[i] - R[i]; } }
      const l = plan(L, n, 16);
      if (!ch[1]) { subs = [l]; mode = 0; } else {
        const r = plan(R, n, 16), m = plan(M, n, 16), s = plan(S, n, 17);
        [mode, subs] = [[1, [l, r]], [8, [l, s]], [9, [s, r]], [10, [m, s]]].reduce((a, b) => b[1][0].bits + b[1][1].bits < a[1][0].bits + a[1][1].bits ? b : a);
      }
      w.put(0xfff8, 16); w.put(n === BLOCK ? 12 : 7, 4); w.put({ 32000: 8, 44100: 9, 48000: 10 }[rate] || 0, 4); w.put(mode, 4); w.put(8, 4);
      if (f < 128) w.put(f, 8); else { const b = []; let v = f; while (v >= 1 << (6 - b.length)) { b.unshift(128 | (v & 63)); v >>>= 6; } b.unshift(((0xff << (7 - b.length)) & 255) | v); b.forEach(x => w.put(x, 8)); }
      if (n !== BLOCK) w.put(n - 1, 16);
      let c = 0; for (let i = from; i < w.n; i++) c = crc8t[c ^ w.b[i]]; w.put(c, 8);
      subs.forEach(s => write(w, s)); w.align();
      c = 0; for (let i = from; i < w.n; i++) c = ((c << 8) & 0xffff) ^ crc16t[(c >> 8) ^ w.b[i]]; w.put(c, 16);
      min = Math.min(min, w.n - from); max = Math.max(max, w.n - from);
    }
    const info = new Bits(34); info.put(BLOCK, 16); info.put(BLOCK, 16); info.put(total ? min : 0, 24); info.put(max, 24); info.put(rate, 20); info.put(ch.length - 1, 3); info.put(15, 5); info.put(Math.floor(total / 2 ** 32), 4); info.put(total >>> 0, 32); for (let i = 0; i < 16; i++) info.put(0, 8);
    const T = { TITLE: tags.title, ARTIST: tags.artist, ALBUMARTIST: tags.albumArtist, ALBUM: tags.album, TRACKNUMBER: tags.track, DISCNUMBER: tags.disc, DATE: tags.year, GENRE: tags.genre, LYRICS: tags.lyrics };
    const lines = Object.entries(T).filter(e => e[1]).map(([k, v]) => utf8(`${k}=${v}`)), vendor = utf8('DiscSync');
    const blocks = [[0, info.b], [4, join([le(vendor.length), vendor, le(lines.length), ...lines.flatMap(b => [le(b.length), b])])]];
    if (cover) blocks.push([6, join([be(3, 4), be(10, 4), utf8('image/jpeg'), be(0, 4), be(cover.w, 4), be(cover.h, 4), be(24, 4), be(0, 4), be(cover.data.length, 4), cover.data])]);
    blocks.push([1, new Uint8Array(4096)]);
    return join([utf8('fLaC'), ...blocks.flatMap(([t, b], i) => [Uint8Array.of(t | (i === blocks.length - 1 ? 128 : 0)), be(b.length, 3), b]), w.b.subarray(0, w.n)]);
  }

  // ID3v2.3, the version every player reads.
  function id3(tags = {}, cover) {
    const u16 = s => { const b = new Uint8Array(2 + s.length * 2); b[0] = 255; b[1] = 254; for (let i = 0; i < s.length; i++) { b[2 + 2 * i] = s.charCodeAt(i) & 255; b[3 + 2 * i] = s.charCodeAt(i) >> 8; } return b; };
    const frame = (id, ...p) => { const b = join(p); return join([utf8(id), be(b.length, 4), new Uint8Array(2), b]); };
    const f = Object.entries({ TIT2: tags.title, TPE1: tags.artist, TPE2: tags.albumArtist, TALB: tags.album, TRCK: tags.track, TPOS: tags.disc, TYER: tags.year, TCON: tags.genre }).filter(e => e[1]).map(([k, v]) => frame(k, Uint8Array.of(1), u16(String(v))));
    if (tags.lyrics) f.push(frame('USLT', Uint8Array.of(1), utf8('eng'), u16(''), new Uint8Array(2), u16(tags.lyrics)));
    if (cover) f.push(frame('APIC', Uint8Array.of(0), utf8('image/jpeg'), Uint8Array.of(0, 3, 0), cover.data));
    const n = f.reduce((a, b) => a + b.length, 0);
    return join([utf8('ID3'), Uint8Array.of(3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127), ...f]);
  }
  return { flac, id3, join };
})();
if (typeof module !== 'undefined') module.exports = Encode;
