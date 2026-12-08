# MIDI-Con

🎹 A pocket MIDI theatre for the browser: a free online MIDI player where a little chibi ensemble walks on stage and plays your MIDI file, lit by spotlights that follow whoever is playing.

**▶ Play it at [midi.xat.sh](https://midi.xat.sh)**, no install or sign-up. The app calls itself **Midicon**.

浏览器里的 MIDI 小剧场：拖入一个 MIDI 文件，一支 Q 版小乐团就在聚光灯下为你演奏。免费在线使用，文件不会上传，界面支持中文。

[![Midicon playing Pachelbel's Canon in D: six chibi musicians on a lit theatre stage beside a printed programme](.github/assets/screenshot.jpg)](https://midi.xat.sh)

## How it works

- **Cast**: every track is assigned by its General MIDI instrument to one of 13 performers: piano, mallets, organ, guitar, bass, strings, voices, brass, reeds, flute, synth, world, and drums. Up to five stand in one arc; bigger casts split into two staggered rows. Each is drawn so their faces match in size, whatever the size of their instrument, and takes the room their image needs.
- **Sound**: [SpessaSynth](https://github.com/spessasus/SpessaSynth) plays the file through a SoundFont in an AudioWorklet.
- **Sync**: one parser feeds both the sound and the stage, and every frame reads the sequencer's clock, so a performer moves exactly when their note sounds. Per-frame work happens outside React.
- **Stage**: [three.js](https://threejs.org) `WebGPURenderer` with TSL shaders lights the painted stage (house light, a beam and a pool of light for each performer, contact shadows) and adds bloom. Browsers without WebGPU, or whose GPU device is lost, get the same scene on WebGL 2.
- **Stage styles**: the lit stage above is the default, Spotlight. The style menu swaps it for one drawn in the page, on the same music and cast: Paper theatre (cut-out performers in a toy theatre), Premiere (opening titles, an entrance for each performer, end credits), Blocking (drag a performer forward to bring her up, aside to pan her, into the wings to rest her), Music box (the song on a punched paper roll, played on a music box), Collage, Lanes, and Poster. Each style downloads only when chosen, and the choice is kept; `?style=paper` asks for one.

  ![The eight stage styles: Spotlight, Paper theatre, Premiere, Blocking, Music box, Collage, Lanes, and Poster](.github/assets/styles.jpg)

- **Page**: the stage sits in an arch on a paper page, beside a printed-programme cast list whose names light up as each performer plays. A velvet curtain carries the show's moments: tuning up, the start, a file dragged over the page, the change of set, and the curtain call.
- **Languages**: English and Chinese, following the browser's language until the reader picks one; `?lang=zh` or `?lang=en` asks for one.
- **Usage counts**: midi.xat.sh reports anonymous events (the page opening, the first note, the pieces and files opened, style changes, time listened) to its own `/api/e`, which keeps them in Workers Analytics Engine. There are no cookies or user IDs, and a file's name never leaves the browser: only its size, length, and cast are counted.

The programme lists eight public-domain pieces: a built-in arrangement of Pachelbel's Canon in D, which opens the show, and seven typesettings from the [Mutopia Project](https://www.mutopiaproject.org) (see Credits). Its last entry opens your own file: `.mid`, `.midi`, `.kar`, or `.rmi`, up to 8 MB, read in the browser and never uploaded. Keys: Space plays and pauses, ← and → skip 5 seconds, O opens the programme.

## Getting Started

Requires [Node.js](https://nodejs.org) (LTS recommended) and [pnpm](https://pnpm.io/installation) 10.x.

```sh
pnpm install
pnpm dev
```

The SoundFont ships with the app as a gzipped SF3 (about 1.4 MB, from the 9.3 MB SF2), so the page loads nothing from other hosts.

| Command                       | Description                                                         |
| ----------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                    | Start the Vite dev server                                           |
| `pnpm build`                  | Type-check and build the web app into `apps/web/dist`               |
| `pnpm typecheck`              | Type-check all packages                                             |
| `pnpm lint`                   | Lint all packages                                                   |
| `pnpm lint:fix`               | Lint and auto-fix all packages                                      |
| `pnpm test`                   | Type-check the web app (no unit tests yet)                          |
| `pnpm --filter web soundfont` | Rebuild the SF3 from the original SF2 (needs ffmpeg with libvorbis) |
| `pnpm --filter web ui-font`   | Rebuild the Chinese UI font after changing Chinese copy             |
| `pnpm --filter web songs`     | Download the programme's pieces from Mutopia again (needs unzip)    |

`apps/web/dist` is a static site, deployed to [midi.xat.sh](https://midi.xat.sh) by Cloudflare Pages. There, `public/_headers` makes the hashed files under `/assets` cache for a year and keeps the `pages.dev` addresses out of search results. The page is in English at `/` and in Chinese at `/?lang=zh`: `index.html` links the two with hreflang, `src/i18n.ts` sets each one's title, description, and canonical link, and `public/sitemap.xml` lists both. `public/og.jpg` is the picture link previews show. Pages builds from the repository root, so it deploys the root `functions/` too: `functions/api/e.ts` hands the usage events to `apps/web/functions/api/e.ts`, and the project binds the Analytics Engine dataset `midicon_events` to it as `EVENTS` in production.

## Project Structure

```
apps/web/
├── functions/api/e.ts  # Receives the page's usage events
├── public/
│   ├── characters/     # Performer artwork, one WebP per instrument family
│   └── sets/           # Stage backdrops; each visit gets one at random
└── src/
    ├── audio/          # SpessaSynth player
    ├── song/           # MIDI parsing, instrument families, the programme's pieces
    ├── stage/          # three.js stage: lighting, performers, layout, notes
    ├── stagings/       # The other stage styles, drawn in the page
    ├── analytics.ts    # Anonymous usage events
    ├── i18n.ts         # English and Chinese copy
    └── app.tsx         # Page: the arch, curtain, programme, and transport
```

## Credits

- The SoundFont is A320U.sf2 by Milton Paredes (GPL-2.0), the same pinned file [signal](https://github.com/ryohey/signal) uses as "Signal Factory Sound". This repository stores and serves a re-encoded copy, `apps/web/src/audio/a320u.sf3gz`, made by `apps/web/scripts/build-soundfont.mjs`; its notice is [`apps/web/public/soundfont-license.txt`](apps/web/public/soundfont-license.txt).
- Seven of the programme's pieces are [Mutopia Project](https://www.mutopiaproject.org) typesettings, each marked Public Domain on its Mutopia page: Mozart's Dies irae (Martin Norbäck) and Queen of the Night aria (Deborah Lowrey), the first movement of Beethoven's Symphony No. 5 (Stelios Samelis), Grieg's Anitra's Dance (Deborah Lowrey), Handel's Hallelujah Chorus (Joshua Koo), Joplin's The Entertainer (Chris Sawer), and the Bach/Gounod Ave Maria (Yann Leprince). `apps/web/scripts/build-songs.mjs` downloads them into `apps/web/src/song/library/` and corrects the instruments of four whose MIDI export doesn't match the score.
- Type is [Fraunces](https://fonts.google.com/specimen/Fraunces), [Figtree](https://fonts.google.com/specimen/Figtree), and, for Chinese, [Noto Sans SC and Noto Serif SC](https://github.com/notofonts/noto-cjk), all under the SIL Open Font License.
- Scaffolded from [Monorepo-Template](https://github.com/withxat/Monorepo-Template).

## Author

**MIDI-Con** © [Xat](https://github.com/withxat), released under the [MIT](LICENSE) License.<br>
Authored and maintained by Xat with help from contributors ([list](https://github.com/withxat/MIDI-Con/graphs/contributors)).

> [Blog](https://xat.sh) · GitHub [@withxat](https://github.com/withxat) · Telegram [@withxat](https://t.me/withxat) · X [@withxat](https://x.com/withxat) · Email [i@xat.sh](mailto:i@xat.sh)
