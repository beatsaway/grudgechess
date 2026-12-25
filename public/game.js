/**
 * GRUDGE — audio-first game controller.
 *
 * Minimal text interface, a local chess AI worker, and one fixed voice:
 * Piper Alba, synthesised entirely inside this browser tab.
 */
import { GrudgeScene } from './scene.js';
import { SoundKit } from './audio.js';
import { PiperAlba, hasWasmSimd } from './piper.js';
import { PiperVoicePlayer } from './voice.js';
import { DIFFICULTIES, findBestMove, quickEval } from './ai.js';
import {
  BLACK, WHITE, PIECE_NAMES, findKing, findMoveByText, fromFen, getGameStatus,
  initialState, isKingInCheck, legalMoves, makeMove, moveToSan, moveToUci,
  positionKey, toFen,
} from './rules.js';
import { TauntBook, cleanChatText, openingCategory } from './taunts.js';

const GLYPHS = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const PIECE_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };
const ILLEGAL_MOVE_LINES = ['Not legal.', 'Try a real move.', 'The board says no.'];
const MOVE_LIKE = /^(?:[a-h][1-8][a-h][1-8][qrbn]?|o-o(?:-o)?|[kqrbn][a-h]?[1-8]?x?[a-h][1-8](?:=?[qrbn])?[+#]?|[a-h](?:x[a-h])?[1-8](?:=?[qrbn])?[+#]?)$/i;

const $ = (id) => document.getElementById(id);
const cloneTargets = (targets) => targets.map((t) => ({ to: t.to, capture: t.capture }));
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

const game = {
  phase: 'boot',
  level: 'sharp',
  selectedLevel: 'sharp',
  runId: 0,
  chess: initialState(),
  history: [],
  positionCounts: new Map(),
  capturedBy: { w: [], b: [] },
  selected: null,
  targets: [],
  lastMove: null,
  status: { over: false, check: false, result: null, reason: null, winner: null },
  busy: false,
  aiThinking: false,
  aiToken: 0,
  worker: null,
  currentQuote: '',
  pendingPromotion: null,
  resultInfo: null,
  turnTextOverride: '',
  resultTimer: null,
  voiceReady: false,
  voiceError: '',
};

const speech = {
  active: false,
  phase: 'idle',
  current: null,
  pending: null,
  seq: 0,
  timer: null,
};

const ui = {};
const taunts = new TauntBook();
let scene = null;
let sound = null;
let piper = null;
let voicePlayer = null;
let avatar = null;
let avatarError = '';
let soundEnabled = true;
let voiceEnabled = true;
let toastTimer = null;
let idleTimer = null;
let idleStage = 0;
let thinkingQuipTimer = null;
let lastModalFocus = null;
let bound = false;
let booted = false;

/* ---------------------------- DOM / preferences -------------------------- */

function cacheDom() {
  Object.assign(ui, {
    app: $('app'), bootOverlay: $('bootOverlay'), bootBar: $('bootBar'), bootText: $('bootText'),
    openingScreen: $('openingScreen'), startButton: $('startButton'), startLabel: $('startLabel'),
    topbar: document.querySelector('.topbar'), layout: document.querySelector('.layout'),
    scene: $('scene'), toast: $('toast'), rivalPanel: $('rivalPanel'), quoteCard: $('quoteCard'),
    quoteVisible: $('quoteVisible'), quoteLive: $('quoteLive'), levelLabel: $('levelLabel'),
    replyForm: $('replyForm'), replyInput: $('replyInput'), replySend: $('replySend'),
    playerCaptures: $('playerCaptures'), rivalCaptures: $('rivalCaptures'),
    historyButton: $('historyButton'), historyModal: $('historyModal'),
    historyCloseButton: $('historyCloseButton'), historyDoneButton: $('historyDoneButton'),
    moveList: $('moveList'), emptyMoves: $('emptyMoves'),
    undoButton: $('undoButton'), soundToggle: $('soundToggle'), voiceToggle: $('voiceToggle'),
    helpButton: $('helpButton'), newGameButton: $('newGameButton'),
    helpModal: $('helpModal'), helpCloseButton: $('helpCloseButton'), helpDoneButton: $('helpDoneButton'),
    promotionModal: $('promotionModal'), promotionGrid: $('promotionGrid'), promotionCancel: $('promotionCancel'),
    confirmModal: $('confirmModal'), confirmNewButton: $('confirmNewButton'),
    confirmCancelButton: $('confirmCancelButton'), resultModal: $('resultModal'),
    resultCard: document.querySelector('.result-card'), resultKicker: $('resultKicker'),
    resultTitle: $('resultTitle'), resultQuote: $('resultQuote'), resultStats: $('resultStats'),
    rematchButton: $('rematchButton'), changeLevelButton: $('changeLevelButton'),
    turnChip: $('turnChip'), turnText: $('turnText'),
    levelCards: Array.from(document.querySelectorAll('.level-card')),
  });
}

function loadPrefs() {
  try {
    const savedSound = window.localStorage.getItem('grudge-v2-sound');
    const savedVoice = window.localStorage.getItem('grudge-v2-voice');
    const savedLevel = window.localStorage.getItem('grudge-v2-level');
    if (savedSound === '0' || savedSound === '1') soundEnabled = savedSound === '1';
    if (savedVoice === '0' || savedVoice === '1') voiceEnabled = savedVoice === '1';
    if (savedLevel && DIFFICULTIES[savedLevel]) {
      game.selectedLevel = savedLevel;
      game.level = savedLevel;
    }
  } catch { /* defaults are fine */ }
}

function savePrefs() {
  try {
    window.localStorage.setItem('grudge-v2-sound', soundEnabled ? '1' : '0');
    window.localStorage.setItem('grudge-v2-voice', voiceEnabled ? '1' : '0');
    window.localStorage.setItem('grudge-v2-level', game.selectedLevel);
  } catch { /* optional */ }
}

function setBackgroundInert(inert) {
  ui.topbar.inert = inert;
  ui.layout.inert = inert;
}

function updateSoundUI() {
  ui.soundToggle.setAttribute('aria-pressed', String(soundEnabled));
  ui.soundToggle.setAttribute('aria-label', soundEnabled ? 'Mute sounds' : 'Turn sounds on');
  ui.soundToggle.title = soundEnabled ? 'Sounds: on' : 'Sounds: off';
}

function updateVoiceUI() {
  const on = game.voiceReady && voiceEnabled;
  ui.voiceToggle.disabled = !game.voiceReady;
  ui.voiceToggle.setAttribute('aria-pressed', String(on));
  if (!game.voiceReady) {
    ui.voiceToggle.setAttribute('aria-label', 'Voice unavailable');
    ui.voiceToggle.title = 'Voice unavailable';
  } else if (voiceEnabled) {
    ui.voiceToggle.setAttribute('aria-label', 'Mute voice: Piper Alba');
    ui.voiceToggle.title = 'Voice: Piper Alba (on)';
  } else {
    ui.voiceToggle.setAttribute('aria-label', 'Turn voice on: Piper Alba');
    ui.voiceToggle.title = 'Voice: Piper Alba (off)';
  }
}

function showToast(text, duration = 1500) {
  clearTimeout(toastTimer);
  ui.toast.textContent = text;
  ui.toast.classList.add('is-visible');
  toastTimer = window.setTimeout(() => ui.toast.classList.remove('is-visible'), duration);
}

/* --------------------------- Piper Alba speech --------------------------- */

function updateWave() {
  let mode = 'idle';
  if (speech.phase === 'loading') mode = 'loading';
  else if (speech.phase === 'speaking') mode = 'speaking';
  else if (game.aiThinking) mode = 'thinking';
  ui.quoteCard.dataset.wave = mode;
}

function showCaption(text) {
  game.currentQuote = text;
  ui.quoteVisible.textContent = text;
  ui.quoteLive.textContent = text;
}

function clearCaption() {
  game.currentQuote = '';
  ui.quoteVisible.textContent = '';
  ui.quoteLive.textContent = '';
}

function durationForText(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return clamp(750 + words * 290, 1400, 6200);
}

function stopSpeech() {
  speech.seq += 1;
  clearTimeout(speech.timer);
  speech.timer = null;
  speech.active = false;
  speech.phase = 'idle';
  speech.current = null;
  speech.pending = null;
  if (voicePlayer) voicePlayer.stop();
  if (scene) {
    scene.setVoiceLevel(null);
    scene.setTalking(false);
  }
  updateWave();
}

function finishSpeech(seq) {
  if (seq !== speech.seq) return;
  clearTimeout(speech.timer);
  speech.timer = null;
  speech.active = false;
  speech.phase = 'idle';
  speech.current = null;
  if (scene) {
    scene.setVoiceLevel(null);
    scene.setTalking(false);
  }
  const next = speech.pending;
  speech.pending = null;
  if (next) {
    if (voiceEnabled && game.voiceReady && piper && voicePlayer) playSpeech(next);
    else sayWithoutPiper(next);
  } else {
    updateWave();
  }
}

function speechFallbackTimer(seq, text) {
  clearTimeout(speech.timer);
  speech.phase = 'speaking';
  if (scene) {
    scene.setVoiceLevel(null);
    scene.setTalking(true);
  }
  updateWave();
  speech.timer = window.setTimeout(() => finishSpeech(seq), durationForText(text));
}

function playSpeech(text) {
  speech.seq += 1;
  const seq = speech.seq;
  clearTimeout(speech.timer);
  speech.timer = null;
  speech.active = true;
  speech.phase = 'loading';
  speech.current = text;
  speech.pending = null;
  showCaption(text);
  updateWave();
  let pendingPlayback;
  try {
    pendingPlayback = voicePlayer.play(piper, text, {
      onStart: () => {
        if (seq !== speech.seq) return;
        speech.phase = 'speaking';
        scene?.setTalking(true);
        updateWave();
      },
      onLevel: (level) => {
        if (seq !== speech.seq) return;
        scene?.setVoiceLevel(level);
      },
    });
  } catch (error) {
    console.warn('[GRUDGE] Piper voice playback failed:', error);
    speechFallbackTimer(seq, text);
    return;
  }
  pendingPlayback.then((result) => {
    if (seq !== speech.seq) return;
    if (result === 'failed') {
      speechFallbackTimer(seq, text);
      return;
    }
    finishSpeech(seq);
  }).catch((error) => {
    if (seq !== speech.seq) return;
    console.warn('[GRUDGE] Piper voice playback error:', error);
    speechFallbackTimer(seq, text);
  });
}

/** Caption-only speech: used when voice is off or Piper is unavailable. */
function sayWithoutPiper(text) {
  stopSpeech();
  const seq = speech.seq;
  speech.active = true;
  speech.phase = 'speaking';
  speech.current = text;
  speech.pending = null;
  showCaption(text);
  scene?.setVoiceLevel(null);
  scene?.setTalking(true);
  updateWave();
  speech.timer = window.setTimeout(() => finishSpeech(seq), durationForText(text));
}

/**
 * Speak a line. With Piper on, at most one line is pending: the newest wins,
 * so short move banter never builds up a backlog or cuts a sentence in half.
 * `interrupt` cancels current audio for replies, undo and end-of-game lines.
 */
function say(text, { interrupt = false } = {}) {
  if (!text) return;
  if (!voiceEnabled || !game.voiceReady || !piper || !voicePlayer) {
    sayWithoutPiper(text);
    return;
  }
  if (interrupt) {
    stopSpeech();
    playSpeech(text);
    return;
  }
  if (speech.active) {
    speech.pending = text;
    return;
  }
  playSpeech(text);
}

function stopAllAudioSpeech() {
  stopSpeech();
}

/* ------------------------------- Levels --------------------------------- */

function renderLevelPicker() {
  for (const card of ui.levelCards) {
    const selected = card.dataset.level === game.selectedLevel;
    card.classList.toggle('is-selected', selected);
    card.setAttribute('aria-checked', String(selected));
    card.tabIndex = selected ? 0 : -1;
  }
}

function setSelectedLevel(level, focusCard = false) {
  if (!DIFFICULTIES[level]) return;
  game.selectedLevel = level;
  renderLevelPicker();
  savePrefs();
  if (focusCard) {
    const selected = ui.levelCards.find((card) => card.dataset.level === level);
    if (selected) selected.focus({ preventScroll: true });
  }
}

/* ----------------------------- Render state ------------------------------ */

function updateTurnUI() {
  let state = 'idle';
  let text = 'Ready';
  let title = '';
  if (game.phase === 'playing') {
    if (game.aiThinking || game.chess.turn === BLACK) {
      state = 'thinking';
      text = 'Vex…';
      title = 'Vex is thinking';
    } else if (game.status && game.status.check) {
      state = 'check';
      text = 'Check';
      title = 'Your king is in check';
    } else {
      state = 'your';
      text = 'Your move';
    }
  } else if (game.phase === 'gameover') {
    state = 'over';
    text = game.turnTextOverride || 'Done';
  }
  ui.turnChip.dataset.state = state;
  ui.turnText.textContent = text;
  ui.turnChip.title = title;
  ui.app.dataset.thinking = String(game.aiThinking);
}

function updateUndoButton() {
  const hasPlayerMove = game.history.some((entry) => entry.color === WHITE);
  ui.undoButton.disabled = !scene || game.phase !== 'playing' || game.busy ||
    game.aiThinking || !hasPlayerMove;
}

function clearChildren(element) {
  while (element.firstChild) element.removeChild(element.firstChild);
}

function scrollMovesToBottom() {
  if (ui.historyModal.hidden) return;
  window.requestAnimationFrame(() => {
    const container = ui.moveList;
    container.scrollTop = container.scrollHeight;
  });
}

function renderMoveList() {
  clearChildren(ui.moveList);
  ui.emptyMoves.hidden = game.history.length > 0;
  if (!game.history.length) return;
  const lastIndex = game.history.length - 1;
  for (let i = 0; i < game.history.length; i += 2) {
    const row = document.createElement('div');
    row.className = 'move-row';
    const number = document.createElement('span');
    number.className = 'move-no';
    number.textContent = String(Math.floor(i / 2) + 1).padStart(2, '0');
    const whiteSan = document.createElement('span');
    whiteSan.className = 'move-san';
    whiteSan.textContent = game.history[i].san;
    if (i === lastIndex) whiteSan.classList.add('is-latest');
    const blackSan = document.createElement('span');
    blackSan.className = 'move-san';
    if (game.history[i + 1]) {
      blackSan.textContent = game.history[i + 1].san;
      if (i + 1 === lastIndex) blackSan.classList.add('is-latest');
    }
    row.append(number, whiteSan, blackSan);
    ui.moveList.append(row);
  }
  scrollMovesToBottom();
}

function renderSpoils() {
  const fill = (element, types) => {
    clearChildren(element);
    if (!types.length) {
      const empty = document.createElement('i');
      empty.textContent = '—';
      element.append(empty);
      return;
    }
    const sorted = types.slice().sort((a, b) => PIECE_ORDER[a] - PIECE_ORDER[b]);
    for (const type of sorted) {
      const span = document.createElement('span');
      span.textContent = GLYPHS[type] || '';
      span.title = PIECE_NAMES[type] || 'piece';
      element.append(span);
    }
  };
  fill(ui.playerCaptures, game.capturedBy.w);
  fill(ui.rivalCaptures, game.capturedBy.b);
}

function updateHighlights() {
  if (!scene) return;
  const check = game.status && game.status.check
    ? findKing(game.chess.board, game.chess.turn)
    : null;
  scene.setHighlights({
    selected: game.selected,
    targets: cloneTargets(game.targets),
    lastMove: game.lastMove,
    check,
  });
}

/* ------------------------------ Modal flow ------------------------------- */

function topDialog() {
  if (!ui.resultModal.hidden) return ui.resultModal;
  if (!ui.promotionModal.hidden) return ui.promotionModal;
  if (!ui.historyModal.hidden) return ui.historyModal;
  if (!ui.confirmModal.hidden) return ui.confirmModal;
  if (!ui.helpModal.hidden) return ui.helpModal;
  if (game.phase === 'opening') return ui.openingScreen;
  return null;
}

function trapFocus(event) {
  if (event.key !== 'Tab') return;
  const dialog = topDialog();
  if (!dialog) return;
  const focusable = Array.from(dialog.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
  )).filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
    event.preventDefault();
    first.focus();
  }
}

