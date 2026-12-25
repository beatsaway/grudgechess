/**
 * GRUDGE's complete, dependency-free chess rules.
 *
 * Squares are 0..63 in the usual order: a1 = 0, b1 = 1, ... h8 = 63.
 * A position is treated as immutable: makeMove() always returns a fresh state,
 * which keeps the UI, search and undo code simple and avoids aliasing bugs.
 */

export const WHITE = 'w';
export const BLACK = 'b';
export const FILES = 'abcdefgh';
export const PIECE_TYPES = ['p', 'n', 'b', 'r', 'q', 'k'];
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const KNIGHT_STEPS = [
  [1, 2], [2, 1], [2, -1], [1, -2],
  [-1, -2], [-2, -1], [-2, 1], [-1, 2],
];
const BISHOP_DIRS = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
const ROOK_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KING_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];
const PROMOTIONS = ['q', 'r', 'b', 'n'];

export function fileOf(sq) { return sq & 7; }
export function rankOf(sq) { return sq >> 3; }
export function squareIndex(file, rank) { return rank * 8 + file; }
export function other(color) { return color === WHITE ? BLACK : WHITE; }
export function squareToAlgebraic(sq) {
  return `${FILES[fileOf(sq)]}${rankOf(sq) + 1}`;
}
export function algebraicToSquare(name) {
  if (typeof name !== 'string' || !/^[a-h][1-8]$/.test(name)) return -1;
  return squareIndex(FILES.indexOf(name[0]), Number(name[1]) - 1);
}
export function pieceAt(state, sq) { return state.board[sq] || null; }
export function cloneState(state) {
  return {
    board: state.board.slice(),
    turn: state.turn,
    castling: { ...state.castling },
    ep: state.ep,
    halfmove: state.halfmove,
    fullmove: state.fullmove,
  };
}

/** Parse a FEN. Throws a useful Error for malformed input. */
export function fromFen(fen) {
  if (typeof fen !== 'string') throw new TypeError('FEN must be a string');
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) throw new Error('FEN needs at least four fields');
  const rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error('FEN placement must have eight ranks');
  const board = new Array(64).fill(null);
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (/[1-8]/.test(ch)) {
        file += Number(ch);
      } else {
        const lower = ch.toLowerCase();
        if (!PIECE_TYPES.includes(lower) || file > 7) {
          throw new Error(`Bad FEN placement symbol: ${ch}`);
        }
        board[(7 - r) * 8 + file] = {
          type: lower,
          color: ch === lower ? BLACK : WHITE,
        };
        file += 1;
      }
    }
    if (file !== 8) throw new Error(`FEN rank ${8 - r} does not span eight files`);
  }
  if (![WHITE, BLACK].includes(parts[1])) throw new Error('Bad FEN side to move');
  if (parts[1] === WHITE && board.every((p) => !p || p.type !== 'k')) {
    throw new Error('White has no king');
  }
  if (parts[2] !== '-') {
    if (!/^(K?Q?k?q?)$/.test(parts[2])) throw new Error('Bad FEN castling rights');
  }
  const castling = {
    wK: parts[2].includes('K'),
    wQ: parts[2].includes('Q'),
    bK: parts[2].includes('k'),
    bQ: parts[2].includes('q'),
  };
  const ep = parts[3] === '-' ? null : algebraicToSquare(parts[3]);
  if (parts[3] !== '-' && ep < 0) throw new Error('Bad FEN en-passant square');
  const halfmove = parts.length > 4 ? Number.parseInt(parts[4], 10) : 0;
  const fullmove = parts.length > 5 ? Number.parseInt(parts[5], 10) : 1;
  if (!Number.isInteger(halfmove) || halfmove < 0 ||
      !Number.isInteger(fullmove) || fullmove < 1) {
    throw new Error('Bad FEN move counters');
  }
  return {
    board,
    turn: parts[1],
    castling,
    ep,
    halfmove,
    fullmove,
  };
}

