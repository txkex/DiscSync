// Reads playlists off the Disc: new ones people made there, and changes to the ones this app wrote.
const fs = require('fs');
const path = require('path');
const Text = require('./text');

const refs = text => text.split(/\r?\n/).map(l => l.trim()).filter(l => l && !l.startsWith('#'));
// Playlist line -> song id. Paths this app wrote are exact, others are matched by name.
function songs(text, files, tracks) {
  const ids = [], byId = new Set(tracks.map(t => t.id)); let missing = 0;
  for (const l of refs(text)) {
    const id = files[Text.key(path.posix.normalize(path.posix.join('Playlists', l.replace(/\\/g, '/'))))]?.id;
    if (id && byId.has(id)) { ids.push(id); continue; }
    const m = Text.matchM3u(l, tracks); if (m.ids.length) ids.push(m.ids[0]); else missing++;
  }
  return { ids, missing };
}

// Returns the new playlist list, or null when nothing on the Disc changed.
async function fromDisc(root, manifest, playlists, tracks, seen, { safeName, newId, instead = i => i }) {
  const dir = path.join(root, 'Playlists'); let names;
  try { names = (await fs.promises.readdir(dir)).filter(n => /\.m3u8?$/i.test(n) && !n.startsWith('.')); } catch { return null; }
  names.sort((a, b) => b.length - a.length); // .m3u8 before its .m3u twin
  const out = playlists.map(p => ({ ...p })), low = Text.key, changed = [], added = [];
  for (const n of names) {
    const k = low(`Playlists/${n}`), mine = manifest.files[k], stem = n.replace(/\.m3u8?$/i, '');
    if (mine) {
      const p = out.find(x => !x.rule && (mine.pid ? x.id === mine.pid : low(safeName(x.name)) === low(stem)));
      if (!p || !mine.text) continue;
      const text = Text.decode(await fs.promises.readFile(path.join(dir, n)));
      if (refs(text).join('\n') === refs(mine.text).join('\n')) continue;
      const was = songs(mine.text, manifest.files, tracks).ids, now = songs(text, manifest.files, tracks);
      // If it was changed on both sides the PC wins, and a list with songs we don't know is left alone.
      const known = new Set(tracks.map(t => t.id)), here = p.tracks.filter(i => known.has(i)).map(instead); // a left-out duplicate is on the Disc as its other copy
      if (now.missing || was.join() !== here.join() || now.ids.join() === here.join()) continue;
      p.tracks = now.ids; changed.push(p.name);
    } else {
      if (seen.has(k)) continue;
      const m = songs(Text.decode(await fs.promises.readFile(path.join(dir, n))), manifest.files, tracks);
      seen.add(k); // brought in once, so deleting it in the app sticks
      if (!m.ids.length || out.some(x => low(safeName(x.name)) === low(stem))) continue;
      out.push({ id: newId(), name: stem.slice(0, 80), tracks: m.ids }); added.push(stem);
    }
  }
  return changed.length || added.length ? { playlists: out, changed, added } : null;
}
module.exports = { fromDisc };