function rememberFocus() {
  if (document.activeElement instanceof HTMLElement) lastModalFocus = document.activeElement;
}

function showModal(modal, focusTarget) {
  rememberFocus();
  modal.hidden = false;
  window.requestAnimationFrame(() => {
    const target = focusTarget || modal.querySelector('button:not([disabled])');
    if (target) target.focus({ preventScroll: true });
  });
}

function hideModal(modal, restoreFocus = true) {
  modal.hidden = true;
  if (restoreFocus) {
    const target = lastModalFocus;
    lastModalFocus = null;
    if (target && document.contains(target) && !target.closest('[hidden]') && !target.closest('[inert]')) {
      target.focus({ preventScroll: true });
    }
  }
}

function hideAllModals() {
  ui.promotionModal.hidden = true;
  ui.confirmModal.hidden = true;
  ui.helpModal.hidden = true;
  ui.historyModal.hidden = true;
  ui.resultModal.hidden = true;
  game.pendingPromotion = null;
}

function openHelp() {
  if (game.phase !== 'playing' || !ui.helpModal.hidden) return;
  sound?.unlock();
  sound?.ui();
  showModal(ui.helpModal, ui.helpCloseButton);
}

function closeHelp() {
  if (ui.helpModal.hidden) return;
  sound?.ui();
  hideModal(ui.helpModal);
  if (game.phase === 'playing' && !game.busy) scheduleIdle();
}

