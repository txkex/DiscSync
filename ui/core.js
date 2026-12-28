const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
document.documentElement.dataset.os = api.platform;
const OS = { win32: { name: 'Windows', tray: 'next to the clock', note: 'a Windows' }, darwin: { name: 'macOS', tray: 'in the menu bar' } }[api.platform] || { name: 'the system', tray: 'in the system tray' };
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const time = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
const size = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 0 && b < 1e6 ? Math.ceil(b / 1e3) + ' KB' : Math.round(b / 1e6) + ' MB';
const count = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const P = {
  play: '<path class="s" d="M8 5v14l11-7z"/>', pause: '<path class="s" d="M7 5h3.6v14H7zM13.4 5H17v14h-3.6z"/>', prev: '<path class="s" d="M19 6v12l-9-6zM6 6h2.4v12H6z"/>', next: '<path class="s" d="M5 6v12l9-6zM15.6 6H18v12h-2.4z"/>',
  shuffle: '<path d="M3 7h3c5 0 6 10 11 10h4M3 17h3c2 0 3.200-1.500 4.200-3.500M13.500 9.500C14.400 8 15.500 7 17 7h4M18 4l3 3-3 3M18 14l3 3-3 3"/>', repeat: '<path d="M4 12V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>', one: '<path d="M4 12V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H5M8 21l-3-3 3-3M11 10.500l1.500-1v5"/>',
  heart: '<path class="h" d="M12 20S4 15 4 9.300C4 6.500 6 5 8 5c1.800 0 3.200 1 4 2.500C12.800 6 14.200 5 16 5c2 0 4 1.500 4 4.300C20 15 12 20 12 20z"/>', big: '<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>', x: '<path d="M5 5l14 14M19 5 5 19"/>',
};
P.moon = '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>'; P.lock = '<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>'; P.check = '<path d="M5 12.500l4.500 4.500L19 7.500"/>';
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

let st = { folders: [], devices: [], playlists: [], offline: [] }, stats = {};
let tracks = [], byId = new Map(), albums = [], albumBy = new Map(), artists = [], onDisc = new Set();
const disc = () => st.devices.find(d => d.cfg);
const isFav = t => !!stats[t.sk]?.fav, plays = t => stats[t.sk]?.plays || 0, lastPlayed = t => stats[t.sk]?.last || 0;

function index(list) {
  tracks = list; byId = new Map(list.map(t => [t.id, t])); albumBy = new Map();
  for (const t of list) {
    t.find = fold(`${t.title} ${t.artist} ${t.album} ${t.albumArtist} ${t.genre}`);
    let a = albumBy.get(t.key);
    if (!a) albumBy.set(t.key, a = { key: t.key, name: t.album, artist: t.albumArtist, year: t.year, added: 0, tracks: [] });
    a.tracks.push(t); a.added = Math.max(a.added, t.added);
  }
  albums = [...albumBy.values()];
  for (const a of albums) { a.tracks.sort((x, y) => x.disc - y.disc || x.track - y.track || cmp(x.title, y.title)); a.find = fold(`${a.name} ${a.artist} ${a.tracks.map(t => t.title).join(' ')}`); }
  albums.sort((a, b) => cmp(a.artist, b.artist) || a.year - b.year || cmp(a.name, b.name));
  const m = new Map(); for (const a of albums) if (!m.has(a.artist.toLowerCase())) m.set(a.artist.toLowerCase(), a.artist);
  artists = [...m.values()].sort(cmp);
}
const lists = () => [...Smart.BUILTIN, ...st.playlists];
const listTracks = p => p.rule ? Smart.resolve(p.rule, tracks, stats) : p.tracks.map(i => byId.get(i)).filter(Boolean);

const artUrl = a => `media://art/${a.tracks[0].id}`, artOf = t => artUrl(albumBy.get(t.key));
const img = a => `<img class="art" src="${artUrl(a)}" alt="" loading="lazy" draggable="false">`;
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
document.addEventListener('error', e => { if (e.target.matches?.('img:not(#cover)')) { e.target.classList.add('none'); e.target.src = BLANK; } }, true);

