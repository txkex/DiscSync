let view = { name: 'home' }, query = '', sort = { by: 'artist', dir: 1 }, sel = new Set(), anchor = -1, artist = null, filter = 'all', albumSort = localStorage.albumSort || 'artist', cover = +(localStorage.cover || 168);
let redraw = () => {}, visible = [];
const words = () => fold(query).split(/\s+/).filter(Boolean);
const match = l => { const w = words(); return w.length ? l.filter(x => w.every(q => x.find.includes(q))) : l; };
const ids = l => l.map(t => t.id);
const playBtns = '<button class="btn go" data-a="play">Play</button><button class="btn" data-a="shuffle">Shuffle</button>';

function songTable(list, fixed) {
  const cols = [['title', 'Title'], ['duration', 'Time', 'num'], ['artist', 'Artist'], ['album', 'Album'], ['plays', 'Plays', 'num'], ['added', 'Added']];
  const root = el(`<div class="table"><div class="tr th"><span></span><span></span>${cols.map(c => `<button class="${c[2] || ''}" data-s="${c[0]}">${c[1]}</button>`).join('')}</div><div class="rows" tabindex="0"><div></div></div></div>`);
  const box = root.querySelector('.rows'), pad = box.firstChild, H = 34; let rows = [], user = !fixed;
  const val = (t, k) => k === 'plays' ? plays(t) : t[k] ?? '';
  const order = () => {
    rows = match(list);
    if (user) rows = [...rows].sort((a, b) => { const x = val(a, sort.by), y = val(b, sort.by); return sort.dir * (typeof x === 'number' ? x - y : cmp(x, y)) || cmp(a.album, b.album) || a.disc - b.disc || a.track - b.track; });
    visible = rows; pad.style.height = rows.length * H + 'px';
    root.querySelectorAll('.th button').forEach(b => { const on = user && b.dataset.s === sort.by; b.classList.toggle('on', on); b.textContent = cols.find(c => c[0] === b.dataset.s)[1] + (on ? (sort.dir > 0 ? ' ▴' : ' ▾') : ''); });
  };
  const paint = () => {
    const f = Math.max(0, Math.floor(box.scrollTop / H) - 5), to = Math.min(rows.length, f + Math.ceil(box.clientHeight / H) + 12), now = playing()?.id;
    pad.innerHTML = rows.slice(f, to).map((t, k) => { const i = f + k; return `<div class="tr ${sel.has(t.id) ? 'sel' : ''} ${t.id === now ? 'now' : ''}" style="top:${i * H}px" data-i="${i}"><span>${onDisc.has(t.id) ? '<i class="dot" title="On Disc"></i>' : ''}</span>${heart(t)}<span class="t">${esc(t.title)}</span><span class="num d">${time(t.duration)}</span><span>${esc(t.artist)}</span><span class="d">${esc(t.album)}</span><span class="num d">${plays(t) || ''}</span><span class="d">${new Date(t.added).toLocaleDateString()}</span></div>`; }).join('');
  };
  const at = e => { const r = e.target.closest('[data-i]'); return r ? +r.dataset.i : -1; };
  box.onmousedown = e => {
    const i = at(e); if (i < 0 || e.target.closest('.lk')) return; const id = rows[i].id;
    if (e.button === 2 && sel.has(id)) return;
    if (e.shiftKey && anchor >= 0) sel = new Set(ids(rows.slice(Math.min(i, anchor), Math.max(i, anchor) + 1)));
    else { if ((e.ctrlKey || e.metaKey)) sel.has(id) ? sel.delete(id) : sel.add(id); else sel = new Set([id]); anchor = i; }
    paint();
  };
  box.ondblclick = e => { const i = at(e); if (i >= 0 && !e.target.closest('.lk')) play(ids(rows), i); };
  box.oncontextmenu = e => { if (at(e) >= 0) songMenu(e, ids(rows.filter(t => sel.has(t.id)))); };
  box.onkeydown = e => {
    if (e.key === 'Enter' && anchor >= 0) play(ids(rows), anchor);
    if ((e.ctrlKey || e.metaKey) && e.key === 'a') { sel = new Set(ids(rows)); paint(); e.preventDefault(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); anchor = Math.max(0, Math.min(rows.length - 1, anchor + (e.key === 'ArrowDown' ? 1 : -1))); if (!rows[anchor]) return; sel = new Set([rows[anchor].id]); const y = anchor * H; if (y < box.scrollTop) box.scrollTop = y; if (y + H > box.scrollTop + box.clientHeight) box.scrollTop = y + H - box.clientHeight; paint(); }
  };
  root.querySelector('.th').onclick = e => { const s = e.target.dataset.s; if (!s) return; sort = { by: s, dir: user && sort.by === s ? -sort.dir : ['added', 'plays'].includes(s) ? -1 : 1 }; user = true; order(); paint(); };
  box.onscroll = paint; new ResizeObserver(paint).observe(box); order(); redraw = paint;
  return root;
}
const withTable = (head, list, fixed) => { const t = songTable(list, fixed); t.prepend(head); head.addEventListener('click', e => { const a = e.target.dataset.a; if (a === 'play' && visible.length) play(ids(visible), 0); if (a === 'shuffle') playShuffled(ids(visible)); }); return t; };

const FILTERS = { all: ['All', () => true], disc: ['On Disc', t => onDisc.has(t.id)], off: ['Not on Disc', t => !onDisc.has(t.id)], fav: ['Favorites', isFav], hires: ['Hi-Res', Smart.hires], nolrc: ['No lyrics', t => !t.lrc] };
function songsView() {
  const list = tracks.filter(FILTERS[filter][1]);
  const h = el(`<div class="head"><h1>Songs</h1><p>${match(list).length.toLocaleString()}</p>${Object.entries(FILTERS).map(([k, f]) => `<button class="chip ${k === filter ? 'on' : ''}" data-f="${k}" aria-pressed="${k === filter}">${f[0]}</button>`).join('')}<span class="sp"></span>${playBtns}</div>`);
  h.addEventListener('click', e => { if (e.target.dataset.f) { filter = e.target.dataset.f; render(); } });
  return withTable(h, list);
}