function openConfirm() {
  if (game.phase !== 'playing' || !ui.confirmModal.hidden) return;
  sound?.unlock();
  sound?.ui();
  showModal(ui.confirmModal, ui.confirmCancelButton);
}

function closeConfirm() {
  if (ui.confirmModal.hidden) return;
  hideModal(ui.confirmModal);
  if (game.phase === 'playing' && !game.busy) scheduleIdle();
}

function openHistory() {
  if ((game.phase !== 'playing' && game.phase !== 'gameover') || !ui.historyModal.hidden) return;
  sound?.unlock();
  sound?.ui();
  showModal(ui.historyModal, ui.historyCloseButton);
  scrollMovesToBottom();
}

function closeHistory() {
  if (ui.historyModal.hidden) return;
  sound?.ui();
  hideModal(ui.historyModal);
  if (game.phase === 'playing' && !game.busy) scheduleIdle();
}

function openPromotion() {
  ui.promotionModal.hidden = false;
  window.requestAnimationFrame(() => {
    const first = ui.promotionGrid.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  });
}

function cancelPromotion() {
  if (ui.promotionModal.hidden) return;
  ui.promotionModal.hidden = true;
  game.pendingPromotion = null;
  sound?.ui();
  if (game.phase === 'playing' && !game.busy) scheduleIdle();
}

function choosePendingPromotion(promotion) {
  if (!game.pendingPromotion) return;
  const { to } = game.pendingPromotion;
  const target = game.targets.find((item) => item.to === to);
  const move = target && target.moves.find((candidate) => candidate.promotion === promotion);
  ui.promotionModal.hidden = true;
  game.pendingPromotion = null;
  if (move) submitMove(move);
}

function openResultModal() {
  ui.resultModal.hidden = false;
  window.requestAnimationFrame(() => ui.rematchButton.focus({ preventScroll: true }));
}

/* ----------------------------- Background AI ----------------------------- */

function terminateWorker() {
  if (game.worker) {
    try { game.worker.terminate(); } catch { /* already gone */ }
    game.worker = null;
  }
}

function cancelAI() {
  game.aiToken += 1;
  clearTimeout(thinkingQuipTimer);
  thinkingQuipTimer = null;
  terminateWorker();
  game.aiThinking = false;
  if (ui.app) ui.app.dataset.thinking = 'false';
  if (scene) scene.setThinking(false);
}

function ensureWorker() {
  if (game.worker) return true;
  if (typeof Worker === 'undefined') return false;
  try {
    const worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => onWorkerMessage(event.data || {});
    worker.onerror = (event) => {
      console.warn('GRUDGE: AI worker failed, falling back:', event.message || 'worker error');
      if (game.worker === worker) game.worker = null;
      try { worker.terminate(); } catch { /* noop */ }
      if (game.aiThinking && game.phase === 'playing') {
        fallbackAIMove(game.runId, game.aiToken, toFen(game.chess), event.message || 'worker error');
      }
    };
    game.worker = worker;
    return true;
  } catch (error) {
    console.warn('GRUDGE: could not start AI worker:', error);
    return false;
  }
}

