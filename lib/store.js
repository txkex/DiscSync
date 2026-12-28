const fs = require('fs');
const path = require('path');

function readJson(file, fallback) {
  for (const f of [file, file + '.bak']) {
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  }
  return fallback;
}

// Write to a temp file then swap, so a crash never leaves half a file.
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data));
  try { fs.copyFileSync(file, file + '.bak'); } catch {}
  fs.renameSync(tmp, file);
}

module.exports = { readJson, writeJson };
