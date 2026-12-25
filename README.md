# GRUDGE — audio-first chess vs Vex

GRUDGE is a standalone 3D chess game against **Vex**, a rigged, animated human NPC with a sharp tongue. Built for players who are dyslexic or simply hate reading while they play: very little on-screen text, one short spoken line at a time, large icon-led controls — and an opponent you can actually see talking.

**Voice is on by default and is Piper Alba only** — `en_GB-alba-medium`, synthesised locally in the browser with ONNX Runtime WebAssembly. **Vex's lip-sync is driven by that audio's real speaking volume**, not a canned talk loop.

![GRUDGE gameplay](docs/grudge-gameplay.png)

**Play online:** https://beatsaway.github.io/grudgechess/

## Start it

**Double-click `run.bat`** in this folder. It starts the zero-dependency Node server on `http://127.0.0.1:8796/` and opens your browser. Keep the console window open while you play.

Or, from this folder:

```powershell
npm start          # server + open browser
npm run serve      # server only
```

Needs Node.js 20+ and a current browser with WebGL 2 and WebAssembly SIMD (current Chrome, Edge, Firefox or Safari). The page fetches **Three.js r188** (`three@0.188.0`) and the Manrope/DM Mono fonts from their CDNs, so the first load needs internet access for those. Vex's RGNM assets and the Alba voice are bundled locally in `public/` — no avatar download, no voice cloud, no API key.

The first load warms the RGNM character rig and the local voice model, so the loading bar may take a few seconds before Play appears. After that, synthesis and animation are local and quick.

### GitHub Pages

The live URL above opens the game straight away — no tutorial/README screen and no extra path. GitHub Pages publishes this repository from the branch root, while the source app stays in `public/` (which `run.bat` serves locally). The repository-root `index.html` is a generated launcher that adds `<base href="./public/">`; every stylesheet, script, voice file and Vex asset then resolves under `/grudgechess/public/` while the address bar stays at `/grudgechess/`. `.nojekyll` keeps Pages serving the files unchanged.

After editing `public/index.html`, regenerate the launcher and commit it:

```powershell
npm run build:pages
```

The RGNM worker URL in the bundled runtime is subpath-relative (`./assets/worker-DC9qWS4B.js`), so it works on project Pages such as `/grudgechess/`, not only at a domain root.

**No Poe API is required.** Nothing in the published game calls Poe, OpenAI or any cloud model. Chess, the 150 short Vex lines, Piper Alba speech and Vex's lip-sync all run from files in this repository and in the browser. If the voice runtime cannot start, spoken lines still appear instantly as captions and the timing loop keeps Vex's mouth moving; if the RGNM character worker cannot start, the chess game and captions still work without the NPC. On GitHub Pages there is no local Node proxy at all — and none is needed.

## Vex, the NPC

Vex is the real RGNM actor from this workspace's DEADLOCK project (`The Lab Scientist` preset): a rigged, skinned 3D character with 69 bones, built from the bundled RGNM runtime and MakeHuman CC0 assets. There is no bird, owl, stand or procedural mascot in this edition.

- **Real skeletal animation.** She idles and shifts weight with the RGNM `idle` clip. She waves at boot, points while she thinks, laughs when she wins, bows when you win, and gives a small thumbs-up for a draw.
- **Lip-sync from speaking volume.** When Piper's audio starts, the game calls Vex's `beginSpeech()`; every audio frame, the Web Audio analyser's RMS level is passed to `setSpeechLevel()`; when the audio ends, `endSpeech()` closes her mouth. RGNM drives the jaw-opening and speech face morphs from that live level, so pauses and louder syllables visibly control her mouth.
- **Not tied to a fake timer.** The synthetic cadence only appears when voice is muted (for caption-only speech) or when the audio frame is silent at 60 Hz throttling; it never replaces real Piper volume when the voice is on.
- **Framed where you can see her.** Vex stands beside the right edge of the board, upper body and face turned toward the camera and player. The scene's camera-fit includes her, and the lighting rig gives her a warm front key plus a cool rim so her face stays readable next to the board.
- **Graceful failure.** If the RGNM worker cannot build, the chess game and Piper captions still boot without a character and the reason is recorded in the debug state. The browser suite requires the rig to load.

