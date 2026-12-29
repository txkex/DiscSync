// Works out which artist names look wrong, and remembers what was picked for each song.
// Picked fixes go on the Disc's copies only (see tags.js). The files in the library are never changed.
const Tags = require('./tags');

const VARIOUS = 'various artists';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// Same key = same artist, ignoring case, spacing and light punctuation.
const key = s => s.toLowerCase().replace(/[\s.,'’‘`\-‐_]/g, '') || s.toLowerCase();
const lower = s => s.replace(/[A-Z]/g, c => c.toLowerCase()); // keeps every character in its place
const at = (s, sep) => lower(s).indexOf(lower(sep));
const cut = (s, seps) => { const l = lower(s), hits = seps.map(x => l.indexOf(x)).filter(i => i > 0); return hits.length ? Math.min(...hits) : -1; };

// First artist, and whether the separator is one that never appears inside a name.
function firstArtist(vals) {
  const s = vals[0];
  if (s === undefined) return null;
  let i = cut(s, [';', ' feat. ', ' feat ', ' ft. ', ' ft ', ' featuring ', ' (feat', ' (ft']);
  if (i > 0) return [s.slice(0, i).trim(), true];
  if (vals.length > 1) return [s.trim(), true];
  i = cut(s, [' & ', ', ', ' x ', ' / ', ' + ', ' with ', ' and ']);
  return i > 0 ? [s.slice(0, i).trim(), false] : null;
}

// Guests in an album artist value: every name after the first.
function guests(vals, known) {
  let text = vals.join(';');
  for (const sep of [' (featuring ', ' (feat. ', ' (feat ', ' (ft. ', ' (ft ', ' featuring ', ' feat. ', ' feat ', ' ft. ', ' ft ']) for (let i; (i = at(text, sep)) >= 0;) text = text.slice(0, i) + ';' + text.slice(i + sep.length);
  const out = [];
  for (const p of text.split(';').map(p => p.trim().replace(/\)+$/, '')).filter(Boolean)) {
    if (known(p)) out.push(p); // "Eminem & Nate Dogg" is two people; "Earth, Wind & Fire" is one act
    else out.push(...p.split(/ & |, /).map(x => x.trim()).filter(Boolean));
  }
  return out.slice(1).filter(g => at(g, 'sped up') < 0 && at(g, 'slowed') < 0);
}

// Returns [{ id, field, from, to, reason, likely, artist? }]. `likely` false means it needs a look first.
// `artist` is a new artist tag to save alongside, so a guest named only in the album artist isn't lost.
function suggest(tracks) {
  const songs = [];
  for (const t of tracks) { const n = Tags.names(t); if (n) songs.push({ t, ...n }); }
  const spell = new Map(), solo = new Map(), albums = new Map();
  for (const s of songs) {
    if (s.albumartist.length && !firstArtist(s.albumartist)) { const k = key(s.albumartist[0]); solo.set(k, (solo.get(k) || 0) + 1); }
    for (const v of [...s.artist, ...s.albumartist]) if (!v.includes(';')) { const k = key(v), m = spell.get(k) || new Map(); m.set(v, (m.get(v) || 0) + 1); spell.set(k, m); }
    s.album = `${s.t.path.slice(0, Math.max(s.t.path.lastIndexOf('\\'), s.t.path.lastIndexOf('/')))}\u0001${s.t.album}`;
    if (albums.has(s.album)) albums.get(s.album).push(s); else albums.set(s.album, [s]);
  }
  // Most common spelling, and whether it wins clearly.
  const best = name => {
    const m = spell.get(key(name));
    if (!m) return [name, true];
    const v = [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    return [v[0][0], !v[1] || v[0][1] >= v[1][1] * 3];
  };

  const out = [];
  for (const s of songs) {
    const { t, artist: ar, albumartist: aa } = s, folder = key(t.rel.split('/')[0]), mates = albums.get(s.album);
    let moved = false;
    if (aa.length) {
      let to = null;
      if (aa.join(';').includes(';') && aa.join(';').split(';').some(p => lower(p.trim()) === VARIOUS)) to = ['Various Artists', 'Compilation', true];
      const first = !to && firstArtist(aa);
      if (first) {
        const [name, hard] = first, known = solo.get(key(name)) || 0;
        // "A & B" may be one band's real name, so ask for stronger evidence.
        if (key(name) === folder || known >= (hard ? 1 : 3)) {
          const joint = mates.length >= 4 && mates.every(m => same(m.albumartist, aa)); // a whole album credited to a pair may be deliberate
          const [n, clear] = best(name);
          to = [n, joint ? 'Joint album' : 'Feature in album artist', hard && clear && !joint];
        }
      }
      if (!to && aa.length === 1) { const [n, clear] = best(aa[0]); to = [n, 'Spelling', clear]; }
      if (to && (aa.length !== 1 || aa[0] !== to[0])) {
        const [name, reason, likely] = to;
        let artist;
        // On a joint album, a song without the other artist really is a solo song.
        if (reason === 'Feature in album artist' && ar.length && key(ar.join(';')).includes(key(name))) {
          const shown = key(`${ar.join(';')};${t.title}`), extra = guests(aa, n => spell.has(key(n))).filter(g => !shown.includes(key(g))).map(g => best(g)[0]);
          if (extra.length) artist = [...ar.map(x => best(x)[0]), ...extra];
        }
        moved = !!artist;
        out.push({ id: t.id, field: 'albumartist', from: aa, to: [name], reason, likely, ...(artist && { artist, artistFrom: ar }) });
      }
    } else {
      const seen = new Map(mates.filter(m => m.albumartist.length).map(m => [JSON.stringify(m.albumartist), m.albumartist]));
      const only = seen.size === 1 && [...seen.values()][0];
      let pick = null;
      if (only && only.length === 1) pick = [only[0], true];
      else if (ar.length) { const f = firstArtist(ar), name = f?.[1] ? f[0] : ar[0]; pick = [name, key(name) === folder]; }
      if (pick) out.push({ id: t.id, field: 'albumartist', from: [], to: [best(pick[0])[0]], reason: 'Missing album artist', likely: pick[1] });
    }
    if (ar.length && !moved && ar.every(x => !x.includes(';'))) {
      const fixed = ar.map(best), to = [...new Set(fixed.map(x => x[0]))];
      if (!same(to, ar)) out.push({ id: t.id, field: 'artist', from: ar, to, reason: 'Spelling', likely: fixed.every(x => x[1]) });
    }
  }
  return out;
}

const typed = a => { const l = Array.isArray(a) ? a.filter(x => typeof x === 'string').map(x => x.replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 20) : []; return l.length ? l : null; };
const keepKey = s => JSON.stringify([s.field, s.from, s.to]);
const sigOf = t => `${t.size}|${t.mtime}`;
const FIELDS = ['artist', 'albumartist'], TAGS = [...FIELDS, 'both'];

// The same song twice in the library, going by its tags and length.
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const twins = (a, b) => fold(`${a.artist}|${a.title}`) === fold(`${b.artist}|${b.title}`) && Math.abs(a.duration - b.duration) < 10;

// What was picked: { song id: { sig, on: [suggestion], keep: [key], dup } }
// dup: the song that goes on the Disc instead of this one, or '' when both were kept.
class Tidy {
  constructor(data) { this.songs = Tidy.clean(data); }

  // A fix only counts while the song still has the names it was picked for.
  static live(rec, names) { return rec && names ? rec.on.filter(s => same(names[s.field], s.from)) : []; }

  // New names for a song's copy on the Disc, or null to copy it as it is.
  tags(t) {
    const rec = this.songs[t.id];
    if (!rec?.on.length) return null;
    const names = Tags.names(t), out = {};
    for (const s of Tidy.live(rec, names)) {
      const other = s.field === 'artist' ? 'albumartist' : 'artist', tag = s.tag || s.field;
      if (tag !== other) out[s.field] = s.own || s.to;
      if (tag !== s.field && same(names[other], s.otherFrom)) out[other] = (other === 'artist' && !s.own && s.artist) || s.own || s.to;
      if (s.artist && !s.tag && !out.artist && same(names.artist, s.artistFrom)) out.artist = s.artist;
    }
    for (const f of FIELDS) if (out[f] && same(out[f], names[f])) delete out[f];
    return Object.keys(out).length ? out : null;
  }

  items(tracks) {
    const list = new Map(suggest(tracks).map(s => [s.id + s.field, s]));
    for (const t of tracks) for (const s of Tidy.live(this.songs[t.id], this.songs[t.id] && Tags.names(t))) list.set(t.id + s.field, { ...s, id: t.id, on: true });
    return [...list.values()].map(s => s.on ? s : { ...s, on: false, keep: !!this.songs[s.id]?.keep.includes(keepKey(s)) });
  }

  // picks: [[song id, field, own names, tag]]. Own names are typed by the user and replace the suggested ones.
  // tag: which one to change, 'artist', 'albumartist' or 'both'. Normally the one the suggestion is about.
  set(tracks, picks, change) {
    const want = new Map(picks.map(p => [p[0] + p[1], { own: typed(p[2]), tag: TAGS.includes(p[3]) && p[3] !== p[1] ? p[3] : null }])), byId = new Map(tracks.map(t => [t.id, t]));
    for (const { id, on, keep, own: _, tag: _t, otherFrom: _o, ...s } of this.items(tracks)) {
      if (!want.has(id + s.field)) continue;
      const rec = this.songs[id] ||= { on: [], keep: [] }, k = keepKey(s), { own, tag } = want.get(id + s.field);
      rec.sig = sigOf(byId.get(id));
      rec.on = rec.on.filter(x => x.field !== s.field); rec.keep = rec.keep.filter(x => x !== k);
      if (change && !(own && !tag && same(own, s.from))) rec.on.push({ ...s, ...(own && !same(own, s.to) && { own }), ...(tag && { tag, otherFrom: Tags.names(byId.get(id))[s.field === 'artist' ? 'albumartist' : 'artist'] }) }); else rec.keep.push(k);
    }
  }

  dupOf(t) { return this.songs[t.id]?.dup || null; }
  dups() { return Object.fromEntries(Object.entries(this.songs).filter(([, r]) => r.dup !== undefined).map(([id, r]) => [id, r.dup])); }
  // groups: [[song to keep or null for all, [every song in the group]]]
  setDups(tracks, groups) {
    const byId = new Map(tracks.map(t => [t.id, t]));
    for (const [kept, ids] of groups) {
      if (!Array.isArray(ids) || !ids.every(i => byId.has(i)) || (kept !== null && !ids.includes(kept))) continue;
      for (const id of ids) { const rec = this.songs[id] ||= { on: [], keep: [] }; rec.sig = sigOf(byId.get(id)); rec.dup = kept && id !== kept ? kept : ''; }
    }
  }

  // Follows songs that were moved or renamed. Returns true if anything changed.
  settle(tracks) {
    const byId = new Map(tracks.map(t => [t.id, t])), lost = [];
    let changed = false;
    for (const [id, rec] of Object.entries(this.songs)) { const t = byId.get(id); if (!t) lost.push(id); else if (rec.sig !== sigOf(t)) { rec.sig = sigOf(t); changed = true; } }
    if (!lost.length) return changed;
    const bySig = new Map();
    for (const t of tracks) bySig.set(sigOf(t), bySig.has(sigOf(t)) ? null : t);
    for (const id of lost) { const t = bySig.get(this.songs[id].sig); if (t && !this.songs[t.id]) { this.songs[t.id] = this.songs[id]; delete this.songs[id]; for (const r of Object.values(this.songs)) if (r.dup === id) r.dup = t.id; changed = true; } }
    return changed;
  }

  static clean(data) {
    const out = {}, names = a => Array.isArray(a) && a.every(x => typeof x === 'string');
    for (const [id, r] of Object.entries(data && typeof data === 'object' ? data : {})) {
      if (!/^[0-9a-f]{14}$/.test(id) || !Array.isArray(r?.on) || !Array.isArray(r.keep)) continue;
      out[id] = {
        sig: String(r.sig), ...(/^([0-9a-f]{14})?$/.test(r.dup ?? 'none') && { dup: r.dup }), keep: r.keep.filter(k => typeof k === 'string'),
        on: r.on.filter(s => s && FIELDS.includes(s.field) && names(s.from) && names(s.to) && s.to.length)
          .map(s => ({ field: s.field, from: s.from, to: s.to, reason: String(s.reason), likely: !!s.likely, ...(typed(s.own) && { own: typed(s.own) }), ...(TAGS.includes(s.tag) && names(s.otherFrom) && { tag: s.tag, otherFrom: s.otherFrom }), ...(names(s.artist) && names(s.artistFrom) && { artist: s.artist, artistFrom: s.artistFrom }) })),
      };
    }
    return out;
  }
}

module.exports = { Tidy, suggest, twins };
