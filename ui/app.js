const NAV = [['home', 'Home'], ['albums', 'Albums'], ['artists', 'Artists'], ['songs', 'Songs'], ['playlists', 'Playlists'], ['tidy', 'Tidy'], ['disc', 'Disc'], ['settings', 'Settings']];
const VIEWS = { home: homeView, albums: albumsView, artists: artistsView, songs: songsView, playlists: playlistsView, disc: discView, settings: settingsView, album: albumView, tidy: tidyView, stats: statsView, lyrics: lyricsView };
const trail = [];
function go(v) { if (JSON.stringify(v) !== JSON.stringify(view)) trail.push(view); if (trail.length > 50) trail.shift(); view = v; sel.clear(); anchor = -1; nav(); render(true); }
function nav() { const top = view.name === 'album' ? 'albums' : view.name; $('#nav').innerHTML = NAV.map(([k, l]) => `<button data-v="${k}" class="${k === top ? 'on' : ''}" ${k === top ? 'aria-current="page"' : ''}>${l}</button>`).join(''); $('#big').classList.toggle('on', view.name === 'lyrics'); }
$('#nav').onclick = e => { if (e.target.dataset.v) go({ name: e.target.dataset.v }); };

function dock() {
  const d = disc() || st.devices[0], j = st.job, box = $('#dock'); let title = 'No Disc connected', line = st.scan ? (st.scan.total ? `Reading music, ${st.scan.done.toLocaleString()} of ${st.scan.total.toLocaleString()}` : 'Checking your music') : 'Plug it in to sync', btn = '', bar = '';
  if (d) {
    title = d.cfg?.name || d.label || 'New card'; const p = d.pending, music = Math.min(d.musicBytes, d.size - d.free);
    if (j) { line = progressText(j); btn = '<button class="btn" data-a="stop">Stop</button>'; bar = `<i style="width:${(j.totalBytes ? j.bytes / j.totalBytes : j.step / (j.total || 1)) * 100 || 0}%;background:var(--accent)"></i>`; }
    else if (!d.cfg) { line = 'Set it up to start syncing'; btn = '<button class="btn go" data-a="open">Set up</button>'; }
    else { if (!st.scan) line = changes(p) ? todo(p) : p ? 'Up to date' : 'Checking'; btn = changes(p) && !st.scan ? '<button class="btn go" data-a="sync">Sync</button>' : '<button class="btn" data-a="eject">Eject</button>'; bar = `<i style="width:${music / d.size * 100}%;background:var(--accent)"></i><i style="width:${(d.size - d.free - music) / d.size * 100}%;background:var(--dim)"></i>`; }
  }
  const html = `<div><b>${esc(title)}</b><span>${esc(line)}</span></div>${btn}${bar ? `<div class="bar">${bar}</div>` : ''}`; if (box.dataset.h !== html) { box.dataset.h = html; box.innerHTML = html; }
}
$('#dock').onclick = e => { const a = e.target.dataset.a, d = disc(); if (a === 'stop') api.stop(); else if (a === 'sync') api.sync(d.serial); else if (a === 'eject') api.eject(d.serial); else go({ name: 'disc' }); };

function render(fresh) {
  const old = $('#main').firstElementChild, id = JSON.stringify({ ...view, back: 0 }), keep = !fresh && old?.dataset.view === id ? [old, ...old.querySelectorAll('.rows,.scroll,.alist,.list')].map(x => x.scrollTop) : null;
  redraw = () => {}; visible = []; let n;
  if (!['disc', 'settings'].includes(view.name) && !st.folders.length) { n = el('<div class="empty"><h1>Where is your music?</h1><button class="btn go">Choose folder</button></div>'); n.querySelector('button').onclick = () => api.addFolder(); }
  else if (!['disc', 'settings'].includes(view.name) && !tracks.length) n = el(`<div class="empty"><h1>${st.scan ? 'Reading your music…' : 'No music found'}</h1></div>`);
  else { if (view.name === 'album' && !albumBy.has(view.key)) view = { name: 'albums' }; n = VIEWS[view.name](); }
  n.dataset.view = JSON.stringify({ ...view, back: 0 }); $('#main').replaceChildren(n);
  if (keep) [n, ...n.querySelectorAll('.rows,.scroll,.alist,.list')].forEach((x, i) => x.scrollTop = keep[i] || 0);
  redraw(); if (view.name === 'artists') n.firstChild.onscroll?.();
}

