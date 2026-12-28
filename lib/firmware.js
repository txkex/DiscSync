// What each firmware plays, and what to do on the Disc. Shared by the app and its window.
const Firmware = (() => {
  const BASIC = ['mp3', 'flac', 'wav', 'm4a'], MORE = [...BASIC, 'aac', 'ogg', 'ape', 'aif', 'aiff', 'wma'];
  const usb = 'On the Disc, turn on USB storage.';
  const LIST = [
    { id: 'stock', name: 'FiiO stock', plays: [...MORE, 'dsf', 'dff'], connect: usb, after: "If new songs don't show up, update the music library on the Disc." },
    { id: 'disco5', name: 'Disco 5', plays: [...MORE, 'opus', 'wv'], connect: usb, after: "If new songs don't show up, open Library, then Rescan Library." },
    { id: 'disco4', name: 'Disco 4 or older', plays: [...MORE, 'opus', 'dsf', 'dff'], connect: usb, after: "If new songs don't show up, rescan the library on the Disc." },
    { id: 'discfw', name: 'discfw', plays: [...MORE, 'opus', 'wv'], connect: 'On the Disc, open Settings, System, then USB storage.', after: 'Tap Back to player. The Disc finds new songs by itself.' },
    { id: 'diskos', name: 'diskOS', plays: BASIC, connect: usb, after: "If new songs don't show up, rescan the library on the Disc." },
    { id: 'unsure', name: "I'm not sure", plays: BASIC, connect: usb, after: "If new songs don't show up, rescan the library on the Disc." },
  ];
  const CONVERTS = ['opus', 'ogg', 'aac']; // what this app can decode; all of them are lossy
  const NAMES = { opus: 'Opus', ogg: 'Ogg Vorbis', aac: 'AAC', ape: 'APE', wv: 'WavPack', aif: 'AIFF', aiff: 'AIFF', wma: 'WMA', dsf: 'DSD', dff: 'DSD' };
  const get = id => LIST.find(f => f.id === id);
  const plays = (id, ext) => { const f = get(id); return !f || f.plays.includes(ext.toLowerCase()); };
  const extOf = p => /\.([^.\\/]+)$/.exec(p)?.[1].toLowerCase() || '';
  // What happens to a song: 'copy' as it is, convert to 'flac' or 'mp3', 'skip' it, or 'wait' for a choice.
  function fate(ext, id, { firmware, convert, choices } = {}) {
    if (plays(firmware, ext) || !CONVERTS.includes(ext.toLowerCase())) return 'copy';
    if (convert === 'ask') return choices?.[id] || 'wait';
    return convert === 'flac' || convert === 'mp3' ? convert : 'copy';
  }
  const LOSSY = "Converting a lossy file to FLAC doesn't improve its sound quality.";
  return { LIST, CONVERTS, NAMES, LOSSY, get, plays, fate, extOf };
})();
if (typeof module !== 'undefined') module.exports = Firmware;
