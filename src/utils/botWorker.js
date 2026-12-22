import { chooseBotMove } from './chessBot.js';

self.onmessage = (e) => {
  const { fen, level, requestId } = e.data || {};
  try {
    const move = chooseBotMove(fen, level);
    self.postMessage({ requestId, move });
  } catch (err) {
    self.postMessage({ requestId, move: null, error: String(err) });
  }
};