$('#search').oninput = e => { query = e.target.value; if (['albums', 'artists', 'songs', 'playlists', 'tidy'].includes(view.name)) render(true); else if (query) go({ name: 'songs' }); };
addEventListener('keydown', e => {
  if (setupAt >= 0) return;
  const typing = e.target.closest?.('input:not([type=checkbox]):not([type=radio]):not([type=range]),select');
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); $('#search').select(); }
  if ((e.ctrlKey || e.metaKey) && e.key === 'l') { e.preventDefault(); if (playing()) like([playing()]); }
  if (e.key === 'Escape') { if (!$('#menu').hidden) $('#menu').hidden = true; else if (view.name === 'lyrics') $('#big').click(); }
  if (typing) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') step(1); if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') step(-1);
  if (e.altKey && e.key === 'ArrowLeft') back();
  if (e.key === ' ' && !e.target.closest('button,input')) { e.preventDefault(); toggle(); }
});
function back() { const v = trail.pop(); if (v) { view = v; sel.clear(); nav(); render(true); } }
addEventListener('mouseup', e => { if (e.button === 3) back(); });

let lastNote = -1, shape = '';
function showUpdate() {
  const u = st.update, up = $('#up'), box = $('#updates'); up.hidden = u.step !== 'ready'; up.title = `Update to ${u.next}`;
  if (box) { const h = updateBox(); if (box.dataset.h !== h) { box.dataset.h = h; box.innerHTML = h; } }
}
$('#up').onclick = () => { go({ name: 'settings' }); $('#updates').scrollIntoView({ block: 'center' }); };
function apply(s) {
  const recolor = s.color !== st.color; st = s; onDisc = new Set(s.devices.flatMap(d => d.onDisc)); dock();
  const body = `disc-${s.body || 'blue'}.png`; if ($('#shell').getAttribute('src') !== body) $('#shell').src = body;
  if (recolor) $('#cover').complete && $('#cover').naturalWidth ? tint() : s.color !== 'cover' && paintHue(s.color, 1);
  if (lastNote < 0 && (!s.note || Date.now() - s.note.at > 8000)) lastNote = s.note?.at || 0; // an old message, from before this window opened
  if (s.note && s.note.at !== lastNote) { lastNote = s.note.at; toast(s.note.text); }
  // Rebuild the page only when something it shows has changed, so typing and scrolling aren't disturbed.
  const now = JSON.stringify([s.body, s.firmware, s.convert, s.folders, s.offline, s.tray, s.login, s.updates, s.notify, s.theme, s.color, view.name === 'disc' && [!!s.job, !!s.scan, !!s.finding], !tracks.length && !!s.scan, s.playlists, onDisc.size, view.name === 'disc' ? s.devices.map(d => ({ ...d, onDisc: 0 })) : s.devices.map(d => [d.serial, d.cfg?.mode, d.cfg?.albums, d.cfg?.artists, d.cfg?.playlists])]);
  if (now !== shape && !$('#main input:focus:not([type=checkbox]):not([type=radio])')) { shape = now; render(); } else redraw();
  showUpdate(); setupState();
}
api.on('state', apply);
api.on('tracks', l => { index(l); deck(); if (setupAt >= 0) drawSetup(); if (view.name !== 'lyrics' && !$('#main form')) render(); });
api.on('stats', s => { stats = s; deck(); render(); });
api.on('progress', p => { if (st.job) { st.job = p; dock(); if (view.name === 'disc') redraw(); } });
(async () => {
  nav(); stats = await api.stats(); index(await api.tracks());
  try { const l = JSON.parse(localStorage.last || 'null'); if (l) { queue = l.q.filter(i => byId.has(i)); order = [...queue]; qi = queue.indexOf(l.id); if (qi >= 0) { const at = +localStorage.at || 0; load(false); if (at) audio.addEventListener('loadedmetadata', () => { audio.currentTime = at; }, { once: true }); } } } catch {}
  apply(await api.state()); deck(); panel();
})();
