<div align="center">
<img src="docs/img/icon.png" width="112" alt="DiscSync logo">

# DiscSync

**Music library sync for the FiiO Snowsky Disc.**<br>
Music, artwork, lyrics and playlists, up to date every time you connect.

[**Download**](https://github.com/txkex/DiscSync/releases/latest) &nbsp; [Website](https://txkex.github.io/DiscSync/) &nbsp; [Support](https://github.com/txkex/DiscSync/issues)

<img src="docs/img/home.webp" width="900" alt="DiscSync's home page, with the Disc as the player on the left">
</div>

## Features

- **Automatic sync.** Follows your music folder and copies only new and changed files.
- **Firmware support.** Works with FiiO stock, Disco, discfw and diskOS.
- **Format conversion.** Optional conversion to FLAC or MP3 for formats your firmware doesn't support.
- **Artwork.** Album art is sized for the Disc's screen.
- **Lyrics.** Synced lyrics travel with your songs, with optional lookup on [LRCLIB](https://lrclib.net).
- **Two-way playlists.** Changes made on the Disc or in the app stay matched.
- **Tidy.** Fixes misspelled, missing or crowded artist names, leaves out duplicate songs and finds missing lyrics, on the Disc only.
- **Music player.** Synced lyrics, smart playlists, favorites, a sleep timer and listening stats.
- **Built-in updates.** New versions install from inside the app.
- **Read-only library access.** Conversion, artwork and Tidy changes apply only to the copies on the Disc.

| | |
|---|---|
| <img src="docs/img/disc.webp" alt="The Disc page, with storage split into music, lyrics and playlists"> | <img src="docs/img/setup.webp" alt="Setup, picking the color of your Disc"> |
| <img src="docs/img/albums.webp" alt="The albums page"> | <img src="docs/img/stats.webp" alt="Listening stats"> |

## Install

| System | Download |
|---|---|
| Windows 10 and 11, 64-bit | [DiscSync-Windows-x64.exe](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Windows-x64.exe) |
| macOS 13 or later, Apple silicon (beta) | [DiscSync-macOS-AppleSilicon.dmg](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-macOS-AppleSilicon.dmg) |
| macOS 13 or later, Intel (beta) | [DiscSync-macOS-Intel.dmg](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-macOS-Intel.dmg) |
| Ubuntu, Debian and similar, 64-bit (beta) | [DiscSync-Linux-x64.deb](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Linux-x64.deb) |
| Other Linux systems, 64-bit (beta) | [DiscSync-Linux-x64.AppImage](https://github.com/txkex/DiscSync/releases/latest/download/DiscSync-Linux-x64.AppImage) |

The memory card must be formatted as exFAT or FAT32. Releases are not code-signed, so Windows and macOS ask for confirmation on first launch.

- **Windows:** Open the installer. DiscSync installs and starts by itself. If SmartScreen appears, select **More info**, then **Run anyway**.
- **macOS:** Open the disk image and drag DiscSync to Applications. After the first launch attempt, go to **System Settings**, **Privacy & Security**, and select **Open Anyway**.
- **Linux:** On Ubuntu and Debian, open the `.deb` to install it. On other systems, allow the `.AppImage` to run as a program in its file properties, then open it.

The macOS and Linux versions are in beta. They are tested with exFAT cards, but not yet with a connected Disc. Please [report any problems](https://github.com/txkex/DiscSync/issues).

## Supported formats

| Firmware | Plays directly | Can be converted |
|---|---|---|
| FiiO stock | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, DSD | Opus |
| Disco 5 | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, WavPack | – |
| Disco 4 or older | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, DSD | – |
| discfw | MP3, FLAC, WAV, M4A, AAC, OGG, APE, AIFF, WMA, Opus, WavPack | – |
| diskOS | MP3, FLAC, WAV, M4A | Opus, OGG, AAC |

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
