import { chooseBotMove, chooseChaosBotMove } from './chessBot.js';

self.onmessage = (e) => {
  const { fen, level, movementMap, requestId } = e.data || {};
  try {
    const move = movementMap
      ? chooseChaosBotMove(fen, movementMap, level)
      : chooseBotMove(fen, level);
    self.postMessage({ requestId, move });
  } catch (err) {
    self.postMessage({ requestId, move: null, error: String(err) });
  }
};
