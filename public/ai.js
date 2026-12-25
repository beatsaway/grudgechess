/**
 * GRUDGE's local chess brain.
 *
 * A compact, self-contained negamax engine: alpha-beta iterative deepening,
 * quiescence search, transposition table, killers/history and a tapered
 * piece-square evaluation. It runs in a Web Worker in the browser so Vex's
 * scheming never blocks the board or the trash talk.
 */
import {
  BLACK, WHITE, fileOf, isKingInCheck, legalMoves, makeMove, other, rankOf,
} from './rules.js';

export const MATE_SCORE = 100000;
export const MATE_BOUND = 90000;
const INF = 1000000000;
const PROMO_VALUE = { q: 900, r: 500, b: 330, n: 320 };
const PIECE_VALUE = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
const PHASE_WEIGHT = { p: 0, n: 1, b: 1, r: 2, q: 4, k: 0 };

export const DIFFICULTIES = {
  casual: {
    id: 'casual', label: 'Easy', blurb: 'A gentle roast',
    maxDepth: 2, timeMs: 320, slack: 180,
    description: 'Easy — Vex goes gently.',
  },
  sharp: {
    id: 'sharp', label: 'Normal', blurb: 'Bring a plan',
    maxDepth: 3, timeMs: 950, slack: 35,
    description: 'Normal — a fair fight.',
  },
  ruthless: {
    id: 'ruthless', label: 'Hard', blurb: 'Bring a prayer',
    maxDepth: 5, timeMs: 2400, slack: 0,
    description: 'Hard — no mercy.',
  },
};

/* ----------------------------- Evaluation ------------------------------- */

// Tables are written from White's point of view, top row = rank 8.
const PAWN_MG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];
const KNIGHT_MG = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];
const BISHOP_MG = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];
const ROOK_MG = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 4, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0,
];
const QUEEN_MG = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];
const KING_MG = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
];
const KING_EG = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];
const ZERO_TABLE = new Array(64).fill(0);
const PST_MG = {
  p: PAWN_MG, n: KNIGHT_MG, b: BISHOP_MG, r: ROOK_MG, q: QUEEN_MG, k: KING_MG,
};
const PST_EG = {
  p: PAWN_MG, n: KNIGHT_MG, b: BISHOP_MG, r: ROOK_MG, q: QUEEN_MG, k: KING_EG,
};

// Vex's short opening book: only her very first reply as Black. It keeps the
// higher difficulties from answering 1.e4 with ...Nh6 just because a shallow
// search cannot tell the difference yet. Everything after this is searched.
const OPENING_REPLIES = {
  e2e4: ['e7e5', 'c7c5', 'e7e6', 'c7c6'],
  d2d4: ['d7d5', 'g8f6', 'e7e6'],
  g1f3: ['d7d5', 'g8f6', 'c7c5'],
  c2c4: ['e7e5', 'g8f6', 'c7c5'],
  b1c3: ['d7d5', 'g8f6'],
  g1h3: ['d7d5', 'e7e5'],
  b1a3: ['d7d5', 'e7e5'],
  d2d3: ['d7d5', 'g8f6', 'e7e5'],
  e2e3: ['d7d5', 'g8f6', 'e7e5'],
  g2g3: ['d7d5', 'g8f6', 'e7e5'],
};
const BOOK_START_TYPES = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

function firstWhiteMoveUci(state) {
  if (state.fullmove !== 1 || state.turn !== BLACK) return null;
  const board = state.board;
  let from = -1;
  for (let sq = 0; sq < 16; sq++) {
    const piece = board[sq];
    const expected = sq < 8 ? BOOK_START_TYPES[sq] : 'p';
    if (!piece || piece.color !== WHITE || piece.type !== expected) {
      from = sq;
      break;
    }
  }
  if (from < 0) return null;
  const movedType = from < 8 ? BOOK_START_TYPES[from] : 'p';
  for (let sq = 0; sq < 64; sq++) {
    if (sq === from) continue;
    const piece = board[sq];
    if (!piece || piece.color !== WHITE || piece.type !== movedType) continue;
    // Same-type pieces that are still on their home square did not move.
    if (movedType === 'p' && sq >= 8 && sq < 16) continue;
    if (movedType !== 'p' && sq < 8 && BOOK_START_TYPES[sq] === movedType) continue;
    return moveUci({ from, to: sq, promotion: null });
  }
  return null;
}

