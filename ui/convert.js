const copyOf = d => d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
// The file's own sample rate, so nothing is resampled without need. Opus always runs at 48 kHz.
function rateOf(d) {
  const s = new TextDecoder('latin1').decode(d.subarray(0, 4096)), v = s.indexOf('\x01vorbis');
  let r = 48000;
  if (v >= 0) r = new DataView(d.buffer, d.byteOffset + v + 12, 4).getUint32(0, true);
  else if (d[0] === 0xff && (d[1] & 0xf6) === 0xf0) r = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000][(d[2] >> 2) & 15];
  return [32000, 44100, 48000].includes(r) ? r : r % 11025 ? 48000 : 44100;
}
async function convert({ data, kind, tags, cover, wasm }) {
  const rate = rateOf(data);
  let a = await new OfflineAudioContext(2, 1, rate).decodeAudioData(copyOf(data));
  if (!a.length) throw new Error('No sound found in this file.');
  if (a.numberOfChannels > 2) { const c = new OfflineAudioContext(2, a.length, rate), s = c.createBufferSource(); s.buffer = a; s.connect(c.destination); s.start(); a = await c.startRendering(); }
  const ch = Array.from({ length: a.numberOfChannels }, (_, i) => a.getChannelData(i));
  if (kind === 'flac') return Encode.flac(ch.map(c => Int16Array.from(c, v => Math.max(-32768, Math.min(32767, Math.round(v * 32768))))), rate, tags, cover);
  const enc = await WasmMediaEncoder.createEncoder('audio/mpeg', wasm), out = [Encode.id3(tags, cover)];
  enc.configure({ sampleRate: rate, channels: ch.length, bitrate: 320 });
  for (let i = 0; i < a.length; i += 65536) out.push(enc.encode(ch.map(c => c.slice(i, i + 65536).map(v => Math.max(-1, Math.min(1, v))))).slice());
  out.push(enc.finalize().slice());
  return Encode.join(out);
}
if (window.bridge) bridge.on(async j => { try { bridge.done(j.id, await convert(j)); } catch (e) { bridge.done(j.id, null, /decode/i.test(e.message) ? "This file can't be read." : e.message); } });
