import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Clock,
  Copy,
  Check,
  Share2,
  Trophy,
  Swords,
  Flag,
  Handshake,
  RotateCcw,
  RefreshCw,
  Wifi,
  WifiOff,
  ArrowLeft,
  Smartphone,
} from 'lucide-react';
import ChessBoard from './components/ChessBoard.jsx';
import Leaderboard from './components/Leaderboard.jsx';

// Strictly ONLY 3 min, 5 min, 10 min
const TIME_CONTROLS = [
  { seconds: 180, label: '3 min', sub: 'Blitz • 3+0' },
  { seconds: 300, label: '5 min', sub: 'Blitz • 5+0' },
  { seconds: 600, label: '10 min', sub: 'Rapid • 10+0' },
];

function getOrCreatePlayerId() {
  let id = localStorage.getItem('chess_player_id');
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem('chess_player_id', id);
  }
  return id;
}

function formatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatResultText(result, myColor) {
  if (!result) return '';
  const reasonMap = {
    checkmate: 'Checkmate',
    timeout: 'Time Out',
    resign: 'Resignation',
    stalemate: 'Stalemate',
    agreement: 'Draw by Agreement',
    insufficient_material: 'Insufficient Material',
    threefold_repetition: 'Threefold Repetition',
    fifty_move_rule: '50-Move Rule',
  };
  const reasonLabel = reasonMap[result.reason] || result.reason;
  if (result.winner === 'draw') {
    return `Draw • ${reasonLabel}`;
  }
  const winnerName = result.winner === 'w' ? 'White' : 'Black';
  if (myColor === 'w' || myColor === 'b') {
    return result.winner === myColor ? `You Won! • ${reasonLabel}` : `You Lost • ${reasonLabel}`;
  }
  return `${winnerName} Won • ${reasonLabel}`;
}