function pstIndex(square, color) {
  const file = square & 7;
  const rank = square >> 3;
  return (color === WHITE ? 7 - rank : rank) * 8 + file;
}

/** Static evaluation in centipawns, always from White's point of view. */
export function evaluate(state) {
  const board = state.board;
  let mg = 0;
  let eg = 0;
  let phase = 0;
  let whiteBishops = 0;
  let blackBishops = 0;
  let whiteNonPawn = 0;
  let blackNonPawn = 0;
  const pawnFiles = { w: new Array(8).fill(0), b: new Array(8).fill(0) };
  const pawns = { w: [], b: [] };
  const bishops = { w: [], b: [] };
  const rooks = { w: [], b: [] };
  const kingSq = { w: -1, b: -1 };

  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (!piece) continue;
    const { type, color } = piece;
    const sign = color === WHITE ? 1 : -1;
    const index = pstIndex(sq, color);
    const material = PIECE_VALUE[type];
    mg += sign * (material + (PST_MG[type] || ZERO_TABLE)[index]);
    eg += sign * (material + (PST_EG[type] || ZERO_TABLE)[index]);
    phase += PHASE_WEIGHT[type];
    if (type !== 'p' && type !== 'k') {
      if (type === 'b') {
        if (color === WHITE) { whiteBishops += 1; bishops.w.push(sq); }
        else { blackBishops += 1; bishops.b.push(sq); }
      }
      if (type === 'r') {
        if (color === WHITE) rooks.w.push(sq);
        else rooks.b.push(sq);
      }
      if (color === WHITE) whiteNonPawn += material;
      else blackNonPawn += material;
    }
    if (type === 'p') {
      pawnFiles[color][fileOf(sq)] += 1;
      pawns[color].push(sq);
    }
    if (type === 'k') kingSq[color] = sq;
  }

  const factor = Math.max(0, Math.min(24, phase)) / 24;
  let score = mg * factor + eg * (1 - factor);

  if (whiteBishops >= 2) score += 30;
  if (blackBishops >= 2) score -= 30;

  // Pawn structure: doubled, isolated, and passed pawns.
  for (const color of [WHITE, BLACK]) {
    const sign = color === WHITE ? 1 : -1;
    const own = pawnFiles[color];
    for (let file = 0; file < 8; file++) {
      const count = own[file];
      if (!count) continue;
      if (count > 1) score += sign * (count - 1) * -14;
      const left = file > 0 ? own[file - 1] : 0;
      const right = file < 7 ? own[file + 1] : 0;
      if (!left && !right) score += sign * -12;
    }
    for (const sq of pawns[color]) {
      const file = fileOf(sq);
      const rank = rankOf(sq);
      let passed = true;
      for (const enemySq of pawns[other(color)]) {
        const enemyFile = fileOf(enemySq);
        if (Math.abs(enemyFile - file) > 1) continue;
        const enemyRank = rankOf(enemySq);
        if (color === WHITE ? enemyRank > rank : enemyRank < rank) {
          passed = false;
          break;
        }
      }
      if (passed) {
        const advance = color === WHITE ? rank - 1 : 6 - rank;
        const bonus = [0, 12, 22, 38, 62, 95, 130][Math.max(0, Math.min(6, advance))];
        score += sign * bonus;
      }
    }
  }

  // Rook files and the seventh rank.
  for (const color of [WHITE, BLACK]) {
    const sign = color === WHITE ? 1 : -1;
    const ownPawns = pawnFiles[color];
    const enemyPawns = pawnFiles[other(color)];
    for (const sq of rooks[color]) {
      const file = fileOf(sq);
      if (!ownPawns[file] && !enemyPawns[file]) score += sign * 16;
      else if (!ownPawns[file]) score += sign * 8;
      if ((color === WHITE && rankOf(sq) === 6) || (color === BLACK && rankOf(sq) === 1)) {
        score += sign * 22;
      }
    }
  }

  // A small mop-up term so a material advantage becomes a finished game.
  if (kingSq.w >= 0 && kingSq.b >= 0) {
    if (blackNonPawn === 0 && whiteNonPawn >= 500) {
      const wk = kingSq.w;
      const bk = kingSq.b;
      const edge = Math.max(Math.abs(fileOf(bk) - 3.5), Math.abs(rankOf(bk) - 3.5));
      const proximity = Math.abs(fileOf(wk) - fileOf(bk)) + Math.abs(rankOf(wk) - rankOf(bk));
      score += 28 * edge + 9 * (14 - proximity);
    } else if (whiteNonPawn === 0 && blackNonPawn >= 500) {
      const wk = kingSq.w;
      const bk = kingSq.b;
      const edge = Math.max(Math.abs(fileOf(wk) - 3.5), Math.abs(rankOf(wk) - 3.5));
      const proximity = Math.abs(fileOf(wk) - fileOf(bk)) + Math.abs(rankOf(wk) - rankOf(bk));
      score -= 28 * edge + 9 * (14 - proximity);
    }
  }

  // Tempo.
  score += state.turn === WHITE ? 10 : -10;
  return Math.round(score);
}

