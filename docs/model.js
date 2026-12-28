// The Disc as a 3D model, built from flat pieces: front, back, and strips that follow the rounded edge.
const Model = (() => {
  const L = 0.0157, R = 0.971, T = 0.0275, B = 0.983, C = 0.066, DEPTH = 0.19, still = matchMedia('(prefers-reduced-motion: reduce)');
  const s = n => `calc(var(--s) * ${n.toFixed(5)})`;
  // A raised button: stacked pill slices for the round ends, walls for the straight sides, one through the middle for the head-on view.
  const RISE = 0.017, button = (left, width) => `<b style="left:${left}%;width:${width}%">${Array.from({ length: 8 }, (_, i) => `<u style="transform:translateZ(${s(RISE * i / 7)})"></u>`).join('')}<s></s><s></s><s></s></b>`;
  function edge() {
    const out = [], strip = (x, y, len, deg, extra = '') => { const up = -Math.cos(deg * Math.PI / 180); out.push(`<i class="side" style="width:calc(var(--s) * ${len.toFixed(5)} + 1px);transform:translate(-50%,-50%) translate3d(${s(x - .5)},${s(y - .5)},0) rotateZ(${deg}deg) rotateX(90deg);--dark:${Math.round(20 + 14 * up)}%">${extra}</i>`); };
    const w = R - L - 2 * C, h = B - T - 2 * C, n = 7;
    strip((L + R) / 2, T, w, 0, button(86, 7)); strip(R, (T + B) / 2, h, 90, button(3, 8) + button(18, 35)); strip((L + R) / 2, B, w, 180); strip(L, (T + B) / 2, h, 270);
    [[R - C, T + C, 0], [R - C, B - C, 90], [L + C, B - C, 180], [L + C, T + C, 270]].forEach(([cx, cy, from]) => { for (let i = 0; i < n; i++) { const d = from + (i + .5) * 90 / n, a = (d - 90) * Math.PI / 180; strip(cx + C * Math.cos(a), cy + C * Math.sin(a), 2 * C * Math.tan(Math.PI / 4 / n), d); } });
    return out.join('');
  }
  const html = only => `<div class="model" style="--deep:${DEPTH};--rise:${RISE}"><div class="turn">${edge()}<div class="back"></div><div class="front dev">${BODIES.filter(b => !only || b[0] === only).map(([v]) => `<img class="shell" data-v="${v}" src="img/disc-${v}.png" alt="" draggable="false">`).join('')}<div class="face"></div><svg viewBox="0 0 765 765" aria-hidden="true"><circle cx="377" cy="386" r="282" pathLength="100" style="stroke-dasharray:0 100"/></svg></div></div></div>`;

  let root, turn, mode = 'rest', angle = 0, ease = null, raf = 0, last = 0, shown = '', t0 = 0;
  function paint(v) { if (shown === v && turn.dataset.v === v) return; shown = v; turn.dataset.v = v; turn.style.setProperty('--shell', BODIES.find(b => b[0] === v)[2]); }
  function pose() { turn.style.transform = `rotateX(${mode === 'rest' && !ease ? 0 : -7}deg) rotateY(${angle}deg)`; }
  function frame(now) {
    raf = 0; if (!root?.isConnected) return;
    const dt = Math.min(50, now - last); last = now;
    if (ease) {
      const p = Math.min(1, (now - ease.at) / ease.ms), e = 1 - (1 - p) ** 3; angle = ease.from + (ease.to - ease.from) * e;
      if (p === 1) { ease = null; angle = 0; t0 = now; }
    } else if (mode === 'cycle') {
      const before = Math.floor((angle + 90) / 180); angle += dt * .13;
      // Change colour as the Disc passes edge-on, so each half turn shows a new one.
      if (Math.floor((angle + 90) / 180) !== before) { const i = BODIES.findIndex(b => b[0] === shown); paint(BODIES[(i + 1) % BODIES.length][0]); }
    } else if (mode === 'sway') angle = 16 * Math.sin((now - t0) / 900);
    pose(); turn.classList.toggle('moving', mode !== 'rest' || !!ease);
    if (ease || mode !== 'rest') raf = requestAnimationFrame(frame);
  }
  // cycle: spin through the colours. sway: colour picked, face the front. rest: flat, beside the other steps.
  function set(m, body) {
    if (body) paint(body); else if (!shown) paint('blue');
    if (still.matches) { mode = 'rest'; ease = null; angle = 0; pose(); return; }
    if (m === mode) return;
    if (m === 'cycle') ease = null; else { let to = Math.ceil(angle / 360) * 360; if (to - angle < 150) to += 360; if (m === 'rest' && mode === 'sway') to = 360; ease = { from: angle, to, at: performance.now(), ms: 1000 }; }
    mode = m; if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
  }
  const still3d = src => html(st.body || 'blue').replace('class="turn"', `class="turn moving" data-v="${st.body || 'blue'}" style="--shell:${BODIES.find(b => b[0] === (st.body || 'blue'))[2]};transform:rotateX(-8deg) rotateY(-27deg)"`).replace('<div class="face"></div>', `<div class="face">${src ? `<img src="${src}" alt="">` : ''}</div>`).replace(/<svg[^]*?<\/svg>/, '');
  return { html, still3d, set, mount: el => { root = el; turn = el.querySelector('.turn'); shown = ''; angle = 0; mode = 'rest'; ease = null; }, state: () => ({ mode, angle: Math.round(angle), shown }) };
})();
