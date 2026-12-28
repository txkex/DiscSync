// First-run setup: one question at a time, with the Disc filling up on the left.
let setupAt = -1, setupBusy = false, setupLeft = false, setupShape = '';
const fwOf = () => Firmware.get(st.firmware);
const fmtNames = l => [...new Set(l.map(x => Firmware.NAMES[x] || x.toUpperCase()))].join(', ').replace(/, ([^,]*)$/, ' and $1');
const missing = () => Object.keys(Firmware.NAMES).filter(x => !Firmware.plays(st.firmware, x));
const convertible = () => missing().filter(x => Firmware.CONVERTS.includes(x));
const songsOf = exts => tracks.filter(t => exts.includes(t.ext.toLowerCase()));
const CONVERT = [['flac', 'Convert to FLAC', 'Bigger files'], ['mp3', 'Convert to MP3', 'Smaller files, 320 kbps'], ['ask', "I'll decide for each song", ''], ['no', "Don't convert", 'They may not play']];
const choice = (name, v, on, title, sub) => `<label class="opt"><input type="radio" name="${name}" value="${v}" ${on ? 'checked' : ''}><span><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
const card = () => disc() || st.devices[0];

const STEPS = [
  { name: 'Color', ok: () => !!st.body, html: () => `<h1>Pick your color</h1><div class="shells" role="radiogroup" aria-label="Disc color">${BODIES.map(([v, n, c]) => `<label><input type="radio" name="body" value="${v}" ${st.body === v ? 'checked' : ''}><i style="background:${c}"></i><b>${n}</b></label>`).join('')}</div>` },
  { name: 'Firmware', ok: () => !!st.firmware, html: () => `<h1>What's running on your Disc?</h1><div class="opts two" role="radiogroup" aria-label="Firmware">${Firmware.LIST.map(f => choice('fw', f.id, st.firmware === f.id, f.name, '')).join('')}</div><p class="hint">Never changed it? Pick FiiO stock.</p>` },
  { name: 'Music', ok: () => st.folders.length > 0, html: () => `<h1>Where is your music?</h1>${st.folders.map((f, i) => `<div class="place"><span><b>${esc(f)}</b><small>${st.offline.includes(f) ? 'Not available. Connect its drive.' : st.scan ? (st.scan.total ? `Reading ${st.scan.done.toLocaleString()} of ${st.scan.total.toLocaleString()} songs` : 'Checking your music') : i ? '' : `${count(tracks.length, 'song')} found`}</small></span><button class="btn" data-rm="${i}">Remove</button></div>`).join('')}<button class="btn ${st.folders.length ? '' : 'go'}" data-s="add">${st.folders.length ? 'Add another folder' : 'Choose folder'}</button><p class="promise">${icon('lock')}<span>DiscSync never changes these files.</span></p>` },
  { name: 'Disc', ok: () => true, next: () => disc() ? 'Continue' : "I'll do this later", html: () => {
    const d = card(), bad = d && !/^(exFAT|FAT32)$/i.test(d.fs);
    const box = !d ? `<div class="place wait"><i class="pulse"></i><span><b>Looking for your Disc</b><small>It shows up here when it's connected.</small></span></div>`
      : `<div class="place"><span><b>${esc(d.cfg?.name || d.label || 'Removable drive')} ${esc(d.letter)}</b><small>${size(d.size)}, ${size(d.free)} free</small></span>${d.cfg ? `<em>${icon('check')}Ready</em>` : `<button class="btn go" data-s="use" data-id="${esc(d.serial)}" ${bad || setupBusy || st.scan || !tracks.length ? 'disabled' : ''}>${st.scan ? 'Reading music…' : 'Use this card'}</button>`}</div>`;
    const others = st.devices.filter(x => x !== d && !x.cfg && !disc()).map(x => `<div class="place"><span><b>${esc(x.label || 'Removable drive')} ${esc(x.letter)}</b><small>${size(x.size)}, ${size(x.free)} free</small></span><button class="btn" data-s="use" data-id="${esc(x.serial)}" ${st.scan || !tracks.length || !/^(exFAT|FAT32)$/i.test(x.fs) ? 'disabled' : ''}>Use this card</button></div>`).join('');
    return `<h1>Connect your Disc</h1><ol class="how"><li>Plug it into this computer with a USB-C data cable.</li><li>${esc(fwOf()?.connect || Firmware.get('stock').connect)}</li></ol>${box}${others}${bad ? `<p class="hint warn">This card is ${esc(d.fs || 'an unknown format')}. The Disc needs exFAT or FAT32. Formatting erases the card.</p>` : `<p class="hint">A card reader is faster than the cable.</p>`}`;
  } },
  { name: 'Formats', ok: () => !convertible().length || !!st.convert, html: () => {
    const can = convertible(), n = songsOf(can).length, rest = missing().filter(x => !can.includes(x)), m = songsOf(rest).length, name = st.firmware === 'unsure' ? 'some firmware' : fwOf()?.name || 'the Disc';
    const extra = m ? `<p class="hint warn">${count(m, 'song')} in ${esc(fmtNames([...new Set(songsOf(rest).map(t => t.ext.toLowerCase()))]))} may not play, and DiscSync can't convert ${m === 1 ? 'it' : 'them'}.</p>` : '';
    if (!can.length) return `<h1>Nothing to convert</h1>${m ? '' : `<p class="lead-in">${esc(name)} plays all your songs.</p>`}${extra}`;
    return `<h1>${n ? `${count(n, 'song')} won't play as ${n === 1 ? 'it is' : 'they are'}` : 'Convert songs that can\'t play?'}</h1><p class="lead-in">${esc(fmtNames(can))} ${can.length > 1 ? "don't" : "doesn't"} play on ${esc(name)}. ${n ? '' : 'You have none right now.'}</p><div class="opts" role="radiogroup" aria-label="Converting">${CONVERT.map(c => choice('conv', c[0], st.convert === c[0], c[1], c[2])).join('')}</div><p class="hint">${esc(Firmware.LOSSY)} Files on your PC never change.</p>${extra}`;
  } },
  { name: 'Ready', ok: () => true, html: () => {
    const d = disc(), conv = convertible().length ? CONVERT.find(c => c[0] === st.convert)?.[1] : 'Not needed', pickFirst = d?.cfg.mode === 'selected' && !changes(d.pending);
    return `<h1>You're all set</h1><dl class="sum"><dt>Firmware</dt><dd>${esc(fwOf()?.name || 'Not chosen')}</dd><dt>Music</dt><dd>${st.folders.length ? count(tracks.length, 'song') : 'No folder yet'}</dd><dt>Disc</dt><dd>${d ? `${esc(d.cfg.name)}, ${size(d.size)}` : 'Not connected yet'}</dd><dt>Converting</dt><dd>${esc(conv || 'Not chosen')}</dd></dl>${d ? `<label class="tick"><input type="checkbox" data-auto ${d.cfg.auto ? 'checked' : ''}>Start syncing when I plug in the Disc</label><label class="tick"><input type="checkbox" data-lrc ${d.cfg.getLyrics ? 'checked' : ''}>Find lyrics online for songs that have none</label>` : ''}${pickFirst ? '<p class="hint">Your library is bigger than this card. Choose what to sync on the Disc page.</p>' : ''}<h2>After each sync</h2><ol class="how"><li>Eject before you unplug.</li><li>${esc((fwOf() || Firmware.get('unsure')).after)}</li></ol>`;
  } },
];