/**
 * Static evaluation after the side to move plays its best immediate move
 * (including a capture response), returned from White's point of view.
 * Used for the rival's blunder/praise radar, not in the search itself.
 */
export function quickEval(state) {
  if (state.halfmove >= 100) return 0;
  const moves = legalMoves(state);
  if (!moves.length) {
    if (!isKingInCheck(state)) return 0;
    return state.turn === WHITE ? -(MATE_SCORE - 20) : MATE_SCORE - 20;
  }
  let best = state.turn === WHITE ? -INF : INF;
  for (const move of moves) {
    const value = evaluate(makeMove(state, move));
    if (state.turn === WHITE) best = Math.max(best, value);
    else best = Math.min(best, value);
  }
  return best;
}

/* ------------------------------ Zobrist --------------------------------- */

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s;
  };
}

const PIECE_INDEX = { p: 0, n: 1, b: 2, r: 3, q: 4, k: 5 };
const Z1 = { pieces: [], side: 0, castling: [], ep: [] };
const Z2 = { pieces: [], side: 0, castling: [], ep: [] };
{
  const rng = makeRng(0x51f15e5);
  for (const z of [Z1, Z2]) {
    for (let color = 0; color < 2; color++) {
      z.pieces[color] = [];
      for (let type = 0; type < 6; type++) {
        z.pieces[color][type] = [];
        for (let sq = 0; sq < 64; sq++) z.pieces[color][type][sq] = rng() >>> 0;
      }
    }
    z.side = rng() >>> 0;
    z.castling = Array.from({ length: 16 }, () => rng() >>> 0);
    z.ep = Array.from({ length: 8 }, () => rng() >>> 0);
  }
}

export function zobristKey(state) {
  let h1 = 0;
  let h2 = 0;
  const board = state.board;
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p) continue;
    const color = p.color === WHITE ? 0 : 1;
    const type = PIECE_INDEX[p.type];
    h1 ^= Z1.pieces[color][type][sq];
    h2 ^= Z2.pieces[color][type][sq];
  }
  if (state.turn === BLACK) { h1 ^= Z1.side; h2 ^= Z2.side; }
  const c = (state.castling.wK ? 1 : 0) | (state.castling.wQ ? 2 : 0) |
    (state.castling.bK ? 4 : 0) | (state.castling.bQ ? 8 : 0);
  h1 ^= Z1.castling[c];
  h2 ^= Z2.castling[c];
  if (state.ep !== null && state.ep !== undefined) {
    const f = fileOf(state.ep);
    h1 ^= Z1.ep[f]; h2 ^= Z2.ep[f];
  }
  return h1 * 2097152 + (h2 >>> 11);
}

/* ------------------------------ Search ---------------------------------- */

const KILLER_SLOTS = 96;

function moveKey(move) {
  const promo = move.promotion ? 'pnbrqk'.indexOf(move.promotion) : 0;
  return move.from | (move.to << 6) | (promo << 12);
}

function scoreMoveForOrder(move, ttKey, killers, ply, history) {
  const key = moveKey(move);
  if (key === ttKey) return 3000000;
  let score = 0;
  if (move.captured) {
    score += 1000000 + PIECE_VALUE[move.captured] * 10 - PIECE_VALUE[move.piece];
  }
  if (move.promotion) score += 800000 + PROMO_VALUE[move.promotion];
  if (!move.captured && !move.promotion) {
    const k = killers[ply] || [];
    if (key === k[0]) score += 70000;
    else if (key === k[1]) score += 65000;
    score += history[move.from * 64 + move.to] || 0;
  }
  if (move.flag === 'castleK' || move.flag === 'castleQ') score += 4000;
  return score;
}