![Opening screen](docs/grudge-opening.png)

## The low-text edition

- **Opening: about 12 words total.** GRUDGE crown mark, *Your move.*, *Beat Vex.*, three level buttons — **Easy**, **Normal**, **Hard** — one **Play** button and the small note *You play White.*
- **Playing: five icon-only buttons.** Undo, sound, voice, help and new game live in the top bar with tooltips and accessible labels. The status chip uses one or two words: *Your move*, *Vex…*, *Check*, or the result.
- **One voice card, one line.** Vex's panel shows only her waveform, the line currently being spoken (six words maximum) and a **Reply…** field. No tabs, no banter feed, no scrolling move list, no typewriter caret.
- **Captions are immediate.** Words appear all at once with the audio, in plain high-contrast Manrope. Functional labels are normal sentence case, not tiny spaced capitals.
- **Everything else is behind an icon.** The list icon opens a compact **Moves** dialog with captured pieces; `?` opens **How to play**, reduced to six one-line tips; new game asks **Start over?** with Restart / Cancel; promotion is four glyphs labelled **Promote**; the result card is a title, one short line, three small stats and **Again** / **Menu**.
- **Simpler words everywhere.** Easy / Normal / Hard; Play, Restart, Cancel, Close, Again, Menu, Got it. Toasts are one to three words: *Wait.*, *Not legal.*, *Not yours.*, *No moves.*, *In check.*
- **Short dialogue too.** Vex has **150 local lines**, none longer than **six words**. Each line is one sentence and one immediate caption.
- **Layout.** Phones get a large board over a short voice strip; landscape phones put the voice panel beside the board. Tap targets are 36–56 px, focus is trapped in dialogs, focus rings are visible, and `prefers-reduced-motion` is respected. Sans-serif body copy is 15px or larger.

![Mobile gameplay](docs/grudge-mobile.png)

## Voice: Piper Alba, on by default

- **One fixed voice:** `en_GB-alba-medium` from the Piper voice collection. No voice picker and no alternative engine.
- **Local synthesis:** `public/piper.js` loads Piper's ONNX voice with ONNX Runtime Web WASM. `public/voice.js` plays the generated WAV through Web Audio and drives both the UI waveform and Vex's `setSpeechLevel()` from its RMS amplitude.
- **Warm at boot:** phonemizer, voice session and a warm-up line are prepared before Play is enabled. The loading bar combines Piper loading, RGNM dressing and scene setup.
- **Default on:** a fresh profile starts with voice enabled and the microphone button highlighted. Preferences use new `grudge-v2-*` keys so old saved settings from the earlier edition do not silently turn Alba off.
- **A polite queue:** at most one move-banter line waits behind the line currently playing; a newer event replaces the waiting one. Replies, undo lines and the end-of-game line interrupt immediately.
- **Voice off or Piper unavailable:** the same caption appears instantly and a small timing loop drives Vex's mouth and the waveform; the game stays fully usable. The voice icon disables itself if Piper could not start.
- **Sound is separate:** the speaker icon mutes only the Web Audio game effects. The microphone icon controls Piper's voice and Vex's lip-sync.

The bundled voice pieces are about 89 MB:

| Asset | Location |
|---|---|
| Alba ONNX model + config | `public/voice/en_GB-alba-medium.onnx[.json]` |
| Piper phonemizer JS/WASM/data | `public/phonemize/piper_phonemize.{js,wasm,data}` |
| ONNX Runtime Web + SIMD WASM | `public/vendor/piper/ort.min.js`, `public/vendor/piper/118/ort-wasm-simd.wasm` |

The RGNM runtime and character data add about 91 MB under `public/avatar/`.

## Chess included

