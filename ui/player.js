const audio = new Audio();
let queue = [], qi = -1, shuffled = localStorage.shuffle === '1', repeat = localStorage.repeat || 'off', tab = localStorage.tab || 'lyrics', counted = false, lyr = null;
const playing = () => byId.get(queue[qi]);
const mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

let order = []; // the queue before shuffling, so shuffle can be turned off again
function play(ids, i) {
  order = [...ids];
  if (shuffled) { queue = [ids[i], ...mix(ids.filter((_, k) => k !== i))]; qi = 0; } else { queue = [...ids]; qi = i; }
  load();
}
function playShuffled(ids) { if (!ids.length) return; shuffled = true; localStorage.shuffle = '1'; play(ids, Math.floor(Math.random() * ids.length)); }
function enqueue(ids, next) { if (qi < 0) return play(ids, 0); queue.splice(next ? qi + 1 : queue.length, 0, ...ids); order.push(...ids); toast(next ? 'Playing next' : 'Added to queue'); panel(); }
function load(start = true) {
  const t = playing(); counted = false; lyr = null;
  if (!t) { audio.pause(); audio.removeAttribute('src'); qi = -1; queue = []; }
  else { audio.src = `media://audio/${t.id}`; if (start) audio.play().catch(() => {}); remember(); api.lyrics(t.id).then(x => { if (playing()?.id === t.id) { lyr = parseLyrics(x); panel(); if (view.name === 'lyrics') render(); } }); }
  deck(); panel(); redraw(); if (view.name === 'lyrics') render();
  if (t && 'mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: t.album });
}
const remember = () => { localStorage.last = JSON.stringify({ q: queue.slice(Math.max(0, qi - 20), qi + 300), id: queue[qi] }); };
function step(n, auto) {
  if (qi < 0) return;
  if (n < 0 && audio.currentTime > 3) { audio.currentTime = 0; return; }
  if (auto && repeat === 'one') { audio.currentTime = 0; counted = false; audio.play(); return; }
  if (qi + n >= queue.length) { if (repeat === 'all') { qi = 0; load(); } else if (auto) { audio.currentTime = 0; } return; }
  qi = Math.max(0, qi + n); load();
}
audio.onended = () => { if (sleepAt === 'end') { setSleep(null); toast('Sleep timer finished'); return; } step(1, true); };
// ---------- sleep timer ----------
let sleepAt = null, sleepT;
function setSleep(v) {
  sleepAt = v === 'end' || v === null ? v : Date.now() + v * 60000; clearInterval(sleepT);
  if (sleepAt && sleepAt !== 'end') sleepT = setInterval(() => { if (Date.now() >= sleepAt) { audio.pause(); setSleep(null); toast('Sleep timer finished'); } else sleepTell(); }, 1000);
  sleepTell();
}
function sleepTell() { const b = $('#sleep'), n = sleepAt === 'end' ? 'Stops after this song' : sleepAt ? `Stops in ${Math.max(1, Math.ceil((sleepAt - Date.now()) / 60000))} min` : 'Sleep timer'; b.classList.toggle('on', !!sleepAt); b.title = n; b.setAttribute('aria-label', n); }
audio.onerror = () => { if (playing() && audio.src) toast(`Can't play ${playing().ext} files here`); };
const toggle = () => { if (qi >= 0) audio.paused ? audio.play().catch(() => {}) : audio.pause(); else if (visible.length) play(visible.map(t => t.id), 0); else if (tracks.length) playShuffled(tracks.map(t => t.id)); };
audio.onplay = audio.onpause = () => { api.sound(!audio.paused); if (qi >= 0) localStorage.at = audio.currentTime; const n = audio.paused ? 'play' : 'pause'; $('#play').innerHTML = $('#faceIcon').innerHTML = icon(n); for (const b of ['#play', '#face']) $(b).setAttribute('aria-label', audio.paused ? 'Play' : 'Pause'); };
const length = () => Number.isFinite(audio.duration) ? audio.duration : playing()?.duration || 0;
audio.ontimeupdate = () => {
  const d = length(), f = d ? Math.min(1, audio.currentTime / d) : 0;
  if (dragAt === null) ring(f);
  if (qi >= 0) { $('#tNow').textContent = time(dragAt === null ? audio.currentTime : dragAt * d); $('#tEnd').textContent = time(d); }
  // Counts as a play after half the song or four minutes.
  if (!counted && d && (audio.currentTime > d / 2 || audio.currentTime > 240)) { counted = true; const s = stats[playing().sk] ||= {}; s.plays = (s.plays || 0) + 1; s.last = Date.now(); api.played(playing().sk); }
  followLyrics();
};

// ---------- ring ----------
let dragAt = null;
function ring(f) { $('#ring .fill').style.strokeDasharray = `${f * 100} 100`; $('#ring .knob').style.transform = `rotate(${f * 360}deg)`; $('#ring').setAttribute('aria-valuenow', Math.round(f * 100)); $('#ring').setAttribute('aria-valuetext', time(f * length())); }
const angle = e => { const r = $('#ring').getBoundingClientRect(), a = Math.atan2(e.clientX - r.left - r.width / 2, -(e.clientY - r.top - r.height / 2)) / (2 * Math.PI); return a < 0 ? a + 1 : a; };
$('#ring').onpointerdown = e => { if (qi < 0) return; dragAt = angle(e); ring(dragAt); e.currentTarget.setPointerCapture(e.pointerId); };
$('#ring').onpointermove = e => { if (dragAt === null) return; const a = angle(e); if (Math.abs(a - dragAt) > 0.5) return; dragAt = a; ring(a); $('#tNow').textContent = time(a * length()); }; // can't slip past 12 o'clock
$('#ring').onpointerup = $('#ring').onpointercancel = () => { if (dragAt !== null) { audio.currentTime = dragAt * length(); dragAt = null; } };
$('#ring').onkeydown = e => { const n = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key]; if (n && qi >= 0) { e.preventDefault(); e.stopPropagation(); audio.currentTime = Math.max(0, Math.min(length() - 1, audio.currentTime + n)); } };

