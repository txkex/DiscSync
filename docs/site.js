// What the 3D model expects from the app.
const st = { body: 'blue' };
const BODIES = [['black', 'Black', '#4a4b4f'], ['blue', 'Blue', '#76c4c9'], ['pink', 'Pink', '#e8acaf'], ['white', 'White', '#eef0f2']];
function start() {
  // On a Mac or Linux computer, the main button leads to the choices further down.
  const os = navigator.platform, main = document.querySelector('#main-download');
  if (/^Mac/.test(os) || (/Linux/.test(os) && !/Android/.test(navigator.userAgent))) { main.href = '#download'; main.textContent = /^Mac/.test(os) ? 'Download for macOS' : 'Download for Linux'; }
  const stand = document.querySelector('#disc'), picker = document.querySelector('.picker'); let cover = 0, timer;
  stand.innerHTML = Model.html(); Model.mount(stand);
  const face = stand.querySelector('.face'), ring = stand.querySelector('circle');
  const show = n => { cover = n % 4; face.innerHTML = `<img src="img/cover-${cover}.jpg" alt="">`; ring.style.strokeDasharray = `${28 + cover * 17} 100`; };
  picker.innerHTML = BODIES.map(([v, n, c]) => `<label><input type="radio" name="body" value="${v}" ${v === 'blue' ? 'checked' : ''}><i style="background:${c}"></i><span>${n}</span></label>`).join('');
  // Picking a color spins the Disc round once and repaints the page to match.
  picker.onchange = e => { const v = e.target.value; clearTimeout(timer); Model.set('cycle'); document.documentElement.dataset.body = v; show(cover + 1); Model.set('sway', v); };
  show(0);
  // Wait for the Disc's pictures, so it never appears half drawn.
  Promise.all([...stand.querySelectorAll('img')].map(i => i.decode().catch(() => {}))).then(() => {
    stand.classList.add('ready'); if (st.body !== 'blue' || document.documentElement.dataset.body !== 'blue') return;
    Model.set('cycle', 'pink'); timer = setTimeout(() => Model.set('sway', 'blue'), 1500);
  });
}