function onWorkerMessage(data) {
  if (!data || (data.type !== 'result' && data.type !== 'error')) return;
  if (data.id !== game.aiToken || !game.aiThinking || game.phase !== 'playing') return;
  clearTimeout(thinkingQuipTimer);
  thinkingQuipTimer = null;
  if (data.type === 'error') {
    terminateWorker();
    fallbackAIMove(game.runId, game.aiToken, toFen(game.chess), data.message || 'worker search error');
    return;
  }
  const currentFen = toFen(game.chess);
  if (data.fen !== currentFen) return;
  const legal = legalMoves(game.chess);
  const move = legal.find((candidate) =>
    candidate.from === data.move?.from && candidate.to === data.move?.to &&
    (candidate.promotion || null) === (data.move?.promotion || null));
  if (!move) {
    terminateWorker();
    fallbackAIMove(game.runId, game.aiToken, currentFen, 'worker returned an illegal move');
    return;
  }
  game.aiThinking = false;
  ui.app.dataset.thinking = 'false';
  scene?.setThinking(false);
  updateWave();
  void commitMove(move, 'ai', data, game.runId);
}

function fallbackAIMove(run, token, fen, reason) {
  if (run !== game.runId || token !== game.aiToken || !game.aiThinking || game.phase !== 'playing') return;
  console.warn('GRUDGE: main-thread chess fallback —', reason);
  window.setTimeout(() => {
    if (run !== game.runId || token !== game.aiToken || !game.aiThinking || game.phase !== 'playing') return;
    let result = null;
    try {
      const state = fromFen(fen);
      const profile = DIFFICULTIES[game.level];
      result = findBestMove(state, {
        level: game.level, maxDepth: Math.min(profile.maxDepth, 3),
        timeMs: Math.min(profile.timeMs, 700), slack: profile.slack,
      });
    } catch (error) {
      console.warn('GRUDGE: fallback search failed:', error);
    }
    let move = result && result.move;
    if (!move) {
      const legal = legalMoves(game.chess);
      move = legal[Math.floor(Math.random() * legal.length)] || null;
    }
    if (!move) return;
    const canonical = legalMoves(game.chess).find((candidate) =>
      candidate.from === move.from && candidate.to === move.to &&
      (candidate.promotion || null) === (move.promotion || null));
    if (!canonical) return;
    clearTimeout(thinkingQuipTimer);
    thinkingQuipTimer = null;
    game.aiThinking = false;
    ui.app.dataset.thinking = 'false';
    scene?.setThinking(false);
    updateWave();
    void commitMove(canonical, 'ai', result, run);
  }, 30);
}

function requestAIMove(run) {
  if (run !== game.runId || game.phase !== 'playing' || game.chess.turn !== BLACK) return;
  game.aiThinking = true;
  game.busy = true;
  ui.app.dataset.thinking = 'true';
  scene?.setThinking(true);
  updateTurnUI();
  updateUndoButton();
  updateWave();
  const token = ++game.aiToken;
  const fen = toFen(game.chess);
  clearTimeout(thinkingQuipTimer);
  thinkingQuipTimer = window.setTimeout(() => {
    if (run === game.runId && game.aiThinking && token === game.aiToken &&
        game.phase === 'playing' && !speech.active) {
      say(taunts.pick('thinking', { level: game.level }));
    }
  }, 1300);
  if (!ensureWorker()) {
    fallbackAIMove(run, token, fen, 'Web Workers unavailable');
    return;
  }
  try {
    game.worker.postMessage({ type: 'search', id: token, fen, level: game.level });
  } catch (error) {
    terminateWorker();
    fallbackAIMove(run, token, fen, error?.message || 'could not post to worker');
  }
}

/* ----------------------------- Move flow -------------------------------- */

function clearIdle() {
  clearTimeout(idleTimer);
  idleTimer = null;
}

function scheduleIdle(delay = idleStage === 0 ? 14000 : 24000) {
  clearIdle();
  if (game.phase !== 'playing') return;
  idleTimer = window.setTimeout(() => {
    const dialog = topDialog();
    if (game.phase !== 'playing' || game.busy || game.aiThinking ||
        game.chess.turn !== WHITE || dialog || document.visibilityState === 'hidden') {
      if (game.phase === 'playing' && dialog && dialog !== ui.openingScreen) scheduleIdle(6000);
      return;
    }
    idleStage += 1;
    say(taunts.pick('playerIdle', { level: game.level }));
    scheduleIdle(24000);
  }, delay);
}

function selectSquare(sq) {
  if (!scene || game.phase !== 'playing' || game.busy || game.chess.turn !== WHITE) return;
  const legal = legalMoves(game.chess).filter((move) => move.from === sq);
  if (!legal.length) {
    sound?.deny();
    showToast(isKingInCheck(game.chess) && game.chess.board[sq]?.type === 'k' ? 'In check.' : 'No moves.');
    deselectPiece();
    return;
  }
  const byTarget = new Map();
  for (const move of legal) {
    let target = byTarget.get(move.to);
    if (!target) {
      target = { to: move.to, capture: Boolean(move.captured), moves: [], promotion: false };
      byTarget.set(move.to, target);
    }
    target.moves.push(move);
    if (move.promotion) target.promotion = true;
  }
  game.selected = sq;
  game.targets = Array.from(byTarget.values());
  idleStage = 0;
  sound?.select();
  updateHighlights();
  scheduleIdle();
}

function deselectPiece() {
  if (game.selected === null && !game.targets.length) return;
  game.selected = null;
  game.targets = [];
  updateHighlights();
}

function handleSquare(sq) {
  if (!scene || game.phase !== 'playing') return;
  if (game.busy || game.aiThinking || game.chess.turn !== WHITE) {
    sound?.deny();
    showToast('Wait.');
    return;
  }
  const piece = game.chess.board[sq];
  if (game.selected === sq) {
    deselectPiece();
    return;
  }
  if (game.selected !== null) {
    const target = game.targets.find((item) => item.to === sq);
    if (target) {
      if (target.promotion) {
        game.pendingPromotion = { from: game.selected, to: sq };
        openPromotion();
      } else {
        submitMove(target.moves[0]);
      }
      return;
    }
    if (piece && piece.color === WHITE) {
      selectSquare(sq);
      return;
    }
    deselectPiece();
    if (piece && piece.color === BLACK) {
      sound?.deny();
      showToast('Not legal.');
    }
    return;
  }
  if (piece && piece.color === WHITE) {
    selectSquare(sq);
  } else if (piece && piece.color === BLACK) {
    sound?.deny();
    showToast('Not yours.');
  }
}

function submitMove(move) {
  if (!scene || game.phase !== 'playing' || game.busy || game.aiThinking ||
      game.chess.turn !== WHITE) return false;
  const canonical = legalMoves(game.chess).find((candidate) =>
    candidate.from === move.from && candidate.to === move.to &&
    (candidate.promotion || null) === (move.promotion || null));
  if (!canonical) {
    sound?.deny();
    return false;
  }
  const run = game.runId;
  game.busy = true;
  game.selected = null;
  game.targets = [];
  idleStage = 0;
  clearIdle();
  game.pendingPromotion = null;
  updateHighlights();
  updateTurnUI();
  updateUndoButton();
  void commitMove(canonical, 'player', null, run);
  return true;
}