- **Complete rules:** legal move generation, castling, en passant, all four promotions, pins and king safety; checkmate, stalemate, threefold repetition, the fifty-move rule and insufficient material. SAN move notation includes disambiguation and `+` / `#`.
- **Three local opponents:**

  | Button | Internal profile | Behaviour | Budget |
  |---|---|---|---|
  | **Easy** | `casual` | Gentle; samples generously among near-best moves. | depth 2, 0.32 s |
  | **Normal** | `sharp` | A fair club game; punishes obvious loose pieces. | depth 3, 0.95 s |
  | **Hard** | `ruthless` | Iterative deepening, no deliberate mistakes. | up to depth 5, 2.4 s |

  The hand-written negamax alpha-beta engine (`public/ai.js`) runs in a Web Worker with quiescence search, a transposition table, killers/history and tapered piece-square evaluation. A main-thread fallback covers worker failures.
- **Play:** tap a white piece, then a gold dot (quiet move) or orange ring (capture). Type `e4`, `Nf3`, `O-O`, `exd5`, `a8=Q` or coordinate moves like `e2e4` in Reply and press Enter. Type anything else to talk to Vex — she recognises hints, insults, praise, apologies, “good game”, trash-talk jabs and more, replying in two to six words.
- **Extras:** undo removes your last move and Vex's answer; Moves dialog shows moves and captures; help gives six one-line tips; new-game confirmation; Again and Menu.

### Shortcuts

| Key | Action |
|---|---|
| `U` | Undo |
| `M` | Toggle sounds |
| `V` | Toggle Piper Alba voice |
| `?` | How to play |
| `Esc` | Close help, history, promote or new-game dialogs |
| `Enter` | Start from the opening screen |
| Arrow keys | Move between Easy/Normal/Hard |

## Screenshots

| Opening | Mobile opening |
|---|---|
| ![Opening](docs/grudge-opening.png) | ![GRUDGE mobile opening](docs/grudge-mobile-opening.png) |

| Mobile play | How to play |
|---|---|
| ![GRUDGE mobile gameplay](docs/grudge-mobile.png) | ![How to play](docs/grudge-rules.png) |

| Vex wins | Promote |
|---|---|
| ![Result card](docs/grudge-result.png) | ![Promotion](docs/grudge-promotion.png) |

## Project layout

```text
grudge-chess/
  run.bat                 double-click local launcher (port 8796)
  server.mjs              loopback static server; CSP permits WASM + workers
  package.json            npm start / serve / test / test:browser
  index.html              generated GitHub Pages root launcher (base → public/)
  .nojekyll               publish static files raw on GitHub Pages
  scripts/
    build-pages.mjs       copies public/index.html + <base> into the root
  public/
    index.html            tiny audio-first UI; three@0.188.0 import map
    styles.css            sans-serif, icon-led responsive layouts
    scene.js              board, pieces, stage lighting and Vex placement/pose
    game.js               controller, Piper queue, worker bridge, RGNM boot
    piper.js              local Piper Alba ONNX/WASM engine
    voice.js              Web Audio playback + RMS speech meter
    audio.js              synthesised game sounds
    rules.js              rules, FEN, SAN, perft, game status
    ai.js                 evaluation + negamax search + small opening book
    ai-worker.js          Web Worker search entry
    taunts.js             150 short Vex lines (max 6 words) + classifier
    voice/                Alba model + config + NOTES.md
    phonemize/            Piper phonemizer JS/WASM/data
    vendor/piper/         ORT Web + SIMD WASM
    avatar/               RGNM runtime, worker, character assets, licence
    favicon.svg           crown mark
  tests/
    rules.test.mjs        14 rule and perft tests
    ai.test.mjs           7 evaluation/search tests
    taunts.test.mjs       8 banter/classification/short-line tests
    browser.test.mjs      optional 24-check Playwright end-to-end suite
  docs/                   screenshots
```

The original `mastermind-main` project is untouched. GRUDGE is a separate sibling game using the workspace's pinned Three.js r188 CDN convention. Vex's RGNM actor and runtime, the Piper Alba voice and its runtime were copied from this workspace's existing `kitchen/mastermind-vex` setup.

## Tests

```powershell
npm test
```

- **Rules — 14 tests:** initial moves, FEN round-trip, en passant, castling through check and rights, promotion, pins, mate/stalemate, SAN, typed-move parsing, fifty-move counter, malformed FEN, and perft (20 / 400 / 8,902 start; 48 / 2,039 / 97,862 Kiwipete).
- **AI — 7 tests:** evaluation symmetry, one-move blunder radar, mate-in-one at every level, taking a free queen, legal replies, opening-book sanity, terminals and the time limit.
- **Banter — 8 tests:** every gameplay category has at least two lines, every line is seven words or fewer and under 45 characters, no immediate repeats, capture interpolation, chat classification, sanitisation, and no markup or emoji.

