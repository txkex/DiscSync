// Draws ui/icon.png, ui/tray.png and ui/icon.ico: run with "electron scripts/icon.js"
const { app, BrowserWindow } = require('electron'); const fs = require('fs'), path = require('path');
// A D for DiscSync that is also a record. Small sizes fill more of the square, with a bigger centre.
const logo = small => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" width="256" height="256"><defs><linearGradient id="t" x2="0" y2="1"><stop stop-color="#93dde0"/><stop offset="1" stop-color="#4aa5ad"/></linearGradient><linearGradient id="n" x2="0" y2="1"><stop stop-color="#26344d"/><stop offset="1" stop-color="#131b2a"/></linearGradient></defs><rect x="${small ? 0 : 8}" y="${small ? 0 : 8}" width="${small ? 256 : 240}" height="${small ? 256 : 240}" rx="56" fill="url(#n)"/><g transform="${small ? 'translate(128 128) scale(1.28) translate(-125 -128)' : 'translate(3 0)'}"><path d="M66 56h58a72 72 0 0 1 0 144H66a12 12 0 0 1-12-12V68a12 12 0 0 1 12-12z" fill="url(#t)"/><circle cx="124" cy="128" r="40" fill="#172132"/><circle cx="124" cy="128" r="${small ? 19 : 14}" fill="#f4b4b8"/></g></svg>`;
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false }); await w.loadURL('data:text/html,<p>');
  const draw = async (size, small) => Buffer.from((await w.webContents.executeJavaScript(`(async()=>{const i=new Image();i.src='data:image/svg+xml;base64,${Buffer.from(logo(small)).toString('base64')}';await i.decode();const c=document.createElement('canvas');c.width=c.height=${size};const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(i,0,0,${size},${size});return c.toDataURL()})()`)).split(',')[1], 'base64');
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], pngs = []; for (const s of sizes) pngs.push(await draw(s, s <= 40));
  const head = Buffer.alloc(6 + 16 * sizes.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let at = head.length; sizes.forEach((s, i) => { const o = 6 + 16 * i; head[o] = head[o + 1] = s & 255; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(pngs[i].length, o + 8); head.writeUInt32LE(at, o + 12); at += pngs[i].length; });
  const ui = path.join(__dirname, '../ui'); fs.writeFileSync(path.join(ui, 'icon.png'), await draw(512, false)); fs.writeFileSync(path.join(ui, 'tray.png'), pngs[3]); fs.writeFileSync(path.join(ui, 'icon.ico'), Buffer.concat([head, ...pngs]));
  if (process.env.SHOTS) sizes.forEach((s, i) => fs.writeFileSync(path.join(process.env.SHOTS, `icon${s}.png`), pngs[i])); app.exit();
});
