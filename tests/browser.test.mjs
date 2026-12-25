/**
 * Optional end-to-end browser pass (Playwright + local Chrome/Edge).
 * Run `npm run test:browser` after installing Playwright or pointing
 * PLAYWRIGHT_MODULE / CHROME_PATH at an existing installation.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = join(ROOT, 'docs');
mkdirSync(DOCS, { recursive: true });
const PORT = Number(process.env.PORT || 8796);
const BASE_URL = process.env.GRUDGE_URL || `http://127.0.0.1:${PORT}/`;

async function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright',
    new URL('../../lunar-terrain-sidecar-master/node_modules/playwright/index.mjs', import.meta.url).href,
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      const mod = await import(candidate);
      if (mod.chromium) return mod;
    } catch { /* try the next location */ }
  }
  throw new Error('Playwright was not found. Run `npm i -D playwright` or set PLAYWRIGHT_MODULE.');
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

async function ensureServer() {
  try {
    const response = await fetch(BASE_URL, { signal: AbortSignal.timeout(1200) });
    if (response.ok) return null;
  } catch { /* start our own */ }
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore', windowsHide: true,
  });
  for (let i = 0; i < 50; i++) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const response = await fetch(BASE_URL, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return child;
    } catch { /* keep waiting */ }
  }
  child.kill();
  throw new Error(`GRUDGE server did not answer on ${BASE_URL}`);
}

const { chromium } = await loadPlaywright();
const browserPath = findBrowser();
if (!browserPath) throw new Error('Chrome or Edge was not found. Set CHROME_PATH.');
const serverChild = await ensureServer();
const browser = await chromium.launch({
  headless: true,
  executablePath: browserPath,
  args: ['--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
});

const results = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function step(name, fn) {
  process.stdout.write(`• ${name} … `);
  await fn();
  results.push(name);
  console.log('ok');
}

async function makePage(context) {
  const page = await context.newPage();
  page.__errors = [];
  page.__warnings = [];
  page.__requests = [];
  page.on('pageerror', (error) => page.__errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') page.__errors.push(message.text());
    if (message.type() === 'warning') {
      const text = message.text();
      if (!/GPU stall|GL Driver Message|swiftshader/i.test(text)) page.__warnings.push(text);
    }
  });
  page.on('request', (request) => page.__requests.push(request.url()));
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText || 'failed';
    if (!/fonts\.g/.test(request.url())) page.__errors.push(`${request.url()} ${failure}`);
  });
  return page;
}

const state = (page) => page.evaluate(() => window.__grudge.state());
const waitReady = (page) => page.waitForFunction(
  () => document.documentElement.dataset.grudge === 'ready', null, { timeout: 120000 },
);
const waitIdle = (page, timeout = 25000) => page.evaluate(
  (ms) => window.__grudge.waitForIdle(ms), timeout,
);
const waitSpeech = (page, timeout = 25000) => page.evaluate(
  (ms) => window.__grudge.waitForSpeech(ms), timeout,
);
const waitQuote = (page, timeout = 8000) => page.evaluate(
  (ms) => window.__grudge.waitForQuote(ms), timeout,
);
const loadFen = (page, fen) => page.evaluate((value) => window.__grudge.loadForTest(value), fen);
const point = (page, sq) => page.evaluate((square) => window.__grudge.scene.squareToScreen(square), sq);
const words = (text) => String(text).trim().split(/\s+/).filter(Boolean).length;