export default function App() {
  const playerId = useMemo(() => getOrCreatePlayerId(), []);
  const [playerName, setPlayerName] = useState(
    () => localStorage.getItem('chess_player_name') || `Player_${playerId.slice(0, 4)}`
  );
  const [activeTab, setActiveTab] = useState('play'); // 'play' | 'leaderboard'

  // Lobby state
  const [selectedTime, setSelectedTime] = useState(300); // default 5 min
  const [preferredColor, setPreferredColor] = useState('random');
  const [joinCode, setJoinCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [lanIps, setLanIps] = useState([]);

  // Room & Game state
  const [roomId, setRoomId] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('room')?.trim().toLowerCase() || '';
  });
  const [roomState, setRoomState] = useState(null);
  const [myColor, setMyColor] = useState(null); // 'w' | 'b' | 'spectator'
  const [roomError, setRoomError] = useState('');
  const [boardFlipped, setBoardFlipped] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState([]);
  const [loadingLb, setLoadingLb] = useState(false);

  // Live clock display
  const [displayClocks, setDisplayClocks] = useState({ w: 300000, b: 300000 });
  const socketRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('chess_player_name', playerName);
  }, [playerName]);

  async function fetchLeaderboard() {
    setLoadingLb(true);
    try {
      const res = await fetch('/api/leaderboard');
      const data = await res.json();
      if (Array.isArray(data.leaderboard)) {
        setLeaderboard(data.leaderboard);
      }
    } catch {
      // ignore
    } finally {
      setLoadingLb(false);
    }
  }

  useEffect(() => {
    fetchLeaderboard();
    fetch('/api/lan-ip')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.ips)) setLanIps(d.ips);
      })
      .catch(() => {});
  }, []);

  // Socket connection
  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('leaderboard:update', (entries) => {
      if (Array.isArray(entries)) setLeaderboard(entries);
    });

    socket.on('room:role', ({ color }) => {
      setMyColor(color);
      setBoardFlipped(color === 'b');
    });

    socket.on('room:state', (state) => {
      setRoomState(state);
      setRoomError('');
      setDisplayClocks(state.clocks);
      setConfirmResign(false);
    });

    socket.on('room:error', ({ message }) => {
      setRoomError(message || 'Could not join room.');
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  // Join room whenever roomId changes
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !roomId) return;

    const join = () => {
      socket.emit('room:join', {
        roomId,
        playerId,
        playerName,
      });
    };

    if (socket.connected) {
      join();
    } else {
      socket.once('connect', join);
    }
  }, [roomId, playerId, playerName]);

  // Smooth client-side clock interpolation
  useEffect(() => {
    if (!roomState) return;
    setDisplayClocks(roomState.clocks);

    if (roomState.status !== 'active' || !roomState.firstMoveMade) return;

    const baseClocks = roomState.clocks;
    const syncedAt = Date.now();
    const activeTurn = roomState.turn;

    const timer = setInterval(() => {
      const elapsed = Date.now() - syncedAt;
      setDisplayClocks({
        w: activeTurn === 'w' ? Math.max(0, baseClocks.w - elapsed) : baseClocks.w,
        b: activeTurn === 'b' ? Math.max(0, baseClocks.b - elapsed) : baseClocks.b,
      });
    }, 100);

    return () => clearInterval(timer);
  }, [roomState]);

  function navigateToRoom(newRoomId) {
    const url = newRoomId ? `${window.location.pathname}?room=${newRoomId}` : window.location.pathname;
    window.history.pushState({}, '', url);
    setRoomState(null);
    setMyColor(null);
    setRoomError('');
    setRoomId(newRoomId);
    setActiveTab('play');
  }

  async function handleCreateChallenge(e) {
    e.preventDefault();
    setCreating(true);
    setRoomError('');
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          timeControlSeconds: selectedTime,
          preferredColor,
          playerId,
          playerName,
        }),
      });
      const data = await res.json();
      if (data.roomId) {
        navigateToRoom(data.roomId);
      } else {
        setRoomError(data.error || 'Failed to create challenge.');
      }
    } catch {
      setRoomError('Server unreachable.');
    } finally {
      setCreating(false);
    }
  }

  function handleJoinByCode(e) {
    e.preventDefault();
    const cleaned = joinCode.trim().toLowerCase().replace(/.*room=/, '');
    if (cleaned) {
      navigateToRoom(cleaned);
    }
  }

  const inviteUrl = roomId ? `${window.location.origin}/?room=${roomId}` : '';

  async function handleCopyLink() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  }

  async function handleShareLink() {
    if (!inviteUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Chess Challenge',
          text: `${playerName} challenged you to a ${roomState?.timeControlLabel || ''} chess match!`,
          url: inviteUrl,
        });
        return;
      } catch {
        // fallback to copy
      }
    }
    handleCopyLink();
  }

  function handleMove(from, to, promotion) {
    if (!socketRef.current || !roomId) return;
    socketRef.current.emit('game:move', { roomId, from, to, promotion });
  }

  // Orientation & player bar mapping
  const orientation = boardFlipped ? 'b' : 'w';
  const topColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor = orientation === 'w' ? 'w' : 'b';

  // Pair up move history
  const movePairs = useMemo(() => {
    if (!roomState?.history) return [];
    const pairs = [];
    for (let i = 0; i < roomState.history.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        w: roomState.history[i]?.san || '',
        b: roomState.history[i + 1]?.san || '',
      });
    }
    return pairs;
  }, [roomState?.history]);

  const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const lanInviteUrl =
    isLocalhost && lanIps.length > 0 && roomId
      ? `http://${lanIps[0]}:${window.location.port || 3000}/?room=${roomId}`
      : '';

  return (
    <div className="min-h-[100dvh] flex flex-col bg-zinc-950 text-zinc-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveTab('play');
              if (roomId && roomError) navigateToRoom('');
            }}
            className="flex items-center gap-2 font-bold text-base sm:text-lg tracking-tight cursor-pointer"
          >
            <span className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Swords className="w-4 h-4" />
            </span>
            <span>BlitzLink</span>
          </button>

          <nav className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
                activeTab === 'play'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Play
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('leaderboard');
                fetchLeaderboard();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
                activeTab === 'leaderboard'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              Leaderboard
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col">
        {activeTab === 'leaderboard' ? (
          <Leaderboard
            entries={leaderboard}
            currentName={playerName}
            onRefresh={fetchLeaderboard}
            loading={loadingLb}
          />
        ) : !roomId ? (
          /* LOBBY / CHALLENGE CREATOR */
          <div className="my-auto max-w-xl w-full mx-auto space-y-5">
            <div className="text-center space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Play Chess via Link
              </h1>
              <p className="text-sm text-zinc-400">
                Create a challenge link and send it to a friend on PC or mobile.
              </p>
            </div>

            <form
              onSubmit={handleCreateChallenge}
              className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-5"
            >
              {/* Player Name */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                  Your Name (for Leaderboard)
                </label>
                <input
                  type="text"
                  maxLength={24}
                  required
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Enter your nickname"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:outline-none text-sm text-zinc-100"
                />
              </div>

              {/* Strictly 3, 5, 10 min options */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  Time Control
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {TIME_CONTROLS.map((tc) => {
                    const active = selectedTime === tc.seconds;
                    return (
                      <button
                        key={tc.seconds}
                        type="button"
                        onClick={() => setSelectedTime(tc.seconds)}
                        className={`p-3 rounded-xl border text-center transition cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300 shadow-sm'
                            : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 text-base sm:text-lg font-bold">
                          <Clock className="w-4 h-4" />
                          {tc.label}
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">{tc.sub}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Side Selection */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  Play As
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    { id: 'random', label: 'Random' },
                    { id: 'w', label: 'White' },
                    { id: 'b', label: 'Black' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPreferredColor(opt.id)}
                      className={`py-2 px-3 rounded-xl border text-xs sm:text-sm font-medium transition cursor-pointer ${
                        preferredColor === opt.id
                          ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                          : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {roomError && (
                <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                  {roomError}
                </p>
              )}

              <button
                type="submit"
                disabled={creating}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-semibold text-sm sm:text-base transition shadow-lg shadow-emerald-900/30 cursor-pointer disabled:opacity-50"
              >
                {creating ? 'Creating Challenge...' : 'Create Challenge Link'}
              </button>
            </form>

            {/* Join existing room code */}
            <form
              onSubmit={handleJoinByCode}
              className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-3.5 flex items-center gap-2"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder="Have a room code or link? Paste here..."
                className="flex-1 bg-transparent px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-100 transition cursor-pointer"
              >
                Join
              </button>
            </form>
          </div>
        ) : roomError ? (
          <div className="my-auto max-w-md w-full mx-auto bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-4">
            <p className="text-rose-400 font-medium">{roomError}</p>
            <button
              type="button"
              onClick={() => navigateToRoom('')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-sm font-medium cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Lobby
            </button>
          </div>
        ) : !roomState ? (
          <div className="my-auto text-center text-zinc-400 text-sm">Connecting to match...</div>
        ) : (
          /* ACTIVE GAME / WAITING ROOM */
          <div className="grid grid-cols-1 lg:grid-cols-[auto_320px] gap-4 sm:gap-6 items-start justify-center">
            {/* Left Column: Opponent Bar + Board + Player Bar */}
            <div className="flex flex-col items-center gap-2.5 w-full">
              {/* Top Player Bar */}
              <PlayerBar
                player={roomState.players[topColor]}
                color={topColor}
                clockMs={displayClocks[topColor]}
                isTurn={roomState.status === 'active' && roomState.turn === topColor}
                isMe={myColor === topColor}
              />

              {/* Chessboard */}
              <ChessBoard
                fen={roomState.fen}
                myColor={myColor}
                orientation={orientation}
                lastMove={roomState.lastMove}
                inCheck={roomState.inCheck}
                disabled={roomState.status !== 'active'}
                onMove={handleMove}
              />

              {/* Bottom Player Bar */}
              <PlayerBar
                player={roomState.players[bottomColor]}
                color={bottomColor}
                clockMs={displayClocks[bottomColor]}
                isTurn={roomState.status === 'active' && roomState.turn === bottomColor}
                isMe={myColor === bottomColor}
              />
            </div>

            {/* Right Column: Challenge Link / Status / Controls / Moves */}
            <div className="w-full max-w-[min(94vw,560px)] mx-auto lg:mx-0 space-y-3">
              {/* Waiting for opponent banner */}
              {roomState.status === 'waiting' && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                      Waiting for Opponent
                    </span>
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-zinc-900 text-zinc-300">
                      {roomState.timeControlLabel}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300">
                    Send this link to your friend (PC or mobile) to start the match:
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteUrl}
                      onClick={(e) => e.target.select()}
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-300"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition cursor-pointer"
                      title="Copy invite link"
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={handleShareLink}
                      className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition cursor-pointer"
                      title="Share invite link"
                    >
                      <Share2 className="w-4 h-4" />
                    </button>
                  </div>

                  {lanInviteUrl && (
                    <div className="pt-2 border-t border-emerald-500/20 text-[11px] text-zinc-400 flex items-start gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>
                        Same Wi-Fi mobile link:{' '}
                        <button
                          type="button"
                          onClick={() => navigator.clipboard.writeText(lanInviteUrl)}
                          className="underline text-emerald-300 hover:text-emerald-200 font-mono cursor-pointer break-all text-left"
                        >
                          {lanInviteUrl}
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Game Result Banner */}
              {roomState.status === 'finished' && roomState.result && (
                <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 text-center space-y-3 shadow-lg">
                  <div className="text-base font-bold text-zinc-100">
                    {formatResultText(roomState.result, myColor)}
                  </div>
                  {(myColor === 'w' || myColor === 'b') && (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => socketRef.current?.emit('game:rematch', { roomId })}
                        disabled={roomState.rematchVotes.includes(myColor)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-800 disabled:text-zinc-400 text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
                      >
                        <RefreshCw className="w-4 h-4" />
                        {roomState.rematchVotes.includes(myColor)
                          ? `Rematch Requested (${roomState.rematchVotes.length}/2)`
                          : roomState.rematchVotes.length > 0
                            ? 'Accept Rematch (1/2)'
                            : 'Rematch'}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigateToRoom('')}
                        className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-200 transition cursor-pointer"
                      >
                        New Link
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Incoming Draw Offer */}
              {roomState.status === 'active' &&
                roomState.drawOfferFrom &&
                myColor &&
                myColor !== 'spectator' &&
                roomState.drawOfferFrom !== myColor && (
                  <div className="bg-amber-500/15 border border-amber-500/30 rounded-2xl p-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-amber-200">
                      Opponent offers a draw
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          socketRef.current?.emit('game:respond_draw', { roomId, accept: true })
                        }
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          socketRef.current?.emit('game:respond_draw', { roomId, accept: false })
                        }
                        className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}

              {/* Action Buttons */}
              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoardFlipped((f) => !f)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer"
                    title="Flip board"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Flip
                  </button>

                  {roomState.status === 'active' && (myColor === 'w' || myColor === 'b') && (
                    <>
                      <button
                        type="button"
                        onClick={() => socketRef.current?.emit('game:offer_draw', { roomId })}
                        disabled={roomState.drawOfferFrom === myColor}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-200 transition cursor-pointer"
                      >
                        <Handshake className="w-3.5 h-3.5" />
                        {roomState.drawOfferFrom === myColor ? 'Draw Sent' : 'Draw'}
                      </button>

                      {!confirmResign ? (
                        <button
                          type="button"
                          onClick={() => setConfirmResign(true)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-rose-600/20 hover:text-rose-300 text-xs font-medium text-zinc-200 transition cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Resign
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => socketRef.current?.emit('game:resign', { roomId })}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition cursor-pointer"
                        >
                          Confirm Resign
                        </button>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigateToRoom('')}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Lobby
                </button>
              </div>

              {/* Move History */}
              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Moves ({roomState.timeControlLabel})
                  </span>
                  {myColor === 'spectator' && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                      Spectating
                    </span>
                  )}
                </div>
                {movePairs.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3 text-center">
                    {roomState.status === 'active'
                      ? 'White to move — clock starts after 1st move.'
                      : 'No moves yet.'}
                  </p>
                ) : (
                  <div className="max-h-48 lg:max-h-72 overflow-y-auto thin-scroll space-y-1 font-mono text-xs">
                    {movePairs.map((pair) => (
                      <div
                        key={pair.num}
                        className="grid grid-cols-[32px_1fr_1fr] items-center px-2 py-1 rounded hover:bg-zinc-800/50"
                      >
                        <span className="text-zinc-500">{pair.num}.</span>
                        <span className="text-zinc-100">{pair.w}</span>
                        <span className="text-zinc-300">{pair.b}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function PlayerBar({ player, color, clockMs, isTurn, isMe }) {
  const isLow = clockMs < 20000;
  return (
    <div className="w-full max-w-[min(94vw,62vh)] sm:max-w-[min(88vw,560px)] flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-zinc-900/80 border border-zinc-800">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          className={`w-3.5 h-3.5 rounded-full shrink-0 border ${
            color === 'w' ? 'bg-zinc-100 border-zinc-400' : 'bg-zinc-800 border-zinc-500'
          }`}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-sm text-zinc-100 truncate">
              {player ? player.name : 'Waiting...'}
            </span>
            {isMe && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-medium">
                You
              </span>
            )}
            {player &&
              (player.connected ? (
                <Wifi className="w-3 h-3 text-emerald-400 shrink-0" />
              ) : (
                <WifiOff className="w-3 h-3 text-zinc-500 shrink-0" />
              ))}
          </div>
          {player && (
            <div className="text-[11px] text-zinc-400 font-mono">ELO {player.elo}</div>
          )}
        </div>
      </div>

      <div
        className={`px-3 py-1.5 rounded-lg font-mono font-bold text-base sm:text-lg tracking-tight transition ${
          isTurn
            ? isLow
              ? 'bg-rose-600 text-white animate-pulse'
              : 'bg-emerald-600 text-white'
            : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
        }`}
      >
        {formatClock(clockMs)}
      </div>
    </div>
  );
}