export class Searcher {
  constructor() {
    this.tt = new Map();
    this.killers = [];
    this.history = new Int32Array(64 * 64);
    this.nodes = 0;
    this.deadline = 0;
    this.stopped = false;
  }

  resetForSearch(timeMs) {
    this.deadline = performance.now() + timeMs;
    this.stopped = false;
    this.nodes = 0;
    // Keep the table between iterative-deepening passes; clear very large
    // tables so a long session does not grow memory without bound.
    if (this.tt.size > 350000) this.tt.clear();
    this.killers = Array.from({ length: KILLER_SLOTS }, () => [0, 0]);
    this.history.fill(0);
  }

  tick() {
    this.nodes += 1;
    if ((this.nodes & 1023) === 0 && performance.now() >= this.deadline) {
      this.stopped = true;
    }
  }

  storeTT(key, depth, score, flag, bestKey, ply) {
    let stored = score;
    if (stored > MATE_BOUND) stored += ply;
    else if (stored < -MATE_BOUND) stored -= ply;
    const old = this.tt.get(key);
    if (!old || depth >= old.depth || old.flag === 1) {
      this.tt.set(key, { depth, score: stored, flag, bestKey });
    }
  }

  quiesce(state, alpha, beta, ply) {
    this.tick();
    if (this.stopped) return 0;
    if (state.halfmove >= 100) return 0;
    const inCheck = isKingInCheck(state);
    const sign = state.turn === WHITE ? 1 : -1;
    let stand = sign * evaluate(state);
    let best;

    if (!inCheck) {
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    } else {
      best = -INF;
    }
    if (ply > 72) return best === -INF ? stand : best;

    const all = legalMoves(state);
    if (!all.length) return inCheck ? -MATE_SCORE + ply : 0;
    let moves;
    if (inCheck) moves = all;
    else moves = all.filter((m) => m.captured || m.promotion);
    if (!moves.length) return best;
    moves = this.orderMoves(moves, 0, ply);

    for (const move of moves) {
      if (!inCheck && !move.promotion) {
        // Delta pruning: even winning the victim for free cannot lift alpha.
        const gain = (move.captured ? PIECE_VALUE[move.captured] : 0) + 220;
        if (stand + gain < alpha) continue;
      }
      const next = makeMove(state, move);
      const score = -this.quiesce(next, -beta, -alpha, ply + 1);
      if (this.stopped) return 0;
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  }

  orderMoves(moves, ttKey, ply) {
    for (const move of moves) {
      move.__order = scoreMoveForOrder(move, ttKey, this.killers, ply, this.history);
    }
    moves.sort((a, b) => b.__order - a.__order);
    // Do not leak helper fields into test output or worker messages.
    for (const move of moves) delete move.__order;
    return moves;
  }

  negamax(state, depth, alpha, beta, ply) {
    this.tick();
    if (this.stopped) return 0;
    if (ply > 0 && state.halfmove >= 100) return 0;
    if (depth <= 0) return this.quiesce(state, alpha, beta, ply);

    const key = zobristKey(state);
    const entry = this.tt.get(key);
    let ttKey = 0;
    if (entry) {
      ttKey = entry.bestKey;
      if (entry.depth >= depth) {
        let score = entry.score;
        if (score > MATE_BOUND) score -= ply;
        else if (score < -MATE_BOUND) score += ply;
        if (entry.flag === 1) return score;
        if (entry.flag === 2 && score >= beta) return score;
        if (entry.flag === 3 && score <= alpha) return score;
      }
    }

    const inCheck = isKingInCheck(state);
    let moves = legalMoves(state);
    if (!moves.length) return inCheck ? -MATE_SCORE + ply : 0;
    moves = this.orderMoves(moves, ttKey, ply);

    const alphaOrig = alpha;
    let bestScore = -INF;
    let bestKey = 0;

    for (const move of moves) {
      const next = makeMove(state, move);
      const score = -this.negamax(next, depth - 1, -beta, -alpha, ply + 1);
      if (this.stopped) return 0;
      if (score > bestScore) {
        bestScore = score;
        bestKey = moveKey(move);
      }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        if (!move.captured && !move.promotion) {
          const k = this.killers[ply];
          if (k && k[0] !== bestKey) { k[1] = k[0]; k[0] = bestKey; }
          this.history[move.from * 64 + move.to] += depth * depth;
        }
        break;
      }
    }

    let flag = 1; // exact
    if (bestScore <= alphaOrig) flag = 3; // upper bound
    else if (bestScore >= beta) flag = 2; // lower bound
    this.storeTT(key, depth, bestScore, flag, bestKey, ply);
    return bestScore;
  }