// ---------- controls ----------
$('#play').onclick = $('#face').onclick = toggle; $('#prev').innerHTML = icon('prev'); $('#next').innerHTML = icon('next'); $('#shuffle').innerHTML = icon('shuffle'); $('#like').innerHTML = icon('heart'); $('#big').innerHTML = icon('big'); $('#sleep').innerHTML = icon('moon'); audio.onpause();
$('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1); $('#like').onclick = () => { if (playing()) like([playing()]); };
$('#sleep').onclick = e => menu(e, [sleepAt && ['Turn off sleep timer', () => setSleep(null)], sleepAt && '-', ...[15, 30, 45, 60, 90].map(m => [`${m} minutes`, () => { setSleep(m); toast(`Music stops in ${m} minutes`); }]), ['End of this song', () => { setSleep('end'); toast('Music stops after this song'); }]]);
$('#big').onclick = () => go(view.name === 'lyrics' ? view.back || { name: 'home' } : { name: 'lyrics', back: view });
$('#shuffle').onclick = () => {
  shuffled = !shuffled; localStorage.shuffle = shuffled ? '1' : '0'; const now = queue[qi];
  if (qi >= 0) { if (shuffled) { queue = [now, ...mix(queue.filter((_, k) => k !== qi))]; qi = 0; } else { queue = [...order]; qi = Math.max(0, queue.indexOf(now)); } }
  deck(); panel();
};
$('#repeat').onclick = () => { repeat = { off: 'all', all: 'one', one: 'off' }[repeat]; localStorage.repeat = repeat; deck(); };
const fill = r => r.style.setProperty('--p', r.value * 100 + '%');
audio.volume = +(localStorage.vol ?? 0.8); $('#vol').value = audio.volume; fill($('#vol')); $('#vol').oninput = e => { audio.volume = localStorage.vol = e.target.value; fill(e.target); };
if ('mediaSession' in navigator) for (const [k, f] of Object.entries({ play: toggle, pause: toggle, nexttrack: () => step(1), previoustrack: () => step(-1) })) navigator.mediaSession.setActionHandler(k, f);

// ---------- the deck ----------
let shown;
function deck() {
  const t = playing() || (albums.length ? [...albums].sort((a, b) => b.added - a.added)[0].tracks[0] : null), on = !!playing();
  $('#ring').classList.toggle('off', !on); if (!on) { $('#tNow').textContent = $('#tEnd').textContent = ''; }
  $('#title').textContent = on ? t.title : 'Nothing playing'; $('#artist').textContent = on ? t.artist : tracks.length ? count(tracks.length, 'song') : '';
  $('#like').classList.toggle('on', on && isFav(t)); $('#shuffle').classList.toggle('on', shuffled); $('#shuffle').setAttribute('aria-pressed', shuffled);
  $('#repeat').innerHTML = icon(repeat === 'one' ? 'one' : 'repeat'); $('#repeat').classList.toggle('on', repeat !== 'off'); $('#repeat').title = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one' }[repeat];
  const src = t ? artOf(t) : ''; if (src !== shown) { shown = src; const c = $('#cover'); if (src) c.src = src; else c.removeAttribute('src'); }
}
$('#cover').onload = e => { e.target.classList.remove('off'); tint(); };
$('#cover').onerror = e => { e.target.classList.add('off'); paintHue(235, .5); };
const paintHue = (h, k) => { document.documentElement.style.setProperty('--h', h); document.documentElement.style.setProperty('--k', k); };
// Find the cover's strongest hue by weighing small pixels by how colourful they are.
function tint() {
  if (st.color !== 'cover' && st.color !== undefined) return paintHue(st.color, 1);
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d', { willReadFrequently: true });
  let d; try { x.drawImage($('#cover'), 0, 0, 32, 32); d = x.getImageData(0, 0, 32, 32).data; } catch { return; }
  const bins = Array.from({ length: 24 }, () => [0, 0, 0]), lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; let total = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, g, b] = [lin(d[i]), lin(d[i + 1]), lin(d[i + 2])], l = Math.cbrt(.4122 * r + .5363 * g + .0815 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
    const A = 1.978 * l - 2.4286 * m + .4506 * s, B = .0259 * l + .7828 * m - .8087 * s, ch = Math.hypot(A, B); total += ch;
    const n = bins[Math.floor(((Math.atan2(B, A) / (2 * Math.PI) + 1) % 1) * 24) % 24], w = ch * ch; n[0] += w; n[1] += A * w; n[2] += B * w;
  }
  const best = bins.sort((p, q) => q[0] - p[0])[0], mean = total / 1024;
  paintHue(Math.round((Math.atan2(best[2], best[1]) * 180 / Math.PI + 360) % 360), mean < .012 ? .08 : Math.min(1.15, .45 + mean * 7).toFixed(2));
}

