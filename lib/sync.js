const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const crypto = require('crypto');
const Firmware = require('./firmware');
const Tags = require('./tags');
const { twins } = require('./tidy');

const PART = '.discsync-part';
const RESERVE = 600 * 1024 * 1024; // Disco only caches covers with 500 MB free
const FAT32_MAX = 4 * 1024 ** 3 - 1;
// Keyed by folder, not artist, so a guest artist on a new song can't knock an album out of the selection.
const albumKey = t => `${path.posix.dirname(t.rel).replace(/\/(cd|dis[ck])\s*\d+$/i, '')}\u0001${t.album}`.toLowerCase();
const mainArtist = t => t.artist.split(/\s*;\s*/)[0].toLowerCase();
const { key, cardPath } = require('./text');
const join = (...p) => p.filter(Boolean).join('/');

function selectTracks(tracks, playlists, cfg) {
  if (cfg.skip?.length) { const no = new Set(cfg.skip); tracks = tracks.filter(t => !no.has('s:' + t.id) && !no.has('a:' + albumKey(t))); }
  if (cfg.mode !== 'selected') return tracks;
  const artists = new Set(cfg.artists.map(a => a.toLowerCase())), albums = new Set(cfg.albums), ids = new Set(cfg.tracks);
  for (const p of playlists) if (cfg.playlists.includes(p.id)) p.tracks.forEach(id => ids.add(id));
  return tracks.filter(t => ids.has(t.id) || albums.has(albumKey(t)) || artists.has(t.albumArtist.toLowerCase()) || artists.has(mainArtist(t))
    || (cfg.autoNew && t.added > cfg.autoNewSince));
}

const safeName = n => n.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || 'Playlist';

// Everything that should be on the card: Map(lowercase path -> entry)
// `has(path)` says whether this app already put that file on the card.
function buildDesired(tracks, playlists, cfg, has = () => false) {
  let chosen = selectTracks(tracks, playlists, cfg);
  // A duplicate is only left out while the copy picked instead of it really goes on the card.
  const instead = new Map();
  if (cfg.dup) {
    const all = new Map(chosen.map(t => [t.id, t]));
    for (const t of chosen) { const k = all.get(cfg.dup(t)); if (k && !cfg.dup(k) && twins(t, k) && !['skip', 'wait'].includes(Firmware.fate(Firmware.extOf(k.rel), k.id, cfg))) instead.set(t.id, k.id); }
    chosen = chosen.filter(t => !instead.has(t.id));
  }
  const want = new Map(), byId = new Map(), ask = [];
  const plans = chosen.map(t => ({ t, ext: Firmware.extOf(t.rel) })).map(x => ({ ...x, fate: Firmware.fate(x.ext, x.t.id, cfg) }));
  const taken = new Set(plans.filter(x => x.fate === 'copy').map(x => key(join(cfg.base, cardPath(x.t.rel)))));
  for (let { t, ext, fate } of plans) {
    let rel = join(cfg.base, cardPath(t.rel));
    if (cfg.convert === 'ask' && !Firmware.plays(cfg.firmware, ext) && Firmware.CONVERTS.includes(ext)) ask.push([t.id, `${t.artist} - ${t.title}`, fate === 'wait' ? '' : fate]);
    if (fate === 'wait') { // no choice yet: leave whatever is on the card as it is
      const stem = key(rel).slice(0, -ext.length - 1), at = k => has(k) === true || has(k)?.id === t.id;
      fate = at(key(rel)) ? 'copy' : ['flac', 'mp3'].find(x => at(`${stem}.${x}`) || at(`${stem} (${ext}).${x}`));
      if (!fate) continue;
    }
    if (fate === 'skip') continue;
    if (fate !== 'copy') {
      const stem = rel.slice(0, -ext.length - 1);
      rel = `${stem}.${fate}`;
      const twin = want.get(key(rel));
      if (taken.has(key(rel)) || (twin && Firmware.extOf(twin.src) !== ext)) rel = `${stem} (${ext}).${fate}`; // the same song is also in the library as FLAC or MP3
    }
    const names = fate === 'copy' && cfg.tidy?.(t); // artist names picked on the Tidy page
    if (want.has(key(rel))) continue; // same path in two library folders: first one wins
    want.set(key(rel), { rel, src: t.path, size: t.size, mtime: t.mtime, added: t.added, id: t.id, ...(fate !== 'copy' && { conv: fate, room: t.size * (fate === 'flac' ? 7 : 3) }), ...(names && { names, tidy: crypto.createHash('sha1').update(JSON.stringify([names.artist, names.albumartist])).digest('hex').slice(0, 10) }) });
    byId.set(t.id, { t, rel });
    for (const s of t.side) {
      if (!(/\.(lrc|txt)$/i.test(s.path) ? cfg.lyrics : cfg.covers ?? cfg.lyrics)) continue;
      const r = join(cfg.base, cardPath(s.rel));
      if (!want.has(key(r))) want.set(key(r), { rel: r, src: s.path, size: s.size, mtime: s.mtime, added: t.added });
    }
    // Downloaded lyrics. With the option off, the ones already on the card stay.
    const r = rel.replace(/\.[^./]+$/, '.lrc'), l = cfg.found?.(t);
    if (l && !want.has(key(r)) && (cfg.getLyrics || l.picked || has(key(r)))) want.set(key(r), { rel: r, src: l.path, size: l.size, mtime: l.mtime, added: t.added, extra: true });
  }
  const names = new Set();
  if (cfg.lists !== false) for (const p of playlists) {
    if ((cfg.mode === 'selected' || p.builtin) && !cfg.playlists.includes(p.id)) continue;
    const items = p.tracks.map(id => byId.get(instead.get(id) || id)).filter(Boolean);
    if (!items.length) continue;
    let name = safeName(p.name);
    for (let n = 2; names.has(key(name)); n++) name = `${safeName(p.name)} ${n}`;
    names.add(key(name));
    const text = '#EXTM3U\n' + items.map(({ t, rel }) =>
      `#EXTINF:${Math.round(t.duration)},${`${t.artist} - ${t.title}`.replace(/[\r\n]+/g, ' ')}\n../${rel}\n`).join('');
    const rel = `Playlists/${name}.m3u8`;
    want.set(key(rel), { rel, text, pid: p.id, size: Buffer.byteLength(text), mtime: 0, added: Infinity });
  }
  return { want, chosen, ask };
}