async function commitMove(move, source, searchInfo, run) {
  if (run !== game.runId || game.phase !== 'playing') return false;
  const before = game.chess;
  const mover = move.color;
  if (before.turn !== mover) return false;
  const san = moveToSan(before, move);
  const uci = moveToUci(move);
  const quickBefore = quickEval(before);
  const next = makeMove(before, move);
  const quickAfter = quickEval(next);
  const entry = {
    move, san, uci, color: mover,
    captured: move.captured || null, flag: move.flag, promotion: move.promotion || null,
    before, after: next, quickBefore, quickAfter,
    search: searchInfo ? {
      depth: searchInfo.depth, nodes: searchInfo.nodes,
      timeMs: searchInfo.timeMs, scoreForWhite: searchInfo.scoreForWhite,
    } : null,
  };
  game.history.push(entry);
  game.chess = next;
  const key = positionKey(next);
  const reps = (game.positionCounts.get(key) || 0) + 1;
  game.positionCounts.set(key, reps);
  if (entry.captured) game.capturedBy[mover].push(entry.captured);
  game.lastMove = { from: move.from, to: move.to };
  game.selected = null;
  game.targets = [];
  game.aiThinking = false;
  clearTimeout(thinkingQuipTimer);
  thinkingQuipTimer = null;
  ui.app.dataset.thinking = 'false';
  scene.setThinking(false);
  updateWave();
  renderMoveList();
  renderSpoils();
  updateUndoButton();
  updateTurnUI();
  scene.setHighlights({ lastMove: game.lastMove });

  const completed = await scene.animateMove(move, {
    duration: mover === WHITE ? 360 : 440, lift: 0.19,
  });
  if (run !== game.runId || game.phase !== 'playing' || !completed) return false;

  const status = getGameStatus(next, reps);
  game.status = status;
  updateHighlights();
  if (status.check) sound?.check();
  else if (entry.captured) sound?.capture();
  else sound?.move(mover);

  const ctx = {
    level: game.level,
    captured: entry.captured ? PIECE_NAMES[entry.captured] : '',
  };
  let category;
  if (mover === WHITE) {
    if (game.history.length === 1) category = openingCategory(uci);
    else if (move.promotion) category = 'playerPromotion';
    else if (status.check) category = 'playerCheck';
    else if (entry.captured) category = 'playerCapture';
    else if (move.flag === 'castleK' || move.flag === 'castleQ') category = 'playerCastle';
    else {
      const swing = quickBefore - quickAfter;
      entry.swing = swing;
      if (swing >= 120) category = 'playerGood';
      else if (swing <= -130) category = 'playerBlunder';
      else category = 'playerQuiet';
    }
  } else if (move.promotion) category = 'aiPromotion';
  else if (status.check) category = 'aiCheck';
  else if (entry.captured) category = 'aiCapture';
  else if (move.flag === 'castleK' || move.flag === 'castleQ') category = 'aiCastle';
  else {
    const swingForWhite = quickAfter - quickBefore;
    entry.swing = swingForWhite;
    category = swingForWhite <= -160 ? 'aiBrilliant' : 'aiQuiet';
  }
  entry.banter = category;

  if (status.over) {
    finishGame(status, { run, mover, entry });
    return true;
  }

  if (mover === WHITE) {
    const line = taunts.pick(category, ctx);
    entry.line = line;
    say(line);
    game.busy = true;
    requestAIMove(run);
  } else {
    game.busy = false;
    game.aiThinking = false;
    const line = taunts.pick(category, ctx);
    entry.line = line;
    say(line);
    updateTurnUI();
    updateUndoButton();
    updateWave();
    scheduleIdle();
  }
  return true;
}

function finishGame(status, meta = {}) {
  const run = meta.run ?? game.runId;
  if (run !== game.runId) return;
  clearIdle();
  clearTimeout(thinkingQuipTimer);
  terminateWorker();
  game.aiToken += 1;
  game.phase = 'gameover';
  game.busy = false;
  game.aiThinking = false;
  game.selected = null;
  game.targets = [];
  game.pendingPromotion = null;
  ui.app.dataset.phase = 'gameover';
  ui.app.dataset.thinking = 'false';
  ui.promotionModal.hidden = true;
  ui.helpModal.hidden = true;
  ui.confirmModal.hidden = true;
  ui.historyModal.hidden = true;
  const whiteWon = status.result === WHITE;
  const blackWon = status.result === BLACK;
  scene.setMood(blackWon ? 'aiWin' : whiteWon ? 'playerWin' : 'draw');
  scene.setThinking(false);
  updateHighlights();
  sound?.gameOver(blackWon ? 'loss' : whiteWon ? 'win' : 'draw');

  const category = blackWon ? 'aiWins' : whiteWon ? 'playerWins' : 'draw';
  const finalLine = taunts.pick(category, { level: game.level });
  let kicker;
  let title;
  if (blackWon) {
    kicker = 'Checkmate · Vex wins';
    title = 'Roasted.';
    game.turnTextOverride = 'Vex wins';
  } else if (whiteWon) {
    kicker = 'Checkmate · You win';
    title = 'You win.';
    game.turnTextOverride = 'You win';
  } else {
    kicker = status.reason === 'stalemate' ? 'Stalemate' : 'Draw';
    title = 'Draw.';
    game.turnTextOverride = 'Draw';
  }
  game.resultInfo = { winner: status.result, reason: status.reason, line: finalLine, kicker, title };
  say(finalLine, { interrupt: true });
  ui.resultKicker.textContent = kicker;
  ui.resultTitle.textContent = title;
  ui.resultQuote.textContent = finalLine;
  ui.resultCard.classList.toggle('is-win', whiteWon);
  const stats = [
    ['Moves', String(Math.ceil(game.history.length / 2))],
    ['Level', DIFFICULTIES[game.level].label],
    ['Taken', String(game.capturedBy.w.length + game.capturedBy.b.length)],
  ];
  clearChildren(ui.resultStats);
  for (const [label, value] of stats) {
    const stat = document.createElement('div');
    stat.className = 'result-stat';
    const strong = document.createElement('strong');
    strong.textContent = value;
    const span = document.createElement('span');
    span.textContent = label;
    stat.append(strong, span);
    ui.resultStats.append(stat);
  }
  updateTurnUI();
  updateUndoButton();
  updateWave();
  clearTimeout(game.resultTimer);
  game.resultTimer = window.setTimeout(() => {
    if (run === game.runId && game.phase === 'gameover') openResultModal();
  }, 700);
}