export function toFen(state) {
  const rows = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const piece = state.board[rank * 8 + file];
      if (!piece) {
        empty += 1;
        continue;
      }
      if (empty) { row += empty; empty = 0; }
      const letter = piece.color === WHITE ? piece.type.toUpperCase() : piece.type;
      row += letter;
    }
    if (empty) row += empty;
    rows.push(row);
  }
  const rights =
    (state.castling.wK ? 'K' : '') +
    (state.castling.wQ ? 'Q' : '') +
    (state.castling.bK ? 'k' : '') +
    (state.castling.bQ ? 'q' : '');
  return [
    rows.join('/'),
    state.turn,
    rights || '-',
    state.ep === null || state.ep === undefined ? '-' : squareToAlgebraic(state.ep),
    state.halfmove,
    state.fullmove,
  ].join(' ');
}

export function initialState() {
  return fromFen(START_FEN);
}

/** A repetition key: piece placement, side to move, castling rights and ep. */
export function positionKey(state) {
  return toFen(state).split(' ').slice(0, 4).join(' ');
}

export function findKing(board, color) {
  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (piece && piece.type === 'k' && piece.color === color) return sq;
  }
  return -1;
}

/**
 * True if `sq` is attacked by any piece of `byColor`.
 * This is deliberately board-based so search can test hypothetical states.
 */
export function isSquareAttacked(board, sq, byColor) {
  if (sq < 0 || sq > 63) return false;
  const tf = fileOf(sq);
  const tr = rankOf(sq);

  // Pawns: an enemy white pawn attacks upward, so it stands one rank below sq.
  const pawnRank = tr + (byColor === WHITE ? -1 : 1);
  if (pawnRank >= 0 && pawnRank <= 7) {
    for (const df of [-1, 1]) {
      const pf = tf + df;
      if (pf < 0 || pf > 7) continue;
      const p = board[pawnRank * 8 + pf];
      if (p && p.type === 'p' && p.color === byColor) return true;
    }
  }

  for (const [df, dr] of KNIGHT_STEPS) {
    const f = tf + df;
    const r = tr + dr;
    if (f < 0 || f > 7 || r < 0 || r > 7) continue;
    const p = board[r * 8 + f];
    if (p && p.type === 'n' && p.color === byColor) return true;
  }

  for (const [df, dr] of KING_DIRS) {
    const f = tf + df;
    const r = tr + dr;
    if (f < 0 || f > 7 || r < 0 || r > 7) continue;
    const p = board[r * 8 + f];
    if (p && p.type === 'k' && p.color === byColor) return true;
  }

  for (const [df, dr] of BISHOP_DIRS) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const p = board[r * 8 + f];
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
        break;
      }
      f += df; r += dr;
    }
  }

  for (const [df, dr] of ROOK_DIRS) {
    let f = tf + df;
    let r = tr + dr;
    while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
      const p = board[r * 8 + f];
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
        break;
      }
      f += df; r += dr;
    }
  }
  return false;
}

export function isKingInCheck(state, color = state.turn) {
  const king = findKing(state.board, color);
  return king >= 0 && isSquareAttacked(state.board, king, other(color));
}

function pushPawnMove(moves, state, from, to, captured, flag) {
  const color = state.turn;
  const promoRank = color === WHITE ? 7 : 0;
  const base = {
    from, to, piece: 'p', color, captured: captured || null,
    promotion: null, flag,
  };
  if (rankOf(to) === promoRank) {
    for (const promotion of PROMOTIONS) {
      moves.push({ ...base, promotion, flag: 'promotion' });
    }
  } else {
    moves.push(base);
  }
}