// The Disc itself, in the colours FiiO sells, with a cover on its screen and an optional ring around it.
const BODIES = [['black', 'Black', '#4a4b4f'], ['blue', 'Blue', '#76c4c9'], ['pink', 'Pink', '#e8acaf'], ['white', 'White', '#eef0f2']];
const deviceArt = (src, pct) => `<div class="dev"><img class="shell" src="disc-${st.body || 'blue'}.png" alt="" draggable="false"><div class="face">${src ? `<img src="${src}" alt="" draggable="false">` : ''}</div>${pct == null ? '' : `<svg viewBox="0 0 765 765" aria-hidden="true"><circle cx="377" cy="386" r="282" pathLength="100" style="stroke-dasharray:${pct} 100"/></svg>`}</div>`;
const bodyPicker = () => `<div class="bodies" role="radiogroup" aria-label="Disc color">${BODIES.map(([v, n, c]) => `<label title="${n}"><input type="radio" name="body" value="${v}" aria-label="${n}" ${st.body === v ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</div>`;
document.addEventListener('change', e => { if (e.target.name === 'body') { e.stopPropagation(); api.setOption('body', e.target.value); } }, true);

let toastT; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4000); }
function menu(e, items) {
  e.preventDefault(); const m = $('#menu'); m.innerHTML = '';
  for (const it of items.filter(Boolean)) {
    if (it === '-') { m.append(document.createElement('hr')); continue; }
    const b = el('<button role="menuitem"></button>'); b.textContent = it[0]; b.onclick = () => { m.hidden = true; it[1](); }; m.append(b);
  }
  m.hidden = false; const r = m.getBoundingClientRect(), o = e.target.getBoundingClientRect(), x = e.clientX || o.left, y = e.clientY || o.bottom;
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px'; m.querySelector('button')?.focus({ preventScroll: true });
}
addEventListener('mousedown', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
$('#menu').onkeydown = e => { const b = [...e.currentTarget.querySelectorAll('button')], i = b.indexOf(document.activeElement); if (e.key === 'ArrowDown') b[(i + 1) % b.length].focus(); if (e.key === 'ArrowUp') b.at(i - 1).focus(); };

function like(ts, yes = !ts.every(isFav)) {
  for (const t of ts) { const s = stats[t.sk] ||= {}; if (yes) s.fav ||= Date.now(); else delete s.fav; }
  api.favorite(ts.map(t => t.sk), yes); deck();
  document.querySelectorAll('.lk').forEach(b => { const t = byId.get(b.dataset.like); if (t) b.classList.toggle('on', isFav(t)); });
}
const heart = t => `<button class="lk ${isFav(t) ? 'on' : ''}" data-like="${t.id}" aria-label="Favorite" tabindex="-1">${icon('heart')}</button>`;
document.addEventListener('click', e => { const b = e.target.closest('.lk'); if (b) { e.stopPropagation(); like([byId.get(b.dataset.like)]); } }, true);

// "Add to Disc" entries, only when the Disc is set to selected music
function pickItems(kind, values) {
  const d = disc(); if (!d || d.cfg.mode !== 'selected') return [];
  const have = new Set(d.cfg[kind]), all = values.every(v => have.has(v));
  return ['-', [all ? 'Remove from Disc' : 'Add to Disc', () => { values.forEach(v => all ? have.delete(v) : have.add(v)); api.updateDisc(d.serial, { [kind]: [...have] }); toast(all ? 'Will be removed at next sync' : 'Will be added at next sync'); }]];
}
const savePl = l => { st.playlists = l; api.savePlaylists(l); };
const newList = ids => { const p = { id: crypto.randomUUID(), name: 'New playlist', tracks: ids }; savePl([...st.playlists, p]); go({ name: 'playlists', id: p.id, edit: true }); };
const addTo = ids => [['New playlist', () => newList(ids)], ...st.playlists.filter(p => !p.rule).map(p => [`Add to ${p.name}`, () => { savePl(st.playlists.map(x => x.id === p.id ? { ...x, tracks: [...new Set([...x.tracks, ...ids])] } : x)); toast(`Added to ${p.name}`); }])];
const neverItem = (keys, what) => { const d = disc(); if (!d) return []; const s = new Set(d.cfg.skip || []), off = keys.every(k => s.has(k));
  return [[off ? 'Allow on Disc' : 'Never sync to Disc', () => { for (const k of keys) off ? s.delete(k) : s.add(k); api.updateDisc(d.serial, { skip: [...s] }); toast(off ? `${what} can sync again` : `${what} will be left off the Disc`); }]]; };
const songMenu = (e, ids) => { const ts = ids.map(i => byId.get(i)), p = view.name === 'playlists' && st.playlists.find(x => x.id === view.id && !x.rule); menu(e, [
  ['Play', () => play(ids, 0)], ['Play next', () => enqueue(ids, true)], ['Add to queue', () => enqueue(ids)], [ts.every(isFav) ? 'Remove from favorites' : 'Add to favorites', () => like(ts)],
  '-', ids.length === 1 && ['Go to album', () => go({ name: 'album', key: ts[0].key, back: view })], ids.length === 1 && ['Show in folder', () => api.reveal(ids[0])],
  p && ['Remove from playlist', () => { const s = new Set(ids); savePl(st.playlists.map(x => x.id === p.id ? { ...x, tracks: x.tracks.filter(t => !s.has(t)) } : x)); sel.clear(); render(); }],
  '-', ...addTo(ids), ...pickItems('tracks', ids), ...neverItem(ids.map(i => 's:' + i), ids.length === 1 ? 'This song' : count(ids.length, 'song'))]); };
const albumMenu = (e, a) => { const ids = a.tracks.map(t => t.id); menu(e, [['Play', () => play(ids, 0)], ['Shuffle', () => playShuffled(ids)], ['Play next', () => enqueue(ids, true)], ['Add to queue', () => enqueue(ids)], ['Show in folder', () => api.reveal(ids[0])], '-', ...addTo(ids), ...pickItems('albums', [a.key]), ...neverItem(['a:' + a.key], 'This album')]); };
