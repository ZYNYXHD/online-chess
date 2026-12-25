import { Chess } from 'chess.js';
import { getLegalMoves, parseFen } from '../../shared/meteorChaosEngine.js';

export const BOT_LEVELS = [
  { level: 1, name: 'Pawn Bot', title: 'Beginner', elo: 400, avatar: 'preset:pawn', depth: 1, randomness: 0.75 },
  { level: 2, name: 'Knight Bot', title: 'Casual', elo: 800, avatar: 'preset:knight', depth: 1, randomness: 0.25 },
  { level: 3, name: 'Bishop Bot', title: 'Intermediate', elo: 1200, avatar: 'preset:bishop', depth: 2, randomness: 0.08 },
  { level: 4, name: 'Rook Bot', title: 'Advanced', elo: 1600, avatar: 'preset:rook', depth: 3, randomness: 0.02 },
  { level: 5, name: 'Grandmaster Bot', title: 'Master', elo: 2000, avatar: 'preset:queen', depth: 3, randomness: 0, quiescence: true },
];

const PIECE_VALUES = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

// Piece-square tables from White's perspective (rank 8 at index 0 -> rank 1 at index 7)
const PST = {
  p: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5, 5, 10, 25, 25, 10, 5, 5],
    [0, 0, 0, 20, 20, 0, 0, 0],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  n: [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20, 0, 0, 0, 0, -20, -40],
    [-30, 0, 10, 15, 15, 10, 0, -30],
    [-30, 5, 15, 20, 20, 15, 5, -30],
    [-30, 0, 15, 20, 20, 15, 0, -30],
    [-30, 5, 10, 15, 15, 10, 5, -30],
    [-40, -20, 0, 5, 5, 0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50],
  ],
  b: [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 10, 10, 5, 0, -10],
    [-10, 5, 5, 10, 10, 5, 5, -10],
    [-10, 0, 10, 10, 10, 10, 0, -10],
    [-10, 10, 10, 10, 10, 10, 10, -10],
    [-10, 5, 0, 0, 0, 0, 5, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
  ],
  r: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [5, 10, 10, 10, 10, 10, 10, 5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [0, 0, 0, 5, 5, 0, 0, 0],
  ],
  q: [
    [-20, -10, -10, -5, -5, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 5, 5, 5, 0, -10],
    [-5, 0, 5, 5, 5, 5, 0, -5],
    [0, 0, 5, 5, 5, 5, 0, -5],
    [-10, 5, 5, 5, 5, 5, 0, -10],
    [-10, 0, 5, 0, 0, 0, 0, -10],
    [-20, -10, -10, -5, -5, -10, -10, -20],
  ],
  k: [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [20, 20, 0, 0, 0, 0, 20, 20],
    [20, 30, 10, 0, 0, 10, 30, 20],
  ],
};

function evaluateBoard(chess) {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99999 : 99999;
  }
  if (chess.isDraw()) return 0;

  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece) continue;
      const val = PIECE_VALUES[piece.type] || 0;
      const table = PST[piece.type];
      const pstVal = table ? table[piece.color === 'w' ? r : 7 - r][c] : 0;
      if (piece.color === 'w') {
        score += val + pstVal;
      } else {
        score -= val + pstVal;
      }
    }
  }
  return score;
}

function orderMoves(moves) {
  return moves.sort((a, b) => {
    const scoreA = (a.captured ? PIECE_VALUES[a.captured] * 10 - PIECE_VALUES[a.piece] : 0) + (a.promotion ? 800 : 0) + (a.san.includes('+') ? 50 : 0);
    const scoreB = (b.captured ? PIECE_VALUES[b.captured] * 10 - PIECE_VALUES[b.piece] : 0) + (b.promotion ? 800 : 0) + (b.san.includes('+') ? 50 : 0);
    return scoreB - scoreA;
  });
}

function quiescence(chess, alpha, beta, maximizing, qDepth = 2) {
  const standPat = evaluateBoard(chess);
  if (qDepth <= 0) return standPat;

  if (maximizing) {
    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;
    const captures = orderMoves(chess.moves({ verbose: true }).filter((m) => m.captured));
    for (const m of captures) {
      chess.move(m);
      const score = quiescence(chess, alpha, beta, false, qDepth - 1);
      chess.undo();
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  } else {
    if (standPat <= alpha) return alpha;
    if (beta > standPat) beta = standPat;
    const captures = orderMoves(chess.moves({ verbose: true }).filter((m) => m.captured));
    for (const m of captures) {
      chess.move(m);
      const score = quiescence(chess, alpha, beta, true, qDepth - 1);
      chess.undo();
      if (score <= alpha) return alpha;
      if (score < beta) beta = score;
    }
    return beta;
  }
}

function minimax(chess, depth, alpha, beta, maximizing, useQuiescence) {
  if (depth === 0 || chess.isGameOver()) {
    if (useQuiescence && !chess.isGameOver()) {
      return quiescence(chess, alpha, beta, maximizing, 2);
    }
    return evaluateBoard(chess);
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  if (maximizing) {
    let maxEval = -Infinity;
    for (const m of moves) {
      chess.move(m);
      const ev = minimax(chess, depth - 1, alpha, beta, false, useQuiescence);
      chess.undo();
      if (ev > maxEval) maxEval = ev;
      if (ev > alpha) alpha = ev;
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const m of moves) {
      chess.move(m);
      const ev = minimax(chess, depth - 1, alpha, beta, true, useQuiescence);
      chess.undo();
      if (ev < minEval) minEval = ev;
      if (ev < beta) beta = ev;
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

/**
 * Choose a move for the bot at the requested difficulty level (1..5).
 */
export function chooseBotMove(fen, level = 3) {
  const config = BOT_LEVELS.find((b) => b.level === level) || BOT_LEVELS[2];
  const chess = new Chess(fen);
  const moves = orderMoves(chess.moves({ verbose: true }));
  if (moves.length === 0) return null;

  // Occasional random move for lower levels
  if (config.randomness > 0 && Math.random() < config.randomness) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  const maximizing = chess.turn() === 'w';
  let bestMoves = [];
  let bestScore = maximizing ? -Infinity : Infinity;

  for (const m of moves) {
    chess.move(m);
    const score = minimax(
      chess,
      config.depth - 1,
      -Infinity,
      Infinity,
      !maximizing,
      Boolean(config.quiescence)
    );
    chess.undo();

    if (maximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    }
  }

  return bestMoves[Math.floor(Math.random() * bestMoves.length)] || moves[0];
}

/**
 * Choose a legal move in Meteor Chaos Chess using randomized movementMap.
 */
export function chooseChaosBotMove(fen, movementMap, level = 3) {
  const config = BOT_LEVELS.find((b) => b.level === level) || BOT_LEVELS[2];
  const moves = getLegalMoves(fen, movementMap);
  if (moves.length === 0) return null;

  if (config.randomness > 0 && Math.random() < config.randomness) {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  const scored = moves.map((m) => {
    let score = 0;
    if (m.captured) score += (PIECE_VALUES[m.captured] || 100) * 1.2;
    if (m.promotion) score += PIECE_VALUES[m.promotion] || 800;
    if (m.san && m.san.includes('+')) score += 60;
    // Slight center control bonus
    const file = m.to[0];
    const rank = m.to[1];
    if ((file === 'd' || file === 'e') && (rank === '4' || rank === '5')) {
      score += 25;
    }
    return { move: m, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const tied = scored.filter((s) => s.score === topScore);
  return tied[Math.floor(Math.random() * tied.length)].move;
}