/** Pseudo-legal moves (may leave the mover's own king in check). */
export function pseudoMoves(state, color = state.turn) {
  const moves = [];
  const board = state.board;

  const addStep = (from, to) => {
    const moving = board[from];
    const target = board[to];
    if (target && target.color === color) return;
    moves.push({
      from, to, piece: moving.type, color,
      captured: target ? target.type : null,
      promotion: null, flag: 'normal',
    });
  };

  const addSlides = (from, dirs) => {
    const moving = board[from];
    for (const [df, dr] of dirs) {
      let f = fileOf(from) + df;
      let r = rankOf(from) + dr;
      while (f >= 0 && f <= 7 && r >= 0 && r <= 7) {
        const to = r * 8 + f;
        const target = board[to];
        if (target) {
          if (target.color !== color) {
            moves.push({
              from, to, piece: moving.type, color,
              captured: target.type, promotion: null, flag: 'normal',
            });
          }
          break;
        }
        moves.push({
          from, to, piece: moving.type, color,
          captured: null, promotion: null, flag: 'normal',
        });
        f += df; r += dr;
      }
    }
  };

  for (let from = 0; from < 64; from++) {
    const moving = board[from];
    if (!moving || moving.color !== color) continue;
    const f = fileOf(from);
    const r = rankOf(from);
    switch (moving.type) {
      case 'p': {
        const dir = color === WHITE ? 8 : -8;
        const startRank = color === WHITE ? 1 : 6;
        const one = from + dir;
        if (one >= 0 && one < 64 && !board[one]) {
          pushPawnMove(moves, state, from, one, null, 'normal');
          const two = from + dir * 2;
          if (r === startRank && !board[two]) {
            moves.push({
              from, to: two, piece: 'p', color, captured: null,
              promotion: null, flag: 'double',
            });
          }
        }
        const capRank = r + (color === WHITE ? 1 : -1);
        if (capRank >= 0 && capRank <= 7) {
          for (const df of [-1, 1]) {
            const cf = f + df;
            if (cf < 0 || cf > 7) continue;
            const to = capRank * 8 + cf;
            const target = board[to];
            if (target && target.color !== color) {
              pushPawnMove(moves, state, from, to, target.type, 'normal');
            } else if (!target && state.ep === to) {
              const capturedSq = to - dir;
              const victim = board[capturedSq];
              if (victim && victim.type === 'p' && victim.color !== color) {
                pushPawnMove(moves, state, from, to, 'p', 'ep');
              }
            }
          }
        }
        break;
      }
      case 'n':
        for (const [df, dr] of KNIGHT_STEPS) {
          const nf = f + df;
          const nr = r + dr;
          if (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) addStep(from, nr * 8 + nf);
        }
        break;
      case 'b':
        addSlides(from, BISHOP_DIRS);
        break;
      case 'r':
        addSlides(from, ROOK_DIRS);
        break;
      case 'q':
        addSlides(from, KING_DIRS);
        break;
      case 'k': {
        for (const [df, dr] of KING_DIRS) {
          const nf = f + df;
          const nr = r + dr;
          if (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) addStep(from, nr * 8 + nf);
        }
        const enemy = other(color);
        const homeRank = color === WHITE ? 0 : 7;
        const base = homeRank * 8; // a1 or a8
        if (from === base + 4 && !isSquareAttacked(board, from, enemy)) {
          const kingSide = color === WHITE ? state.castling.wK : state.castling.bK;
          const queenSide = color === WHITE ? state.castling.wQ : state.castling.bQ;
          const kingRook = board[base + 7];
          if (
            kingSide && !board[base + 5] && !board[base + 6] &&
            kingRook && kingRook.type === 'r' && kingRook.color === color &&
            !isSquareAttacked(board, base + 5, enemy) &&
            !isSquareAttacked(board, base + 6, enemy)
          ) {
            moves.push({
              from, to: base + 6, piece: 'k', color, captured: null,
              promotion: null, flag: 'castleK',
            });
          }
          const queenRook = board[base];
          if (
            queenSide && !board[base + 1] && !board[base + 2] && !board[base + 3] &&
            queenRook && queenRook.type === 'r' && queenRook.color === color &&
            !isSquareAttacked(board, base + 3, enemy) &&
            !isSquareAttacked(board, base + 2, enemy)
          ) {
            moves.push({
              from, to: base + 2, piece: 'k', color, captured: null,
              promotion: null, flag: 'castleQ',
            });
          }
        }
        break;
      }
      default:
        break;
    }
  }
  return moves;
}

