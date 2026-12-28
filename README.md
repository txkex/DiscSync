<div align="center">
<img src="docs/img/icon.png" width="112" alt="DiscSync logo">

# DiscSync

**Keeps a FiiO Snowsky Disc in step with your music library.**<br>
Plug it in and new music, lyrics, covers and playlists copy over by themselves.

[**Download for Windows**](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Windows-x64.zip) &nbsp; [Website](https://txkex.github.io/DiscSync/) &nbsp; [Report a problem](https://github.com/txkex/DiscSync/issues)

<img src="docs/img/home.webp" width="900" alt="DiscSync's home page, with the Disc as the player on the left">
</div>

## What it does

- **Syncs by itself.** It watches your music folder and copies only what changed. Renamed albums are renamed on the Disc, not copied again.
- **Never changes your PC files.** The app blocks itself from writing to your music folder. Conversions and cover fixes happen on the Disc's copies.
- **Works with stock and modded firmware.** It knows what each one can play, and can convert the rest to FLAC or MP3.
- **Fixes missing covers.** Covers too big for the Disc are shrunk on the Disc.
- **Finds missing lyrics** on [LRCLIB](https://lrclib.net) and saves them to the Disc. Off until you turn it on.
- **Syncs playlists both ways.** Ones you make or change on the Disc come back into the app.
- **Plays your music too,** with synced lyrics, smart playlists, a sleep timer and listening stats.
- **Stays light.** Close the window and it drops to about 65 MB of memory next to the clock.

| | |
|---|---|
| <img src="docs/img/disc.webp" alt="The Disc page, with storage split into music, lyrics and playlists"> | <img src="docs/img/setup.webp" alt="Setup, picking the color of your Disc"> |
| <img src="docs/img/albums.webp" alt="The albums page"> | <img src="docs/img/stats.webp" alt="Listening stats"> |

## Install

1. [Download the zip](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Windows-x64.zip) and unpack it anywhere.
2. Open `DiscSync.exe`. Windows may warn you because the app isn't signed: choose **More info**, then **Run anyway**.
3. Follow the setup. It asks for your firmware, your music folder and your Disc.

Needs 64-bit Windows 10 or 11, and a card formatted as exFAT or FAT32.

## Firmware

| Firmware | Converted if you want |
|---|---|
| FiiO stock | Opus |
| Disco 5, discfw, Disco 4 or older | Nothing |
| diskOS | Opus, OGG, AAC |

Not sure what you have? Pick **I'm not sure** and DiscSync sticks to formats that play everywhere. It can't convert WavPack or DSD.

## Privacy

No account, no tracking. The only thing DiscSync ever sends is the artist, title, album and length of songs without lyrics, to lrclib.net, and only if you turn that on.

## Build it yourself

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
npm test
npm run build
```

The built app lands in `dist`. `lib/guard.js` is the part that keeps your music folder read-only, and `lib/sync.js` decides what gets copied.

## Credits

[Electron](https://www.electronjs.org), [music-metadata](https://github.com/Borewit/music-metadata), [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) (MP3 by [LAME](https://lame.sourceforge.io), LGPL), [LRCLIB](https://lrclib.net), and the typefaces Familjen Grotesk and Instrument Sans (OFL).

The artists, albums and covers in the screenshots are made up.

DiscSync is a fan project. It isn't made or endorsed by FiiO, Snowsky, or the makers of Disco, discfw or diskOS.

[MIT license](LICENSE)