// ---------- lyrics and queue ----------
function parseLyrics(text) {
  const lines = [], plain = [], off = +(/\[offset:\s*([+-]?\d+)/i.exec(text)?.[1] || 0) / 1000;
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)], words = raw.replace(/\[[^\]]*\d:[^\]]*\]|<\d[^>]*>|^\[[a-z#]+:.*\]$/gi, '').trim();
    if (stamps.length) for (const m of stamps) lines.push({ t: +m[1] * 60 + +m[2].replace(':', '.') - off, words });
    else if (!/^\[[a-z#]+:/i.test(raw)) plain.push(raw.trim());
  }
  lines.sort((a, b) => a.t - b.t);
  return lines.length > 1 ? { sync: true, lines } : { sync: false, lines: plain.join('\n').trim() ? plain.map(words => ({ words })) : [] };
}
function lyricsBox() {
  if (!lyr?.lines.length) return el(`<p class="none">${!playing() ? 'Play something to see lyrics.' : lyr ? 'No lyrics for this song.' : ''}</p>`);
  const b = el(`<div class="ly ${lyr.sync ? 'sync' : ''}">${lyr.lines.map((l, i) => `<p data-i="${i}">${esc(l.words) || (lyr.sync ? '♪' : '&nbsp;')}</p>`).join('')}</div>`);
  if (lyr.sync) b.onclick = e => { const p = e.target.closest('p'); if (p) { audio.currentTime = Math.max(0, lyr.lines[p.dataset.i].t); audio.play().catch(() => {}); } };
  return b;
}
let userScroll = 0; for (const s of ['#panel', '#main']) $(s).addEventListener('wheel', () => userScroll = Date.now(), { passive: true });
function followLyrics(force) {
  if (!lyr?.sync) return; let i = -1; const at = audio.currentTime + .15; while (i + 1 < lyr.lines.length && lyr.lines[i + 1].t <= at) i++;
  for (const b of document.querySelectorAll('.ly.sync')) {
    if (+b.dataset.at === i && !force) continue; b.dataset.at = i; b.querySelector('.now')?.classList.remove('now'); const p = b.children[Math.max(0, i)]; if (i >= 0) p.classList.add('now');
    if (Date.now() - userScroll < 4000 && !force) continue; const s = b.closest('#panel, .stage'); if (!s) continue;
    s.scrollTo({ top: p.offsetTop - s.clientHeight * .38, behavior: force || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}
function panel() {
  document.querySelectorAll('#tabs button').forEach(b => { b.classList.toggle('on', b.dataset.t === tab); b.setAttribute('aria-selected', b.dataset.t === tab); });
  const p = $('#panel'); if (tab === 'lyrics') { p.replaceChildren(lyricsBox()); p.scrollTop = 0; followLyrics(true); return; }
  const next = queue.slice(qi + 1, qi + 101); if (!next.length) { p.replaceChildren(el('<p class="none">Nothing queued.</p>')); return; }
  const top = p.scrollTop; p.replaceChildren(...next.map((id, k) => { const t = byId.get(id); if (!t) return ''; return el(`<div class="qi" draggable="true" data-n="${qi + 1 + k}"><img src="${artOf(t)}" alt="" loading="lazy"><div><b>${esc(t.title)}</b><i>${esc(t.artist)}</i></div><button class="ib x" aria-label="Remove from queue">${icon('x')}</button></div>`); })); p.scrollTop = top;
}
let from = null; const qn = e => { const q = e.target.closest?.('.qi'); return q ? +q.dataset.n : null; };
$('#panel').addEventListener('click', e => { const n = qn(e); if (n !== null && e.target.closest('.x')) { queue.splice(n, 1); remember(); panel(); } });
$('#panel').addEventListener('dblclick', e => { const n = qn(e); if (n !== null && !e.target.closest('.x')) { qi = n; load(); } });
$('#panel').addEventListener('contextmenu', e => { const n = qn(e); if (n !== null) songMenu(e, [queue[n]]); });
$('#panel').addEventListener('dragstart', e => { from = qn(e); }); $('#panel').addEventListener('dragover', e => { if (from !== null) { e.preventDefault(); $('#panel .over')?.classList.remove('over'); e.target.closest?.('.qi')?.classList.add('over'); } });
$('#panel').addEventListener('drop', e => { const to = qn(e); if (from !== null && to !== null) { const [x] = queue.splice(from, 1); queue.splice(to, 0, x); remember(); } from = null; panel(); });
$('#panel').addEventListener('dragend', () => { from = null; $('#panel .over')?.classList.remove('over'); });
$('#tabs').onclick = e => { if (e.target.dataset.t) { tab = localStorage.tab = e.target.dataset.t; panel(); } };
