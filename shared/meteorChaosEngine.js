const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export const PIECE_TYPES = ['k', 'q', 'r', 'b', 'n', 'p'];

export const MOVEMENT_LABELS = {
  k: 'King',
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
};

export const MOVEMENT_ICONS = {
  k: '♔',
  q: '♕',
  r: '♖',
  b: '♗',
  n: '♘',
  p: '♙',
};

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 */
export function createPrng(seedInput) {
  let seed = 0;
  if (typeof seedInput === 'number') {
    seed = seedInput >>> 0;
  } else {
    const str = String(seedInput || 'meteor-chaos');
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    seed = h >>> 0;
  }
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generate a random 1-to-1 permutation mapping each original piece type
 * to a unique movement type using Fisher-Yates shuffle.
 */
export function generateMovementMap(seed) {
  const rng = createPrng(seed);
  const pool = [...PIECE_TYPES];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }
  const map = {};
  for (let i = 0; i < PIECE_TYPES.length; i += 1) {
    map[PIECE_TYPES[i]] = pool[i];
  }
  return map;
}

export function squareToCoords(sq) {
  const c = FILES.indexOf(sq[0]);
  const r = RANKS.indexOf(sq[1]);
  return { r, c };
}

export function coordsToSquare(r, c) {
  if (r < 0 || r > 7 || c < 0 || c > 7) return null;
  return `${FILES[c]}${RANKS[r]}`;
}

export function parseFen(fen = INITIAL_FEN) {
  const parts = fen.trim().split(/\s+/);
  const placement = parts[0] || INITIAL_FEN.split(' ')[0];
  const turn = parts[1] === 'b' ? 'b' : 'w';
  const castlingStr = parts[2] || '-';
  const enPassant = parts[3] && parts[3] !== '-' ? parts[3] : null;
  const halfmoveClock = Number.parseInt(parts[4] || '0', 10) || 0;
  const fullmoveNumber = Number.parseInt(parts[5] || '1', 10) || 1;

  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const rows = placement.split('/');
  for (let r = 0; r < 8; r += 1) {
    const rowStr = rows[r] || '';
    let c = 0;
    for (const ch of rowStr) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else if (c < 8) {
        const isWhite = ch === ch.toUpperCase();
        board[r][c] = {
          type: ch.toLowerCase(),
          color: isWhite ? 'w' : 'b',
        };
        c += 1;
      }
    }
  }

  return {
    board,
    turn,
    castling: {
      wK: castlingStr.includes('K'),
      wQ: castlingStr.includes('Q'),
      bK: castlingStr.includes('k'),
      bQ: castlingStr.includes('q'),
    },
    enPassant,
    halfmoveClock,
    fullmoveNumber,
  };
}

export function serializeFen(state) {
  const rows = [];
  for (let r = 0; r < 8; r += 1) {
    let row = '';
    let empty = 0;
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p) {
        empty += 1;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += p.color === 'w' ? p.type.toUpperCase() : p.type.toLowerCase();
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }

  let castlingStr = '';
  if (state.castling.wK) castlingStr += 'K';
  if (state.castling.wQ) castlingStr += 'Q';
  if (state.castling.bK) castlingStr += 'k';
  if (state.castling.bQ) castlingStr += 'q';
  if (!castlingStr) castlingStr = '-';

  return `${rows.join('/')} ${state.turn} ${castlingStr} ${state.enPassant || '-'} ${state.halfmoveClock} ${state.fullmoveNumber}`;
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function findKing(board, color) {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') {
        return { r, c };
      }
    }
  }
  return null;
}