// If music is already on the card, find which folder it lives in so nothing is copied twice.
async function detectBase(root, tracks) {
  const step = Math.max(1, Math.floor(tracks.length / 60));
  const sample = tracks.filter((_, i) => i % step === 0).slice(0, 60);
  let dirs = [];
  try { dirs = (await fsp.readdir(root, { withFileTypes: true })).filter(d => d.isDirectory() && !/^[.$]|^System Volume/.test(d.name)).map(d => d.name); } catch {}
  let best = { base: 'Music', hits: 0 };
  for (const base of ['Music', '', ...dirs.filter(d => d.toLowerCase() !== 'music')]) {
    let hits = 0;
    for (const t of sample) if (fs.existsSync(path.join(root, base, cardPath(t.rel)))) hits++;
    if (hits > best.hits) best = { base, hits };
  }
  return best.base;
}

async function listCard(root, rels) {
  const dirs = new Map();
  for (const r of rels) dirs.set(key(path.posix.dirname(r)), path.posix.dirname(r));
  const have = new Set(), parts = [];
  await fsp.readdir(root); // throws if the card is gone, rather than reading as "empty"
  for (const [k, d] of dirs) {
    let names;
    try { names = await fsp.readdir(path.join(root, d)); }
    catch (e) { if (e.code === 'ENOENT') continue; throw e; }
    for (const n of names) {
      if (n.endsWith(PART)) parts.push(join(d === '.' ? '' : d, n));
      else have.add(k === '.' ? key(n) : `${k}/${key(n)}`);
    }
  }
  return { have, parts };
}