  /**
   * Pick a move, allowing Vex's easier settings to sample from near-best
   * moves. `rng` is injectable so tests can be deterministic.
   */
  pickMove(state, options = {}) {
    const settings = {
      level: options.level ?? '',
      maxDepth: options.maxDepth ?? 3,
      timeMs: options.timeMs ?? 900,
      slack: options.slack ?? 0,
      rng: options.rng ?? Math.random,
    };
    const started = performance.now();
    this.resetForSearch(settings.timeMs);
    let rootMoves = this.orderMoves(legalMoves(state), 0, 0);
    if (settings.level === 'sharp' || settings.level === 'ruthless') {
      const opening = firstWhiteMoveUci(state);
      const preferred = opening && OPENING_REPLIES[opening];
      if (preferred) {
        const inBook = rootMoves.filter((move) => preferred.includes(moveUci(move)));
        if (inBook.length) rootMoves = inBook;
      }
    }
    if (!rootMoves.length) {
      return {
        move: null, score: 0, depth: 0, nodes: 0, timeMs: 0,
        completedDepth: 0, lines: [],
      };
    }
    let bestRows = rootMoves.map((move) => ({ move, score: 0 }));
    let completedDepth = 0;

    for (let depth = 1; depth <= settings.maxDepth; depth++) {
      const rows = [];
      let bestScore = -INF;
      let bestRow = null;
      for (const move of rootMoves) {
        const score = -this.negamax(makeMove(state, move), depth - 1, -INF, INF, 1);
        if (this.stopped) break;
        const row = { move, score };
        rows.push(row);
        if (score > bestScore) { bestScore = score; bestRow = row; }
      }
      if (this.stopped || rows.length !== rootMoves.length) break;
      rows.sort((a, b) => b.score - a.score);
      bestRows = rows;
      rootMoves = rows.map((row) => row.move);
      completedDepth = depth;
      if (bestRow && Math.abs(bestRow.score) > MATE_BOUND) break;
      if (performance.now() >= this.deadline) break;
    }

    const bestScore = bestRows[0].score;
    let candidates = bestRows.filter((row) => row.score >= bestScore - settings.slack);
    if (!candidates.length) candidates = [bestRows[0]];
    // Sample from the near-best pool with a softmax weight: near-equal moves
    // stay varied at every level, while clearly worse moves remain unlikely.
    const temperature = Math.max(10, settings.slack * 0.42);
    const weights = candidates.map((row) => Math.exp((row.score - bestScore) / temperature));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let roll = settings.rng() * totalWeight;
    let pickIndex = candidates.length - 1;
    for (let i = 0; i < candidates.length; i++) {
      roll -= weights[i];
      if (roll <= 0) { pickIndex = i; break; }
    }
    const chosen = candidates[pickIndex];
    const chosenScore = chosen.score;
    const scoreForWhite = state.turn === WHITE ? chosenScore : -chosenScore;
    for (const row of bestRows) {
      row.scoreForWhite = state.turn === WHITE ? row.score : -row.score;
    }
    return {
      move: chosen.move,
      score: chosenScore,
      scoreForWhite,
      depth: completedDepth,
      nodes: this.nodes,
      timeMs: Math.round(performance.now() - started),
      lines: bestRows.map((row) => ({
        uci: moveUci(row.move), score: row.score, scoreForWhite: row.scoreForWhite,
      })),
    };
  }
}

export function moveUci(move) {
  const chars = 'abcdefgh';
  return chars[move.from & 7] + (Math.floor(move.from / 8) + 1) +
    chars[move.to & 7] + (Math.floor(move.to / 8) + 1) + (move.promotion || '');
}

/**
 * Browser/worker-friendly wrapper: options may include a `level` string,
 * which fills in the difficulty profile before any explicit overrides.
 */
export function findBestMove(state, options = {}) {
  const profile = options.level ? DIFFICULTIES[options.level] : null;
  const merged = profile
    ? { ...profile, ...options, maxDepth: options.maxDepth ?? profile.maxDepth,
        timeMs: options.timeMs ?? profile.timeMs, slack: options.slack ?? profile.slack }
    : options;
  const searcher = new Searcher();
  return searcher.pickMove(state, merged);
}

export { PIECE_VALUE };
