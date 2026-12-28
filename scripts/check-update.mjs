// Updates an installed copy for real, from a small server on this computer.
//   node scripts/check-update.mjs age <app.asar>                 makes a copy call itself 1.0.0
//   node scripts/check-update.mjs run <app to start> <new file>  presses Update in it and waits for the new version to open
import fs from 'fs'; import os from 'os'; import path from 'path'; import http from 'http'; import crypto from 'crypto'; import { spawn } from 'child_process';
const [, , what, target, fresh] = process.argv, want = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version, wait = ms => new Promise(r => setTimeout(r, ms));
if (what === 'age') {
  const asar = await import('@electron/asar'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'age-')); asar.extractAll(target, dir);
  const f = path.join(dir, 'package.json'), p = JSON.parse(fs.readFileSync(f)); p.version = '1.0.0'; fs.writeFileSync(f, JSON.stringify(p));
  await asar.createPackage(dir, target); fs.rmSync(dir, { recursive: true }); fs.chmodSync(target, 0o644); process.exit();
}
const data = process.env.DISCSYNC_DATA; fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ folders: [], setup: true, body: 'blue', firmware: 'disco5', updates: false }));
const file = fs.readFileSync(fresh), name = path.basename(fresh), digest = 'sha256:' + crypto.createHash('sha256').update(file).digest('hex'), bad = Buffer.from(file); bad[bad.length >> 1] ^= 1; let sent = 0, app;
const server = http.createServer((q, r) => q.url === '/latest' ? r.end(JSON.stringify({ tag_name: 'v' + want, assets: [{ name, size: file.length, digest, browser_download_url: `http://127.0.0.1:${server.address().port}/file` }] })) : r.end(sent++ ? file : bad));
await new Promise(r => server.listen(0, '127.0.0.1', r));
const until = async (fn, label, secs = 60) => { for (const end = Date.now() + secs * 1000; Date.now() < end; await wait(400)) { const v = await Promise.resolve().then(fn).catch(() => 0); if (v) { console.log('ok:', label); return v; } } throw new Error('Never happened: ' + label); };
try {
  app = spawn(target, ['--remote-debugging-port=9333'], { env: { ...process.env, DISCSYNC_UPDATES: `http://127.0.0.1:${server.address().port}/latest` }, stdio: 'ignore', detached: true }); app.unref();
  const page = await until(async () => (await (await fetch('http://127.0.0.1:9333/json')).json()).find(t => t.type === 'page' && t.url.endsWith('index.html')), 'old version open');
  const ws = new WebSocket(page.webSocketDebuggerUrl), calls = new Map(); let id = 0; await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  ws.onmessage = m => { const d = JSON.parse(m.data); calls.get(d.id)?.(d.result?.result?.value); };
  const js = c => new Promise(r => { calls.set(++id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: c, awaitPromise: true, returnByValue: true } })); setTimeout(r, 5000); });
  await until(() => js(`!!st.update && st.version === '1.0.0' && st.update.self`), 'knows its version and that it can update itself');
  await js(`go({ name: 'settings' }); document.querySelector('[data-a=checkUpdate]').click()`);
  await until(() => js(`st.update.next === '${want}' && !$('#up').hidden`), 'finds the update');
  await js(`document.querySelector('[data-a=installUpdate]').click()`);
  await until(() => js(`st.update.step === 'ready' && /damaged/.test($('#updates').innerText)`), 'refuses a damaged download');
  await js(`document.querySelector('[data-a=installUpdate]').click()`);
  const seen = () => [data, path.join(os.homedir(), '.discsync')].map(d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'settings.json'))).version; } catch {} });
  await until(() => seen().includes(want), 'new version installed and open', 100);
  console.log('UPDATED'); process.exit();
} catch (e) { console.log('FAILED', e.message); try { process.kill(process.platform === 'win32' ? app.pid : -app.pid); } catch {} process.exit(1); }