/** Apply a move without checking legality. Always returns a new state. */
export function makeMove(state, move) {
  const next = cloneState(state);
  const board = next.board;
  const moving = board[move.from];
  if (!moving) throw new Error(`No piece on ${squareToAlgebraic(move.from)}`);
  const color = moving.color;
  const dir = color === WHITE ? 8 : -8;
  const rights = next.castling;

  if (move.flag === 'ep') {
    const capturedSq = move.to - dir;
    board[capturedSq] = null;
  }
  board[move.from] = null;
  board[move.to] = move.promotion
    ? { type: move.promotion, color }
    : moving;

  if (move.flag === 'castleK') {
    const rookFrom = move.from + 3;
    const rookTo = move.from + 1;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  } else if (move.flag === 'castleQ') {
    const rookFrom = move.from - 4;
    const rookTo = move.from - 1;
    board[rookTo] = board[rookFrom];
    board[rookFrom] = null;
  }

  const touches = (sq, expected) => sq === expected;
  const capturedType = move.flag === 'ep' ? 'p' : (move.captured || null);
  if (moving.type === 'k') {
    if (color === WHITE) { rights.wK = false; rights.wQ = false; }
    else { rights.bK = false; rights.bQ = false; }
  }
  if (moving.type === 'r') {
    if (touches(move.from, 0)) rights.wQ = false;
    if (touches(move.from, 7)) rights.wK = false;
    if (touches(move.from, 56)) rights.bQ = false;
    if (touches(move.from, 63)) rights.bK = false;
  }
  if (capturedType === 'r') {
    if (touches(move.to, 0)) rights.wQ = false;
    if (touches(move.to, 7)) rights.wK = false;
    if (touches(move.to, 56)) rights.bQ = false;
    if (touches(move.to, 63)) rights.bK = false;
  }

  next.ep = move.flag === 'double' ? (move.from + move.to) / 2 : null;
  next.halfmove = (moving.type === 'p' || capturedType) ? 0 : state.halfmove + 1;
  next.fullmove = state.fullmove + (color === BLACK ? 1 : 0);
  next.turn = other(color);
  return next;
}

/** All and only the legal moves in a position. */
export function legalMoves(state) {
  const color = state.turn;
  const enemy = other(color);
  const result = [];
  for (const move of pseudoMoves(state, color)) {
    const next = makeMove(state, move);
    const king = findKing(next.board, color);
    if (king >= 0 && !isSquareAttacked(next.board, king, enemy)) result.push(move);
  }
  return result;
}

export function perft(state, depth) {
  if (depth <= 0) return 1;
  let nodes = 0;
  for (const move of legalMoves(state)) {
    nodes += perft(makeMove(state, move), depth - 1);
  }
  return nodes;
}

export function moveToUci(move) {
  return squareToAlgebraic(move.from) + squareToAlgebraic(move.to) +
    (move.promotion || '');
}