// manifest.files: { lowercase path: {rel, size, mtime, id, text} } = what this app put (or recognised) on the card.
async function makePlan(root, want, manifest, { removeDeleted = true } = {}) {
  const files = manifest.files;
  const { have, parts } = await listCard(root, [...want.values(), ...Object.values(files)].map(e => e.rel));
  const copy = [], adopt = [], move = [], remove = [], gone = [];
  for (const [k, e] of want) {
    const m = files[k], there = have.has(k);
    if (m && there) { if (m.size !== e.size || m.mtime !== e.mtime || m.text !== e.text || m.conv !== e.conv || m.tidy !== e.tidy) copy.push(e); }
    else if (there && e.extra) continue; // someone else's lyrics: never replace them
    else if (there && !e.text && !e.tidy) {
      const s = await fsp.stat(path.join(root, e.rel)).catch(() => null);
      (s && (e.conv ? s.size > 0 : s.size === e.size) ? adopt : copy).push(e);
    } else copy.push(e);
  }
  const stale = Object.entries(files).filter(([k]) => !want.has(k));
  const bySig = new Map();
  for (const [k, m] of stale) {
    if (!have.has(k)) { gone.push(k); continue; }
    const sig = m.text ? null : `${m.size}|${m.mtime}|${m.conv}|${m.tidy}|${path.extname(k)}`;
    if (sig && m.size > 65536) bySig.set(sig, bySig.has(sig) ? null : k);
  }
  // Renamed or moved on the PC: rename on the card instead of copying again.
  const moved = new Set();
  for (let i = copy.length - 1; i >= 0; i--) {
    const e = copy[i], from = !e.text && !have.has(key(e.rel)) && bySig.get(`${e.size}|${e.mtime}|${e.conv}|${e.tidy}|${path.extname(key(e.rel))}`);
    if (from && !moved.has(from)) { moved.add(from); move.push({ from, entry: e }); copy.splice(i, 1); }
  }
  for (const [k] of stale) if (have.has(k) && !moved.has(k) && (removeDeleted || files[k].text)) remove.push(k);
  copy.sort((a, b) => b.added - a.added); // newest first
  return { copy, adopt, move, remove, gone, parts, bytes: copy.reduce((n, e) => n + room(e), 0) };
}

const needsConfirm = (plan, manifest) =>
  plan.remove.length > 50 && plan.remove.length > Object.keys(manifest.files).length * 0.25;

// `size` is always the song on the PC, so changes there are noticed; `made` is what a converted copy takes on the card.
function record(manifest, e, made) {
  manifest.files[key(e.rel)] = { rel: e.rel, size: e.size, mtime: e.mtime, ...(e.conv && { conv: e.conv, made: made || room(e) }), ...(e.tidy && { tidy: e.tidy }), ...(e.id && { id: e.id }), ...(e.text && { text: e.text, pid: e.pid }), ...(e.extra && { extra: true }) };
}

const room = e => e.room || e.size;

async function copyFile(e, dest, onBytes, signal, prepare) {
  const tmp = dest + PART;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  let out, input;
  try {
    out = await fsp.open(tmp, 'w');
    let n = 0;
    if (e.data) { await out.writeFile(e.data); n = e.size; onBytes(room(e)); }
    else if (e.text) { const b = Buffer.from(e.text); await out.writeFile(b); n = b.length; onBytes(n); }
    else {
      try { input = await fsp.open(e.src, 'r'); } catch (x) { x.source = true; throw x; }
      if (e.names) { // the copy starts with the new names, then carries on from the original
        const made = await Tags.edit(input, e.names).catch(() => null);
        if (made) { await out.writeFile(made.head); n = made.skip; onBytes(n); } else e.untidy = true;
      }
      const buf = Buffer.allocUnsafe(1024 * 1024);
      for (;;) {
        if (signal?.aborted) throw Object.assign(new Error('Stopped'), { stopped: true });
        let r;
        try { r = await input.read(buf, 0, buf.length, n); } catch (x) { x.source = true; throw x; }
        if (!r.bytesRead) break;
        await out.writeFile(buf.subarray(0, r.bytesRead));
        n += r.bytesRead; onBytes(r.bytesRead);
      }
    }
    if (n !== e.size) throw Object.assign(new Error('File changed while copying'), { source: true });
    await out.sync();
    await out.close(); out = null;
    if (prepare && e.id && !e.data) await prepare(tmp, e.src); // works on the card's copy, before it gets its real name
    await fsp.rename(tmp, dest);
    if (process.platform === 'darwin') await fsp.rm(path.join(path.dirname(dest), '._' + path.basename(dest)), { force: true }).catch(() => {}); // macOS leaves these beside files on a card
  } catch (x) {
    await out?.close().catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw x;
  } finally { await input?.close().catch(() => {}); }
}

async function pruneEmpty(root, rel, keep) {
  let d = path.posix.dirname(rel);
  while (d && d !== '.' && d !== keep) {
    try { await fsp.rmdir(path.join(root, d)); } catch { return; } // rmdir refuses non-empty folders
    d = path.posix.dirname(d);
  }
}