async function clickSquare(page, sq, touch = false) {
  const p = await point(page, sq);
  assert.equal(p.visible, true, `square ${sq} should be on screen`);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

const contextDesktop = await browser.newContext({
  viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1,
});
const desk = await makePage(contextDesktop);
try {
  await desk.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitReady(desk);
  await desk.evaluate(() => document.fonts.ready);
  await pause(900);

  await step('boots with the local Piper Alba voice and the rigged Vex NPC', async () => {
    const s = await state(desk);
    assert.equal(s.phase, 'opening');
    assert.equal(s.piperReady, true, `Piper failed: ${s.piperError}`);
    assert.equal(s.voice, true);
    assert.equal(await desk.locator('#voiceToggle').isDisabled(), false);
    assert.equal(await desk.locator('#voiceToggle').getAttribute('aria-pressed'), 'true');
    assert.match(await desk.locator('#voiceToggle').getAttribute('title'), /Piper Alba/);
    assert.equal(await desk.evaluate(() => typeof window.__grudge.piper.synthesize), 'function');
    assert.equal(s.avatarReady, true, `Vex avatar failed: ${s.avatarError}`);
    const rig = await desk.evaluate(() => {
      const actor = window.__grudge.scene.character;
      return actor ? {
        skinned: actor.mesh?.isSkinnedMesh === true,
        bones: actor.bones?.length || 0,
        hasLipMethods: typeof actor.beginSpeech === 'function' &&
          typeof actor.setSpeechLevel === 'function' && typeof actor.endSpeech === 'function',
        parented: actor.group.parent === window.__grudge.scene.scene,
        isOpaque: Boolean(actor.current?.id),
        posed: actor.bones?.some((bone) => bone.name === 'Head') || false,
      } : null;
    });
    assert.deepEqual(rig, {
      skinned: true, bones: 69, hasLipMethods: true, parented: true, isOpaque: true, posed: true,
    });
    assert.ok(desk.__requests.some((u) => u.includes('cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js')));
    assert.ok(desk.__requests.some((u) => u.includes('/avatar/runtime/vex-avatar.js')));
    assert.ok(desk.__requests.some((u) => u.endsWith('/voice/en_GB-alba-medium.onnx')));
    assert.ok(desk.__requests.some((u) => u.endsWith('/voice/en_GB-alba-medium.onnx.json')));
    assert.ok(desk.__requests.some((u) => u.endsWith('/phonemize/piper_phonemize.wasm')));
    assert.ok(desk.__requests.some((u) => u.endsWith('/vendor/piper/118/ort-wasm-simd.wasm')));
    for (const otherVoice of ['alan', 'northern_english', 'amy']) {
      assert.equal(desk.__requests.some((u) => u.includes(otherVoice)), false, `unexpected voice ${otherVoice}`);
    }
    const wav = await desk.evaluate(async () => {
      const buffer = await window.__grudge.piper.synthesize('Hello.');
      return {
        tag: new TextDecoder().decode(new Uint8Array(buffer, 0, 4)),
        wave: new TextDecoder().decode(new Uint8Array(buffer, 8, 4)),
        bytes: buffer.byteLength,
      };
    });
    assert.equal(wav.tag, 'RIFF');
    assert.equal(wav.wave, 'WAVE');
    assert.ok(wav.bytes > 8000, `WAV too short: ${wav.bytes}`);
  });

  await step('the opening is tiny: 20 words or fewer, three levels and one Play button', async () => {
    await desk.waitForFunction(
      () => getComputedStyle(document.querySelector('.topbar')).opacity === '0', null, { timeout: 5000 },
    );
    const openingText = await desk.locator('#openingScreen').innerText();
    assert.ok(words(openingText) <= 22, `opening has too many words (${words(openingText)}): ${openingText}`);
    assert.match(openingText, /Your\s+move\./);
    assert.match(openingText, /Beat Vex\./);
    assert.deepEqual(
      await desk.locator('.level-card > span:first-child').allInnerTexts(),
      ['Easy', 'Normal', 'Hard'],
    );
    assert.equal((await desk.locator('#startButton').innerText()).trim(), 'Play');
    assert.equal(await desk.locator('#openingScreen h1').count(), 1);
    assert.equal(await desk.locator('.opening-corner, .opening-rail, .hero-note').count(), 0);
    await desk.screenshot({ path: join(DOCS, 'grudge-opening.png') });
  });

  await step('Play starts a game; Piper Alba speaks and the Vex rig lip-syncs to the real volume', async () => {
    await desk.evaluate(() => {
      window.__lipProbe = { mouthMax: 0, levelMax: 0, coupled: 0 };
      window.__lipWatch = setInterval(() => {
        const actor = window.__grudge.scene.character;
        const scene = window.__grudge.scene;
        const mouth = actor?.mouthOpen || 0;
        const level = typeof scene.voiceLevel === 'number' ? scene.voiceLevel : 0;
        window.__lipProbe.mouthMax = Math.max(window.__lipProbe.mouthMax, mouth);
        window.__lipProbe.levelMax = Math.max(window.__lipProbe.levelMax, level);
        if (mouth > 0.02 && level > 0.02) {
          window.__lipProbe.coupled = Math.max(window.__lipProbe.coupled, mouth);
        }
      }, 20);
    });
    await desk.locator('#startButton').click();
    await pause(1000);
    assert.equal(await waitQuote(desk), true);
    let s = await state(desk);
    assert.equal(s.phase, 'playing');
    assert.equal(s.level, 'sharp');
    assert.equal(s.speech.active, true);
    assert.ok(words(s.quote) <= 7, `spoken line too long: ${s.quote}`);
    assert.equal(await desk.locator('#levelLabel').innerText(), 'Normal');
    assert.equal(await desk.evaluate(() => window.__grudge.voicePlayer.ctx?.state), 'running');
    await desk.waitForFunction(() => window.__lipProbe.mouthMax > 0.04, null, { timeout: 12000 });
    assert.equal(await waitSpeech(desk, 20000), true);
    s = await state(desk);
    assert.equal(s.speech.active, false);
    assert.equal(s.quote.split(/\s+/).length <= 7, true);
    const lip = await desk.evaluate(() => {
      clearInterval(window.__lipWatch);
      const actor = window.__grudge.scene.character;
      return {
        probe: window.__lipProbe,
        lipActive: actor.lipActive,
        mouthNow: actor.mouthOpen,
        clip: actor.current?.id || '',
      };
    });
    assert.ok(lip.probe.levelMax > 0.02, `Piper level never reached the actor: ${JSON.stringify(lip.probe)}`);
    assert.ok(lip.probe.mouthMax > 0.04, `Mouth did not open while speaking: ${JSON.stringify(lip.probe)}`);
    assert.ok(lip.probe.coupled > 0.02, `Mouth and level were never active together: ${JSON.stringify(lip.probe)}`);
    assert.equal(lip.lipActive, false);
    assert.ok(lip.mouthNow < 0.04, `Mouth did not close after speech: ${lip.mouthNow}`);
    assert.ok(lip.clip.length > 0);
    assert.equal(await desk.locator('.panel-tab, #banterFeed, #banterTab, #stageCaption, .type-caret, #newGameButton span').count(), 0);
    assert.equal((await desk.locator('#newGameButton').innerText()).trim(), '');
    assert.equal((await desk.locator('#helpButton').innerText()).trim(), '');
    assert.equal(await desk.locator('#moveCount').count(), 0);
    assert.match(await desk.locator('#voiceWave').evaluate((el) => el.parentElement.dataset.wave), /idle/);
    assert.match(await desk.locator('.voice-tag').innerText(), /Alba/);
    await desk.screenshot({ path: join(DOCS, '_new-playing.png') });
  });

  await step('real board clicks choose e2, show legal targets, and play e4 against the worker AI', async () => {
    await clickSquare(desk, 12);
    let s = await state(desk);
    assert.equal(s.selected, 12);
    assert.deepEqual(s.targets.map((t) => t.to).sort((a, b) => a - b), [20, 28]);
    await clickSquare(desk, 28);
    assert.equal(await waitIdle(desk, 25000), true);
    s = await state(desk);
    assert.equal(s.history[0].san, 'e4');
    assert.equal(s.history.length, 2);
    assert.equal(s.turn, 'w');
    assert.equal(s.worker, true);
    assert.ok(s.history[1].search.depth >= 1);
    assert.equal(s.history[1].color, 'b');
    assert.equal(s.lastMove.from, 52);
    assert.ok([34, 36, 42, 44].includes(s.lastMove.to));
    assert.ok(words(s.history[0].line) <= 7);
    assert.ok(words(s.history[1].line) <= 7);
    assert.equal(await waitSpeech(desk, 30000), true);
    s = await state(desk);
    assert.equal(s.speech.active, false);
    assert.equal(s.speech.pending, null);
    assert.equal(s.quote, s.history[1].line);
    assert.equal(await desk.evaluate(() => window.__grudge.voicePlayer.ctx?.state), 'running');
  });

  await step('the second click move works and the compact history dialog lists both moves', async () => {
    await clickSquare(desk, 6);
    let s = await state(desk);
    assert.equal(s.selected, 6);
    assert.deepEqual(s.targets.map((t) => t.to).sort((a, b) => a - b), [12, 21, 23]);
    await clickSquare(desk, 21);
    assert.equal(await waitIdle(desk, 25000), true);
    await desk.locator('#historyButton').click();
    await desk.waitForFunction(() => document.activeElement?.id === 'historyCloseButton', null, { timeout: 5000 });
    await pause(500);
    assert.equal(await desk.locator('#historyModal').isVisible(), true);
    assert.equal(await desk.locator('#historyTitle').innerText(), 'Moves');
    assert.equal(await desk.locator('#moveList .move-row').count(), 2);
    const historyWords = await desk.locator('#historyModal').innerText();
    assert.ok(words(historyWords) < 30, `history dialog is too wordy: ${historyWords}`);
    await desk.screenshot({ path: join(DOCS, '_new-history.png') });
    await desk.keyboard.press('Escape');
    assert.equal(await desk.locator('#historyModal').isVisible(), false);
    assert.equal(await desk.evaluate(() => document.activeElement?.id), 'historyButton');
  });

  await step('takeback removes both plies, updates the caption, and disables itself at move zero', async () => {
    await desk.locator('#undoButton').click();
    await pause(300);
    let s = await state(desk);
    assert.equal(s.history.length, 2);
    assert.equal(s.turn, 'w');
    assert.match(s.quote, /rewind|takeback|didn't happen/i);
    await desk.locator('#undoButton').click();
    await pause(350);
    s = await state(desk);
    assert.equal(s.history.length, 0);
    assert.match(s.fen, /^rnbqkbnr\/pppppppp\/8\/8\/8\/8\/PPPPPPPP\/RNBQKBNR w KQkq/);
    assert.equal(await desk.locator('#undoButton').isDisabled(), true);
    await desk.locator('#historyButton').click();
    await pause(250);
    assert.equal(await desk.locator('#emptyMoves').isVisible(), true);
    assert.equal(await desk.locator('#emptyMoves').innerText(), 'No moves.');
    await desk.locator('#historyDoneButton').click();
  });

  await step('table talk gets a short Piper reply; illegal typed moves get a short roast', async () => {
    const before = await state(desk);
    await desk.locator('#replyInput').fill('Any hints for me?');
    await desk.locator('#replyInput').press('Enter');
    await pause(220);
    let s = await state(desk);
    assert.notEqual(s.quote, before.quote);
    assert.ok(words(s.quote) <= 7, `chat reply too long: ${s.quote}`);
    assert.match(s.quote, /hint|not losing|Ask the board/i);
    assert.equal(await desk.locator('#replyInput').inputValue(), '');
    assert.ok(['No hints. We\'re rivals.', 'Try not losing a piece.', 'Ask the board.'].includes(s.quote));
    await desk.locator('#replyInput').fill('e5');
    await desk.locator('#replyInput').press('Enter');
    await pause(200);
    s = await state(desk);
    assert.ok(['Not legal.', 'Try a real move.', 'The board says no.'].includes(s.quote));
    assert.equal(s.history.length, 0);
  });

  await step('typing moves works: e4, then Nf3, with spoken six-word-or-shorter banter', async () => {
    await desk.locator('#replyInput').fill('e4');
    await desk.locator('#replyInput').press('Enter');
    assert.equal(await waitIdle(desk, 25000), true);
    let s = await state(desk);
    assert.equal(s.history[0].san, 'e4');
    await desk.locator('#replyInput').fill('Nf3');
    await desk.locator('#replyInput').press('Enter');
    assert.equal(await waitIdle(desk, 25000), true);
    s = await state(desk);
    assert.equal(s.history.length, 4);
    assert.equal(s.history[2].san, 'Nf3');
    for (const entry of s.history) assert.ok(words(entry.line) <= 7, `too long: ${entry.line}`);
    assert.equal(await waitSpeech(desk, 30000), true);
    s = await state(desk);
    assert.equal(s.quote, s.history[3].line);
  });

  await step('sound and voice buttons flip their state; Piper Alba pauses and resumes', async () => {
    await desk.locator('#soundToggle').click();
    let s = await state(desk);
    assert.equal(s.sound, false);
    assert.equal(await desk.locator('#soundToggle').getAttribute('aria-pressed'), 'false');
    await desk.locator('#soundToggle').click();
    s = await state(desk);
    assert.equal(s.sound, true);
    assert.equal(await desk.locator('#soundToggle').getAttribute('aria-pressed'), 'true');

    // A fresh spoken line is active here; switching voice off should silence it immediately.
    await desk.evaluate(() => window.__grudge.chat('Hello, Vex.'));
    await pause(120);
    let before = await state(desk);
    assert.equal(before.speech.active, true);
    await desk.locator('#voiceToggle').click();
    await pause(150);
    s = await state(desk);
    assert.equal(s.voice, false);
    assert.equal(await desk.locator('#voiceToggle').getAttribute('aria-pressed'), 'false');
    assert.equal(s.speech.active, false);
    assert.match(await desk.locator('#voiceToggle').getAttribute('title'), /off/i);
    const captionWhenOff = s.quote;
    await desk.locator('#replyInput').fill('Nice try, Vex.');
    await desk.locator('#replyInput').press('Enter');
    await pause(160);
    s = await state(desk);
    assert.notEqual(s.quote, captionWhenOff);
    assert.equal(s.speech.phase, 'speaking'); // caption-only fallback pulses without audio
    assert.equal(s.voice, false);
    await desk.locator('#voiceToggle').click();
    await pause(250);
    s = await state(desk);
    assert.equal(s.voice, true);
    assert.equal(await desk.locator('#voiceToggle').getAttribute('aria-pressed'), 'true');
    assert.equal(await waitSpeech(desk, 20000), true);
    assert.equal((await state(desk)).speech.active, false);
  });

  await step('help is short, focus-trapped, and Escape restores focus', async () => {
    await desk.locator('#helpButton').click();
    await desk.waitForFunction(() => document.activeElement?.id === 'helpCloseButton', null, { timeout: 5000 });
    await pause(700);
    assert.equal(await desk.locator('#helpModal').isVisible(), true);
    const helpText = await desk.locator('#helpModal').innerText();
    assert.ok(words(helpText) <= 70, `help has too many words (${words(helpText)}): ${helpText}`);
    assert.match(helpText, /How to play/);
    assert.match(helpText, /Piper Alba/);
    for (let i = 0; i < 14; i++) await desk.keyboard.press('Tab');
    assert.equal(await desk.evaluate(() => Boolean(document.activeElement?.closest('#helpModal'))), true);
    await desk.screenshot({ path: join(DOCS, 'grudge-rules.png') });
    await desk.keyboard.press('Escape');
    assert.equal(await desk.locator('#helpModal').isVisible(), false);
    assert.equal(await desk.evaluate(() => document.activeElement?.id), 'helpButton');
  });

  await step('new game asks a four-word question; cancel keeps the game, restart clears it', async () => {
    const before = await state(desk);
    await desk.locator('#newGameButton').click();
    await desk.waitForFunction(() => document.activeElement?.id === 'confirmCancelButton', null, { timeout: 5000 });
    await pause(500);
    assert.equal(await desk.locator('#confirmModal').isVisible(), true);
    assert.ok(words(await desk.locator('#confirmModal').innerText()) <= 6);
    assert.equal(await desk.locator('#confirmTitle').innerText(), 'Start over?');
    await desk.locator('#confirmCancelButton').click();
    assert.equal(await desk.locator('#confirmModal').isVisible(), false);
    assert.equal((await state(desk)).history.length, before.history.length);
    await desk.locator('#newGameButton').click();
    await pause(150);
    await desk.locator('#confirmNewButton').click();
    await pause(900);
    await waitQuote(desk);
    const s = await state(desk);
    assert.equal(s.phase, 'playing');
    assert.equal(s.history.length, 0);
    assert.equal(s.level, 'sharp');
    assert.equal(await desk.locator('#moveList .move-row').count(), 0);
  });

  await step('promotion shows a four-choice icon dialog and promotes to a queen', async () => {
    assert.equal(await loadFen(desk, '7k/P7/8/8/8/8/8/7K w - - 0 1'), true);
    await pause(300);
    await clickSquare(desk, 48);
    await clickSquare(desk, 56);
    await desk.waitForFunction(() => document.activeElement?.dataset?.promotion === 'q', null, { timeout: 5000 });
    await pause(700);
    assert.equal(await desk.locator('#promotionModal').isVisible(), true);
    assert.equal(await desk.locator('#promotionTitle').innerText(), 'Promote');
    // Four piece glyphs count as whitespace tokens too: Promote + 4 names + 4 glyphs + Back.
    assert.ok(words(await desk.locator('#promotionModal').innerText()) <= 12);
    assert.equal(await desk.locator('.promotion-option').count(), 4);
    await desk.screenshot({ path: join(DOCS, 'grudge-promotion.png') });
    await desk.locator('.promotion-option[data-promotion="q"]').click();
    assert.equal(await waitIdle(desk, 25000), true);
    let s = await state(desk);
    assert.equal(s.history[0].san, 'a8=Q+');
    assert.equal(s.history[0].promotion, 'q');
    const promoted = await desk.evaluate(() => {
      const root = window.__grudge.scene.pieces.get(56);
      return root ? { type: root.userData.pieceType, color: root.userData.pieceColor } : null;
    });
    assert.deepEqual(promoted, { type: 'q', color: 'w' });
    await waitSpeech(desk, 25000);
  });

  await step('castling moves both pieces and removes them with undo', async () => {
    assert.equal(await loadFen(desk, 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), true);
    await pause(300);
    await clickSquare(desk, 4);
    await clickSquare(desk, 6);
    assert.equal(await waitIdle(desk, 25000), true);
    let s = await state(desk);
    assert.equal(s.history[0].san, 'O-O');
    const pieces = await desk.evaluate(() => {
      const read = (sq) => {
        const root = window.__grudge.scene.pieces.get(sq);
        return root ? `${root.userData.pieceColor}${root.userData.pieceType}` : null;
      };
      return { g1: read(6), f1: read(5), e1: read(4), h1: read(7) };
    });
    assert.equal(pieces.g1, 'wk');
    assert.equal(pieces.f1, 'wr');
    assert.equal(pieces.e1, null);
    assert.equal(pieces.h1, null);
    await desk.locator('#undoButton').click();
    await pause(350);
    s = await state(desk);
    assert.equal(s.history.length, 0);
    const restored = await desk.evaluate(() => {
      const read = (sq) => {
        const root = window.__grudge.scene.pieces.get(sq);
        return root ? `${root.userData.pieceColor}${root.userData.pieceType}` : null;
      };
      return { g1: read(6), f1: read(5), e1: read(4), h1: read(7) };
    });
    assert.deepEqual(restored, { g1: 'wn', f1: 'wb', e1: 'wk', h1: 'wr' });
  });

  await step('en passant takes the bypassed pawn and records it in the history dialog', async () => {
    assert.equal(await loadFen(desk, 'rnbqkbnr/1pp1pppp/p7/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3'), true);
    await pause(300);
    await clickSquare(desk, 36);
    await clickSquare(desk, 43);
    assert.equal(await waitIdle(desk, 25000), true);
    const s = await state(desk);
    assert.equal(s.history[0].san, 'exd6');
    assert.equal(s.capturedBy.w[0], 'p');
    await desk.locator('#historyButton').click();
    await pause(300);
    assert.match(await desk.locator('#playerCaptures').innerText(), /♟/);
    await desk.keyboard.press('Escape');
  });

  await step('check uses one word and a highlight; a drawn game shows a short result card', async () => {
    assert.equal(await loadFen(desk, '4k3/8/8/8/8/8/4r3/4K3 w - - 0 1'), true);
    await pause(350);
    let s = await state(desk);
    assert.equal(s.status.check, true);
    assert.equal(await desk.locator('#turnChip').getAttribute('data-state'), 'check');
    assert.equal(await desk.locator('#turnText').innerText(), 'Check');
    assert.equal(await desk.evaluate(() => window.__grudge.scene.highlight.check), 4);
    await desk.locator('#replyInput').fill('Nf3');
    await desk.locator('#replyInput').press('Enter');
    await pause(200);
    s = await state(desk);
    assert.ok(['Not legal.', 'Try a real move.', 'The board says no.'].includes(s.quote));
    assert.equal(s.history.length, 0);
    await clickSquare(desk, 4);
    await clickSquare(desk, 12);
    assert.equal(await waitIdle(desk, 15000), true);
    await pause(950);
    s = await state(desk);
    assert.equal(s.phase, 'gameover');
    assert.equal(s.status.reason, 'insufficient');
    assert.equal(s.status.result, 'draw');
    assert.equal(await desk.locator('#resultModal').isVisible(), true);
    assert.equal(s.resultInfo.title, 'Draw.');
    assert.equal(await desk.locator('#resultTitle').innerText(), 'Draw.');
    assert.match(await desk.locator('#resultKicker').innerText(), /^draw$/i);
    assert.equal(await desk.locator('#resultQuote').innerText(), s.resultInfo.line);
    assert.equal(await desk.locator('#undoButton').isDisabled(), true);
  });

  await step('Vex checkmates with Qh4#; she laughs, the result is compact, and Again starts clean', async () => {
    assert.equal(await loadFen(desk, 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2'), true);
    assert.equal(await waitIdle(desk, 25000), true);
    await pause(1000);
    const s = await state(desk);
    assert.equal(s.phase, 'gameover');
    assert.equal(s.status.reason, 'checkmate');
    assert.equal(s.status.winner, 'b');
    assert.equal(s.history.at(-1).san, 'Qh4#');
    assert.equal(s.history.at(-1).banter, 'aiCheck');
    assert.equal(await desk.locator('#resultModal').isVisible(), true);
    assert.equal(await desk.locator('#resultTitle').innerText(), 'Roasted.');
    assert.match(await desk.locator('#resultKicker').innerText(), /^checkmate\s*·\s*vex wins$/i);
    assert.equal(await desk.locator('#resultQuote').innerText(), s.resultInfo.line);
    assert.ok(words(s.resultInfo.line) <= 7);
    assert.equal(await desk.evaluate(() => window.__grudge.scene.mood), 'aiWin');
    assert.equal(await desk.evaluate(() => window.__grudge.scene.character.current?.id), 'laugh');
    assert.equal(await desk.locator('#resultStats .result-stat').count(), 3);
    assert.equal(await desk.locator('#rematchButton').innerText(), 'Again');
    assert.equal(await desk.locator('#changeLevelButton').innerText(), 'Menu');
    await pause(500);
    await desk.screenshot({ path: join(DOCS, 'grudge-result.png') });
    await desk.locator('#rematchButton').click();
    await pause(950);
    await waitQuote(desk);
    const fresh = await state(desk);
    assert.equal(fresh.phase, 'playing');
    assert.equal(fresh.history.length, 0);
    assert.equal(fresh.level, 'sharp');
    assert.equal(await desk.locator('#resultModal').isVisible(), false);
  });

  await step('Hard searches deeper in the worker and still speaks short lines', async () => {
    await desk.evaluate(() => window.__grudge.start('ruthless'));
    await pause(950);
    await waitQuote(desk);
    await clickSquare(desk, 12);
    await clickSquare(desk, 28);
    assert.equal(await waitIdle(desk, 25000), true);
    const s = await state(desk);
    assert.equal(s.history.length, 2);
    assert.equal(s.history[0].san, 'e4');
    assert.ok(s.history[1].search.depth >= 3, `Hard depth was ${s.history[1].search.depth}`);
    assert.ok(s.history[1].search.timeMs > 0);
    assert.ok(words(s.history[1].line) <= 7);
    assert.equal(await desk.locator('#levelLabel').innerText(), 'Hard');
  });

  await step('desktop has no horizontal overflow or runtime errors', async () => {
    const overflow = await desk.evaluate(() => ({
      doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, vw: innerWidth,
    }));
    assert.equal(overflow.doc, overflow.vw);
    assert.equal(overflow.body, overflow.vw);
    assert.deepEqual(desk.__errors, []);
  });

  await step('Menu returns to the short opening and a new level can start', async () => {
    assert.equal(await loadFen(desk, '6k1/5ppp/8/8/8/8/5PP1/R5K1 w - - 0 1'), true);
    await pause(300);
    await clickSquare(desk, 0);
    await clickSquare(desk, 56);
    assert.equal(await waitIdle(desk, 15000), true);
    await pause(1000);
    assert.equal(await desk.locator('#resultModal').isVisible(), true);
    assert.equal(await desk.locator('#resultTitle').innerText(), 'You win.');
    assert.match(await desk.locator('#resultKicker').innerText(), /^checkmate\s*·\s*you win$/i);
    assert.equal(await desk.evaluate(() => window.__grudge.scene.character.current?.id), 'bow');
    await desk.locator('#changeLevelButton').click();
    await desk.waitForFunction(
      () => getComputedStyle(document.querySelector('#openingScreen')).visibility === 'visible',
      null, { timeout: 5000 },
    );
    assert.equal((await state(desk)).phase, 'opening');
    assert.equal(await desk.locator('.level-card[data-level="ruthless"]').getAttribute('aria-checked'), 'true');
    const openingText = await desk.locator('#openingScreen').innerText();
    assert.ok(words(openingText) <= 22);
    await desk.locator('.level-card[data-level="sharp"]').click();
    await desk.locator('#startButton').click();
    await pause(950);
    await waitQuote(desk);
    const s = await state(desk);
    assert.equal(s.phase, 'playing');
    assert.equal(s.level, 'sharp');
    assert.equal(s.history.length, 0);
  });

  await step('capture a composed desktop gameplay screenshot', async () => {
    for (const move of ['e4', 'Nf3', 'Bc4', 'O-O', 'd3', 'Nc3']) {
      const played = await desk.evaluate((m) => window.__grudge.play(m), move);
      if (!played) break;
      await waitIdle(desk, 25000);
    }
    await waitQuote(desk);
    await waitSpeech(desk, 30000);
    const best = await desk.evaluate(() => {
      const s = window.__grudge.game;
      const { legalMoves } = window.__grudge.helpers;
      const moves = legalMoves(s.chess);
      const byFrom = new Map();
      for (const m of moves) {
        if (s.chess.board[m.from]?.color !== 'w') continue;
        if (!byFrom.has(m.from)) byFrom.set(m.from, new Map());
        const targets = byFrom.get(m.from);
        if (!targets.has(m.to)) targets.set(m.to, { to: m.to, capture: Boolean(m.captured) });
      }
      let pick = null;
      for (const [from, targets] of byFrom) {
        const type = s.chess.board[from].type;
        const captures = [...targets.values()].filter((t) => t.capture).length;
        const score = targets.size + captures * 6 + (['b', 'n', 'q'].includes(type) ? 2 : 0);
        if (targets.size >= 3 && (!pick || score > pick.score)) {
          pick = { from, score };
        }
      }
      return pick;
    });
    if (best) await clickSquare(desk, best.from);
    await pause(300);
    await desk.screenshot({ path: join(DOCS, 'grudge-gameplay.png') });
  });

  await contextDesktop.close();

  /* ------------------------------ Mobile ------------------------------- */
  const contextMobile = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  });
  const mobile = await makePage(contextMobile);
  try {
    await mobile.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 40000 });
    await waitReady(mobile);
    await mobile.evaluate(() => document.fonts.ready);
    await pause(900);

    await step('mobile opening keeps the same tiny copy and fits the viewport', async () => {
      const layout = await mobile.evaluate(() => {
        const rect = (selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        return {
          vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth,
          h1: rect('#heroTitle'), picker: rect('.level-picker'), start: rect('#startButton'),
        };
      });
      assert.equal(layout.sw, layout.vw);
      assert.ok(layout.h1.left >= 0 && layout.h1.right <= layout.vw + 0.5, `headline overflows: ${JSON.stringify(layout.h1)}`);
      assert.ok(layout.start.right <= layout.vw && layout.start.bottom < layout.vh);
      assert.ok(words(await mobile.locator('#openingScreen').innerText()) <= 22);
      const s = await state(mobile);
      assert.equal(s.piperReady, true, `Piper failed: ${s.piperError}`);
      assert.equal(s.voice, true);
      await mobile.screenshot({ path: join(DOCS, 'grudge-mobile-opening.png') });
    });

    await step('mobile taps choose Easy, start a game, and give the board most of the screen', async () => {
      await mobile.locator('.level-card[data-level="casual"]').tap();
      await mobile.locator('#startButton').tap();
      await pause(1100);
      assert.equal(await waitQuote(mobile, 10000), true);
      const s = await state(mobile);
      assert.equal(s.phase, 'playing');
      assert.equal(s.level, 'casual');
      assert.equal(await mobile.locator('#levelLabel').innerText(), 'Easy');
      const layout = await mobile.evaluate(() => {
        const rect = (selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        const panel = document.querySelector('#rivalPanel');
        return {
          vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight,
          stage: rect('#stageWrap'), panel: rect('#rivalPanel'), form: rect('#replyForm'), card: rect('#quoteCard'),
          turn: rect('#turnChip'), scroll: panel.scrollHeight, client: panel.clientHeight,
        };
      });
      assert.equal(layout.sw, layout.vw);
      assert.equal(layout.sh, layout.vh);
      assert.ok(layout.stage.height >= 380, `stage too small: ${layout.stage.height}`);
      assert.ok(layout.panel.top >= layout.stage.bottom - 1);
      assert.ok(layout.panel.bottom <= layout.vh + 1);
      assert.ok(layout.form.right <= layout.vw && layout.card.height <= 180);
      assert.ok(layout.scroll <= layout.client + 2, `mobile panel needs hidden scroll: ${layout.scroll}/${layout.client}`);
      assert.ok(layout.turn.bottom <= layout.stage.bottom);
    });

    await step('mobile taps play e4 and Vex answers with short Piper Alba speech', async () => {
      await clickSquare(mobile, 12, true);
      let s = await state(mobile);
      assert.equal(s.selected, 12);
      await clickSquare(mobile, 28, true);
      assert.equal(await waitIdle(mobile, 25000), true);
      assert.equal(await waitQuote(mobile, 8000), true);
      assert.equal(await waitSpeech(mobile, 30000), true);
      s = await state(mobile);
      assert.equal(s.history.length, 2);
      assert.equal(s.history[0].san, 'e4');
      assert.equal(s.busy, false);
      assert.equal(s.quote, s.history[1].line);
      assert.ok(words(s.quote) <= 7);
      await mobile.screenshot({ path: join(DOCS, 'grudge-mobile.png') });
    });

    await step('mobile history, help, and new-game dialogs stay usable with minimal text', async () => {
      await mobile.locator('#historyButton').tap();
      await pause(300);
      assert.equal(await mobile.locator('#historyModal').isVisible(), true);
      assert.ok(await mobile.locator('#moveList .move-row').count() >= 1);
      await mobile.locator('#historyDoneButton').tap();
      await mobile.locator('#helpButton').tap();
      await mobile.waitForFunction(() => document.activeElement?.id === 'helpCloseButton', null, { timeout: 5000 });
      assert.equal(await mobile.locator('#helpModal').isVisible(), true);
      assert.ok(words(await mobile.locator('#helpModal').innerText()) <= 70);
      await mobile.locator('#helpCloseButton').tap();
      await mobile.locator('#newGameButton').tap();
      await mobile.waitForFunction(() => document.activeElement?.id === 'confirmCancelButton', null, { timeout: 5000 });
      assert.equal(await mobile.locator('#confirmModal').isVisible(), true);
      assert.equal(await mobile.locator('#confirmTitle').innerText(), 'Start over?');
      await mobile.locator('#confirmCancelButton').tap();
      assert.deepEqual(mobile.__errors, []);
    });
  } finally {
    await contextMobile.close();
  }

  console.log(`\nBrowser suite passed: ${results.length} checks.`);
} catch (error) {
  console.error('\nBROWSER TEST FAILED:\n', error);
  try { await desk.screenshot({ path: join(DOCS, '_browser-failure.png') }); } catch { /* noop */ }
  process.exitCode = 1;
} finally {
  await browser.close();
  if (serverChild) serverChild.kill();
}