function setupOpen(at = 0) { setupAt = at; setupShape = ''; drawSetup(); }
async function setupClose(then) { setupAt = -1; setupLeft = true; // an update already on its way must not open it again
  $('#setup').hidden = true; $('#setup').replaceChildren(); for (const x of ['#deck', '#top', '#main']) $(x).inert = false; await api.setOption('setup', true); if (then) then(); render(true); }
function setupState() {
  if (setupAt < 0) { if (st.setup === false && !setupLeft) setupOpen(); return; }
  drawSetup();
}
// The opening: a record spins in, turns into the logo's D, then the logo parks in the corner as the Disc slides in.
function intro(box) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const o = el(`<div class="intro" aria-hidden="true"><svg viewBox="0 0 256 256"><defs><linearGradient id="it" x2="0" y2="1" gradientUnits="userSpaceOnUse" y1="56" x1="0"><stop stop-color="#93dde0"/><stop offset="1" stop-color="#4aa5ad"/></linearGradient><linearGradient id="in" x2="0" y2="1"><stop stop-color="#26344d"/><stop offset="1" stop-color="#131b2a"/></linearGradient></defs>
    <rect class="tile" x="8" y="8" width="240" height="240" rx="56" fill="url(#in)"/><g transform="translate(3 0)"><g class="drop"><rect class="flat" x="52" y="56" width="74" height="144" rx="12" fill="url(#it)"/><circle cx="124" cy="128" r="72" fill="url(#it)"/><g class="grooves"><path d="M124 65a63 63 0 0 1 63 63M124 191a63 63 0 0 1-63-63M124 76a52 52 0 0 1 52 52M124 180a52 52 0 0 1-52-52"/></g><circle cx="124" cy="128" r="40" fill="#172132"/><circle class="eye" cx="124" cy="128" r="14" fill="#f4b4b8"/></g></g></svg><b>DiscSync</b></div>`);
  o.querySelector('#it').setAttribute('y2', 200);
  box.classList.add('opening'); box.append(o);
  let done = false; const t = setTimeout(end, 2250); o.onclick = end;
  function end() {
    if (done) return; done = true; clearTimeout(t); if (!o.isConnected) return;
    const go = { duration: 850, easing: 'cubic-bezier(.3, .8, .25, 1)', fill: 'both' }, logo = o.querySelector('svg'), a = logo.getBoundingClientRect(), b = box.querySelector('.brand img').getBoundingClientRect();
    box.classList.remove('opening');
    logo.animate([{}, { transform: `translate(${b.x + b.width / 2 - a.x - a.width / 2}px,${b.y + b.height / 2 - a.y - a.height / 2}px) scale(${b.width / a.width})` }], go);
    o.querySelector('b').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'both' }); o.style.pointerEvents = 'none';
    box.querySelector('.brand').animate([{ opacity: 0 }, { opacity: 0, offset: .85 }, { opacity: 1 }], go);
    box.querySelector('.big').animate([{ transform: 'translateX(-75vw)' }, { transform: 'none' }], { ...go, duration: 1150, delay: 120 });
    box.querySelector('.sm').animate([{ opacity: 0 }, { opacity: 0, offset: .55 }, { opacity: 1 }], { ...go, duration: 1300 });
    setTimeout(() => o.remove(), 860); box.querySelector('.step').focus({ preventScroll: true });
  }
}
function drawSetup() {
  const box = $('#setup'), s = STEPS[setupAt], d = disc(), last = setupAt === STEPS.length - 1, sync = last && d && changes(d.pending) > 0 && !st.scan;
  const html = s.html(), next = last ? (sync ? 'Sync now' : 'Open DiscSync') : s.next?.() || 'Continue', shape = JSON.stringify([setupAt, html, next, s.ok(), !!tracks.length, st.body]);
  if (shape === setupShape) return;
  const moved = box.dataset.at !== String(setupAt) || box.hidden, held = !moved && document.activeElement?.closest('#setup') && [document.activeElement.name, document.activeElement.value, document.activeElement.dataset.s];
  setupShape = shape; box.dataset.at = setupAt; box.hidden = false; for (const x of ['#deck', '#top', '#main']) $(x).inert = true;
  const arts = albums.filter((_, i) => i % Math.max(1, Math.floor(albums.length / 5)) === 0), a = arts[setupAt % (arts.length || 1)];
  if (!box.firstChild) {
    box.innerHTML = `<div class="sd"></div><div class="brand"><img src="icon.png" alt="">DiscSync</div><div class="big" role="img">${Model.html()}</div><div class="sm"><div class="step" tabindex="-1"></div><footer></footer></div>`;
    Model.mount(box); box.classList.remove('center'); box.offsetWidth; // start beside the steps, then travel to the middle
    if (!setupAt) intro(box);
  }
  box.querySelector('.dev circle').style.strokeDasharray = `${(setupAt + 1) / STEPS.length * 100} 100`;
  box.querySelector('.big').ariaLabel = `Step ${setupAt + 1} of ${STEPS.length}`; // the ring shows this
  const color = STEPS[setupAt].name === 'Color';
  box.classList.toggle('center', color); Model.set(!color ? 'rest' : st.body ? 'sway' : 'cycle', st.body);
  const face = box.querySelector('.face'), src = a ? artUrl(a) : '';
  if (face.dataset.src !== src) { face.dataset.src = src; face.innerHTML = src ? `<img src="${src}" alt="">` : ''; }
  box.querySelector('.step').innerHTML = html;
  box.querySelector('footer').innerHTML = `${setupAt ? '<button class="btn" data-s="back">Back</button>' : ''}${last ? '' : '<button class="plain" data-s="skip">Skip setup</button>'}<span></span>${sync ? '<button class="btn" data-s="open">Not yet</button>' : ''}<button class="btn go" data-s="${sync ? 'sync' : 'next'}" ${s.ok() ? '' : 'disabled'}>${next}</button>`;
  if (moved) { box.querySelector('.step').getAnimations().forEach(x => { x.cancel(); x.play(); }); box.querySelector('.step').scrollTop = 0; box.querySelector('.step').focus({ preventScroll: true }); }
  else if (held) [...box.querySelectorAll('input,button')].find(x => held[0] ? x.name === held[0] && x.value === held[1] : held[2] && x.dataset.s === held[2])?.focus({ preventScroll: true });
}
$('#setup').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return; const a = b.dataset.s;
  if (b.dataset.rm) return api.removeFolder(st.folders[b.dataset.rm]);
  if (a === 'add') api.addFolder();
  if (a === 'use') { setupBusy = true; b.disabled = true; try { await api.setupDisc(b.dataset.id); } finally { setupBusy = false; drawSetup(); } }
  if (a === 'back') { setupAt--; drawSetup(); }
  if (a === 'skip' || a === 'open') setupClose();
  if (a === 'sync') { const id = disc().serial; setupClose(() => { api.sync(id); go({ name: 'disc' }); }); }
  if (a === 'next') { if (setupAt === STEPS.length - 1) setupClose(() => disc() && go({ name: 'disc' })); else { setupAt++; drawSetup(); } }
};
$('#setup').onchange = e => { const t = e.target; if (t.name === 'fw') api.setOption('firmware', t.value); if (t.name === 'conv') api.setOption('convert', t.value); if ('auto' in t.dataset) api.updateDisc(disc().serial, { auto: t.checked }); if ('lrc' in t.dataset) api.updateDisc(disc().serial, { getLyrics: t.checked }); };
$('#setup').onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.target.closest('button')) $('#setup footer .go:not(:disabled)')?.click(); };

