import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import ChessPiece from './ChessPiece.jsx';
import {
  MOVEMENT_ICONS,
  getLegalMoves,
  parseFen,
} from '../../shared/meteorChaosEngine.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const SHARD_VECTORS = [
  { tx: '-26px', ty: '-24px', color: 'bg-amber-300' },
  { tx: '26px', ty: '-22px', color: 'bg-rose-400' },
  { tx: '-28px', ty: '18px', color: 'bg-zinc-200' },
  { tx: '28px', ty: '20px', color: 'bg-amber-400' },
  { tx: '0px', ty: '-30px', color: 'bg-rose-500' },
  { tx: '0px', ty: '28px', color: 'bg-zinc-300' },
];

export default function ChessBoard({
  fen,
  myColor, // 'w' | 'b' | 'spectator'
  orientation = 'w', // 'w' | 'b'
  lastMove = null,
  inCheck = false,
  disabled = false,
  chaosState = null,
  onMove,
}) {
  const boardRef = useRef(null);
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null); // { from, to }
  const [dragState, setDragState] = useState(null); // { from, piece, x, y, startX, startY, moved }
  const [captureFx, setCaptureFx] = useState(null); // { square, key }
  const [meteorFx, setMeteorFx] = useState(null); // { square, key, kingSurvived, destroyedPiece }

  // Stable piece IDs for smooth 60fps CSS transform sliding
  const pieceIdsRef = useRef(new Map());
  const nextIdRef = useRef(1);
  const prevMoveSigRef = useRef('');
  const prevMeteorIdRef = useRef('');

  const isChaos = Boolean(chaosState?.movementMap);

  const chess = useMemo(() => {
    if (isChaos) return null;
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen, isChaos]);

  const parsedChaos = useMemo(() => (isChaos ? parseFen(fen) : null), [fen, isChaos]);
  const turn = isChaos ? parsedChaos.turn : chess.turn();
  const canInteract = !disabled && (myColor === 'w' || myColor === 'b') && turn === myColor;

  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();
  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();

  // Map squares to pieces
  const boardGrid = useMemo(() => {
    const map = {};
    const board = isChaos ? parsedChaos.board : chess.board();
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
  }, [chess, parsedChaos, isChaos]);

  // Synchronize stable piece IDs so moving pieces glide via CSS transform
  const positionedPieces = useMemo(() => {
    const prevIds = pieceIdsRef.current;
    const nextIds = new Map();

    // Transfer ID on lastMove (and castling rook)
    const movedFrom = lastMove?.from;
    const movedTo = lastMove?.to;
    const usedIds = new Set();

    if (movedFrom && movedTo && prevIds.has(movedFrom) && boardGrid[movedTo]) {
      const id = prevIds.get(movedFrom);
      nextIds.set(movedTo, id);
      usedIds.add(id);

      // Handle castling rook slide
      if (boardGrid[movedTo].type === 'k') {
        const rank = movedTo[1];
        if (movedFrom === `e${rank}` && movedTo === `g${rank}` && prevIds.has(`h${rank}`)) {
          const rId = prevIds.get(`h${rank}`);
          nextIds.set(`f${rank}`, rId);
          usedIds.add(rId);
        } else if (movedFrom === `e${rank}` && movedTo === `c${rank}` && prevIds.has(`a${rank}`)) {
          const rId = prevIds.get(`a${rank}`);
          nextIds.set(`d${rank}`, rId);
          usedIds.add(rId);
        }
      }
    }

    for (const sq of Object.keys(boardGrid)) {
      if (nextIds.has(sq)) continue;
      const existing = prevIds.get(sq);
      if (existing && !usedIds.has(existing)) {
        nextIds.set(sq, existing);
        usedIds.add(existing);
      } else {
        const fresh = `p-${nextIdRef.current++}`;
        nextIds.set(sq, fresh);
        usedIds.add(fresh);
      }
    }

    pieceIdsRef.current = nextIds;

    return Object.entries(boardGrid).map(([sq, piece]) => {
      const col = displayFiles.indexOf(sq[0]);
      const row = displayRanks.indexOf(sq[1]);
      return {
        id: nextIds.get(sq),
        sq,
        piece,
        col,
        row,
      };
    });
  }, [boardGrid, lastMove, displayFiles, displayRanks]);

  // Trigger sword-break capture FX when a capture occurs
  useEffect(() => {
    if (!lastMove?.captured || !lastMove?.to) return;
    const sig = `${lastMove.from}-${lastMove.to}-${fen}`;
    if (prevMoveSigRef.current === sig) return;
    prevMoveSigRef.current = sig;

    setCaptureFx({ square: lastMove.to, key: sig });
    const timer = setTimeout(() => setCaptureFx(null), 560);
    return () => clearTimeout(timer);
  }, [lastMove, fen]);

  // Trigger meteor impact FX + screen shake
  useEffect(() => {
    const impact = chaosState?.lastMeteorImpact;
    if (!impact?.id || prevMeteorIdRef.current === impact.id) return;
    prevMeteorIdRef.current = impact.id;

    setMeteorFx({
      square: impact.square,
      key: impact.id,
      kingSurvived: impact.kingSurvived,
      destroyedPiece: impact.destroyedPiece,
    });
    const timer = setTimeout(() => setMeteorFx(null), 650);
    return () => clearTimeout(timer);
  }, [chaosState?.lastMeteorImpact]);

  // Legal moves from selectedSquare
  const legalTargets = useMemo(() => {
    const map = new Map();
    if (!selectedSquare || !canInteract) return map;
    const moves = isChaos
      ? getLegalMoves(fen, chaosState.movementMap, selectedSquare)
      : chess.moves({ square: selectedSquare, verbose: true });
    for (const m of moves) {
      map.set(m.to, m);
    }
    return map;
  }, [chess, fen, isChaos, chaosState?.movementMap, selectedSquare, canInteract]);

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
    const moves = isChaos
      ? getLegalMoves(fen, chaosState.movementMap, from)
      : chess.moves({ square: from, verbose: true });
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
    <div
      className={`relative w-full max-w-[min(94vw,62vh)] sm:max-w-[min(88vw,560px)] aspect-square select-none ${
        meteorFx ? 'animate-screen-shake' : ''
      }`}
    >
      {/* Board Squares Grid */}
      <div
        ref={boardRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDragState(null)}
        className="relative grid grid-cols-8 grid-rows-8 w-full h-full rounded-xl overflow-hidden shadow-2xl ring-1 ring-zinc-700/80 touch-none"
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
            const isCaptureHere = captureFx?.square === square;
            const isMeteorTarget = chaosState?.activeMeteor?.targetSquare === square;
            const isMeteorImpactHere = meteorFx?.square === square;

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
                className={`relative flex items-center justify-center transition-colors duration-200 ${bgClass} ${
                  canInteract ? 'cursor-pointer' : 'cursor-default'
                }`}
              >
                {/* Check alarm glow + pulsing ring */}
                {isKingInCheck && (
                  <>
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(239,68,68,0.9) 0%, rgba(239,68,68,0.4) 55%, transparent 80%)',
                      }}
                    />
                    <div className="absolute inset-1 rounded-full border-2 border-rose-400 animate-check-ring pointer-events-none" />
                  </>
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

                {/* Legal move indicator */}
                {isLegal && !piece && (
                  <div className="w-[28%] h-[28%] rounded-full bg-black/25 z-20 pointer-events-none" />
                )}
                {isLegal && piece && (
                  <div className="absolute inset-1 rounded-full border-[4px] sm:border-[5px] border-black/25 z-20 pointer-events-none" />
                )}

                {/* Meteor Target Warning */}
                {isMeteorTarget && (
                  <div className="absolute inset-0 z-15 pointer-events-none bg-rose-600/35 animate-meteor-warning flex items-start justify-end p-0.5">
                    <span className="px-1 py-0.2 rounded bg-rose-600 text-white text-[10px] font-extrabold leading-tight shadow">
                      ☄{chaosState.activeMeteor.countdownMoves}
                    </span>
                  </div>
                )}

                {/* Meteor Falling + Fire/Explosion FX */}
                {isMeteorImpactHere && (
                  <div
                    key={meteorFx.key}
                    className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center overflow-visible"
                  >
                    <div className="absolute inset-0 bg-orange-500/50 rounded-full animate-clash-ring" />
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-300 via-orange-500 to-rose-600 shadow-[0_0_18px_rgba(249,115,22,0.95)] animate-meteor-fall flex items-center justify-center text-base">
                      ☄️
                    </div>
                    {SHARD_VECTORS.map((s, idx) => (
                      <span
                        key={idx}
                        style={{ '--tx': s.tx, '--ty': s.ty }}
                        className={`absolute w-2 h-2 rounded-full ${
                          idx % 2 === 0 ? 'bg-orange-400' : 'bg-amber-300'
                        } animate-shard`}
                      />
                    ))}
                  </div>
                )}

                {/* Sword-break capture FX */}
                {isCaptureHere && (
                  <div
                    key={captureFx.key}
                    className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center overflow-visible"
                  >
                    {/* Shockwave ring */}
                    <div className="absolute inset-1 rounded-full border-2 border-amber-300/90 animate-clash-ring" />

                    {/* Crossed breaking sword blades */}
                    <svg
                      viewBox="0 0 32 32"
                      className="absolute w-7 h-7 text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.9)] animate-sword-left"
                    >
                      <path
                        d="M6 26 L12 20 M10 18 L14 22 M13 19 L25 7 L27 5 L23 9"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </svg>
                    <svg
                      viewBox="0 0 32 32"
                      className="absolute w-7 h-7 text-rose-400 drop-shadow-[0_0_6px_rgba(244,63,94,0.9)] animate-sword-right"
                    >
                      <path
                        d="M26 26 L20 20 M22 18 L18 22 M19 19 L7 7 L5 5 L9 9"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        fill="none"
                      />
                    </svg>

                    {/* Flying shards */}
                    {SHARD_VECTORS.map((s, idx) => (
                      <span
                        key={idx}
                        style={{ '--tx': s.tx, '--ty': s.ty }}
                        className={`absolute w-1.5 h-1.5 rounded-xs ${s.color} animate-shard`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Smooth 60fps Sliding Pieces Overlay */}
        <div className="absolute inset-0 pointer-events-none z-10">
          {positionedPieces.map(({ id, sq, piece, col, row }) => {
            const isDraggingThis = dragState?.moved && dragState.from === sq;
            const isCheckedKing = inCheck && piece.type === 'k' && piece.color === turn;

            return (
              <div
                key={id}
                style={{
                  width: '12.5%',
                  height: '12.5%',
                  transform: `translate3d(${col * 100}%, ${row * 100}%, 0)`,
                  transition: 'transform 210ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                }}
                className={`absolute top-0 left-0 flex items-center justify-center ${
                  isDraggingThis ? 'opacity-0' : 'opacity-100'
                }`}
              >
                <div className={`relative w-[84%] h-[84%] ${isCheckedKing ? 'animate-king-check' : ''}`}>
                  <ChessPiece type={piece.type} color={piece.color} />
                  {isChaos && (
                    <span
                      className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-zinc-950/90 border border-orange-400/70 text-orange-300 text-[10px] leading-none flex items-center justify-center shadow animate-badge-float"
                      title={`Moves as ${chaosState.movementMap[piece.type]}`}
                    >
                      {MOVEMENT_ICONS[chaosState.movementMap[piece.type]]}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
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
        <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-xs rounded-xl flex items-center justify-center p-4 animate-fade-slide">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 shadow-2xl text-center animate-pop-in">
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