Optional browser suite (Playwright + local Chrome/Edge):

```powershell
npm i -D playwright
npm run test:browser
```

If Playwright lives elsewhere, set `PLAYWRIGHT_MODULE`; set `CHROME_PATH` if Chrome/Edge is not in a standard location; set `GRUDGE_URL` to test an already-running server. Otherwise the suite starts its own server.

**It passed 24 checks here**, including:

- **Vex is a real rig:** a skinned mesh with 69 bones and `beginSpeech` / `setSpeechLevel` / `endSpeech` methods, parented into the 3D scene, loaded from the local RGNM runtime.
- **Piper Alba on by default:** a fresh profile has voice enabled; the Alba ONNX, phonemizer WASM and ORT SIMD WASM load; no other voice assets are requested; direct `piper.synthesize()` returns a real `RIFF` / `WAVE` buffer.
- **Audio-driven lip-sync:** during the first spoken line a watcher samples both the RGNM `mouthOpen` value and the real audio `voiceLevel`; the test requires non-zero level, an open mouth, and mouth+level active together, then verifies the mouth closes after Piper ends.
- **Animated NPC reactions:** she switches to `laugh` after `Qh4#` checkmate and `bow` after the player's checkmate win. Idle/rig pose remains active when silent.
- **Low-text interface:** opening ≤20 words; old tabs, banter feed, caption, caret and new-game text absent; compact Help and history dialogs; four-choice promotion; new-game question ≤6 words.
- **Chess and controls:** real click and touch moves, worker replies at Easy/Normal/Hard, undo, castling, en passant, check state, insufficient-material draw, checkmate, Again and Menu; sound/voice toggles and caption-only fallback.
- **Layout:** zero horizontal overflow at 1440×960 and 390×844, and a mobile panel that fits with no hidden scroll.

Responsive spot checks were also run at **1280×720, 1024×768, 768×1024, 375×667 and 844×390 landscape**.

## Notes

- Easy/Normal/Hard are strong casual club opponents. Hard is not Stockfish.
- Lip-sync is volume-driven: it tracks the real amplitude of Piper's speech, not a phoneme-by-phoneme viseme solve. Pauses and louder syllables correspond to the visible jaw and mouth shapes.
- The two bundled runtimes make the project about 183 MB on disk. The first boot compiles the ONNX voice, dresses the RGNM actor and builds the Three.js scene; a progress bar shows work and a 90-second watchdog reports slow/failed loads without cancelling them.
- There is no game persistence or online multiplayer. In-progress games live in page memory.
- The server binds `127.0.0.1`, checks the Host header, blocks path traversal, and sends a CSP that allows WebAssembly and blob workers but no external scripts beyond the pinned Three.js CDN and font CSS.
- If you change `PORT`, the banner prints the new URL. Default is `8796`, clear of the existing DEADLOCK/Alba ports.

## Credits and licences

- **GRUDGE** — design, code, short writing, chess AI and procedural board pieces built for this workspace.
- **Three.js r188** (MIT) — pinned `three@0.188.0` via jsDelivr, including `RoomEnvironment`, `RoundedBoxGeometry` and `BufferGeometryUtils`.
- **Vex / RGNM** — RGNM actor runtime and The Lab Scientist preset, MIT licence in `public/avatar/RGNM-LICENSE.txt`; character data (MakeHuman base mesh, targets, skins, proxies) is CC0 1.0 per that licence. Copied from the workspace's DEADLOCK project.
- **Piper Alba** — `en_GB-alba-medium` from the `rhasspy/piper-voices` collection, copied from the workspace's Piper bundle. See upstream for model terms.
- **Piper phonemizer / eSpeak NG data** and **ONNX Runtime Web** — copied from the same workspace Piper bundle; ONNX Runtime Web is MIT; see upstream projects for full licence details.
- **Manrope** and **DM Mono** via Google Fonts under their open font licences.