const cardHtml = a => `<span class="pic">${img(a)}<span class="pl" title="Play">${icon('play')}</span></span><b>${esc(a.name)}</b><i>${esc(a.artist)}</i>${a.tracks.every(t => onDisc.has(t.id)) ? '<span class="dot" title="On Disc"></span>' : ''}`;
const onCards = (root, on = root) => {
  on.addEventListener('click', e => { const a = e.target.closest('.pl') && albumBy.get(e.target.closest('[data-k]')?.dataset.k); if (a) { e.stopImmediatePropagation(); play(a.tracks.map(t => t.id), 0); } }, true);
  const of = e => albumBy.get(e.target.closest('[data-k]')?.dataset.k);
  on.addEventListener('click', e => { const a = of(e); if (a) go({ name: 'album', key: a.key, back: view }); });
  on.addEventListener('contextmenu', e => { const a = of(e); if (a) albumMenu(e, a); });
};
function albumsView() {
  const S = { artist: ['Artist', null], name: ['Name', (a, b) => cmp(a.name, b.name)], year: ['Newest release', (a, b) => b.year - a.year], added: ['Recently added', (a, b) => b.added - a.added] };
  let list = match(albums); if (S[albumSort][1]) list = [...list].sort(S[albumSort][1]); visible = list.flatMap(a => a.tracks);
  const root = el(`<div class="scroll"><div class="head"><h1>Albums</h1><p>${list.length.toLocaleString()}</p><span class="sp"></span><input type="range" min="0" max="1" step="0.05" value="${(cover - 110) / 190}" style="width:90px" aria-label="Cover size"><select aria-label="Sort albums">${Object.entries(S).map(([k, v]) => `<option value="${k}" ${k === albumSort ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div><div class="gridv"></div></div>`), g = root.querySelector('.gridv'), r = root.querySelector('input');
  const paint = () => {
    const w = g.clientWidth; if (!w) return;
    const n = Math.max(2, Math.floor((w + 20) / (cover + 20))), cw = (w - (n - 1) * 20) / n, rh = cw + 64;
    g.style.height = Math.ceil(list.length / n) * rh + 'px';
    const f = Math.max(0, Math.floor((root.scrollTop - 60) / rh) - 1) * n, to = Math.min(list.length, f + (Math.ceil(root.clientHeight / rh) + 3) * n), keep = new Map([...g.children].map(c => [c.dataset.k, c]));
    for (let i = f; i < to; i++) {
      const a = list[i], c = keep.get(a.key) || el(`<button class="card" data-k="${esc(a.key)}">${cardHtml(a)}</button>`);
      c.style.cssText = `width:${cw}px;left:${(i % n) * (cw + 20)}px;top:${Math.floor(i / n) * rh}px`; if (c.parentNode !== g) g.append(c); keep.delete(a.key);
    }
    keep.forEach(c => c.remove());
  };
  fill(r); r.oninput = () => { cover = localStorage.cover = 110 + r.value * 190; fill(r); paint(); };
  root.querySelector('select').onchange = e => { albumSort = localStorage.albumSort = e.target.value; render(); };
  onCards(g); root.onscroll = paint; new ResizeObserver(paint).observe(root); redraw = paint;
  return root;
}

let picks; // random picks stay put for the session
function homeView() {
  const fresh = [...albums].sort((a, b) => b.added - a.added), top = fresh[0], d = disc(), last = a => Math.max(...a.tracks.map(lastPlayed)), pl = a => a.tracks.reduce((n, t) => n + plays(t), 0);
  picks = (picks || mix(albums.filter(a => a.tracks.length > 3 && !pl(a))).slice(0, 12).map(a => a.key)).filter(k => albumBy.has(k));
  const back = albums.filter(last).sort((a, b) => last(b) - last(a)).slice(0, 12), most = albums.filter(a => pl(a) > 1).sort((a, b) => pl(b) - pl(a)).slice(0, 12);
  const strip = (t, l) => l.length ? `<h2>${t}</h2><div class="strip">${l.map(a => `<button class="card" data-k="${esc(a.key)}">${cardHtml(a)}</button>`).join('')}</div>` : '';
  const heard = tracks.reduce((n, t) => n + plays(t), 0), dup = duplicates().length, nolrc = tracks.filter(t => !t.lrc).length; visible = top.tracks;
  const days = Math.floor((Date.now() - top.added) / 864e5), when = days < 1 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  const r = el(`<div class="scroll"><div class="home"><section class="lead"><button class="hero" data-k="${esc(top.key)}" aria-label="Open ${esc(top.name)}">${img(top)}</button><div class="words"><h1>${esc(top.name)}</h1><p>${esc(top.artist)}, added ${when}</p>
    <div class="acts">${playBtns}${d?.cfg.mode === 'selected' && !d.cfg.albums.includes(top.key) ? '<button class="btn" data-a="pick">Add to Disc</button>' : ''}</div><div class="mini">${fresh.slice(1, 5).map(a => `<button class="card" data-k="${esc(a.key)}">${cardHtml(a)}</button>`).join('')}</div></div></section>
    ${strip('More new music', fresh.slice(5, 17))}${strip('Played lately', back)}${strip('On repeat', most)}${strip('Not played yet', picks.map(k => albumBy.get(k)))}
    <div class="check"><span>${heard ? `${count(heard, 'play')} so far` : 'Your top songs, artists and albums'}</span><button class="btn" data-a="stats">Listening stats</button></div>
    ${dup || nolrc ? `<div class="check"><span>${[dup && count(dup, 'possible duplicate'), nolrc && `${count(nolrc, 'song')} without lyrics`].filter(Boolean).join(' and ')}</span><button class="btn" data-a="tidy">Review</button></div>` : ''}</div></div>`);
  r.onclick = e => { const a = e.target.dataset.a; if (a === 'play') play(ids(top.tracks), 0); if (a === 'shuffle') playShuffled(ids(top.tracks)); if (a === 'tidy') go({ name: 'tidy', tab: 'dups' }); if (a === 'stats') go({ name: 'stats' }); if (a === 'pick') { api.updateDisc(d.serial, { albums: [...d.cfg.albums, top.key] }); toast('Will be added at next sync'); } };
  onCards(r); return r;
}

function albumBlock(a) {
  const d = disc(), mins = Math.round(a.tracks.reduce((n, t) => n + t.duration, 0) / 60), t0 = a.tracks[0], picked = d?.cfg.mode === 'selected' && d.cfg.albums.includes(a.key), multi = new Set(a.tracks.map(t => t.disc)).size > 1;
  const b = el(`<section class="album"><div>${img(a)}</div><div><h2>${esc(a.name)}</h2><p class="meta">${esc([a.artist, a.year || '', t0.genre, count(a.tracks.length, 'song'), mins ? mins + ' min' : '', t0.ext + (t0.bits ? ` ${t0.bits}-bit ${t0.rate / 1000} kHz` : '')].filter(Boolean).join(', '))}</p>
    <div class="acts">${playBtns}${d?.cfg.mode === 'selected' ? `<button class="btn" data-a="pick">${picked ? 'Remove from Disc' : 'Add to Disc'}</button>` : ''}<button class="btn" data-a="more">More</button></div>
    ${a.tracks.map((t, i) => `<div class="song ${t.id === playing()?.id ? 'now' : ''}" tabindex="0" data-i="${i}" data-id="${t.id}"><span class="n">${multi && t.disc ? t.disc + '-' : ''}${t.track || i + 1}</span><span class="t">${esc(t.title)}${t.artist !== a.artist ? `<small>${esc(t.artist)}</small>` : ''}</span>${heart(t)}<span class="n">${time(t.duration)}</span><span>${onDisc.has(t.id) ? '<i class="dot" title="On Disc"></i>' : ''}</span></div>`).join('')}</div></section>`), l = ids(a.tracks);
  b.onclick = e => { const x = e.target.dataset.a; if (x === 'play') play(l, 0); if (x === 'shuffle') playShuffled(l); if (x === 'more') albumMenu(e, a); if (x === 'pick') { const s = new Set(d.cfg.albums); picked ? s.delete(a.key) : s.add(a.key); api.updateDisc(d.serial, { albums: [...s] }); } };
  b.ondblclick = e => { const s = e.target.closest('.song'); if (s && !e.target.closest('.lk')) play(l, +s.dataset.i); };
  b.onkeydown = e => { const s = e.target.closest('.song'); if (s && e.key === 'Enter') play(l, +s.dataset.i); };
  b.oncontextmenu = e => { const s = e.target.closest('.song'); s ? songMenu(e, [s.dataset.id]) : albumMenu(e, a); };
  return b;
}
const markNow = root => () => root.querySelectorAll('.song').forEach(s => s.classList.toggle('now', s.dataset.id === playing()?.id));
function albumView() {
  const a = albumBy.get(view.key); visible = a.tracks; const n = el('<div class="scroll"><div class="head"><button class="btn">Back</button></div></div>');
  n.querySelector('button').onclick = () => go(view.back || { name: 'albums' }); n.append(albumBlock(a));
  const more = albums.filter(b => b.artist === a.artist && b !== a && a.artist !== 'Various Artists').slice(0, 12);
  if (more.length) { const m = el(`<div class="home"><h2>More by ${esc(a.artist)}</h2><div class="strip">${more.map(b => `<button class="card" data-k="${esc(b.key)}">${cardHtml(b)}</button>`).join('')}</div></div>`); onCards(m); n.append(m); }
  redraw = markNow(n); return n;
}

function artistsView() {
  const hit = query && new Set(match(albums).map(a => a.artist.toLowerCase())), names = query ? artists.filter(a => hit.has(a.toLowerCase())) : artists;
  if (!names.includes(artist)) artist = names[0];
  const root = el('<div class="split"><div class="alist"><div></div></div><div class="scroll"></div></div>'), l = root.firstChild, pad = l.firstChild, r = root.lastChild; pad.style.height = names.length * 33 + 'px';
  const paint = () => { const f = Math.max(0, Math.floor(l.scrollTop / 33) - 3); pad.innerHTML = names.slice(f, f + Math.ceil(l.clientHeight / 33) + 8).map((n, i) => `<button class="it ${n === artist ? 'on' : ''}" data-n="${f + i}" style="top:${(f + i) * 33}px">${esc(n)}</button>`).join(''); };
  const show = () => {
    const as = albums.filter(a => a.artist.toLowerCase() === artist?.toLowerCase()), d = disc(); visible = as.flatMap(a => a.tracks);
    const h = el(`<div class="head"><h1>${esc(artist || 'No matches')}</h1><p>${count(as.length, 'album')}</p><span class="sp"></span>${as.length ? playBtns : ''}${as.length && d?.cfg.mode === 'selected' ? `<button class="btn" data-a="pick">${d.cfg.artists.includes(artist.toLowerCase()) ? 'Remove artist from Disc' : 'Add artist to Disc'}</button>` : ''}</div>`);
    h.onclick = e => { const x = e.target.dataset.a; if (x === 'play') play(ids(visible), 0); if (x === 'shuffle') playShuffled(ids(visible)); if (x === 'pick') pickItems('artists', [artist.toLowerCase()])[1][1](); };
    r.replaceChildren(h, ...as.map(albumBlock));
  };
  const nameOf = e => names[e.target.closest('.it')?.dataset.n];
  l.onclick = e => { const n = nameOf(e); if (n) { artist = n; paint(); show(); r.scrollTop = 0; } };
  l.oncontextmenu = e => { const n = nameOf(e); if (n) menu(e, [['Shuffle', () => playShuffled(ids(tracks.filter(t => t.albumArtist.toLowerCase() === n.toLowerCase())))], ...pickItems('artists', [n.toLowerCase()])]); };
  l.onscroll = paint; new ResizeObserver(paint).observe(l); show(); redraw = markNow(r);
  setTimeout(() => { const y = names.indexOf(artist) * 33; if (y < l.scrollTop || y + 33 > l.scrollTop + l.clientHeight) l.scrollTop = y - l.clientHeight / 3; }); return root;
}

function playlistsView() {
  const all = lists(); let p = all.find(x => x.id === view.id) || all[0]; if (view.id !== p.id && view.id !== 'new') view.id = p.id;
  const it = x => `<button class="it ${view.id === x.id ? 'on' : ''}" data-p="${esc(x.id)}">${esc(x.name)}</button>`;
  const root = el(`<div class="split"><div class="alist flow">${Smart.BUILTIN.map(it).join('')}<h3>Yours</h3>${st.playlists.map(it).join('')}<div style="height:8px"></div><button class="btn" data-a="new">New playlist</button><button class="btn" data-a="smart">New smart playlist</button><button class="btn" data-a="import">Import M3U</button></div><div style="min-width:0;overflow:hidden"></div></div>`), side = root.firstChild, box = root.lastChild;
  side.onclick = e => { const x = e.target.dataset; if (x.p) go({ name: 'playlists', id: x.p }); if (x.a === 'new') newList([]); if (x.a === 'smart') go({ name: 'playlists', id: 'new' }); if (x.a === 'import') api.importPlaylist(); };
  if (view.id === 'new' || view.rule) { box.append(smartForm(view.rule ? p : null)); return root; }
  const list = listTracks(p), d = disc(), on = d?.cfg.playlists.includes(p.id), can = d && (d.cfg.mode === 'selected' || p.builtin);
  const h = el(`<div class="head"><h1>${esc(p.name)}</h1><p>${count(list.length, 'song')}</p><span class="sp"></span>${list.length ? playBtns : ''}${can ? `<button class="btn" data-a="pick">${on ? 'Remove from Disc' : 'Add to Disc'}</button>` : ''}${p.builtin ? '' : '<button class="btn" data-a="more">More</button>'}</div>`);
  const edit = () => { const i = el('<input aria-label="Playlist name" maxlength="80" style="font:600 24px var(--show);width:260px;height:38px;border:0;border-radius:6px;background:var(--deck);padding:0 10px">'); i.value = p.name; h.querySelector('h1').replaceWith(i); i.focus(); i.select(); let done; const end = ok => { if (done) return; done = true; view.edit = false; if (ok && i.value.trim()) savePl(st.playlists.map(x => x.id === p.id ? { ...x, name: i.value.trim() } : x)); render(); }; i.onblur = () => end(true); i.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); }; };
  h.addEventListener('click', e => { const x = e.target.dataset.a; if (x === 'pick') { const s = new Set(d.cfg.playlists); on ? s.delete(p.id) : s.add(p.id); api.updateDisc(d.serial, { playlists: [...s] }); toast(on ? 'Will be removed at next sync' : 'Will be added at next sync'); } if (x === 'more') menu(e, [['Rename', edit], p.rule && ['Edit rules', () => go({ name: 'playlists', id: p.id, rule: true })], ['Delete playlist', () => { savePl(st.playlists.filter(q => q.id !== p.id)); go({ name: 'playlists' }); }]]); });
  if (list.length) box.append(withTable(h, list, true));
  else box.append(h, el(`<div class="empty" style="height:60%"><p>${p.id === 'smart:fav' ? 'Songs you heart show up here.' : p.id === 'smart:top' ? 'Songs you play show up here.' : p.rule ? 'No songs match right now.' : 'Right-click any song or album to add it here.'}</p></div>`));
  if (view.edit) setTimeout(edit); return root;
}
function smartForm(p) {
  const r = p?.rule || { order: 'added', limit: 100 }, o = (k, l) => `<option value="${k}" ${r.order === k ? 'selected' : ''}>${l}</option>`, n = (k, w = 90, ph = '') => `<input name="${k}" type="number" min="0" value="${r[k] || ''}" placeholder="${ph}" style="width:${w}px" aria-label="${k}">`, c = (k, l) => `<label><input type="checkbox" name="${k}" ${r[k] ? 'checked' : ''}>${l}</label>`;
  const f = el(`<form class="page f scroll"><h1 style="margin-bottom:18px">${p ? 'Edit rules' : 'New smart playlist'}</h1><div class="grid2">
    <span>Name</span><input name="name" maxlength="80" value="${esc(p?.name || '')}" required><span>Artist, title or genre has</span><input name="text" value="${esc(r.text || '')}" placeholder="Deftones, Slipknot">
    <span>Added in the last</span><div class="two">${n('days')} days</div><span>Released</span><div class="two">${n('from', 90, 'From')} to ${n('to', 90, 'Any')}</div>
    <span>Only</span><div>${c('fav', 'Favorites')}${c('hires', 'Hi-Res')}${c('unplayed', 'Never played')}</div><span>Order</span><select name="order">${o('added', 'Recently added')}${o('plays', 'Most played')}${o('year', 'Newest release')}${o('artist', 'Artist')}</select><span>Limit to</span><div class="two">${n('limit')} songs</div></div>
    <p class="status" id="hits"></p><div class="acts"><button class="btn go">Save playlist</button><button type="button" class="btn">Cancel</button></div></form>`);
  const read = () => { const d = new FormData(f); return Smart.clean({ text: d.get('text'), days: d.get('days'), from: d.get('from'), to: d.get('to'), limit: d.get('limit'), order: d.get('order'), fav: d.has('fav'), hires: d.has('hires'), unplayed: d.has('unplayed') }); };
  const tell = () => { const l = Smart.resolve(read(), tracks, stats); f.querySelector('#hits').textContent = `${count(l.length, 'song')}, ${size(l.reduce((a, t) => a + t.size, 0))}`; }; f.oninput = tell; tell();
  f.querySelector('[type=button]').onclick = () => go({ name: 'playlists', id: p?.id });
  f.onsubmit = e => { e.preventDefault(); const q = { id: p?.id || crypto.randomUUID(), name: f.elements.name.value.trim() || 'Smart playlist', tracks: [], rule: read() }; savePl(p ? st.playlists.map(x => x.id === p.id ? q : x) : [...st.playlists, q]); go({ name: 'playlists', id: q.id }); };
  return f;
}

let dupCache, dupFor;
function duplicates() {
  if (dupFor === tracks) return dupCache; const m = new Map();
  for (const t of tracks) { const k = fold(`${t.artist}|${t.title}`); m.set(k, [...(m.get(k) || []), t]); }
  dupCache = []; for (const g of m.values()) { if (g.length < 2) continue; g.sort((a, b) => a.duration - b.duration); let run = [g[0]]; for (let i = 1; i <= g.length; i++) { if (g[i] && g[i].duration - run.at(-1).duration < 2) run.push(g[i]); else { if (run.length > 1) dupCache.push(run); run = [g[i]]; } } }
  dupFor = tracks; return dupCache.sort((a, b) => cmp(a[0].artist, b[0].artist));
}
// Which copy to keep: lossless first, then the one on the fuller album, then the better quality.
const LOSSY = new Set(['MP3', 'AAC', 'OGG', 'OPUS', 'WMA']), rankOf = t => [LOSSY.has(t.ext) ? 0 : 1, albumBy.get(t.key).tracks.length, t.bits * t.rate, t.size];
const bestOf = g => [...g].sort((a, b) => { const x = rankOf(a), y = rankOf(b), i = x.findIndex((v, n) => v !== y[n]); return i < 0 ? 0 : y[i] - x[i]; })[0];
let dupPick = {};
const dupDone = g => g.some(t => t.id in dupPick);
async function pickDups(list, all) {
  if (!list.length || !await api.tidyDups(list, all)) return;
  for (const [kept, l] of list) for (const id of l) dupPick[id] = kept && id !== kept ? kept : '';
  render();
}
function dupPage() {
  const d = match(duplicates().map(g => ({ g, find: g[0].find }))).map(x => x.g), open = d.filter(g => !dupDone(g)), off = d.flat().filter(t => dupPick[t.id]);
  const r = el(`<div class="page fixes"><div class="top2"><div><h1>Duplicates</h1><p class="sub">Pick the copy that goes on your Disc. Nothing is deleted on this computer.${off.length ? ` ${count(off.length, 'song')} left out, ${size(off.reduce((n, t) => n + t.size, 0))}.` : ''}</p></div>${open.length > 1 ? `<button class="btn" data-all="1">Keep best of all ${open.length.toLocaleString()}</button>` : ''}</div>
    ${d.length ? '' : '<p class="sub" style="margin-top:24px">No duplicates.</p>'}${d.slice(0, 300).map((g, i) => { const both = dupDone(g) && !g.some(t => dupPick[t.id]); return `<section class="group"><div class="top2"><div><p class="to"><b>${esc(g[0].title)}</b></p><p class="sub">${esc(g[0].artist)}</p></div><span class="two"><button class="btn ${both ? 'sel' : ''}" aria-pressed="${both}" data-g="${i}" data-k="">Keep all</button></span></div>
    ${g.map(t => { const out = !!dupPick[t.id], kept = !out && g.some(x => dupPick[x.id] === t.id); return `<div class="fix ${out ? 'out' : ''}"><img src="${artOf(t)}" alt="" loading="lazy"><span><b>${esc(t.album)}</b><small>${out ? 'Left off the Disc, ' : ''}${t.ext}${t.bits ? ` ${t.bits}-bit ${t.rate / 1000} kHz` : ''}, ${size(t.size)}, ${count(albumBy.get(t.key).tracks.length, 'song')} on album</small></span><span class="two"><button class="btn" data-id="${t.id}">Show in folder</button><button class="btn ${kept ? 'go' : ''}" aria-pressed="${kept}" data-g="${i}" data-k="${t.id}">Keep this</button></span></div>`; }).join('')}</section>`; }).join('')}${d.length > 300 ? `<p class="sub" style="margin-top:16px">${(d.length - 300).toLocaleString()} more. Search to find one.</p>` : ''}</div>`);
  r.onclick = e => { const x = e.target.dataset; if (x.id) api.reveal(x.id); if (x.all) pickDups(open.map(g => [bestOf(g).id, ids(g)]), true); if (x.g) pickDups([[x.k || null, ids(d[x.g])]]); }; return r;
}
function lrcPage() {
  const l = match(tracks.filter(t => !t.lrc)).sort((a, b) => !!a.miss - !!b.miss || b.added - a.added), todo = l.filter(t => !t.miss);
  const r = el(`<div class="page fixes"><div class="top2"><div><h1>Without lyrics</h1><p class="sub" id="lp"></p></div>${todo.length > 1 ? `<button class="btn go" data-a="find">Find lyrics for ${todo.length.toLocaleString()}</button>` : ''}<button class="btn" data-a="stop">Stop</button></div>
    ${l.length ? `<section class="group">${l.slice(0, 300).map(t => `<div class="fix"><img src="${artOf(t)}" alt="" loading="lazy"><span><b>${esc(t.title)}</b><small>${esc(`${t.artist}, ${t.album}`)}${t.miss ? ', none found' : ''}</small></span><button class="btn" data-id="${t.id}">${t.miss ? 'Try again' : 'Find'}</button></div>`).join('')}</section>${l.length > 300 ? `<p class="sub" style="margin-top:16px">${(l.length - 300).toLocaleString()} more</p>` : ''}` : ''}</div>`);
  r.onclick = e => { const x = e.target.dataset; if (x.id) api.tidyLyrics([x.id]); if (x.a === 'find') api.tidyLyrics(ids(todo)); if (x.a === 'stop') api.stopLyrics(); };
  redraw = () => { const f = st.finding; r.querySelector('#lp').textContent = f ? `Searching, ${f.done.toLocaleString()} of ${f.total.toLocaleString()} songs, ${f.found.toLocaleString()} found` : l.length ? 'Searches lrclib.net. Lyrics go on your Disc, not in your music folder.' : 'Every song has lyrics.'; r.querySelectorAll('.btn').forEach(b => { if (b.dataset.a === 'stop') b.hidden = !f; else if (b.dataset.a === 'find') b.hidden = !!f; else b.disabled = !!f; }); };
  return r;
}
// Suggested artist names. What is picked here goes on the Disc's copies at the next sync.
let fixes = null, fixesFor = null, fixArtist = null, fixShow = 'all';
const WHY = { 'Missing album artist': 'missing', 'Feature in album artist': 'has a guest in it', Spelling: 'other spelling' };
const FIELD = { artist: 'Artist', albumartist: 'Album artist' }, joined = a => a.join('; ');
function loadFixes() { const f = fixesFor = tracks; api.tidy().then(l => { if (f !== tracks) return; dupPick = l.dups; fixes = l.names.filter(s => byId.has(s.id)); if (view.name === 'tidy') render(); }); }
const ownNames = {}, tagPicks = {}; // typed names and the tag to change, by group
const groupKey = s => JSON.stringify([s.field, s.from, s.to, s.reason, s.artist]), sameNames = (a, b) => joined(a) === joined(b);
const typedFor = s => { const k = groupKey(s), l = (ownNames[k] ?? joined((fixes || []).find(x => x.own && groupKey(x) === k)?.own || [])).split(';').map(x => x.trim()).filter(Boolean); return l.length && !sameNames(l, s.to) ? l : null; };
const tagFor = s => { const k = groupKey(s); return tagPicks[k] ?? (fixes || []).find(x => x.tag && groupKey(x) === k)?.tag ?? s.field; };
// What a picked song will get, in words.
function outcome(s) {
  const tag = s.tag || s.field, now = joined(s.own || s.to), art = !s.own && s.artist ? joined(s.artist) : now, out = [];
  if (tag !== 'artist') out.push(`Album artist becomes <b>${esc(now)}</b>`);
  if (tag !== 'albumartist' || (!s.tag && s.artist)) out.push(`Artist becomes <b>${esc(s.field === 'artist' ? now : s.tag ? art : joined(s.artist))}</b>`);
  return out.join('. ');
}
async function pickFixes(list, change) {
  if (!list.length) return;
  const picks = list.map(s => [s.id, s.field, change ? typedFor(s) : null, change ? tagFor(s) : null]);
  if (!await api.tidySet(picks, change)) return;
  list.forEach((s, i) => { const own = picks[i][2], tag = picks[i][3]; s.on = change && !(own && tag === s.field && sameNames(own, s.from)); s.keep = !s.on; if (s.on && own) s.own = own; else delete s.own; if (s.on && tag !== s.field) s.tag = tag; else delete s.tag; }); render();
}
function tidyView() {
  if (fixesFor !== tracks) loadFixes();
  const w = words(), all = (fixes || []).filter(s => byId.has(s.id)), hit = all.filter(s => (fixShow === 'all' || s.likely === (fixShow === 'likely')) && w.every(q => byId.get(s.id).find.includes(q) || fold(joined(s.to)).includes(q)));
  const heading = new Map(all.filter(s => s.field === 'albumartist').map(s => [s.id, s.to[0]])), by = new Map();
  for (const s of hit) { const a = heading.get(s.id) ?? (s.field === 'artist' ? byId.get(s.id).albumArtist : s.to[0]); if (by.has(a)) by.get(a).push(s); else by.set(a, [s]); }
  const names = [...by.keys()].sort((a, b) => by.get(b).length - by.get(a).length || cmp(a, b)); if (!by.has(fixArtist)) fixArtist = names[0] ?? null;
  const tab = view.tab, dups = !!tab, left = g => g.filter(s => !s.on && !s.keep).length, nolrc = tracks.filter(t => !t.lrc).length, dn = duplicates().filter(g => !dupDone(g)).length;
  const root = el(`<div class="split"><div class="alist flow"><button class="it ${tab === 'dups' ? 'on' : ''}" data-t="dups">Duplicates<em>${dn ? dn.toLocaleString() : duplicates().length ? 'Done' : 0}</em></button><button class="it ${tab === 'lrc' ? 'on' : ''}" data-t="lrc">Without lyrics<em>${nolrc.toLocaleString()}</em></button><h3>Artist names</h3><div class="chips">${[['all', 'All'], ['likely', 'Likely'], ['check', 'Check']].map(([k, l]) => `<button class="chip ${fixShow === k ? 'on' : ''}" aria-pressed="${fixShow === k}" data-f="${k}">${l}</button>`).join('')}</div>${names.map((n, i) => { const k = left(by.get(n)); return `<button class="it ${!dups && n === fixArtist ? 'on' : ''}" data-n="${i}"><span>${esc(n)}</span><em>${k ? k.toLocaleString() : 'Done'}</em></button>`; }).join('')}</div><div class="scroll"></div></div>`), box = root.lastChild;
  root.firstChild.onclick = e => { const x = e.target.closest('button')?.dataset; if (!x) return; if (x.t) go({ name: 'tidy', tab: x.t }); if (x.f) { fixShow = x.f; render(); } if (x.n) { fixArtist = names[x.n]; if (dups) go({ name: 'tidy' }); else { render(); $('#main .split > .scroll').scrollTop = 0; } } };
  if (dups) { box.append(tab === 'lrc' ? lrcPage() : dupPage()); return root; }
  if (!fixArtist) { box.append(el(`<div class="empty"><h1>${!fixes ? 'Checking artist names…' : all.length ? 'No matches' : 'Nothing to fix'}</h1></div>`)); return root; }
  const mine = by.get(fixArtist).sort((a, b) => { const x = byId.get(a.id), y = byId.get(b.id); return cmp(x.album, y.album) || x.disc - y.disc || x.track - y.track; }), groups = new Map();
  for (const s of mine) { const k = groupKey(s); if (groups.has(k)) groups.get(k).push(s); else groups.set(k, [s]); }
  const gs = [...groups.values()], pair = (attr, on, keep, label = 'Change', what = '', no = 'Keep') => `<span class="two" role="group"${what ? ` aria-label="${esc(what)}"` : ''}><button class="btn ${keep ? 'sel' : ''}" aria-pressed="${!!keep}" ${attr} data-c="0">${no}</button><button class="btn ${on ? 'go' : ''}" aria-pressed="${!!on}" ${attr} data-c="1">${label}</button></span>`;
  const page = el(`<div class="page fixes"><div class="top2"><div><h1>${esc(fixArtist)}</h1><p class="sub">Take the suggestion or type your own name, and choose which tag to change. Only the copies on your Disc change.</p></div>${gs.length > 1 ? pair('data-all="1"', mine.every(s => s.on), mine.every(s => s.keep), 'Change all', '', 'Keep all') : ''}</div>${gs.map((g, i) => { const s = g[0]; return `<section class="group"><div class="top2"><div><p class="to">${s.from.length ? `<del>${esc(joined(s.from))}</del>` : '<i>Empty</i>'} to</p><input class="own" data-g="${i}" maxlength="400" spellcheck="false" aria-label="New ${FIELD[s.field].toLowerCase()}" value="${esc(ownNames[groupKey(s)] ?? joined(g.find(x => x.own)?.own || s.to))}"><label class="which">Change <select data-g="${i}" aria-label="Tag to change">${[['albumartist', 'Album artist'], ['artist', 'Artist'], ['both', 'Both']].map(([k, l]) => `<option value="${k}" ${tagFor(s) === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><p class="sub">${FIELD[s.field]}, ${WHY[s.reason] || s.reason.toLowerCase()}${s.likely ? '' : '. <b>Check this one</b>'}${s.artist ? `. Artist becomes <b>${esc(joined(s.artist))}</b>` : ''}</p></div>${g.length > 1 ? pair(`data-g="${i}"`, g.every(x => x.on), g.every(x => x.keep), `Change ${g.length}`) : ''}</div>
    ${g.slice(0, 200).map((x, n) => { const t = byId.get(x.id); return `<div class="fix"><img src="${artOf(t)}" alt="" loading="lazy"><span><b>${esc(t.title)}</b><small>${esc(`${t.artist}, ${t.album}`)}</small>${x.on ? `<small>${outcome(x)}</small>` : ''}</span>${pair(`data-g="${i}" data-s="${n}"`, x.on, x.keep, 'Change', t.title)}</div>`; }).join('')}${g.length > 200 ? `<p class="sub">${(g.length - 200).toLocaleString()} more</p>` : ''}</section>`; }).join('')}</div>`);
  page.onclick = e => { const x = e.target.dataset; if (!x.c) return; pickFixes(x.all ? mine : x.s ? [gs[x.g][x.s]] : gs[x.g], x.c === '1'); };
  page.oninput = e => { const g = gs[e.target.dataset.g]; if (g && e.target.matches('select')) tagPicks[groupKey(g[0])] = e.target.value; else if (g) ownNames[groupKey(g[0])] = e.target.value; };
  page.onkeydown = e => { if (e.key === 'Enter' && e.target.matches('.own')) pickFixes(gs[e.target.dataset.g], true); };
  box.append(page); return root;
}

function pickBox(title, items, chosen, save) {
  const b = el('<div><h3></h3><div class="in"><div></div></div></div>'), box = b.lastChild, pad = box.firstChild, s = new Set(chosen), known = new Set(items.map(i => i.v)), head = () => { const n = [...s].filter(v => known.has(v)).length; b.firstChild.textContent = n ? `${title}, ${n} picked` : title; }; head();
  items = [...items].sort((x, y) => s.has(y.v) - s.has(x.v)); pad.style.height = items.length * 28 + 'px';
  const paint = () => { const f = Math.max(0, Math.floor(box.scrollTop / 28) - 3); pad.innerHTML = items.slice(f, f + 16).map((x, i) => `<label style="top:${(f + i) * 28}px"><input type="checkbox" data-i="${f + i}" ${s.has(x.v) ? 'checked' : ''}><span>${esc(x.n)}</span></label>`).join(''); };
  box.onscroll = paint; paint(); box.onchange = e => { const v = items[e.target.dataset.i].v; e.target.checked ? s.add(v) : s.delete(v); head(); save([...s]); }; return b;
}
const progressText = j => j.phase || (j.total ? `${Math.min(j.step, j.total).toLocaleString()} of ${j.total.toLocaleString()} files` + (j.totalBytes ? `, ${size(j.bytes)} of ${size(j.totalBytes)}` : '') : 'Checking…');
let speed = null; // rolling estimate of time left
function eta(j) {
  if (!j?.totalBytes) { speed = null; return ''; } const now = Date.now(); if (!speed || j.bytes < speed.b0) speed = { t0: now, b0: j.bytes };
  const s = (now - speed.t0) / 1000, rate = (j.bytes - speed.b0) / s; if (s < 5 || !rate) return ''; const left = (j.totalBytes - j.bytes) / rate / 60;
  return left < 1 ? ', under a minute left' : left < 90 ? `, ${Math.round(left)} min left` : `, ${(left / 60).toFixed(1)} hours left`;
}
const changes = p => p ? p.add + p.other + p.move + p.remove : 0;
const todo = p => [p.add && `${count(p.add, 'song')} to add${p.convert ? `, ${p.convert} converted` : ''}`, p.move && `${p.move} to move`, p.remove && `${p.remove} to remove`, p.lyrics && `${p.lyrics.toLocaleString()} lyrics to add`, p.lists && `${count(p.lists, 'playlist')} to update`, !p.add && !p.lyrics && !p.lists && p.other && 'lyrics and covers to update'].filter(Boolean).join(', ');

const says = (l, hint) => `<span class="says"><b>${l}</b>${hint ? `<small>${hint}</small>` : ''}</span>`;
const tick = (k, l, on, hint) => `<label><input type="checkbox" data-o="${k}" ${on ? 'checked' : ''}>${says(l, hint)}</label>`;
const drop = (k, l, now, list, hint) => `<label>${says(l, hint)}<select data-o="${k}">${list.map(o => `<option value="${o[0]}" ${o[0] === now ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></label>`;
function discView() {
  const d = st.devices.find(x => x.serial === view.id) || disc() || st.devices[0];
  if (!d) return el(`<div class="empty"><div class="solo">${deviceArt()}</div>${bodyPicker()}<h1>Connect your Disc</h1><p>Plug it in and turn on USB storage mode,<br>or put its card in a reader.</p></div>`);
  view.id = d.serial;
  if (!d.cfg) {
    const r = el(`<div class="empty"><h1>${esc(d.label || 'Removable drive')} ${esc(d.letter)}</h1><p>${size(d.size)}, ${esc(d.fs)}</p><button class="btn go" ${tracks.length ? '' : 'disabled'}>Use as my Disc</button>${tracks.length ? '' : '<p>Add your music folder first.</p>'}</div>`);
    r.querySelector('button').onclick = e => { e.target.disabled = true; api.setupDisc(d.serial); }; return r;
  }
  const shown = playing() ? albumBy.get(playing().key) : albums.reduce((a, b) => !a || b.added > a.added ? b : a, null);
  const c = d.cfg, sel = c.mode === 'selected', p = d.pending, j = st.job?.serial === d.serial, used = d.size - d.free, music = Math.min(d.musicBytes, used), lrc = Math.min(d.lyricBytes, used - music), pls = Math.min(d.listBytes, used - music - lrc), other = used - music - lrc - pls, add = Math.min(p?.bytes || 0, d.free), room = d.free - 6e8 - (c.spare || 0) * 1e9, over = p && p.bytes > room, pc = b => Math.max(0, b / d.size * 100) + '%';
  const tips = [over && `About ${size(p.bytes - Math.max(0, room))} won't fit. Newest music goes first.`, !over && p?.bytes > 2e10 && 'Big first sync. A card reader is much faster than the USB cable.', d.fs === 'NTFS' && 'This card is NTFS. The Disc needs exFAT or FAT32.', p?.noPlay && `${count(p.noPlay, 'song')} may not play on ${st.firmware === 'unsure' ? 'your firmware' : Firmware.get(st.firmware).name}.`].filter(Boolean), sw = [['music', music, 'var(--accent)', 'Music'], ['lyrics', lrc, 'oklch(.74 .12 calc(var(--h) + 130))', 'Lyrics'], ['lists', pls, 'oklch(.8 .13 calc(var(--h) + 230))', 'Playlists'], ['add', add, 'var(--soft)', 'To add'], ['other', other, 'var(--dim)', 'Other'], ['free', 0, 'var(--well)', 'Free']];
  const r = el(`<div class="scroll"><div class="page"><section class="hero3 group"><div class="mine"><div class="solo shot">${Model.still3d(shown ? artUrl(shown) : '')}</div><div class="info"><h1>${esc(c.name)}</h1><p class="sub">${esc([size(d.size) + ' ' + d.fs, d.letter, c.lastSync && `last synced ${new Date(c.lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`].filter(Boolean).join(', '))}</p>
    <div class="status"><span id="ds"></span><small id="df"></small></div><div class="acts">${j ? '<button class="btn" data-a="stop">Stop</button>' : `<button class="btn go" data-a="sync" ${st.scan ? 'disabled' : ''}>Sync now</button><button class="btn" data-a="eject">Eject</button><button class="btn" data-a="covers" title="Finds covers that are too big for the Disc and shrinks them there">Fix missing covers</button>`}<button class="btn" data-a="more">More</button></div></div></div>
    <div class="cap">${sw.slice(0, 5).map(s => `<i style="width:${pc(s[1])};${s[1] ? 'min-width:4px;' : ''}background:${s[2]}"></i>`).join('')}</div><div class="key">${sw.map(s => s[0] === 'add' && !add ? '' : `<span><i style="background:${s[2]}"></i>${s[3]} ${size(s[0] === 'free' ? d.free : s[0] === 'add' ? p.bytes : s[1])}</span>`).join('')}</div>${tips.map(t => `<p class="tip">${esc(t)}</p>`).join('')}</section>
    ${!j && p?.list.length ? `<section class="group"><h2>Next sync</h2><div class="list">${p.list.map(([k, f]) => `<div class="li"><span>${{ add: 'Add', move: 'Move', remove: 'Remove' }[k]}</span><span>${esc(f.split('/').slice(-3).join(' / '))}</span></div>`).join('')}</div></section>` : ''}
    <div class="ask"></div><section class="group"><h2>What to sync</h2><div class="modes"><label><input type="radio" name="m" value="all" ${c.mode === 'all' ? 'checked' : ''}>Entire library</label><label><input type="radio" name="m" value="selected" ${c.mode === 'selected' ? 'checked' : ''}>Selected music</label></div><div class="pick"></div></section>
    <section class="group"><h2>Syncing</h2><div class="f">${tick('auto', 'Start syncing when I plug in the Disc', c.auto)}${sel ? tick('autoNew', 'Also copy new music I download', c.autoNew, "Even if I haven't picked it above") : ''}${tick('remove', sel ? 'Delete songs from the Disc when I delete or unpick them here' : 'Delete songs from the Disc when I delete them on this computer', c.remove)}${tick('autoEject', 'Eject the Disc when syncing is done', c.autoEject, 'So you can unplug it right away')}${drop('spare', 'Leave some space empty on the Disc', c.spare || 0, [...new Set([0, 5, 10, 25, 50, 100, c.spare || 0])].sort((a, b) => a - b).filter(n => n * 1e9 < d.size / 2 || n === c.spare).map(n => [n, n ? n + ' GB' : 'No, use it all']), 'Songs that would go past this are left off')}</div></section>
    <section class="group"><h2>Lyrics</h2><div class="f">${tick('lyrics', 'Copy my lyrics files', c.lyrics, 'The .lrc and .txt files next to your songs')}${tick('getLyrics', 'Find lyrics online for songs that have none', c.getLyrics, 'Searches lrclib.net. Saved to the Disc, never to your music folder')}${c.getLyrics ? tick('syncedOnly', 'Only use online lyrics that scroll with the song', c.syncedOnly) : ''}</div><div class="find"><span id="lf"></span><button class="btn" data-a="nolrc">Stop searching</button></div></section>
    <section class="group"><h2>Covers</h2><div class="f">${tick('covers', 'Copy my cover image files', c.covers, 'Like cover.jpg. Covers inside your songs are always copied')}</div></section>
    <section class="group"><h2>Playlists</h2><div class="f">${tick('lists', sel ? 'Copy the playlists I picked to the Disc' : 'Copy my playlists to the Disc', c.lists !== false)}${c.lists !== false ? tick('fromDisc', 'Copy playlists from the Disc into DiscSync', c.fromDisc !== false, 'New ones, and changes you make on the Disc') : ''}</div></section>
    ${c.skip?.length ? `<section class="group"><h2>Never sync</h2><div class="list">${c.skip.slice(0, 500).map(k => { const t = k[0] === 's' ? byId.get(k.slice(2)) : albumBy.get(k.slice(2)); return `<div class="row"><span>${esc(!t ? 'No longer in your library' : k[0] === 's' ? `${t.title}, ${t.artist}` : `${t.name}, ${t.artist}`)}</span><button class="btn" data-ok="${esc(k)}">Allow</button></div>`; }).join('')}</div></section>` : ''}
    ${c.history?.length ? `<section class="group"><h2>History</h2><div class="list">${c.history.map(h => `<div class="li wide"><span>${new Date(h.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span><span>${[h.added && `${h.added} added`, h.moved && `${h.moved} moved`, h.removed && `${h.removed} removed`, h.failed && `${h.failed} failed`, h.noRoom && `${h.noRoom} didn't fit`, h.stopped && 'stopped early'].filter(Boolean).join(', ')}</span></div>`).join('')}</div></section>` : ''}</div></div>`);
  const ask = !j && choicesBox(p); if (ask) r.querySelector('.ask').append(ask);
  const pick = r.querySelector('.pick'), set = patch => api.updateDisc(d.serial, patch);
  if (sel) pick.append(pickBox('Artists', artists.map(a => ({ v: a.toLowerCase(), n: a })), c.artists, v => set({ artists: v })), pickBox('Albums', albums.map(a => ({ v: a.key, n: `${a.name}, ${a.artist}` })), c.albums, v => set({ albums: v })));
  pick.append(pickBox(sel ? 'Playlists' : 'Extra playlists', (sel ? lists() : Smart.BUILTIN).map(x => ({ v: x.id, n: x.name })), c.playlists, v => set({ playlists: v })));
  r.onclick = e => { const a = e.target.dataset.a; if (a === 'sync') api.sync(d.serial); if (a === 'stop') { api.stop(); e.target.disabled = true; } if (a === 'eject') api.eject(d.serial); if (a === 'covers') api.scanCovers(d.serial); if (a === 'nolrc') { api.stopLyrics(); e.target.disabled = true; } if (e.target.dataset.ok) set({ skip: c.skip.filter(k => k !== e.target.dataset.ok) }); if (a === 'more') menu(e, [...st.devices.filter(x => x !== d).map(x => [`Show ${x.cfg?.name || x.label || x.letter}`, () => go({ name: 'disc', id: x.serial })]), !j && ['Stop using this card (keeps its music)', () => api.forgetDisc(d.serial)]]); };
  r.addEventListener('change', e => { if (e.target.name === 'm') set({ mode: e.target.value }); if (e.target.dataset.o) set({ [e.target.dataset.o]: e.target.type === 'checkbox' ? e.target.checked : +e.target.value }); });
  redraw = () => { const f = st.finding, n = p?.noLyrics || 0; r.querySelector('#lf').textContent = f ? `Searching, ${f.done.toLocaleString()} of ${f.total.toLocaleString()} songs, ${f.found.toLocaleString()} found` : p ? (n ? `${count(n, 'song')} without lyrics` : 'Every song has lyrics') : ''; r.querySelector('.find .btn').hidden = !f;
    const k = st.job?.serial === d.serial ? st.job : null; r.querySelector('#ds').textContent = k ? progressText(k) + eta(k) : st.scan ? 'Checking your library…' : !p ? 'Checking…' : changes(p) ? todo(p) : 'Up to date'; r.querySelector('#df').textContent = k ? k.name || '' : p ? `${count(p.songs, 'song')}, ${size(p.total)} in this sync` : ''; };
  return r;
}

function statsView() {
  const heard = tracks.filter(plays), total = heard.reduce((n, t) => n + plays(t), 0), secs = heard.reduce((n, t) => n + plays(t) * t.duration, 0);
  if (!total) return el('<div class="empty"><h1>No plays yet</h1><p>Songs you play in DiscSync count here.</p></div>');
  const sum = f => { const m = new Map(); for (const t of heard) { const [k, name, sub, go] = f(t), x = m.get(k) || { name, sub, go, t, n: 0 }; x.n += plays(t); m.set(k, x); } return [...m.values()].sort((a, b) => b.n - a.n || cmp(a.name, b.name)).slice(0, 10); };
  const tops = [['Songs', sum(t => [t.sk, t.title, t.artist, t.key])], ['Artists', sum(t => [t.albumArtist.toLowerCase(), t.albumArtist, '', t.key])], ['Albums', sum(t => [t.key, t.album, t.albumArtist, t.key])]];
  const r = el(`<div class="scroll"><div class="page wide"><h1>Listening stats</h1><section class="group nums">${[[total.toLocaleString(), total === 1 ? 'play' : 'plays'], secs < 36000 ? [Math.round(secs / 60).toLocaleString(), 'minutes'] : [Math.round(secs / 3600).toLocaleString(), 'hours'], [heard.length.toLocaleString(), 'different songs'], [tracks.filter(isFav).length.toLocaleString(), 'favorites']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</section>
    <div class="tops">${tops.map(([h, l]) => `<section class="group"><h2>Top ${h.toLowerCase()}</h2>${l.map(x => `<button class="top" data-k="${esc(x.go)}"><img src="${artOf(x.t)}" alt="" loading="lazy"><span><b>${esc(x.name)}</b>${x.sub ? `<i>${esc(x.sub)}</i>` : ''}<u style="width:${x.n / l[0].n * 100}%"></u></span><em>${x.n.toLocaleString()}</em></button>`).join('')}</section>`).join('')}</div></div></div>`);
  r.onclick = e => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) go({ name: 'album', key: k, back: view }); }; return r;
}
function updateBox() {
  const u = st.update, b = (a, l, go) => `<button class="btn ${go ? 'go' : ''}" data-a="${a}">${l}</button>`, pct = Math.floor((u.done || 0) * 100);
  const [line, acts] = u.step === 'checking' ? ['Checking for updates…', ''] : u.step === 'downloading' ? [`Downloading ${u.next}, ${pct}%`, b('stopUpdate', 'Cancel')] : u.step === 'waiting' ? [`${u.next} installs when the sync is done`, b('stopUpdate', 'Cancel')]
    : u.step === 'installing' ? [`Installing ${u.next}. DiscSync will reopen.`, ''] : u.step === 'ready' ? [`Version ${u.next} is available`, b('releaseNotes', "What's new") + b('installUpdate', u.self ? 'Update and restart' : 'Download', true)] : [u.checked ? 'Up to date' : '', b('checkUpdate', 'Check for updates')];
  return `<div class="row"><span>DiscSync ${st.version}${line ? `<small>${line}</small>` : ''}</span>${acts}</div>${u.step === 'downloading' ? `<div class="bar"><i style="width:${pct}%;background:var(--accent)"></i></div>` : ''}${u.error ? `<p class="note" role="alert">${esc(u.error)}</p>` : ''}`;
}
function settingsView() {
  const hues = [20, 60, 110, 155, 200, 235, 290, 340], r = el(`<div class="scroll"><div class="page"><h1>Settings</h1><section class="group"><h2>Music folders</h2>${st.folders.map((f, i) => `<div class="row"><span>${esc(f)}${st.offline.includes(f) ? ' (not available)' : ''}</span><button class="btn" data-rm="${i}">Remove</button></div>`).join('')}<div class="acts" style="margin-top:8px"><button class="btn go" data-a="add">Add folder</button><button class="btn" data-a="scan">Check for new music</button></div></section>
    ${deviceSettings()}
    <section class="group"><h2>Appearance</h2><div class="f">${drop('theme', 'Light or dark', st.theme, [['system', `Same as ${OS.name}`], ['light', 'Light'], ['dark', 'Dark']])}</div><div class="hues"><b>App color</b><button class="chip ${st.color === 'cover' ? 'on' : ''}" data-c="cover">From the album that's playing</button>${hues.map(h => `<button class="sw ${st.color === h ? 'on' : ''}" data-c="${h}" style="background:oklch(.66 .14 ${h})" aria-label="Color ${h}"></button>`).join('')}</div></section>
    <section class="group"><h2>When the window is closed</h2><div class="f">${tick('tray', 'Keep DiscSync running', st.tray, `It stays ${OS.tray} and keeps syncing`)}${tick('login', 'Open DiscSync when I sign in', st.login, `Starts ${OS.tray}, without a window`)}${drop('notify', `Show ${OS.note || 'a'} notification after a sync`, st.notify, [['all', 'Every sync'], ['problems', 'Only if something fails'], ['off', 'Never']])}</div></section>
    <section class="group"><h2>Updates</h2><div id="updates">${updateBox()}</div><div class="f">${tick('updates', 'Check for updates automatically', st.updates)}</div></section>
    <section class="group"><h2>Backup</h2><p class="note" style="margin:0 0 12px">Playlists, favorites, play counts and settings. Not your music.</p><div class="acts"><button class="btn" data-a="backup">Save backup</button><button class="btn" data-a="restore">Restore</button></div></section>
    <section class="group"><h2>Shortcuts</h2>${[['Space', 'Play or pause'], ['Ctrl →', 'Next song'], ['Ctrl ←', 'Previous song'], ['Ctrl F', 'Search'], ['Ctrl L', 'Favorite this song'], ['Alt ←', 'Back']].map(k => `<div class="li wide"><span><kbd>${api.platform === 'darwin' ? k[0].replace('Ctrl', '⌘').replace('Alt', '⌥') : k[0]}</kbd></span><span>${k[1]}</span></div>`).join('')}</section></div></div>`);
  r.onclick = e => { const x = e.target.dataset; if (x.a === 'add') api.addFolder(); if (x.a === 'scan') api.rescan(); if (x.a === 'setup') setupOpen(); if (x.a === 'backup') api.backup(); if (x.a === 'restore') api.restore(); if (['checkUpdate', 'installUpdate', 'stopUpdate', 'releaseNotes'].includes(x.a)) api[x.a](); if (x.rm) api.removeFolder(st.folders[x.rm]); if (x.c) api.setOption('color', x.c === 'cover' ? 'cover' : +x.c); };
  r.onchange = e => { const o = e.target.dataset.o; if (o) api.setOption(o, ['theme', 'firmware', 'convert', 'notify'].includes(o) ? e.target.value : e.target.checked); }; return r;
}
function lyricsView() { const n = el('<div class="stage"></div>'); n.append(lyricsBox()); setTimeout(() => followLyrics(true)); return n; }