/** Standard Algebraic Notation, including +/# suffixes and full disambiguation. */
export function moveToSan(state, move) {
  const moving = state.board[move.from];
  if (!moving) throw new Error('moveToSan: no moving piece');
  let san;
  if (move.flag === 'castleK') san = 'O-O';
  else if (move.flag === 'castleQ') san = 'O-O-O';
  else {
    const isCapture = Boolean(move.captured);
    const dest = squareToAlgebraic(move.to);
    if (moving.type === 'p') {
      san = (isCapture ? FILES[fileOf(move.from)] + 'x' : '') + dest;
      if (move.promotion) san += `=${move.promotion.toUpperCase()}`;
    } else {
      san = moving.type.toUpperCase();
      const sameTarget = legalMoves(state).filter((candidate) =>
        candidate.from !== move.from &&
        candidate.to === move.to &&
        state.board[candidate.from] &&
        state.board[candidate.from].type === moving.type);
      if (sameTarget.length) {
        const sameFile = sameTarget.some((m) => fileOf(m.from) === fileOf(move.from));
        const sameRank = sameTarget.some((m) => rankOf(m.from) === rankOf(move.from));
        if (!sameFile) san += FILES[fileOf(move.from)];
        else if (!sameRank) san += String(rankOf(move.from) + 1);
        else san += squareToAlgebraic(move.from);
      }
      if (isCapture) san += 'x';
      san += dest;
    }
  }
  const next = makeMove(state, move);
  if (isKingInCheck(next)) san += legalMoves(next).length === 0 ? '#' : '+';
  return san;
}

/**
 * Insufficient mating material (FIDE dead-position basics): kings only,
 * king + one minor, or any number of bishops that all live on one colour.
 */
export function insufficientMaterial(board) {
  const minors = [];
  const minorSquares = [];
  for (let sq = 0; sq < 64; sq++) {
    const piece = board[sq];
    if (!piece || piece.type === 'k') continue;
    if (piece.type === 'p' || piece.type === 'r' || piece.type === 'q') return false;
    minors.push(piece);
    minorSquares.push(sq);
  }
  if (minors.length === 0) return true;
  if (minors.length === 1) return true;
  const firstSquareColor = (fileOf(minorSquares[0]) + rankOf(minorSquares[0])) % 2;
  return minors.every((piece, index) =>
    piece.type === 'b' &&
    (fileOf(minorSquares[index]) + rankOf(minorSquares[index])) % 2 === firstSquareColor);
}

/**
 * Status after a move. `repetitionCount` should be the number of times the
 * current position has appeared (pass 3 after recording the latest move).
 */
export function getGameStatus(state, repetitionCount = 1) {
  const check = isKingInCheck(state);
  const legal = legalMoves(state);
  if (legal.length === 0) {
    if (check) {
      return {
        over: true,
        check: true,
        result: other(state.turn),
        reason: 'checkmate',
        winner: other(state.turn),
      };
    }
    return { over: true, check: false, result: 'draw', reason: 'stalemate', winner: null };
  }
  if (state.halfmove >= 100) {
    return { over: true, check, result: 'draw', reason: 'fifty-move', winner: null };
  }
  if (insufficientMaterial(state.board)) {
    return { over: true, check, result: 'draw', reason: 'insufficient', winner: null };
  }
  if (repetitionCount >= 3) {
    return { over: true, check, result: 'draw', reason: 'threefold', winner: null };
  }
  return { over: false, check, result: null, reason: null, winner: null };
}

/**
 * Friendly move parser for the "type a move" shortcut. Accepts UCI (e2e4,
 * e7e8q), SAN (Nf3, O-O, exd5, e8=Q+) and UCI separators (e2-e4).
 * Returns null for anything that is not a legal move in this position.
 */
export function findMoveByText(state, raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  const legal = legalMoves(state);

  const compact = text.toLowerCase().replace(/[\s\-]/g, '');
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(compact)) {
    const from = algebraicToSquare(compact.slice(0, 2));
    const to = algebraicToSquare(compact.slice(2, 4));
    const promotion = compact.length === 5 ? compact[4] : null;
    return legal.find((m) =>
      m.from === from && m.to === to && (m.promotion || null) === promotion) || null;
  }

  const normal = (san) => san
    .replace(/0/g, 'O')
    .replace(/[+#!?]+/g, '')
    .replace(/=+/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  const wanted = normal(text);
  for (const move of legal) {
    if (normal(moveToSan(state, move)) === wanted) return move;
  }
  return null;
}

export const PIECE_NAMES = {
  p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king',
};
export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