function takeBackMove() {
  if (!scene || game.phase !== 'playing' || game.busy || game.aiThinking) return;
  if (!game.history.length) return;
  clearIdle();
  clearTimeout(thinkingQuipTimer);
  game.runId += 1;
  cancelAI();
  let removed = 0;
  while (game.history.length && game.history[game.history.length - 1].color === BLACK) {
    game.history.pop();
    removed += 1;
  }
  if (game.history.length && game.history[game.history.length - 1].color === WHITE) {
    game.history.pop();
    removed += 1;
  }
  if (!removed) return;
  game.positionCounts = new Map();
  game.capturedBy = { w: [], b: [] };
  const initial = initialState();
  game.positionCounts.set(positionKey(initial), 1);
  for (const entry of game.history) {
    const key = positionKey(entry.after);
    game.positionCounts.set(key, (game.positionCounts.get(key) || 0) + 1);
    if (entry.captured) game.capturedBy[entry.color].push(entry.captured);
  }
  game.chess = game.history.length ? game.history[game.history.length - 1].after : initial;
  const reps = game.positionCounts.get(positionKey(game.chess)) || 1;
  game.status = getGameStatus(game.chess, reps);
  game.lastMove = game.history.length
    ? { from: game.history[game.history.length - 1].move.from, to: game.history[game.history.length - 1].move.to }
    : null;
  game.selected = null;
  game.targets = [];
  game.busy = false;
  game.aiThinking = false;
  game.phase = 'playing';
  idleStage = 0;
  scene.cancelAnimations();
  scene.setPosition(game.chess);
  scene.setMood('idle');
  scene.setThinking(false);
  updateHighlights();
  renderMoveList();
  renderSpoils();
  updateTurnUI();
  updateUndoButton();
  sound?.takeback();
  say(taunts.pick('undo', { level: game.level }), { interrupt: true });
  scheduleIdle();
}

/* -------------------------- Start / reset game --------------------------- */

function resetGameState(level) {
  game.level = level;
  game.chess = initialState();
  game.history = [];
  game.positionCounts = new Map([[positionKey(game.chess), 1]]);
  game.capturedBy = { w: [], b: [] };
  game.selected = null;
  game.targets = [];
  game.lastMove = null;
  game.status = { over: false, check: false, result: null, reason: null, winner: null };
  game.busy = false;
  game.aiThinking = false;
  game.pendingPromotion = null;
  game.resultInfo = null;
  game.turnTextOverride = '';
  game.resultTimer = null;
  idleStage = 0;
}

function startGame(level = game.selectedLevel) {
  if (!booted || !scene || !DIFFICULTIES[level]) return;
  sound?.unlock();
  voicePlayer?.unlock();
  clearIdle();
  clearTimeout(thinkingQuipTimer);
  clearTimeout(game.resultTimer);
  game.resultTimer = null;
  game.runId += 1;
  cancelAI();
  stopSpeech();
  hideAllModals();
  resetGameState(level);
  game.phase = 'playing';
  game.selectedLevel = level;
  savePrefs();
  ui.app.dataset.phase = 'playing';
  ui.app.dataset.level = level;
  ui.app.dataset.thinking = 'false';
  ui.openingScreen.inert = true;
  setBackgroundInert(false);
  ui.levelLabel.textContent = DIFFICULTIES[level].label;
  ui.levelLabel.title = DIFFICULTIES[level].description;
  clearCaption();
  clearChildren(ui.moveList);
  clearChildren(ui.playerCaptures);
  clearChildren(ui.rivalCaptures);
  ui.emptyMoves.hidden = false;
  renderSpoils();
  ui.replyInput.value = '';
  scene.cancelAnimations();
  scene.setPosition(game.chess);
  scene.setCameraMode('game');
  scene.setMood('idle');
  scene.setThinking(false);
  scene.setTalking(false);
  scene.setVoiceLevel(null);
  scene.setHighlights({});
  updateTurnUI();
  updateUndoButton();
  updateWave();
  say(taunts.pick('intro', { level }));
  scheduleIdle();
}

function returnToOpening() {
  sound?.ui();
  clearIdle();
  clearTimeout(thinkingQuipTimer);
  clearTimeout(game.resultTimer);
  game.resultTimer = null;
  game.runId += 1;
  cancelAI();
  stopSpeech();
  hideAllModals();
  resetGameState(game.level);
  game.phase = 'opening';
  game.selectedLevel = game.level;
  ui.app.dataset.phase = 'opening';
  ui.app.dataset.thinking = 'false';
  ui.openingScreen.inert = false;
  setBackgroundInert(true);
  ui.replyInput.value = '';
  clearCaption();
  ui.resultCard.classList.remove('is-win');
  ui.startButton.disabled = false;
  ui.startLabel.textContent = 'Play';
  ui.emptyMoves.hidden = false;
  clearChildren(ui.moveList);
  ui.playerCaptures.replaceChildren();
  const dashOne = document.createElement('i'); dashOne.textContent = '—'; ui.playerCaptures.append(dashOne);
  const dashTwo = document.createElement('i'); dashTwo.textContent = '—'; ui.rivalCaptures.replaceChildren(dashTwo);
  renderLevelPicker();
  scene.cancelAnimations();
  scene.setPosition(initialState());
  scene.setCameraMode('opening');
  scene.setMood('idle');
  scene.setThinking(false);
  scene.setTalking(false);
  scene.setVoiceLevel(null);
  scene.setHighlights({});
  updateTurnUI();
  updateUndoButton();
  updateWave();
  savePrefs();
  window.setTimeout(() => {
    if (game.phase === 'opening') ui.startButton.focus({ preventScroll: true });
  }, 120);
}

/** Test seam: drop the current game onto a supplied FEN. */
function loadPositionForTest(fen) {
  if (!booted || !scene) return false;
  let parsed;
  try { parsed = fromFen(fen); } catch { return false; }
  clearIdle();
  clearTimeout(thinkingQuipTimer);
  clearTimeout(game.resultTimer);
  game.resultTimer = null;
  game.runId += 1;
  cancelAI();
  stopSpeech();
  hideAllModals();
  resetGameState(game.level);
  game.phase = 'playing';
  game.chess = parsed;
  game.positionCounts = new Map([[positionKey(parsed), 1]]);
  game.status = getGameStatus(parsed, 1);
  ui.app.dataset.phase = 'playing';
  ui.app.dataset.level = game.level;
  ui.app.dataset.thinking = 'false';
  ui.openingScreen.inert = true;
  setBackgroundInert(false);
  ui.emptyMoves.hidden = false;
  clearChildren(ui.moveList);
  clearCaption();
  clearChildren(ui.playerCaptures);
  clearChildren(ui.rivalCaptures);
  renderSpoils();
  ui.replyInput.value = '';
  scene.cancelAnimations();
  scene.setPosition(game.chess);
  scene.setCameraMode('game');
  scene.setMood('idle');
  scene.setThinking(false);
  scene.setTalking(false);
  scene.setVoiceLevel(null);
  scene.setHighlights({});
  updateHighlights();
  renderMoveList();
  updateTurnUI();
  updateUndoButton();
  updateWave();
  if (parsed.turn === BLACK) {
    game.busy = true;
    requestAIMove(game.runId);
  } else {
    scheduleIdle();
  }
  return true;
}

/* ------------------------------ Chat / moves ----------------------------- */

