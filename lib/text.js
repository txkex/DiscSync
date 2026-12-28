const fs = require('fs').promises;
const path = require('path');

function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  const s = buf.toString('utf8').replace(/^\uFEFF/, '');
  return s.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(buf) : s;
}

async function readLyrics(t) {
  for (const ext of ['.lrc', '.txt']) {
    const s = t.side.find(x => x.path.toLowerCase().endsWith(ext));
    if (s) { const text = decode(await fs.readFile(s.path)).trim(); if (text) return text; }
  }
  const mm = await import('music-metadata');
  const l = (await mm.parseFile(t.path, { skipCovers: true, duration: false })).common.lyrics?.[0];
  if (!l) return '';
  if (typeof l === 'string') return l;
  if (l.syncText?.length) return l.syncText.map(x => `[${Math.floor((x.timestamp || 0) / 60000)}:${(((x.timestamp || 0) % 60000) / 1000).toFixed(2).padStart(5, '0')}]${x.text}`).join('\n');
  return l.text || '';
}

// Match playlist lines to library songs: longest matching path ending wins, then file name alone if it is unique.
function matchM3u(text, tracks) {
  const byName = new Map();
  const parts = p => p.toLowerCase().split(/[\\/]+/).filter(s => s && s !== '.' && s !== '..');
  for (const t of tracks) { const p = parts(t.path), n = p.at(-1); byName.set(n, [...(byName.get(n) || []), { t, p }]); }
  const ids = []; let missing = 0;
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    if (/^file:/i.test(line)) try { line = decodeURIComponent(line.replace(/^file:\/+/i, '')); } catch {}
    const want = parts(line), found = byName.get(want.at(-1)) || [];
    const score = c => { let n = 0; while (n < want.length && n < c.p.length && want.at(-1 - n) === c.p.at(-1 - n)) n++; return n; };
    const ranked = found.map(c => ({ c, n: score(c) })).sort((a, b) => b.n - a.n);
    if (ranked.length && (ranked.length === 1 || ranked[0].n > ranked[1].n)) ids.push(ranked[0].c.t.id); else missing++;
  }
  return { ids, missing };
}

// How a path on the card is compared. Cards ignore case, and macOS may spell accents differently when listing a folder.
const key = process.platform === 'darwin' ? s => s.normalize('NFC').toLowerCase() : s => s.toLowerCase();
// A library path as it is written on the card, which allows fewer characters than macOS and Linux do.
const cardPath = rel => (process.platform === 'darwin' ? rel.normalize('NFC') : rel).split('/').map(s => s.replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, m => '_'.repeat(m.length))).join('/');
module.exports = { key, cardPath, decode, readLyrics, matchM3u, nameOf: f => path.basename(f, path.extname(f)) };