function generatePseudoMovesForSquare(state, r, c, movementMap, includeCastling = true) {
  const piece = state.board[r][c];
  if (!piece) return [];
  const moveType = movementMap[piece.type] || piece.type;
  const color = piece.color;
  const enemy = color === 'w' ? 'b' : 'w';
  const from = coordsToSquare(r, c);
  const moves = [];

  const pushSlide = (dirs) => {
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const target = state.board[nr][nc];
        const to = coordsToSquare(nr, nc);
        if (!target) {
          moves.push({ from, to, piece: piece.type, color, captured: null });
        } else {
          if (target.color === enemy) {
            moves.push({ from, to, piece: piece.type, color, captured: target.type });
          }
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  };

  const pushSteps = (offsets) => {
    for (const [dr, dc] of offsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr > 7 || nc < 0 || nc > 7) continue;
      const target = state.board[nr][nc];
      if (!target || target.color === enemy) {
        moves.push({
          from,
          to: coordsToSquare(nr, nc),
          piece: piece.type,
          color,
          captured: target ? target.type : null,
        });
      }
    }
  };

  if (moveType === 'r') {
    pushSlide([
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]);
  } else if (moveType === 'b') {
    pushSlide([
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]);
  } else if (moveType === 'q') {
    pushSlide([
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ]);
  } else if (moveType === 'n') {
    pushSteps([
      [-2, -1],
      [-2, 1],
      [-1, -2],
      [-1, 2],
      [1, -2],
      [1, 2],
      [2, -1],
      [2, 1],
    ]);
  } else if (moveType === 'k') {
    pushSteps([
      [-1, -1],
      [-1, 0],
      [-1, 1],
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 0],
      [1, 1],
    ]);

    // Standard castling is only valid when King has King movement AND Rook has Rook movement
    if (
      includeCastling &&
      piece.type === 'k' &&
      movementMap.k === 'k' &&
      movementMap.r === 'r'
    ) {
      const homeRow = color === 'w' ? 7 : 0;
      if (r === homeRow && c === 4 && !isSquareAttacked(state.board, r, c, enemy, movementMap)) {
        const canK = color === 'w' ? state.castling.wK : state.castling.bK;
        const canQ = color === 'w' ? state.castling.wQ : state.castling.bQ;

        if (
          canK &&
          state.board[homeRow][7]?.type === 'r' &&
          state.board[homeRow][7]?.color === color &&
          !state.board[homeRow][5] &&
          !state.board[homeRow][6] &&
          !isSquareAttacked(state.board, homeRow, 5, enemy, movementMap) &&
          !isSquareAttacked(state.board, homeRow, 6, enemy, movementMap)
        ) {
          moves.push({
            from,
            to: coordsToSquare(homeRow, 6),
            piece: piece.type,
            color,
            captured: null,
            castling: 'K',
          });
        }

        if (
          canQ &&
          state.board[homeRow][0]?.type === 'r' &&
          state.board[homeRow][0]?.color === color &&
          !state.board[homeRow][1] &&
          !state.board[homeRow][2] &&
          !state.board[homeRow][3] &&
          !isSquareAttacked(state.board, homeRow, 3, enemy, movementMap) &&
          !isSquareAttacked(state.board, homeRow, 2, enemy, movementMap)
        ) {
          moves.push({
            from,
            to: coordsToSquare(homeRow, 2),
            piece: piece.type,
            color,
            captured: null,
            castling: 'Q',
          });
        }
      }
    }
  } else if (moveType === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promoRow = color === 'w' ? 0 : 7;
    const nr = r + dir;

    if (nr >= 0 && nr <= 7) {
      // Forward 1
      if (!state.board[nr][c]) {
        const to = coordsToSquare(nr, c);
        if (nr === promoRow && piece.type !== 'k') {
          for (const promo of ['q', 'r', 'b', 'n']) {
            moves.push({ from, to, piece: piece.type, color, captured: null, promotion: promo });
          }
        } else {
          moves.push({ from, to, piece: piece.type, color, captured: null });
          // Forward 2 from pawn start rank
          const nr2 = r + dir * 2;
          if (r === startRow && nr2 >= 0 && nr2 <= 7 && !state.board[nr2][c]) {
            moves.push({
              from,
              to: coordsToSquare(nr2, c),
              piece: piece.type,
              color,
              captured: null,
              doublePush: true,
            });
          }
        }
      }

      // Diagonal captures & en passant
      for (const dc of [-1, 1]) {
        const nc = c + dc;
        if (nc < 0 || nc > 7) continue;
        const to = coordsToSquare(nr, nc);
        const target = state.board[nr][nc];
        if (target && target.color === enemy) {
          if (nr === promoRow && piece.type !== 'k') {
            for (const promo of ['q', 'r', 'b', 'n']) {
              moves.push({ from, to, piece: piece.type, color, captured: target.type, promotion: promo });
            }
          } else {
            moves.push({ from, to, piece: piece.type, color, captured: target.type });
          }
        } else if (state.enPassant && to === state.enPassant) {
          const epTarget = state.board[r][nc];
          if (epTarget && epTarget.color === enemy) {
            moves.push({
              from,
              to,
              piece: piece.type,
              color,
              captured: epTarget.type,
              enPassantCapture: true,
            });
          }
        }
      }
    }
  }

  return moves;
}