async function runPlan(root, plan, manifest, { base = 'Music', fsType = '', onProgress = () => {}, save = () => {}, signal, prepare, convert, spare = 0 } = {}) {
  const res = { copied: 0, converted: 0, tidied: 0, untidy: 0, lyrics: 0, lists: 0, moved: 0, removed: 0, adopted: plan.adopt.length, noRoom: 0, tooBig: 0, failed: [], stopped: false };
  for (const e of plan.adopt) record(manifest, e);
  for (const k of plan.gone) delete manifest.files[k];
  for (const p of plan.parts) await fsp.rm(path.join(root, p), { force: true }).catch(() => {});
  const total = plan.copy.length + plan.move.length + plan.remove.length;
  let step = 0, bytes = 0;
  const tell = name => onProgress({ step, total, bytes, totalBytes: plan.bytes, name });
  const alive = () => fsp.readdir(root).then(() => true, () => false);
  const fail = async (rel, e) => {
    if (!(await alive())) throw new Error('The Disc was disconnected. Plug it back in to carry on.');
    res.failed.push({ rel, why: e.message });
  };
  try {
    for (const { from, entry } of plan.move) {
      if (signal?.aborted) { res.stopped = true; return res; }
      const old = manifest.files[from].rel, dest = path.join(root, entry.rel);
      tell(path.posix.basename(entry.rel));
      try {
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.rename(path.join(root, old), dest);
        const { made } = manifest.files[from]; delete manifest.files[from]; record(manifest, entry, made); res.moved++;
        await pruneEmpty(root, old, base);
      } catch (e) { await fail(entry.rel, e); }
      step++;
    }
    // A song changing format keeps its old copy on the card until the new one is there.
    const coming = new Set(plan.copy.map(e => e.id).filter(Boolean)), later = new Map();
    for (const k of plan.remove) {
      if (signal?.aborted) { res.stopped = true; return res; }
      const { id } = manifest.files[k];
      if (id && coming.has(id)) { later.set(id, k); step++; continue; }
      const { rel } = manifest.files[k];
      tell(path.posix.basename(rel));
      try { await fsp.rm(path.join(root, rel), { force: true }); delete manifest.files[k]; res.removed++; await pruneEmpty(root, rel, base); }
      catch (e) { await fail(rel, e); }
      step++;
    }
    const st = await fsp.statfs(root);
    const cluster = st.bsize || 131072;
    let free = st.bavail * st.bsize - RESERVE - spare;
    let sinceSave = Date.now();
    for (const e of plan.copy) {
      if (signal?.aborted) { res.stopped = true; return res; }
      step++;
      const k = key(e.rel), was = manifest.files[k], name = path.posix.basename(e.rel);
      let need = Math.ceil((e.conv ? e.size : room(e)) / cluster) * cluster;
      const old = was ? Math.ceil((was.made || was.size) / cluster) * cluster : 0;
      if (fsType === 'FAT32' && e.size > FAT32_MAX) { res.tooBig++; continue; }
      if (need > free) { if (e.id) res.noRoom++; continue; }
      tell(name);
      const at = bytes; let last = 0;
      try {
        let file = e;
        if (e.conv) {
          file = { ...e, data: await convert(e) };
          need = Math.ceil(file.data.length / cluster) * cluster;
          if (need > free) { res.noRoom++; bytes = at + room(e); continue; }
          if (signal?.aborted) { res.stopped = true; return res; }
        }
        await copyFile(file, path.join(root, e.rel), n => { bytes += n; if (Date.now() - last > 200) { last = Date.now(); tell(name); } }, signal, prepare);
        free -= need - old; record(manifest, e, file.data?.length); if (e.id) res.copied++; if (e.extra) res.lyrics++; if (e.text) res.lists++; if (e.conv) res.converted++; if (e.names) e.untidy ? res.untidy++ : res.tidied++;
        const oldKey = later.get(e.id);
        if (oldKey) { await fsp.rm(path.join(root, manifest.files[oldKey].rel), { force: true }); free += Math.ceil((manifest.files[oldKey].made || manifest.files[oldKey].size) / cluster) * cluster; delete manifest.files[oldKey]; }
      } catch (x) {
        if (x.stopped) { res.stopped = true; return res; }
        if (x.code === 'ENOSPC') { free = 0; if (e.id) res.noRoom++; }
        else await fail(e.rel, x);
      }
      bytes = at + room(e);
      if (Date.now() - sinceSave > 10000) { save(); sinceSave = Date.now(); }
    }
    return res;
  } finally { save(); }
}

module.exports = { buildDesired, selectTracks, makePlan, runPlan, needsConfirm, detectBase, albumKey, safeName, RESERVE, PART };
