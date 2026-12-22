import React, { useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import ChessPiece from './ChessPiece.jsx';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export default function ChessBoard({
  fen,
  myColor, // 'w' | 'b' | 'spectator'
  orientation = 'w', // 'w' | 'b'
  lastMove = null,
  inCheck = false,
  disabled = false,
  onMove,
}) {
  const boardRef = useRef(null);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null); // { from, to }
  const [dragState, setDragState] = useState(null); // { from, piece, x, y, startX, startY, moved }

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const turn = chess.turn();
  const canInteract = !disabled && (myColor === 'w' || myColor === 'b') && turn === myColor;

  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();
  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();

  // Map squares to pieces
  const boardGrid = useMemo(() => {
    const map = {};
    const board = chess.board();
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const piece = board[r][c];
        if (piece) {
          const sq = `${FILES[c]}${RANKS[r]}`;
          map[sq] = piece;
        }
      }
    }
    return map;
  }, [chess]);

  // Legal moves from selectedSquare
  const legalTargets = useMemo(() => {
    const map = new Map();
    if (!selectedSquare || !canInteract) return map;
    const moves = chess.moves({ square: selectedSquare, verbose: true });
    for (const m of moves) {
      map.set(m.to, m);
    }
    return map;
  }, [chess, selectedSquare, canInteract]);

  function getSquareFromPoint(clientX, clientY) {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return `${displayFiles[col]}${displayRanks[row]}`;
  }

  function tryMove(from, to) {
    const moves = chess.moves({ square: from, verbose: true });
    const matching = moves.filter((m) => m.to === to);
    if (matching.length === 0) return false;

    const isPromo = matching.some((m) => m.promotion);
    if (isPromo) {
      setPendingPromotion({ from, to });
      setSelectedSquare(null);
      return true;
    }

    onMove(from, to);
    setSelectedSquare(null);
    return true;
  }

  function handlePointerDown(e, square) {
    if (!canInteract || pendingPromotion) return;
    if (e.button !== undefined && e.button !== 0) return;

    const piece = boardGrid[square];

    // If a square is already selected and user taps a legal target, move immediately
    if (selectedSquare && legalTargets.has(square)) {
      tryMove(selectedSquare, square);
      return;
    }

    if (piece && piece.color === myColor) {
      setSelectedSquare(square);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragState({
        from: square,
        piece,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      });
    } else {
      setSelectedSquare(null);
    }
  }

  function handlePointerMove(e) {
    if (!dragState) return;
    const dist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            x: e.clientX,
            y: e.clientY,
            moved: prev.moved || dist > 6,
          }
        : null
    );
  }

  function handlePointerUp(e) {
    if (!dragState) return;
    const { from, moved } = dragState;
    setDragState(null);

    if (moved) {
      const targetSquare = getSquareFromPoint(e.clientX, e.clientY);
      if (targetSquare && targetSquare !== from) {
        tryMove(from, targetSquare);
      }
    }
  }

  return (
    <div className="relative w-full max-w-[min(94vw,62vh)] sm:max-w-[min(88vw,560px)] aspect-square select-none">
      <div
        ref={boardRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragState(null)}
        className="grid grid-cols-8 grid-rows-8 w-full h-full rounded-xl overflow-hidden shadow-2xl ring-1 ring-zinc-700/80 touch-none"
      >
        {displayRanks.map((rank, rIdx) =>
          displayFiles.map((file, fIdx) => {
            const square = `${file}${rank}`;
            const isLight = (FILES.indexOf(file) + RANKS.indexOf(rank)) % 2 === 0;
            const piece = boardGrid[square];
            const isSelected = selectedSquare === square;
            const isLastMove = lastMove && (lastMove.from === square || lastMove.to === square);
            const isLegal = legalTargets.has(square);
            const isKingInCheck = inCheck && piece?.type === 'k' && piece?.color === turn;
            const isDraggingThis = dragState?.moved && dragState.from === square;

            let bgClass = isLight ? 'bg-[#ebecd0]' : 'bg-[#739552]';
            if (isSelected) {
              bgClass = isLight ? 'bg-[#f5f682]' : 'bg-[#baca44]';
            } else if (isLastMove) {
              bgClass = isLight ? 'bg-[#f5f682]/85' : 'bg-[#baca44]/85';
            }

            return (
              <div
                key={square}
                onPointerDown={(e) => handlePointerDown(e, square)}
                className={`relative flex items-center justify-center ${bgClass} ${
                  canInteract ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                {/* Check glow */}
                {isKingInCheck && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(239,68,68,0.35) 55%, transparent 75%)',
                    }}
                  />
                )}

                {/* Rank coordinate on left edge */}
                {fIdx === 0 && (
                  <span
                    className={`absolute top-0.5 left-1 text-[10px] font-bold leading-none pointer-events-none ${
                      isLight ? 'text-[#739552]' : 'text-[#ebecd0]'
                    }`}
                  >
                    {rank}
                  </span>
                )}

                {/* File coordinate on bottom edge */}
                {rIdx === 7 && (
                  <span
                    className={`absolute bottom-0.5 right-1 text-[10px] font-bold leading-none pointer-events-none ${
                      isLight ? 'text-[#739552]' : 'text-[#ebecd0]'
                    }`}
                  >
                    {file}
                  </span>
                )}

                {/* Piece */}
                {piece && !isDraggingThis && (
                  <div
                    key={`${square}-${piece.color}-${piece.type}`}
                    className={`w-[84%] h-[84%] z-10 transition-transform duration-150 ${
                      lastMove?.to === square ? 'animate-piece-place' : ''
                    }`}
                  >
                    <ChessPiece type={piece.type} color={piece.color} />
                  </div>
                )}

                {/* Legal move indicator */}
                {isLegal && !piece && (
                  <div className="w-[28%] h-[28%] rounded-full bg-black/25 z-20 pointer-events-none" />
                )}
                {isLegal && piece && (
                  <div className="absolute inset-1 rounded-full border-[4px] sm:border-[5px] border-black/25 z-20 pointer-events-none" />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Floating dragged piece */}
      {dragState?.moved && (
        <div
          className="fixed z-50 pointer-events-none w-14 h-14 sm:w-16 sm:h-16 -translate-x-1/2 -translate-y-1/2"
          style={{ left: dragState.x, top: dragState.y }}
        >
          <ChessPiece type={dragState.piece.type} color={dragState.piece.color} />
        </div>
      )}

      {/* Pawn Promotion Modal */}
      {pendingPromotion && (
        <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-xs rounded-xl flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 shadow-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-3">
              Promote Pawn
            </p>
            <div className="flex items-center gap-2">
              {['q', 'r', 'b', 'n'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    onMove(pendingPromotion.from, pendingPromotion.to, p);
                    setPendingPromotion(null);
                  }}
                  className="w-14 h-14 sm:w-16 sm:h-16 p-2 rounded-xl bg-zinc-800 hover:bg-emerald-600/30 border border-zinc-700 hover:border-emerald-500 transition cursor-pointer"
                >
                  <ChessPiece type={p} color={myColor === 'b' ? 'b' : 'w'} />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
