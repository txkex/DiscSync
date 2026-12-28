<div align="center">
<img src="docs/img/icon.png" width="112" alt="DiscSync logo">

# DiscSync

**Music library sync for the FiiO Snowsky Disc.**<br>
Music, artwork, lyrics and playlists, up to date every time you connect.

[**Download for Windows**](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Windows-x64.zip) &nbsp; [Website](https://txkex.github.io/DiscSync/) &nbsp; [Support](https://github.com/txkex/DiscSync/issues)

<img src="docs/img/home.webp" width="900" alt="DiscSync's home page, with the Disc as the player on the left">
</div>

## Features

- **Automatic sync.** Follows your music folder and copies only new and changed files.
- **Firmware support.** Works with FiiO stock, Disco, discfw and diskOS.
- **Format conversion.** Optional conversion to FLAC or MP3 for formats your firmware doesn't support.
- **Artwork.** Album art is sized for the Disc's screen.
- **Lyrics.** Synced lyrics travel with your songs, with optional lookup on [LRCLIB](https://lrclib.net).
- **Two-way playlists.** Changes made on the Disc or in the app stay matched.
- **Music player.** Synced lyrics, smart playlists, favorites, a sleep timer and listening stats.
- **Read-only library access.** Conversion and artwork changes apply only to the copies on the Disc.

| | |
|---|---|
| <img src="docs/img/disc.webp" alt="The Disc page, with storage split into music, lyrics and playlists"> | <img src="docs/img/setup.webp" alt="Setup, picking the color of your Disc"> |
| <img src="docs/img/albums.webp" alt="The albums page"> | <img src="docs/img/stats.webp" alt="Listening stats"> |

## Install

1. [Download the latest release](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Windows-x64.zip) and extract it.
2. Run `DiscSync.exe`. If Windows SmartScreen appears, select **More info**, then **Run anyway**. Releases are not code-signed.
3. Follow the setup to choose your firmware, music folder and Disc.

**Requirements:** 64-bit Windows 10 or 11, and a memory card formatted as exFAT or FAT32.

## Supported formats

| Firmware | Plays directly | Can be converted |
|---|---|---|
| FiiO stock | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, DSD | Opus |
| Disco 5 | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, WavPack | – |
| Disco 4 or older | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, DSD | – |
| discfw | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, WavPack | – |
| diskOS | MP3, FLAC, WAV, M4A | Opus, OGG, AAC |

## Privacy

DiscSync has no accounts, analytics or tracking. If online lyrics lookup is turned on, the artist, title, album and length of songs without lyrics are sent to lrclib.net. It is off by default.

## Build from source

Needs [Node.js](https://nodejs.org) 22 or newer.

```
npm install
npm start
npm test
npm run build
```

The build is written to `dist`.

## Credits

[Electron](https://www.electronjs.org), [music-metadata](https://github.com/Borewit/music-metadata), [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) (MP3 by [LAME](https://lame.sourceforge.io), LGPL), [LRCLIB](https://lrclib.net), and the typefaces Familjen Grotesk and Instrument Sans (OFL).

## License

[MIT](LICENSE). DiscSync is an independent project and is not affiliated with FiiO, Snowsky, or the developers of Disco, discfw or diskOS. Screenshots show sample content.