function handleChatInput(rawValue) {
  if (!scene || game.phase !== 'playing') return;
  const raw = cleanChatText(rawValue, 180);
  if (!raw) return;
  const typedMove = findMoveByText(game.chess, raw);
  if (typedMove) {
    if (game.busy || game.aiThinking || game.chess.turn !== WHITE) {
      showToast('Wait.');
      return;
    }
    ui.replyInput.value = '';
    idleStage = 0;
    if (game.selected !== null) deselectPiece();
    submitMove(typedMove);
    return;
  }
  if (MOVE_LIKE.test(raw.replace(/\s+/g, '').replace(/0/g, 'O'))) {
    ui.replyInput.value = '';
    say(ILLEGAL_MOVE_LINES[Math.floor(Math.random() * ILLEGAL_MOVE_LINES.length)], { interrupt: true });
    idleStage = 0;
    scheduleIdle();
    return;
  }
  ui.replyInput.value = '';
  const reply = taunts.replyToChat(raw, { level: game.level });
  idleStage = 0;
  say(reply, { interrupt: true });
  sound?.ui();
  scheduleIdle();
}

function applyMoveText(input) {
  if (!scene || game.phase !== 'playing' || game.busy || game.aiThinking ||
      game.chess.turn !== WHITE) return false;
  const move = findMoveByText(game.chess, input);
  if (!move) return false;
  idleStage = 0;
  if (game.selected !== null) deselectPiece();
  return submitMove(move);
}

/* ------------------------------- Toggles -------------------------------- */

async function toggleSound() {
  soundEnabled = !soundEnabled;
  if (sound) sound.enabled = soundEnabled;
  updateSoundUI();
  savePrefs();
  if (soundEnabled) {
    await sound?.unlock();
    sound?.ui();
  }
}

async function toggleVoice() {
  if (!game.voiceReady) return;
  if (voiceEnabled) {
    voiceEnabled = false;
    stopSpeech();
    updateVoiceUI();
    savePrefs();
    return;
  }
  voiceEnabled = true;
  await voicePlayer.unlock();
  updateVoiceUI();
  savePrefs();
  if (game.phase === 'playing' && game.currentQuote) {
    say(game.currentQuote, { interrupt: true });
  }
}

/* ------------------------------- Events --------------------------------- */

function bindEvents() {
  if (bound) return;
  bound = true;

  ui.startButton.addEventListener('click', () => startGame(game.selectedLevel));

  for (const card of ui.levelCards) {
    card.addEventListener('click', () => {
      sound?.unlock();
      sound?.ui();
      setSelectedLevel(card.dataset.level);
    });
    card.addEventListener('keydown', (event) => {
      const levels = ['casual', 'sharp', 'ruthless'];
      const current = levels.indexOf(game.selectedLevel);
      let next = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % levels.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + levels.length) % levels.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = levels.length - 1;
      if (next >= 0) {
        event.preventDefault();
        sound?.ui();
        setSelectedLevel(levels[next], true);
      }
    });
  }

  ui.undoButton.addEventListener('click', takeBackMove);
  ui.soundToggle.addEventListener('click', () => { void toggleSound(); });
  ui.voiceToggle.addEventListener('click', () => { void toggleVoice(); });
  ui.helpButton.addEventListener('click', openHelp);
  ui.helpCloseButton.addEventListener('click', closeHelp);
  ui.helpDoneButton.addEventListener('click', closeHelp);
  ui.helpModal.addEventListener('click', (event) => { if (event.target === ui.helpModal) closeHelp(); });
  ui.historyButton.addEventListener('click', openHistory);
  ui.historyCloseButton.addEventListener('click', closeHistory);
  ui.historyDoneButton.addEventListener('click', closeHistory);
  ui.historyModal.addEventListener('click', (event) => { if (event.target === ui.historyModal) closeHistory(); });
  ui.newGameButton.addEventListener('click', openConfirm);
  ui.confirmCancelButton.addEventListener('click', closeConfirm);
  ui.confirmNewButton.addEventListener('click', () => {
    closeConfirm();
    startGame(game.level);
  });
  ui.confirmModal.addEventListener('click', (event) => { if (event.target === ui.confirmModal) closeConfirm(); });

  ui.replyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    sound?.unlock();
    handleChatInput(ui.replyInput.value);
  });

  for (const option of ui.promotionGrid.querySelectorAll('button[data-promotion]')) {
    option.addEventListener('click', () => {
      sound?.ui();
      choosePendingPromotion(option.dataset.promotion);
    });
  }
  ui.promotionCancel.addEventListener('click', cancelPromotion);
  ui.promotionModal.addEventListener('click', (event) => {
    if (event.target === ui.promotionModal) cancelPromotion();
  });

  ui.rematchButton.addEventListener('click', () => startGame(game.level));
  ui.changeLevelButton.addEventListener('click', returnToOpening);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      trapFocus(event);
      return;
    }
    if (event.key === 'Escape') {
      if (!ui.promotionModal.hidden) { cancelPromotion(); event.preventDefault(); return; }
      if (!ui.historyModal.hidden) { closeHistory(); event.preventDefault(); return; }
      if (!ui.confirmModal.hidden) { closeConfirm(); event.preventDefault(); return; }
      if (!ui.helpModal.hidden) { closeHelp(); event.preventDefault(); return; }
      return;
    }
    const dialog = topDialog();
    if (dialog && dialog !== ui.openingScreen) return;
    const target = event.target;
    if (target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' ||
         target.tagName === 'SELECT' || target.isContentEditable)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (game.phase === 'opening') {
      if (event.key === 'Enter') {
        if (!ui.startButton.disabled) startGame(game.selectedLevel);
        event.preventDefault();
      }
      return;
    }
    if (game.phase !== 'playing') return;
    const key = event.key.toLowerCase();
    if (key === 'u') {
      if (!ui.undoButton.disabled) takeBackMove();
      event.preventDefault();
    } else if (key === '?') {
      openHelp();
      event.preventDefault();
    } else if (key === 'm') {
      void toggleSound();
      event.preventDefault();
    } else if (key === 'v') {
      void toggleVoice();
      event.preventDefault();
    }
  });

  window.addEventListener('pagehide', () => {
    stopAllAudioSpeech();
    terminateWorker();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') stopSpeech();
  });
}

/* ------------------------------- Boot ----------------------------------- */

function setBootProgress(percent, text) {
  if (ui.bootBar) ui.bootBar.style.width = `${clamp(percent, 0, 100)}%`;
  if (text && ui.bootText) ui.bootText.textContent = text;
}

const bootParts = { scene: 0.04, voice: 0.03, avatar: 0.03 };

function refreshBootProgress() {
  const percent = 100 * (
    bootParts.scene * 0.12 + bootParts.voice * 0.44 + bootParts.avatar * 0.44
  );
  let text = 'Loading…';
  if (bootParts.voice > 0.8 && bootParts.voice < 1 && bootParts.avatar >= 0.95) {
    text = 'Warming voice…';
  }
  if (bootParts.voice === 1 && bootParts.avatar === 1 && bootParts.scene >= 1) {
    text = 'Ready';
  }
  setBootProgress(percent, text);
}

function setBootPart(part, value) {
  bootParts[part] = clamp(value, 0, 1);
  refreshBootProgress();
}