export function isSquareAttacked(board, targetR, targetC, attackerColor, movementMap) {
  const tempState = {
    board,
    turn: attackerColor,
    castling: { wK: false, wQ: false, bK: false, bQ: false },
    enPassant: null,
  };
  const targetSq = coordsToSquare(targetR, targetC);

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p || p.color !== attackerColor) continue;
      const moveType = movementMap[p.type] || p.type;

      // Pawn-movement pieces only attack diagonally
      if (moveType === 'p') {
        const dir = attackerColor === 'w' ? -1 : 1;
        if (r + dir === targetR && Math.abs(c - targetC) === 1) {
          return true;
        }
        continue;
      }

      const moves = generatePseudoMovesForSquare(tempState, r, c, movementMap, false);
      if (moves.some((m) => m.to === targetSq)) {
        return true;
      }
    }
  }
  return false;
}

export function isKingInCheck(board, color, movementMap) {
  const king = findKing(board, color);
  if (!king) return false;
  const enemy = color === 'w' ? 'b' : 'w';
  return isSquareAttacked(board, king.r, king.c, enemy, movementMap);
}

function applyMoveToState(state, move, movementMap) {
  const nextBoard = cloneBoard(state.board);
  const { r: fr, c: fc } = squareToCoords(move.from);
  const { r: tr, c: tc } = squareToCoords(move.to);
  const movingPiece = nextBoard[fr][fc];

  nextBoard[fr][fc] = null;

  // En passant capture removes the piece behind target
  if (move.enPassantCapture) {
    nextBoard[fr][tc] = null;
  }

  // Castling moves the rook
  if (move.castling === 'K') {
    nextBoard[tr][5] = nextBoard[tr][7];
    nextBoard[tr][7] = null;
  } else if (move.castling === 'Q') {
    nextBoard[tr][3] = nextBoard[tr][0];
    nextBoard[tr][0] = null;
  }

  nextBoard[tr][tc] = {
    type: move.promotion ? move.promotion : movingPiece.type,
    color: movingPiece.color,
  };

  // Update castling rights
  const castling = { ...state.castling };
  if (movingPiece.type === 'k') {
    if (movingPiece.color === 'w') {
      castling.wK = false;
      castling.wQ = false;
    } else {
      castling.bK = false;
      castling.bQ = false;
    }
  }
  if (move.from === 'h1' || move.to === 'h1') castling.wK = false;
  if (move.from === 'a1' || move.to === 'a1') castling.wQ = false;
  if (move.from === 'h8' || move.to === 'h8') castling.bK = false;
  if (move.from === 'a8' || move.to === 'a8') castling.bQ = false;

  let enPassant = null;
  if (move.doublePush) {
    const midR = (fr + tr) / 2;
    enPassant = coordsToSquare(midR, fc);
  }

  const moveType = movementMap[movingPiece.type] || movingPiece.type;
  const resetHalfmove = Boolean(move.captured) || moveType === 'p';

  return {
    board: nextBoard,
    turn: state.turn === 'w' ? 'b' : 'w',
    castling,
    enPassant,
    halfmoveClock: resetHalfmove ? 0 : state.halfmoveClock + 1,
    fullmoveNumber: state.turn === 'b' ? state.fullmoveNumber + 1 : state.fullmoveNumber,
  };
}

