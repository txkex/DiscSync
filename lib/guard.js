// The promise this app makes: nothing in the music library on the PC is ever changed.
// Every way of writing, renaming or deleting files in this process is wrapped, and refuses any path inside a library folder.
const fs = require('fs');
const path = require('path');

let folders = [], allowed = [];
const norm = p => path.resolve(String(p).replace(/^\\\\\?\\(?!UNC)/, '')).toLowerCase();
const within = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);
// The real location of a path, following links, even if its last parts don't exist yet.
function real(p) {
  let head = path.resolve(String(p)), tail = [];
  for (;;) {
    try { return norm(path.join(fs.realpathSync.native(head), ...tail)); } catch {}
    const up = path.dirname(head);
    if (up === head) return norm(p);
    tail.unshift(path.basename(head)); head = up;
  }
}
function isProtected(p) {
  if (!folders.length || !(typeof p === 'string' || Buffer.isBuffer(p) || p instanceof URL)) return false;
  const s = p instanceof URL ? require('url').fileURLToPath(p) : String(p);
  return [norm(s), real(s)].some(x => folders.some(f => within(x, f)) && !allowed.some(a => within(x, a)));
}
function check(p) {
  if (isProtected(p)) throw Object.assign(new Error('Blocked: DiscSync never changes files in your music folder.'), { code: 'ELIBRARY' });
}
function protect(list, except = []) {
  folders = list.flatMap(f => [norm(f), real(f)]);
  allowed = except.flatMap(f => [norm(f), real(f)]);
}

const reads = f => f === undefined || f === null || f === 'r' || f === 'rs' || typeof f === 'function' || (typeof f === 'number' && (f & 3) === 0 && !(f & (fs.constants.O_CREAT | fs.constants.O_TRUNC)));
const TARGETS = { writeFile: [0], appendFile: [0], rm: [0], rmdir: [0], unlink: [0], mkdir: [0], mkdtemp: [0], truncate: [0], utimes: [0], lutimes: [0], chmod: [0], rename: [0, 1], copyFile: [1], cp: [1], symlink: [1], link: [0, 1] };
let installed = false;
function install() {
  if (installed) return; installed = true;
  const wrap = (o, name, test) => { const old = o[name]; if (typeof old === 'function') o[name] = function (...a) { test(a); return old.apply(this, a); }; };
  const wrapAsync = (name, test) => { const old = fs.promises[name]; if (typeof old === 'function') fs.promises[name] = async function (...a) { test(a); return old.apply(fs.promises, a); }; };
  for (const [n, at] of Object.entries(TARGETS)) { const t = a => at.forEach(i => check(a[i])); wrap(fs, n, t); wrap(fs, n + 'Sync', t); wrapAsync(n, t); }
  const open = a => { if (!reads(a[1])) check(a[0]); };
  wrap(fs, 'open', open); wrap(fs, 'openSync', open); wrapAsync('open', open); wrap(fs, 'createWriteStream', a => check(a[0]));
  require('module').syncBuiltinESMExports();
}
module.exports = { install, protect, isProtected };
