# MIDI-Con

🎹 An interactive MIDI stage player for the browser. Upload a MIDI or MusicXML file and an anime ensemble performs it on a WebGL theater stage, with SoundFont playback, a piano roll, and an engraved score.

The app calls itself **Midicon**. It is an experiment, not a finished product.

## Features

- **Stage**: tracks are grouped by General MIDI instrument family into up to 13 performers: piano, mallet, organ, guitar, bass, strings, choir, brass, reed, flute, synth, world, and percussion. Click a performer to spotlight it.
- **Playback**: [SpessaSynth](https://github.com/spessasus/SpessaSynth) plays the original MIDI file through a SoundFont in an AudioWorklet. If it cannot load, [Tone.js](https://tonejs.github.io) synths take over. Controls cover play, pause, reset, seek, loop, and 0.75× to 1.5× speed.
- **Piano roll**: every performer's notes on one timeline, or only the spotlighted performer's.
- **Engraved score**: [Verovio](https://www.verovio.org) engraves MusicXML files directly. MIDI files are first converted to MusicXML with [webmscore](https://github.com/LibreScore/webmscore), which loads from jsDelivr at runtime.
- **Artwork tuning**: per-performer size sliders and an anchor editor for lining character artwork up with the stage. Both save to `localStorage`.

Uploads can be `.mid`, `.midi`, `.musicxml`, `.xml`, or `.mxl` files up to 5 MB. A built-in demo song is loaded on start.

## Getting Started

Requires [Node.js](https://nodejs.org) (LTS recommended) and [pnpm](https://pnpm.io/installation) 10.x.

```sh
pnpm install
pnpm --filter web soundfont:fetch
pnpm dev
```

`soundfont:fetch` is optional. It caches the SoundFont in `apps/web/public/soundfonts/` for offline use; without it, the app downloads the same file from jsDelivr.

| Command          | Description                                |
| ---------------- | ------------------------------------------ |
| `pnpm dev`       | Start the Vite dev server                  |
| `pnpm build`     | Type-check and build the web app           |
| `pnpm typecheck` | Type-check all packages                    |
| `pnpm lint`      | Lint all packages                          |
| `pnpm lint:fix`  | Lint and auto-fix all packages             |
| `pnpm test`      | Type-check the web app (no unit tests yet) |

## Project Structure

```
apps/web/
├── public/
│   ├── characters/     # Performer artwork, one image per instrument family
│   ├── soundfonts/     # SoundFont cache (gitignored) and its license note
│   ├── spessasynth/    # SpessaSynth AudioWorklet processor
│   └── stage/          # Stage backdrop
├── scripts/            # SoundFont download script
└── src/
    ├── audio/          # SpessaSynth and Tone.js engines behind one interface
    ├── stage/          # Three.js stage, rendered with React Three Fiber
    └── app.tsx         # Player UI
packages/ui/            # Shared shadcn/ui components
```

## Credits

- The default SoundFont is A320U.sf2 (Signal Factory Sound), the same pinned file [signal](https://github.com/ryohey/signal) uses. See [its license note](apps/web/public/soundfonts/LICENSE.txt).
- Scaffolded from [Monorepo-Template](https://github.com/withxat/Monorepo-Template).

## Author

**MIDI-Con** © [Xat](https://github.com/withxat), released under the [MIT](LICENSE) License.<br>
Authored and maintained by Xat with help from contributors ([list](https://github.com/withxat/MIDI-Con/graphs/contributors)).

> [Blog](https://xat.sh) · GitHub [@withxat](https://github.com/withxat) · Telegram [@withxat](https://t.me/withxat) · X [@withxat](https://x.com/withxat) · Email [i@xat.sh](mailto:i@xat.sh)