async function initAlbaVoice() {
  if (!hasWasmSimd() || typeof globalThis.ort === 'undefined' ||
      typeof globalThis.createPiperPhonemize !== 'function') {
    game.voiceReady = false;
    game.voiceError = 'Piper runtime unavailable';
    setBootPart('voice', 1);
    return false;
  }
  try {
    setBootPart('voice', 0.05);
    piper = new PiperAlba({
      onProgress: ({ fraction }) => setBootPart('voice', 0.1 + fraction * 0.66),
    });
    await piper.loadPhonemizer();
    setBootPart('voice', 0.2);
    await piper.loadVoice();
    setBootPart('voice', 0.86);
    await piper.synthesize('Ready.');
    setBootPart('voice', 1);
    game.voiceReady = true;
    game.voiceError = '';
    return true;
  } catch (error) {
    console.warn('GRUDGE: Piper Alba unavailable:', error);
    game.voiceReady = false;
    game.voiceError = error?.message || 'Piper Alba unavailable';
    piper = null;
    setBootPart('voice', 1);
    return false;
  }
}

async function initVexCharacter() {
  try {
    setBootPart('avatar', 0.05);
    const module = await import('./avatar/runtime/vex-avatar.js?v=vex-1');
    setBootPart('avatar', 0.09);
    const result = await module.createVexAvatar({
      assetsUrl: new URL('./avatar/assets/', document.baseURI).href,
      onProgress: (label, fraction) => {
        if (Number.isFinite(fraction)) {
          setBootPart('avatar', 0.12 + clamp(fraction, 0, 1) * 0.82);
        } else {
          setBootPart('avatar', Math.min(0.94, bootParts.avatar + 0.018));
        }
      },
    });
    avatar = result;
    avatarError = '';
    setBootPart('avatar', 1);
    return result;
  } catch (error) {
    console.warn('GRUDGE: Vex avatar unavailable:', error);
    avatar = null;
    avatarError = error?.message || 'Character unavailable';
    setBootPart('avatar', 1);
    return null;
  }
}

function showBootError(error) {
  ui.bootOverlay.classList.remove('is-done');
  ui.bootOverlay.classList.add('is-error');
  ui.bootText.textContent = 'Could not load. Check your connection, then reload.';
  console.error('GRUDGE failed to boot:', error);
}

async function boot() {
  cacheDom();
  loadPrefs();
  setBackgroundInert(true);
  ui.openingScreen.inert = false;
  refreshBootProgress();
  updateSoundUI();
  updateVoiceUI();
  renderLevelPicker();
  bindEvents();
  try {
    sound = new SoundKit();
    sound.enabled = soundEnabled;
    voicePlayer = new PiperVoicePlayer();
    const voiceTask = initAlbaVoice();
    const avatarTask = initVexCharacter();
    scene = new GrudgeScene(ui.scene, { onSquare: handleSquare });
    await scene.ready;
    setBootPart('scene', 0.82);
    scene.setPosition(initialState());
    scene.setCameraMode('opening');
    scene.setHighlights({});
    setBootPart('scene', 0.92);
    const [, avatarResult] = await Promise.all([voiceTask, avatarTask]);
    if (avatarResult?.actor) scene.attachCharacter(avatarResult.actor);
    setBootPart('scene', 1);
    booted = true;
    game.phase = 'opening';
    ui.app.dataset.phase = 'opening';
    ui.startButton.disabled = false;
    ui.startLabel.textContent = 'Play';
    updateTurnUI();
    updateUndoButton();
    updateSoundUI();
    updateVoiceUI();
    updateWave();
    refreshBootProgress();
    setBootProgress(100, 'Ready');
    ui.bootOverlay.classList.add('is-done');
    window.setTimeout(() => { ui.bootOverlay.hidden = true; }, 500);
    window.setTimeout(() => {
      if (game.phase === 'opening' && !ui.openingScreen.contains(document.activeElement)) {
        ui.startButton.focus({ preventScroll: true });
      }
    }, 560);
    exposeDebugTools();
    document.documentElement.dataset.grudge = 'ready';
  } catch (error) {
    showBootError(error);
  }
}

/* ------------------------- Testing / debug handle ------------------------ */

function stateSummary() {
  return {
    phase: game.phase, level: game.level, fen: toFen(game.chess),
    turn: game.chess.turn, busy: game.busy, aiThinking: game.aiThinking,
    selected: game.selected, targets: cloneTargets(game.targets),
    lastMove: game.lastMove, quote: game.currentQuote,
    sound: soundEnabled, voice: voiceEnabled, piperReady: game.voiceReady,
    piperError: game.voiceError, avatarReady: Boolean(scene?.character),
    avatarError, worker: Boolean(game.worker),
    status: game.status, resultInfo: game.resultInfo,
    speech: {
      active: speech.active, phase: speech.phase, current: speech.current,
      pending: speech.pending, seq: speech.seq,
    },
    history: game.history.map((entry) => ({
      san: entry.san, uci: entry.uci, color: entry.color, captured: entry.captured,
      flag: entry.flag, promotion: entry.promotion, banter: entry.banter || null,
      line: entry.line || null, swing: entry.swing ?? null, search: entry.search || null,
    })),
    capturedBy: { w: game.capturedBy.w.slice(), b: game.capturedBy.b.slice() },
    modals: {
      help: !ui.helpModal.hidden, promotion: !ui.promotionModal.hidden,
      confirm: !ui.confirmModal.hidden, result: !ui.resultModal.hidden,
      history: !ui.historyModal.hidden,
    },
  };
}

function wait(ms) { return new Promise((resolve) => window.setTimeout(resolve, ms)); }

function exposeDebugTools() {
  window.__grudge = {
    get scene() { return scene; },
    get game() { return game; },
    get sound() { return sound; },
    get piper() { return piper; },
    get voicePlayer() { return voicePlayer; },
    get avatar() { return avatar; },
    state: stateSummary,
    start: (level) => startGame(level || game.selectedLevel),
    loadForTest: loadPositionForTest,
    play: (input) => applyMoveText(input),
    choosePromotion: (promotion) => choosePendingPromotion(promotion),
    chat: (text) => { ui.replyInput.value = text; handleChatInput(text); },
    undo: takeBackMove,
    returnToOpening,
    async waitForIdle(timeout = 15000) {
      const start = performance.now();
      while (game.busy || game.aiThinking || scene.animations.length) {
        if (performance.now() - start > timeout) return false;
        await wait(40);
      }
      await wait(70);
      return true;
    },
    async waitForSpeech(timeout = 20000) {
      const start = performance.now();
      while (speech.active || speech.pending) {
        if (performance.now() - start > timeout) return false;
        await wait(50);
      }
      await wait(60);
      return true;
    },
    async waitForQuote(timeout = 5000) {
      const start = performance.now();
      while (!game.currentQuote) {
        if (performance.now() - start > timeout) return false;
        await wait(40);
      }
      return true;
    },
    helpers: { findBestMove, fromFen, legalMoves, getGameStatus, toFen },
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { void boot(); }, { once: true });
} else {
  void boot();
}