// The same answers, for the Settings and Disc pages.
const deviceSettings = () => `<section class="group"><h2>Your Disc</h2><div class="grid2"><label>Color of my Disc</label>${bodyPicker()}<label for="fw">Firmware on my Disc</label><select id="fw" data-o="firmware">${st.firmware ? '' : '<option value="" selected>Not chosen</option>'}${Firmware.LIST.map(f => `<option value="${f.id}" ${st.firmware === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>${convertible().length ? `<label for="conv">Songs my Disc can't play</label><select id="conv" data-o="convert">${st.convert ? '' : '<option value="" selected>Not chosen</option>'}${CONVERT.map(c => `<option value="${c[0]}" ${st.convert === c[0] ? 'selected' : ''}>${esc(c[1])}</option>`).join('')}</select>` : ''}</div>${convertible().length ? `<p class="note">${esc(Firmware.LOSSY)}</p>` : ''}<div class="acts" style="margin-top:12px"><button class="btn" data-a="setup">Run setup again</button></div></section>`;
function choicesBox(p) {
  if (st.convert !== 'ask' || !p?.ask?.length) return null;
  const left = p.ask.filter(x => !x[2]).length, opts = [['', 'Choose'], ['flac', 'FLAC'], ['mp3', 'MP3'], ['copy', 'Copy as is'], ['skip', 'Leave off']];
  const r = el(`<section class="choose group"><h2>Songs your Disc can't play</h2><p class="note">${left ? `${count(left, 'song')} waiting for your choice. ` : ''}${esc(Firmware.LOSSY)}</p><div class="acts"><button class="btn" data-all="flac">All to FLAC</button><button class="btn" data-all="mp3">All to MP3</button><button class="btn" data-all="skip">Leave all off</button></div><div class="list">${p.ask.slice(0, 500).map(([id, name, c]) => `<div class="row"><span>${esc(name)}</span><select data-id="${id}" aria-label="${esc(name)}">${opts.map(o => `<option value="${o[0]}" ${(c || '') === o[0] ? 'selected' : ''} ${o[0] ? '' : 'disabled'}>${o[1]}</option>`).join('')}</select></div>`).join('')}</div></section>`);
  r.onchange = e => { e.stopPropagation(); if (e.target.dataset.id) api.choose([e.target.dataset.id], e.target.value); };
  r.onclick = e => { if (e.target.dataset.all) api.choose(p.ask.map(x => x[0]), e.target.dataset.all); }; return r;
}