export function getLegalMoves(fen, movementMap, square = null) {
  const state = parseFen(fen);
  const legal = [];

  const checkSquare = (r, c) => {
    const p = state.board[r][c];
    if (!p || p.color !== state.turn) return;
    const pseudo = generatePseudoMovesForSquare(state, r, c, movementMap, true);
    for (const m of pseudo) {
      // Never allow capturing a king directly
      if (m.captured === 'k') continue;
      const nextState = applyMoveToState(state, m, movementMap);
      if (!isKingInCheck(nextState.board, state.turn, movementMap)) {
        const pieceChar = m.piece === 'p' ? '' : m.piece.toUpperCase();
        const capChar = m.captured ? 'x' : '';
        const promoChar = m.promotion ? `=${m.promotion.toUpperCase()}` : '';
        const checkChar = isKingInCheck(nextState.board, nextState.turn, movementMap) ? '+' : '';
        const san = m.castling === 'K'
          ? `O-O${checkChar}`
          : m.castling === 'Q'
            ? `O-O-O${checkChar}`
            : `${pieceChar}${m.piece === 'p' && m.captured ? m.from[0] : ''}${capChar}${m.to}${promoChar}${checkChar}`;
        legal.push({ ...m, san });
      }
    }
  };

  if (square) {
    const { r, c } = squareToCoords(square);
    if (r >= 0 && c >= 0) checkSquare(r, c);
  } else {
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        checkSquare(r, c);
      }
    }
  }

  return legal;
}

export function evaluateGameStatus(fen, movementMap, positionCounts = {}) {
  const state = parseFen(fen);
  const inCheck = isKingInCheck(state.board, state.turn, movementMap);
  const legalMoves = getLegalMoves(fen, movementMap);

  if (legalMoves.length === 0) {
    if (inCheck) {
      return {
        isGameOver: true,
        winner: state.turn === 'w' ? 'b' : 'w',
        reason: 'checkmate',
        inCheck: true,
      };
    }
    return {
      isGameOver: true,
      winner: 'draw',
      reason: 'stalemate',
      inCheck: false,
    };
  }

  // Insufficient material (only two kings left)
  const pieces = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (state.board[r][c]) pieces.push(state.board[r][c]);
    }
  }
  if (pieces.length <= 2) {
    return {
      isGameOver: true,
      winner: 'draw',
      reason: 'insufficient_material',
      inCheck,
    };
  }

  if (state.halfmoveClock >= 100) {
    return {
      isGameOver: true,
      winner: 'draw',
      reason: 'fifty_move_rule',
      inCheck,
    };
  }

  const posKey = fen.split(' ').slice(0, 2).join(' ');
  if ((positionCounts[posKey] || 0) >= 3) {
    return {
      isGameOver: true,
      winner: 'draw',
      reason: 'threefold_repetition',
      inCheck,
    };
  }

  return {
    isGameOver: false,
    winner: null,
    reason: null,
    inCheck,
  };
}

/**
 * Select a meteor target square, preferring occupied non-king squares.
 */
export function selectMeteorTarget(fen, seed, meteorIndex) {
  const state = parseFen(fen);
  const rng = createPrng(`${seed}-meteor-${meteorIndex}`);
  const occupiedNonKing = [];
  const emptySquares = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      const sq = coordsToSquare(r, c);
      if (p) {
        if (p.type !== 'k') occupiedNonKing.push(sq);
      } else {
        emptySquares.push(sq);
      }
    }
  }

  if (occupiedNonKing.length > 0) {
    return occupiedNonKing[Math.floor(rng() * occupiedNonKing.length)];
  }
  if (emptySquares.length > 0) {
    return emptySquares[Math.floor(rng() * emptySquares.length)];
  }
  return null;
}

/**
 * Apply a meteor strike at targetSquare. Never kills a king.
 */
