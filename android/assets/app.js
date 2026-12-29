const $ = s => document.querySelector(s), esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ART = window.ART || 'https://art.invalid/', BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const size = b => b >= 1e12 ? (b / 1e12).toFixed(2) + ' TB' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 0 && b < 1e6 ? Math.ceil(b / 1e3) + ' KB' : Math.round(b / 1e6) + ' MB';
const count = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const fold = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), cmp = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const P = { disc: '<rect x="3.500" y="3.500" width="17" height="17" rx="3.500"/><circle cx="12" cy="12" r="5.500"/><circle cx="12" cy="12" r=".6"/>', albums: '<rect x="4" y="8" width="16" height="12" rx="2.500"/><path d="M6.500 5h11"/>', settings: '<path d="M4 8h9M18 8h2M4 16h2M11 16h9"/><circle cx="15.500" cy="8" r="2.500"/><circle cx="8.500" cy="16" r="2.500"/>', check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>' };
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const BODIES = [['black', 'Black', '#4a4b4f', 265, .45], ['blue', 'Blue', '#76c4c9', 205, 1], ['pink', 'Pink', '#e8acaf', 12, 1], ['white', 'White', '#eef0f2', 245, .6]];

let st = null, albums = [], rev = '', tab = 'disc', step = 0, query = '', sheet = null, noteN = null, drawn = '';
const body = () => BODIES.find(b => b[0] === st.body) || BODIES[1], fw = () => Firmware.get(st.firmware) || Firmware.get('unsure');
const img = a => `<img class="art" src="${ART}${a.art}" alt="" loading="lazy" draggable="false">`;
document.addEventListener('error', e => { if (e.target.matches?.('img')) e.target.src = BLANK; }, true);
const coming = () => albums.filter(a => a.on && a.have < a.songs.length).sort((a, b) => b.added - a.added);
const face = () => (st.job && coming()[0]) || [...albums].sort((a, b) => b.added - a.added)[0];
const device = (pct, off) => { const a = face(); return `<div class="dev ${off ? 'off' : ''}"><img src="disc-${body()[0]}.png" alt="" draggable="false"><div class="face">${a ? `<img src="${ART}${a.art}" alt="" draggable="false">` : ''}</div>${pct == null ? '' : `<svg viewBox="0 0 765 765" aria-hidden="true"><circle cx="377" cy="386" r="282" pathLength="100" style="stroke-dasharray:${pct} 100"/></svg>`}</div>`; };
const check = (on, attrs, label, inner) => `<button role="switch" aria-checked="${!!on}" ${attrs} ${label ? `aria-label="${esc(label)}"` : ''}>${inner}</button>`;
const colors = () => `<div class="colors" role="radiogroup" aria-label="Disc color">${BODIES.map(([v, n, c]) => `<button role="radio" aria-checked="${st.body === v}" data-set="body" data-v="${v}"><i style="background:${c}"></i>${n}</button>`).join('')}</div>`;
const firmwares = () => `<div class="opts" role="radiogroup" aria-label="Firmware">${Firmware.LIST.map(f => `<button class="opt" role="radio" aria-checked="${st.firmware === f.id}" data-set="firmware" data-v="${f.id}">${esc(f.name)}${icon('check')}</button>`).join('')}</div>`;

// ---- Setup

const STEPS = [
  { ok: () => st.body, html: () => `<h1>Pick your color</h1>${colors()}` },
  { firm: true, ok: () => st.firmware, html: () => `<h1>What's running on your Disc?</h1>${firmwares()}<p class="dim" style="margin-top:14px">Never changed it? Pick FiiO stock.</p>` },
  { ok: () => st.folder, html: () => `<h1>Where is your music?</h1>${st.folder ? `<div class="place"><span><b>${esc(st.folder)}</b><small>${st.scan ? reading() : `${count(st.songs, 'song')} found`}</small></span>${st.scan ? '' : icon('check')}</div>` : ''}<button class="btn ${st.folder ? '' : 'go'} wide" data-do="pickMusic">${st.folder ? 'Choose another folder' : 'Choose folder'}</button><p class="dim" style="margin-top:14px">DiscSync can't change these files. Songs saved inside streaming apps can't be copied.</p>` },
  { ok: () => true, last: true, html: () => `<h1>Connect your Disc</h1><ol class="how"><li>Plug it into your phone with a USB-C data cable.</li><li>${esc(fw().connect)}</li><li>Choose it here, then tap Use this folder. If Android won't allow the whole Disc, open its Music folder first.</li></ol>${st.disc ? `<div class="place"><span><b>${esc(st.disc)}</b><small>${st.connected ? (st.size ? `${size(st.free)} free of ${size(st.size)}` : 'Connected') : 'Not connected'}</small></span>${st.connected ? icon('check') : ''}</div>` : ''}<button class="btn ${st.disc ? '' : 'go'} wide" data-do="pickDisc">${st.disc ? 'Choose another' : 'Choose Disc'}</button>` },
];
const reading = () => st.scan.total ? `Reading ${st.scan.done.toLocaleString()} of ${st.scan.total.toLocaleString()} songs` : 'Looking for music';
function setupView() {
  const s = STEPS[step];
  return `<div class="setup"><div class="stage ${s.firm ? 'firm' : ''}">${device()}</div><div class="body">${s.html()}</div><div class="foot"><button class="btn ${s.last && !st.disc ? '' : 'go'} wide" data-do="next" ${s.ok() ? '' : 'disabled'}>${s.last ? (st.disc ? 'Open DiscSync' : "I'll do this later") : 'Continue'}</button></div></div>`;
}

// ---- Pages

function discView() {
  const p = st.plan, j = st.job, there = albums.reduce((n, a) => n + a.have, 0), next = coming(); let pct = null, title, text = '', go = '', file = false;
  if (j) { pct = j.totalBytes ? Math.min(100, j.bytes / j.totalBytes * 100) : 0; title = `Syncing ${Math.round(pct)}%`; text = j.name; file = true; go = '<button class="btn wide" data-do="stop">Stop</button>'; }
  else if (!st.folder) { title = 'Choose your music'; text = 'Pick the folder on this phone that has your songs.'; go = '<button class="btn go wide" data-do="pickMusic">Choose folder</button>'; }
  else if (!st.disc) { title = 'Connect your Disc'; text = `Plug it in with a USB-C data cable. ${fw().connect}`; go = '<button class="btn go wide" data-do="pickDisc">Choose Disc</button>'; }
  else if (st.scan && !st.ready) { title = 'Reading your music'; text = st.scan.total ? `${st.scan.done.toLocaleString()} of ${st.scan.total.toLocaleString()} songs` : 'Looking for music'; }
  else if (!st.connected) { title = 'Disc not connected'; text = `Plug it in with a USB-C data cable. ${fw().connect}`; go = '<button class="btn wide" data-do="rescan">Check again</button>'; }
  else if (!p) { title = 'Checking your Disc'; }
  else if (p.files + p.remove) { title = p.songs ? `${count(p.songs, 'song')} to add` : p.files ? `${count(p.files, 'file')} to add` : `${count(p.remove, 'file')} to remove`; text = [p.files && size(p.bytes), p.songs + p.files && p.remove && `${count(p.remove, 'file')} to remove`].filter(Boolean).join(', '); go = '<button class="btn go wide" data-do="sync">Sync</button>'; }
  else { title = st.songs ? 'Up to date' : 'No music found'; text = st.songs ? `${count(there, 'song')} on your Disc` : 'Choose another folder in Settings.'; }
  const used = st.size ? (st.size - st.free) / st.size * 100 : 0, add = st.size && p ? Math.min(100 - used, p.bytes / st.size * 100) : 0, short = st.size && p && p.bytes > st.free - 629145600;
  return `<div class="stage">${device(pct, !j && !st.connected)}<h1>${title}</h1>${text ? `<p class="${file ? 'file' : ''}">${esc(text)}</p>` : ''}${go}</div>
    ${st.connected && st.size ? `<div class="room"><div class="bar" role="img" aria-label="${Math.round(used)}% full"><i style="width:${used}%"></i>${add > 0 ? `<i class="new" style="width:${add}%"></i>` : ''}</div><p><span>${size(st.free)} free</span><span class="dim">${size(st.size)}</span></p></div>` : ''}
    ${short && !j ? `<div class="tip"><p class="warn">Not everything fits. The newest songs go first.</p><button class="btn" data-tab="albums">Pick albums</button></div>` : ''}
    ${p?.unplayable ? `<div class="tip"><p class="warn">${count(p.unplayable, 'song')} left out. ${esc(fw().id === 'unsure' ? 'Some firmware' : fw().name)} can't play ${p.unplayable === 1 ? 'its format' : 'their formats'}.</p></div>` : ''}
    ${st.connected && !j && p && !(p.files + p.remove) && st.songs ? `<div class="tip"><p>Eject before you unplug. ${esc(fw().after)}</p><button class="btn" data-do="eject">Eject</button></div>` : ''}
    ${next.length && st.disc && st.connected ? `<div class="row-h"><h2>${j ? 'On the way' : 'New for your Disc'}</h2><span class="dim">${count(next.length, 'album')}</span></div><div class="strip">${next.slice(0, 20).map(a => tile(a, false)).join('')}</div>` : ''}`;
}
const tile = (a, pick) => `<div class="alb ${a.on ? '' : 'no'}"><button data-album="${esc(a.key)}">${img(a)}<b>${esc(a.name)}</b><small>${esc(a.artist)}</small></button>${pick ? check(a.on, `class="tick" data-pick="${esc(a.key)}"`, `Sync ${a.name}`, `<i>${icon('check')}</i>`) : ''}</div>`;
function albumsView() {
  const q = fold(query.trim()), list = q ? albums.filter(a => a.find.includes(q)) : albums, on = albums.filter(a => a.on);
  return `<div class="top"><h1>Albums</h1><input class="find" type="search" placeholder="Search albums and songs" aria-label="Search" value="${esc(query)}"><div class="seg"><button data-set="all" data-v="true" class="${st.all ? 'on' : ''}" aria-pressed="${st.all}">Everything</button><button data-set="all" data-v="false" class="${st.all ? '' : 'on'}" aria-pressed="${!st.all}">Only what I pick</button></div></div>
    <p class="dim" style="margin:2px 0 12px">${count(on.length, 'album')} selected, ${size(on.reduce((n, a) => n + a.size, 0))}</p>
    ${list.length ? `<div class="grid">${list.map(a => tile(a, true)).join('')}</div>` : `<div class="none"><h2>${q ? 'Nothing found' : 'No albums yet'}</h2>${q ? '' : `<button class="btn go" data-do="pickMusic">Choose folder</button>`}</div>`}`;
}
const line = (title, sub, attrs, end) => `<button class="line" ${attrs}><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><em>${end}</em></button>`;
const toggle = (k, title, sub) => check(st[k], `class="line" data-set="${k}" data-v="${!st[k]}"`, '', `<span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><i class="sw"></i>`);
function settingsView() {
  return `<div class="set"><h1>Settings</h1><h2>Your Disc</h2>${colors()}
    ${line(st.disc || 'No Disc chosen', st.disc ? (st.connected ? 'Connected' : 'Not connected') : '', 'data-do="pickDisc"', st.disc ? 'Change' : 'Choose')}${line('Firmware', fw().name, 'data-sheet="firmware"', 'Change')}
    <h2>Music</h2>${line(st.folder || 'No folder chosen', st.scan ? reading() : st.folder ? `${count(st.songs, 'song')}, ${size(st.bytes)}. Never changed by DiscSync.` : '', 'data-do="pickMusic"', st.folder ? 'Change' : 'Choose')}${st.folder ? line('Look for new music', '', 'data-do="rescan"', 'Check') : ''}
    <h2>Syncing</h2>${toggle('auto', 'Sync when connected', 'While DiscSync is open')}${toggle('lyrics', 'Copy lyrics', '.lrc and .txt files beside your songs')}${toggle('covers', 'Copy cover images', 'cover.jpg and folder.jpg')}${toggle('remove', 'Remove from Disc', "Songs you delete here or don't select. Only ones this phone copied.")}
    <p class="dim" style="margin-top:28px">DiscSync for Android, beta</p></div>`;
}
function sheetView() {
  if (sheet === 'firmware') return `<h2>Firmware</h2>${firmwares()}`;
  const a = albums.find(x => x.key === sheet); if (!a) return '';
  const songs = [...a.songs].sort((x, y) => x.disc - y.disc || x.track - y.track || cmp(x.title, y.title));
  return `<header>${img(a)}<div><h2>${esc(a.name)}</h2><p>${esc(a.artist)}${a.year ? `, ${a.year}` : ''}</p><p>${count(songs.length, 'song')}, ${size(a.size)}</p></div></header>${check(a.on, `class="line" data-pick="${esc(a.key)}"`, '', `<span><b>Sync this album</b><small>${a.have === songs.length ? 'On your Disc' : a.have ? `${a.have} of ${songs.length} on your Disc` : 'Not on your Disc'}</small></span><i class="sw"></i>`)}
    <ol>${songs.map((s, i) => `<li><i>${s.track || i + 1}</i><span>${esc(s.title)}</span>${s.have ? icon('check') : ''}</li>`).join('')}</ol>`;
}

// ---- Drawing

let tinted = '';
function rgb(css) { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = css; c.fillRect(0, 0, 1, 1); const d = c.getImageData(0, 0, 1, 1).data; return d[0] << 16 | d[1] << 8 | d[2]; }
function paint() {
  const [, , , h, k] = body(), r = document.documentElement.style; r.setProperty('--h', h); r.setProperty('--k', k);
  const of = e => getComputedStyle(e).backgroundColor, page = of(document.body), top = $('.stage') ? of($('.stage')) : page, end = $('#nav').hidden ? page : of($('#nav')); // the strips behind the phone's own bars
  if (top + end !== tinted) { tinted = top + end; phone.tint(rgb(top), rgb(end)); }
}
function render(force) {
  if (!st) return;
  const open = !st.setup, html = open ? setupView() : { disc: discView, albums: albumsView, settings: settingsView }[tab](), at = open ? 'setup' + step : tab, m = $('#main');
  if (html !== drawn || force) {
    const f = document.activeElement, keep = f?.classList?.contains('find') && [f.selectionStart, f.selectionEnd], y = m.dataset.at === at ? m.scrollTop : 0, x = $('.strip')?.scrollLeft;
    m.innerHTML = drawn = html; drawn = html; m.dataset.at = at; m.scrollTop = y; if (x && $('.strip')) $('.strip').scrollLeft = x;
    if (keep && $('.find')) { $('.find').focus(); $('.find').setSelectionRange(...keep); }
  }
  $('#nav').hidden = open; const nav = [['disc', 'Disc'], ['albums', 'Albums'], ['settings', 'Settings']].map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}>${icon(k)}${n}</button>`).join(''); if ($('#nav').dataset.at !== tab) { $('#nav').innerHTML = nav; $('#nav').dataset.at = tab; }
  const s = sheet && sheetView(), box = $('#sheet'); $('#veil').hidden = box.hidden = !s;
  if (s && box.dataset.html !== s) { const y = box.querySelector('ol')?.scrollTop || 0; box.innerHTML = box.dataset.html = s; const l = box.querySelector('ol'); if (l) l.scrollTop = y; } else if (!s) box.dataset.html = '';
  paint();
}
let toastT; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 4500); }
function load() { albums = JSON.parse(phone.albums()); for (const a of albums) a.find = fold(`${a.name} ${a.artist} ${a.songs.map(s => `${s.title} ${s.artist}`).join(' ')}`); albums.sort((a, b) => cmp(a.artist, b.artist) || a.year - b.year || cmp(a.name, b.name)); }
function onState(s) {
  const first = !st; st = s; if (s.rev !== rev) { rev = s.rev; load(); }
  if (first && !s.setup) step = !s.body ? 0 : !s.firmware ? 1 : !s.folder ? 2 : 3;
  if (s.note && s.note.n !== noteN && noteN !== null) toast(s.note.text); noteN = s.note?.n || 0;
  render();
}
function back() { // the phone's back button; false closes the app
  if (sheet) { sheet = null; render(); return true; }
  if (!st?.setup) { if (step > 0) { step--; render(); return true; } return false; }
  if (tab !== 'disc') { tab = 'disc'; render(); return true; } return false;
}
document.addEventListener('click', e => {
  if (e.target.id === 'veil') return back();
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset;
  if (d.tab) { tab = d.tab; render(); }
  else if (d.set) { const v = d.v === 'true' ? true : d.v === 'false' ? false : d.v; st[d.set] = v; phone.option(d.set, JSON.stringify(v)); if (sheet === 'firmware') sheet = null; render(); }
  else if (d.pick) { const a = albums.find(x => x.key === d.pick); a.on = !a.on; phone.album(a.key, a.on); render(); }
  else if (d.album) { sheet = d.album; render(); }
  else if (d.sheet) { sheet = d.sheet; render(); }
  else if (d.do === 'next') { if (step === STEPS.length - 1) { st.setup = true; phone.option('setup', 'true'); } else step++; render(); }
  else if (d.do) phone[d.do]();
});
document.addEventListener('input', e => { if (e.target.matches('.find')) { query = e.target.value; render(); } });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => st && paint());
onState(JSON.parse(phone.state()));
