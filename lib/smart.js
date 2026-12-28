// Shared by the app and the window: smart playlist rules and the key used for plays and favourites.
(function (root) {
  const sk = t => `${t.artist}|${t.album}|${t.title}`.toLowerCase();
  const DAY = 864e5;
  const BUILTIN = [
    { id: 'smart:fav', name: 'Favorites', builtin: true, rule: { fav: true, order: 'liked' } },
    { id: 'smart:new', name: 'Recently Added', builtin: true, rule: { days: 30, order: 'added', limit: 200 } },
    { id: 'smart:top', name: 'Most Played', builtin: true, rule: { played: true, order: 'plays', limit: 50 } },
    { id: 'smart:hires', name: 'Hi-Res', builtin: true, rule: { hires: true, order: 'artist', limit: 1000 } },
  ];
  const hires = t => t.rate > 48000 || t.bits > 16;
  const ORDER = {
    added: (a, b) => b.added - a.added,
    plays: (a, b, s) => (s[sk(b)]?.plays || 0) - (s[sk(a)]?.plays || 0),
    liked: (a, b, s) => (s[sk(b)]?.fav || 0) - (s[sk(a)]?.fav || 0),
    year: (a, b) => b.year - a.year,
    artist: (a, b) => a.albumArtist.localeCompare(b.albumArtist) || a.album.localeCompare(b.album) || a.disc - b.disc || a.track - b.track,
  };
  function resolve(rule, tracks, stats, now = Date.now()) {
    const words = (rule.text || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    const out = tracks.filter(t => {
      const s = stats[sk(t)];
      if (rule.fav && !s?.fav) return false;
      if (rule.played && !s?.plays) return false;
      if (rule.unplayed && s?.plays) return false;
      if (rule.hires && !hires(t)) return false;
      if (rule.days && now - t.added > rule.days * DAY) return false;
      if (rule.from && !(t.year >= rule.from)) return false;
      if (rule.to && !(t.year && t.year <= rule.to)) return false;
      if (words.length) { const h = `${t.artist} ${t.albumArtist} ${t.album} ${t.title} ${t.genre || ''}`.toLowerCase(); if (!words.some(w => h.includes(w))) return false; }
      return true;
    });
    const by = ORDER[rule.order] || ORDER.added;
    out.sort((a, b) => by(a, b, stats) || ORDER.artist(a, b));
    return rule.limit ? out.slice(0, rule.limit) : out;
  }
  // Keep only known, sane fields.
  function clean(r) {
    if (!r || typeof r !== 'object') return undefined;
    const n = v => Math.max(0, Math.min(100000, Math.round(+v || 0))) || undefined;
    return { text: String(r.text || '').slice(0, 200) || undefined, days: n(r.days), from: n(r.from), to: n(r.to), limit: n(r.limit), fav: !!r.fav || undefined, hires: !!r.hires || undefined, played: !!r.played || undefined, unplayed: !!r.unplayed || undefined, order: ORDER[r.order] ? r.order : 'added' };
  }
  const api = { sk, BUILTIN, resolve, clean, hires };
  if (typeof module !== 'undefined') module.exports = api; else root.Smart = api;
})(this);