export function applyMeteorImpact(fen, targetSquare) {
  const state = parseFen(fen);
  const { r, c } = squareToCoords(targetSquare);
  const target = state.board[r][c];

  if (!target) {
    return {
      fen,
      destroyedPiece: null,
      kingSurvived: false,
    };
  }

  if (target.type === 'k') {
    return {
      fen,
      destroyedPiece: null,
      kingSurvived: true,
    };
  }

  state.board[r][c] = null;
  // Clear castling rights if a corner rook was destroyed
  if (targetSquare === 'h1') state.castling.wK = false;
  if (targetSquare === 'a1') state.castling.wQ = false;
  if (targetSquare === 'h8') state.castling.bK = false;
  if (targetSquare === 'a8') state.castling.bQ = false;

  return {
    fen: serializeFen(state),
    destroyedPiece: { type: target.type, color: target.color },
    kingSurvived: false,
  };
}

/**
 * Create initial Meteor Chaos match state from a seed.
 */
export function createMeteorChaosState(seed, meteorInterval = 5) {
  return {
    seed: String(seed),
    movementMap: generateMovementMap(seed),
    meteorInterval,
    completedTurns: 0,
    meteorCount: 0,
    destroyedCount: 0,
    activeMeteor: null, // null | { targetSquare, countdownMoves, maxCountdown }
    lastMeteorImpact: null, // null | { id, square, destroyedPiece, kingSurvived }
    positionCounts: {
      [INITIAL_FEN.split(' ').slice(0, 2).join(' ')]: 1,
    },
  };
}

/**
 * Execute a move + advance meteor lifecycle in Meteor Chaos Chess.
 */
export function executeMeteorChaosMove(fen, chaosState, { from, to, promotion = 'q' }) {
  const legal = getLegalMoves(fen, chaosState.movementMap, from);
  const match = legal.find(
    (m) => m.to === to && (!m.promotion || m.promotion === promotion)
  );
  if (!match) return null;

  const prevState = parseFen(fen);
  const nextState = applyMoveToState(prevState, match, chaosState.movementMap);
  let nextFen = serializeFen(nextState);

  const nextChaos = {
    ...chaosState,
    completedTurns: chaosState.completedTurns + 1,
    positionCounts: { ...chaosState.positionCounts },
    lastMeteorImpact: null,
  };

  // Advance active meteor countdown or trigger new meteor
  if (nextChaos.activeMeteor) {
    const remaining = nextChaos.activeMeteor.countdownMoves - 1;
    if (remaining <= 0) {
      const impactSq = nextChaos.activeMeteor.targetSquare;
      const impact = applyMeteorImpact(nextFen, impactSq);
      nextFen = impact.fen;
      if (impact.destroyedPiece) {
        nextChaos.destroyedCount += 1;
      }
      nextChaos.lastMeteorImpact = {
        id: `${nextChaos.completedTurns}-${impactSq}`,
        square: impactSq,
        destroyedPiece: impact.destroyedPiece,
        kingSurvived: impact.kingSurvived,
      };
      nextChaos.activeMeteor = null;
    } else {
      nextChaos.activeMeteor = {
        ...nextChaos.activeMeteor,
        countdownMoves: remaining,
      };
    }
  } else if (
    nextChaos.completedTurns > 0 &&
    nextChaos.completedTurns % nextChaos.meteorInterval === 0
  ) {
    const nextMeteorIdx = nextChaos.meteorCount + 1;
    const targetSquare = selectMeteorTarget(nextFen, nextChaos.seed, nextMeteorIdx);
    if (targetSquare) {
      nextChaos.meteorCount = nextMeteorIdx;
      nextChaos.activeMeteor = {
        targetSquare,
        countdownMoves: 2,
        maxCountdown: 2,
      };
    }
  }

  const posKey = nextFen.split(' ').slice(0, 2).join(' ');
  nextChaos.positionCounts[posKey] = (nextChaos.positionCounts[posKey] || 0) + 1;

  const status = evaluateGameStatus(nextFen, nextChaos.movementMap, nextChaos.positionCounts);

  return {
    fen: nextFen,
    move: match,
    chaosState: nextChaos,
    status,
  };
}
