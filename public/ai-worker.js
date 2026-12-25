/**
 * Off-main-thread chess search. Receives a FEN and a difficulty profile,
 * returns a legal move plus search statistics. All state lives in the message,
 * so Rook's brain can be restarted cleanly after undo or a new game.
 */
import { findBestMove } from './ai.js';
import { fromFen } from './rules.js';

self.onmessage = (event) => {
  const data = event.data || {};
  if (data.type !== 'search') return;
  try {
    const state = fromFen(data.fen);
    const result = findBestMove(state, {
      level: data.level,
      maxDepth: data.maxDepth,
      timeMs: data.timeMs,
      slack: data.slack,
    });
    self.postMessage({
      type: 'result',
      id: data.id,
      fen: data.fen,
      move: result.move,
      score: result.score,
      scoreForWhite: result.scoreForWhite,
      depth: result.depth,
      nodes: result.nodes,
      timeMs: result.timeMs,
      lines: result.lines,
    });
  } catch (error) {
    self.postMessage({
      type: 'error',
      id: data.id,
      message: error && error.message ? error.message : String(error),
    });
  }
};
