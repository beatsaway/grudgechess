import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIFFICULTIES, MATE_BOUND, evaluate, findBestMove, moveUci, quickEval,
} from '../public/ai.js';
import {
  fromFen, initialState, legalMoves, makeMove,
} from '../public/rules.js';

const findUci = (state, uci) => legalMoves(state).find((m) => moveUci(m) === uci);

test('static evaluation is symmetric apart from tempo and respects material', () => {
  const start = fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1');
  const startBlack = fromFen('4k3/8/8/8/8/8/8/4K3 b - - 0 1');
  assert.equal(evaluate(start), -evaluate(startBlack));
  const extraQueen = fromFen('4k3/8/8/8/8/8/8/3QK3 w - - 0 1');
  assert.ok(evaluate(extraQueen) > evaluate(start) + 700);
  const blackQueen = fromFen('3qk3/8/8/8/8/8/8/4K3 w - - 0 1');
  assert.ok(evaluate(blackQueen) < evaluate(start) - 700);
  assert.ok(evaluate(initialState()) > 0, 'White should have at least the tempo edge');
});

test('quickEval sees a one-move hanging-piece loss that static eval misses', () => {
  const before = fromFen('k3r3/8/8/8/4Q3/8/8/6K1 b - - 0 1');
  const beforeQuick = quickEval(before);
  assert.ok(evaluate(before) > 200, 'Statically White is up a queen for a rook');
  assert.ok(beforeQuick < evaluate(before) - 500, 'quickEval should see ...Rxe4 winning the queen');
});

test('the search finds mate in one at every difficulty', () => {
  const mate = fromFen('6k1/5ppp/8/8/8/8/5PP1/R5K1 w - - 0 1');
  for (const level of Object.keys(DIFFICULTIES)) {
    const result = findBestMove(mate, { level, rng: () => 0.5 });
    assert.equal(moveUci(result.move), 'a1a8', `${level} should play Ra8#`);
    assert.ok(result.score > MATE_BOUND);
    assert.equal(legalMoves(mate).some((m) => moveUci(m) === moveUci(result.move)), true);
  }
});

test('Sharp and Ruthless take a free queen; every level returns a legal move', () => {
  const hanging = fromFen('k3r3/8/8/8/4Q3/8/8/6K1 b - - 0 1');
  for (const level of ['sharp', 'ruthless']) {
    const result = findBestMove(hanging, { level, rng: () => 0.9 });
    assert.equal(moveUci(result.move), 'e8e4', `${level} must take the queen`);
  }
  for (const level of Object.keys(DIFFICULTIES)) {
    for (const fen of [
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
      'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      '8/8/4k3/8/3PK3/8/8/8 w - - 0 1',
    ]) {
      const state = fromFen(fen);
      const result = findBestMove(state, { level, rng: () => 0.42 });
      assert.ok(result.move, `${level} returned no move`);
      assert.equal(
        legalMoves(state).some((m) => moveUci(m) === moveUci(result.move)),
        true,
        `${level} returned an illegal move in ${fen}`,
      );
      assert.ok(result.depth >= 1);
      assert.ok(Number.isFinite(result.timeMs));
    }
  }
});

test('the opening book keeps higher levels out of silly first replies', () => {
  const start = fromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const e4 = makeMove(start, findUci(start, 'e2e4'));
  const replies = new Set();
  for (let i = 0; i < 10; i++) {
    const result = findBestMove(e4, { level: 'sharp' });
    replies.add(moveUci(result.move));
  }
  for (const uci of replies) {
    assert.ok(['e7e5', 'c7c5', 'e7e6', 'c7c6'].includes(uci), `unexpected book reply ${uci}`);
  }
  assert.ok(replies.size >= 1);
});

test('a terminal position returns no move instead of inventing one', () => {
  const mate = fromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1');
  const result = findBestMove(mate, { level: 'sharp' });
  assert.equal(result.move, null);
  assert.equal(result.depth, 0);
});

test('mate scores and time limit keep the search usable', () => {
  const state = fromFen('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4');
  const result = findBestMove(state, { maxDepth: 10, timeMs: 160, slack: 0, rng: () => 0.3 });
  assert.ok(result.timeMs < 2000, `search overran its budget: ${result.timeMs}ms`);
  assert.ok(result.depth >= 1);
  assert.ok(Number.isFinite(result.score));
});
