import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLACK, WHITE, algebraicToSquare, findMoveByText, fromFen, getGameStatus,
  initialState, legalMoves, makeMove, moveToSan, perft, positionKey,
  pseudoMoves, squareToAlgebraic, toFen,
} from '../public/rules.js';

const mv = (state, uci) => {
  const move = legalMoves(state).find((m) =>
    squareToAlgebraic(m.from) + squareToAlgebraic(m.to) + (m.promotion || '') === uci);
  assert.ok(move, `Expected ${uci} to be legal in ${toFen(state)}`);
  return move;
};
const play = (state, ...ucis) => ucis.reduce((s, uci) => makeMove(s, mv(s, uci)), state);

test('the initial position has 20 legal moves and round-trips FEN', () => {
  const start = initialState();
  assert.equal(legalMoves(start).length, 20);
  assert.equal(toFen(start), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  assert.equal(positionKey(fromFen(toFen(start))), positionKey(start));
});

test('perft catches pawn, knight and slider generation mistakes', () => {
  const start = initialState();
  assert.equal(perft(start, 1), 20);
  assert.equal(perft(start, 2), 400);
  assert.equal(perft(start, 3), 8902);
  const kiwipete = fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  assert.equal(perft(kiwipete, 1), 48);
  assert.equal(perft(kiwipete, 2), 2039);
  assert.equal(perft(kiwipete, 3), 97862);
});

test('en passant is legal, removes the right pawn, and expires', () => {
  const s1 = play(initialState(), 'e2e4', 'a7a6', 'e4e5', 'd7d5');
  const ep = mv(s1, 'e5d6');
  assert.equal(ep.flag, 'ep');
  assert.equal(ep.captured, 'p');
  const s2 = makeMove(s1, ep);
  assert.equal(s2.board[algebraicToSquare('d5')], null);
  assert.equal(s2.board[algebraicToSquare('d6')].type, 'p');
  assert.equal(s2.ep, null);
  // Instead of capturing, a quiet move lets the en-passant window close.
  const s3 = play(s1, 'g1f3');
  assert.equal(s3.ep, null);
  assert.equal(s3.board[algebraicToSquare('d5')].type, 'p');
});

test('castling moves both pieces and loses the correct rights', () => {
  const s1 = play(initialState(),
    'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'e1g1', 'g8f6');
  const whiteKing = s1.board[algebraicToSquare('g1')];
  const whiteRook = s1.board[algebraicToSquare('f1')];
  assert.equal(whiteKing.type, 'k');
  assert.equal(whiteRook.type, 'r');
  assert.equal(s1.castling.wK, false);
  assert.equal(s1.castling.wQ, false);
  assert.equal(s1.castling.bK, true);
  // Black can castle queenside if the path is cleared.
  const s2 = fromFen('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
  assert.equal(legalMoves(s2).some((m) => m.flag === 'castleQ'), true);
  assert.equal(legalMoves(s2).some((m) => m.flag === 'castleK'), true);
  const after = play(s2, 'e8c8', 'e1g1');
  assert.equal(after.board[algebraicToSquare('c8')].type, 'k');
  assert.equal(after.board[algebraicToSquare('d8')].type, 'r');
  assert.equal(after.board[algebraicToSquare('g1')].type, 'k');
  assert.equal(after.board[algebraicToSquare('f1')].type, 'r');
});

test('castling is refused through check, out of check, or when the rook is attacked', () => {
  const through = fromFen('r3k2r/8/8/8/8/5r2/8/R3K2R w KQkq - 0 1');
  assert.equal(legalMoves(through).some((m) => m.flag === 'castleK'), false);
  assert.equal(legalMoves(through).some((m) => m.flag === 'castleQ'), true);
  const inCheck = fromFen('r3k2r/8/8/8/8/4r3/8/R3K2R w KQkq - 0 1');
  assert.equal(legalMoves(inCheck).some((m) => m.flag.startsWith('castle')), false);
  // b1 is attacked, but that does not matter for O-O-O: only e1, d1, c1 do.
  const bFileAttack = fromFen('r3k2r/8/8/8/8/1r6/8/R3K2R w KQkq - 0 1');
  assert.equal(legalMoves(bFileAttack).some((m) => m.flag === 'castleQ'), true);
});

test('all four promotion pieces are generated and promoted correctly', () => {
  const s = fromFen('7k/P7/8/8/8/8/8/7K w - - 0 1');
  const promos = legalMoves(s).filter((m) => m.to === algebraicToSquare('a8'));
  assert.deepEqual(promos.map((m) => m.promotion).sort(), ['b', 'n', 'q', 'r']);
  for (const m of promos) {
    const next = makeMove(s, m);
    assert.equal(next.board[algebraicToSquare('a8')].type, m.promotion);
    assert.equal(next.halfmove, 0);
    const san = moveToSan(s, m);
    assert.match(san, new RegExp(`a8=${m.promotion.toUpperCase()}[+#]?$`));
  }
});

test('pinned pieces cannot move, and king may not step into check', () => {
  const pin = fromFen('4k3/8/8/8/8/8/4R3/4K3 b - - 0 1');
  // Black king is in check from the rook. Moving to the e-file is illegal.
  assert.deepEqual(
    legalMoves(pin).map((m) => squareToAlgebraic(m.to)).sort(),
    ['d7', 'd8', 'f7', 'f8'],
  );
  const pinned = fromFen('4k3/8/8/8/4r3/8/4N3/4K3 w - - 0 1');
  const knightMoves = legalMoves(pinned).filter((m) => m.piece === 'n');
  assert.equal(knightMoves.length, 0);
});

test('checkmate, stalemate and insufficient-material states are detected', () => {
  const mate = fromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  const m = getGameStatus(mate);
  assert.equal(m.over, true);
  assert.equal(m.reason, 'checkmate');
  assert.equal(m.winner, WHITE);

  const fools = play(initialState(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
  const f = getGameStatus(fools);
  assert.equal(f.reason, 'checkmate');
  assert.equal(f.winner, BLACK);

  const stale = fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.equal(getGameStatus(stale).reason, 'stalemate');
  assert.equal(getGameStatus(fromFen('8/8/8/8/8/2k5/8/2K5 w - - 0 1')).reason, 'insufficient');
  assert.equal(getGameStatus(fromFen('8/8/8/8/8/2k5/2B5/2K5 w - - 0 1')).reason, 'insufficient');
  assert.equal(getGameStatus(fromFen('8/8/8/8/8/2k5/2N5/2K5 w - - 0 1')).reason, 'insufficient');
  assert.equal(getGameStatus(fromFen('8/8/8/8/8/2k5/2P5/2K5 w - - 0 1')).over, false);
  const third = getGameStatus(initialState(), 3);
  assert.equal(third.reason, 'threefold');
});

test('SAN covers disambiguation, capture, castling and promotion', () => {
  const start = initialState();
  assert.equal(moveToSan(start, mv(start, 'g1f3')), 'Nf3');
  const s1 = fromFen('4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1');
  assert.equal(moveToSan(s1, mv(s1, 'e2e7')), 'Qe7+');
  const knights = fromFen('4k3/8/8/8/8/8/8/1N1NK3 w - - 0 1');
  assert.equal(moveToSan(knights, mv(knights, 'b1c3')), 'Nbc3');
  const rooks = fromFen('4k3/8/8/8/1R6/8/8/1R2K3 w - - 0 1');
  assert.equal(moveToSan(rooks, mv(rooks, 'b4b3')), 'R4b3');
  const castles = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(moveToSan(castles, mv(castles, 'e1g1')), 'O-O');
  assert.equal(moveToSan(castles, mv(castles, 'e1c1')), 'O-O-O');
  const s2 = play(start, 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'g8f6', 'e1g1');
  assert.equal(s2.castling.wK, false);
  assert.equal(moveToSan(start, mv(start, 'e2e4')), 'e4');
});

test('UCI and SAN text input map to legal moves; junk returns null', () => {
  const start = initialState();
  assert.equal(findMoveByText(start, 'e2e4').to, algebraicToSquare('e4'));
  assert.equal(findMoveByText(start, 'e2-e4').to, algebraicToSquare('e4'));
  assert.equal(findMoveByText(start, 'Nf3').to, algebraicToSquare('f3'));
  assert.equal(findMoveByText(start, 'nf3+').to, algebraicToSquare('f3'));
  assert.equal(findMoveByText(start, 'e5'), null);
  const promo = fromFen('7k/P7/8/8/8/8/8/7K w - - 0 1');
  assert.equal(findMoveByText(promo, 'a7a8q').promotion, 'q');
  assert.equal(findMoveByText(promo, 'a8=Q').promotion, 'q');
  const castle = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(findMoveByText(castle, 'O-O').flag, 'castleK');
  assert.equal(findMoveByText(castle, '0-0-0').flag, 'castleQ');
});

test('50-move counter resets only on pawn moves or captures', () => {
  let s = fromFen('7k/8/8/8/8/8/P6K/8 w - - 98 60');
  s = makeMove(s, mv(s, 'h2h3'));
  assert.equal(s.halfmove, 99);
  s = makeMove(s, mv(s, 'h8g8'));
  assert.equal(s.halfmove, 100);
  assert.equal(getGameStatus(s).reason, 'fifty-move');
  let q = fromFen('7k/8/8/8/8/8/P6K/8 w - - 99 60');
  q = makeMove(q, mv(q, 'a2a3'));
  assert.equal(q.halfmove, 0);
  assert.equal(getGameStatus(q).over, false);
});

test('moving a rook from its corner and capturing one clears castling rights', () => {
  const s = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const rookMoved = makeMove(s, mv(s, 'a1a2'));
  assert.equal(rookMoved.castling.wQ, false);
  assert.equal(rookMoved.castling.wK, true);
  const captured = makeMove(s, mv(s, 'a1a8'));
  assert.equal(captured.castling.bQ, false);
  assert.equal(captured.castling.bK, true);
});

test('fromFen rejects malformed fields instead of guessing', () => {
  assert.throws(() => fromFen('not a fen'));
  assert.throws(() => fromFen('8/8/8/8/8/8/8/8 x - - 0 1'));
  assert.throws(() => fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQQ - 0 1'));
  assert.throws(() => fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq z9 0 1'));
});

test('pseudoMoves includes illegal moves and legalMoves filters them', () => {
  const s = fromFen('4k3/8/8/8/4r3/8/4N3/4K3 w - - 0 1');
  assert.ok(pseudoMoves(s).some((m) => m.piece === 'n'));
  assert.ok(!legalMoves(s).some((m) => m.piece === 'n'));
});
