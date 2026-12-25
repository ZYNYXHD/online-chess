import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Chess } from 'chess.js';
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
  Users,
  UserPlus,
  MessageCircle,
  Pencil,
  Crown,
  AlertTriangle,
  Bot,
  Flame,
  Eye,
} from 'lucide-react';
import ChessBoard from './components/ChessBoard.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import Avatar from './components/Avatar.jsx';
import ProfileModal from './components/ProfileModal.jsx';
import FriendsModal from './components/FriendsModal.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import MeteorChaosModal from './components/MeteorChaosModal.jsx';
import { BOT_LEVELS } from './utils/chessBot.js';
import {
  INITIAL_FEN,
  MOVEMENT_ICONS,
  MOVEMENT_LABELS,
  PIECE_TYPES,
  createMeteorChaosState,
  executeMeteorChaosMove,
} from '../shared/meteorChaosEngine.js';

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

function loadProfile(playerId) {
  const defaultName = localStorage.getItem('chess_player_name') || `Player_${playerId.slice(0, 4)}`;
  const friendCode = `BLITZ-${playerId.slice(0, 4).toUpperCase()}`;
  try {
    const raw = localStorage.getItem('chess_profile');
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: parsed.name || defaultName,
        bio: parsed.bio || '',
        avatar: parsed.avatar || 'preset:king',
        friendCode: parsed.friendCode || friendCode,
      };
    }
  } catch {
    // ignore
  }
  return { name: defaultName, bio: '', avatar: 'preset:king', friendCode };
}

function loadFriends() {
  try {
    const raw = localStorage.getItem('chess_friends');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getGameOverDetails(result, myColor) {
  if (!result) return null;
  const isPlayer = myColor === 'w' || myColor === 'b';
  const didWin = isPlayer && result.winner === myColor;
  const didLose = isPlayer && result.winner !== 'draw' && result.winner !== myColor;
  const delta = isPlayer && result.eloDelta ? result.eloDelta[myColor] : null;

  const reasonTitles = {
    checkmate: didWin ? 'Checkmate! Victory!' : didLose ? 'Checkmate — You Lost' : 'Checkmate',
    resign: didWin ? 'Victory! Opponent Resigned' : didLose ? 'You Resigned the Match' : 'Resignation',
    timeout: didWin ? 'Victory on Time!' : didLose ? 'Time Out — You Lost' : 'Time Out',
    stalemate: 'Draw by Stalemate',
    agreement: 'Draw by Mutual Agreement',
    insufficient_material: 'Draw — Insufficient Material',
    threefold_repetition: 'Draw — Threefold Repetition',
    fifty_move_rule: 'Draw — 50-Move Rule',
  };

  const subtitles = {
    checkmate: didWin ? 'Brilliant finish — king has no escape.' : didLose ? 'Your king was cornered. Ready for a rematch?' : `${result.winner === 'w' ? 'White' : 'Black'} delivered checkmate.`,
    resign: didWin ? 'Your opponent conceded the game.' : didLose ? 'Match ended by resignation. Better luck next game!' : `${result.winner === 'w' ? 'White' : 'Black'} won by resignation.`,
    timeout: didWin ? 'Your opponent ran out of time.' : didLose ? 'Your clock hit 0:00.' : `${result.winner === 'w' ? 'White' : 'Black'} won on time.`,
    stalemate: 'No legal moves left — half a point each.',
    agreement: 'Both players agreed to a draw.',
    insufficient_material: 'Neither side has enough material to mate.',
    threefold_repetition: 'Same position repeated three times.',
    fifty_move_rule: '50 moves without pawn move or capture.',
  };

  return {
    title: reasonTitles[result.reason] || 'Match Finished',
    subtitle: subtitles[result.reason] || '',
    tone: result.winner === 'draw' ? 'draw' : didWin ? 'win' : didLose ? 'loss' : 'neutral',
    delta,
  };
}

export default function App() {
  const playerId = useMemo(() => getOrCreatePlayerId(), []);
  const [profile, setProfile] = useState(() => loadProfile(playerId));
  const [friends, setFriends] = useState(() => loadFriends());

  const [activeTab, setActiveTab] = useState('play'); // 'play' | 'leaderboard'
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showFriendsModal, setShowFriendsModal] = useState(false);

  // Lobby state
  const [playMode, setPlayMode] = useState('friend'); // 'friend' | 'bot'
  const [gameVariant, setGameVariant] = useState('classic'); // 'classic' | 'meteor_chaos'
  const [botLevel, setBotLevel] = useState(3);
  const [selectedTime, setSelectedTime] = useState(300); // default 5 min
  const [preferredColor, setPreferredColor] = useState('random');
  const [joinCode, setJoinCode] = useState('');
  const [creating, setCreating] = useState(false);
  const [lanIps, setLanIps] = useState([]);
  const [chaosModalInfo, setChaosModalInfo] = useState(null); // null | { movementMap, isInitialReveal }
  const revealedRoomRef = useRef('');

  // Local Bot Match state
  const [botMatch, setBotMatch] = useState(null);
  const botChessRef = useRef(null);
  const [botThinking, setBotThinking] = useState(false);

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

  // Chat state
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const chatOpenRef = useRef(false);
  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setUnreadChat(0);
  }, [chatOpen]);

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState([]);
  const [loadingLb, setLoadingLb] = useState(false);

  // Live clock display
  const [displayClocks, setDisplayClocks] = useState({ w: 300000, b: 300000 });
  const socketRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('chess_player_name', profile.name);
    localStorage.setItem('chess_profile', JSON.stringify(profile));
  }, [profile]);

  useEffect(() => {
    localStorage.setItem('chess_friends', JSON.stringify(friends));
  }, [friends]);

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
      if (Array.isArray(state.chat)) {
        setChatMessages(state.chat);
      }
      if (
        state.mode === 'meteor_chaos' &&
        state.chaosState?.movementMap &&
        state.status === 'active' &&
        revealedRoomRef.current !== `${state.id}-${state.chaosState.seed}`
      ) {
        revealedRoomRef.current = `${state.id}-${state.chaosState.seed}`;
        setChaosModalInfo({ movementMap: state.chaosState.movementMap, isInitialReveal: true });
      }
    });

    socket.on('game:chat_message', (msg) => {
      setChatMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev.slice(-99), msg];
      });
      if (!chatOpenRef.current && msg.senderId !== playerId) {
        setUnreadChat((c) => c + 1);
      }
    });

    socket.on('room:error', ({ message }) => {
      setRoomError(message || 'Could not join room.');
    });

    return () => {
      socket.disconnect();
    };
  }, [playerId]);

  // Join room whenever roomId changes
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !roomId) return;

    const join = () => {
      socket.emit('room:join', {
        roomId,
        playerId,
        playerName: profile.name,
        playerAvatar: profile.avatar,
        playerBio: profile.bio,
        friendCode: profile.friendCode,
      });
    };

    if (socket.connected) {
      join();
    } else {
      socket.once('connect', join);
    }
  }, [roomId, playerId]);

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

  // Bot match clock ticker & AI turn
  useEffect(() => {
    if (!botMatch || botMatch.status !== 'active' || !botMatch.firstMoveMade) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const dt = now - last;
      last = now;
      setBotMatch((prev) => {
        if (!prev || prev.status !== 'active' || !prev.firstMoveMade) return prev;
        const turn = prev.turn;
        const nextClocks = {
          w: turn === 'w' ? Math.max(0, prev.clocks.w - dt) : prev.clocks.w,
          b: turn === 'b' ? Math.max(0, prev.clocks.b - dt) : prev.clocks.b,
        };
        if (nextClocks[turn] <= 0) {
          return {
            ...prev,
            clocks: nextClocks,
            status: 'finished',
            result: { winner: turn === 'w' ? 'b' : 'w', reason: 'timeout' },
          };
        }
        return { ...prev, clocks: nextClocks };
      });
    }, 100);
    return () => clearInterval(timer);
  }, [botMatch?.status, botMatch?.firstMoveMade, botMatch?.turn]);

  useEffect(() => {
    if (!botMatch || botMatch.status !== 'active') return;
    const botColor = botMatch.myColor === 'w' ? 'b' : 'w';
    if (botMatch.turn !== botColor) return;

    setBotThinking(true);
    let cancelled = false;
    const worker = new Worker(new URL('./utils/botWorker.js', import.meta.url), { type: 'module' });
    const startAt = Date.now();
    const minDelay = 350;

    worker.onmessage = (e) => {
      if (cancelled) return;
      const move = e.data?.move;
      const elapsed = Date.now() - startAt;
      const wait = Math.max(0, minDelay - elapsed);

      setTimeout(() => {
        if (cancelled) return;
        if (botMatch.mode === 'meteor_chaos' && move) {
          setBotMatch((prev) => {
            if (!prev || prev.status !== 'active' || prev.turn !== botColor) return prev;
            const outcome = executeMeteorChaosMove(prev.fen, prev.chaosState, move);
            if (!outcome) return prev;
            return {
              ...prev,
              fen: outcome.fen,
              turn: outcome.status.isGameOver ? prev.turn : (prev.turn === 'w' ? 'b' : 'w'),
              inCheck: outcome.status.inCheck,
              firstMoveMade: true,
              chaosState: outcome.chaosState,
              status: outcome.status.isGameOver ? 'finished' : 'active',
              result: outcome.status.isGameOver
                ? { winner: outcome.status.winner, reason: outcome.status.reason }
                : null,
              lastMove: {
                from: outcome.move.from,
                to: outcome.move.to,
                captured: outcome.move.captured || null,
                san: outcome.move.san,
              },
              history: [
                ...prev.history,
                { san: outcome.move.san, from: outcome.move.from, to: outcome.move.to, color: outcome.move.color },
              ],
            };
          });
        } else {
          const chess = botChessRef.current;
          if (chess && chess.turn() === botColor && move) {
            try {
              const res = chess.move(move);
              if (res) applyBotMoveState(chess, res);
            } catch {
              // ignore
            }
          }
        }
        setBotThinking(false);
        worker.terminate();
      }, wait);
    };

    worker.onerror = () => {
      if (!cancelled) {
        setBotThinking(false);
      }
      worker.terminate();
    };

    worker.postMessage({
      fen: botMatch.fen,
      level: botMatch.botConfig.level,
      movementMap: botMatch.mode === 'meteor_chaos' ? botMatch.chaosState?.movementMap : null,
      requestId: Date.now(),
    });

    return () => {
      cancelled = true;
      worker.terminate();
    };
  }, [botMatch?.fen, botMatch?.status, botMatch?.turn]);

  function startBotMatch(overrideColor = null) {
    const isChaos = gameVariant === 'meteor_chaos';
    const chess = isChaos ? null : new Chess();
    botChessRef.current = chess;
    const botConfig = BOT_LEVELS.find((b) => b.level === botLevel) || BOT_LEVELS[2];
    let myCol = overrideColor || preferredColor;
    if (myCol !== 'w' && myCol !== 'b') {
      myCol = Math.random() < 0.5 ? 'w' : 'b';
    }
    const tcObj = TIME_CONTROLS.find((t) => t.seconds === selectedTime) || TIME_CONTROLS[1];
    const seed = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const chaosState = isChaos ? createMeteorChaosState(seed, 5) : null;
    setBoardFlipped(myCol === 'b');
    setConfirmResign(false);
    setBotThinking(false);
    if (isChaos && chaosState) {
      setChaosModalInfo({ movementMap: chaosState.movementMap, isInitialReveal: true });
    }
    setBotMatch({
      mode: gameVariant,
      chaosState,
      myColor: myCol,
      botConfig,
      timeControlSeconds: tcObj.seconds,
      timeControlLabel: tcObj.label,
      status: 'active',
      fen: isChaos ? INITIAL_FEN : chess.fen(),
      turn: 'w',
      inCheck: false,
      history: [],
      lastMove: null,
      firstMoveMade: false,
      clocks: { w: tcObj.seconds * 1000, b: tcObj.seconds * 1000 },
      result: null,
    });
  }

  function applyBotMoveState(chess, moveResult) {
    let status = 'active';
    let result = null;
    if (chess.isCheckmate()) {
      status = 'finished';
      result = { winner: moveResult.color, reason: 'checkmate' };
    } else if (chess.isStalemate()) {
      status = 'finished';
      result = { winner: 'draw', reason: 'stalemate' };
    } else if (chess.isInsufficientMaterial()) {
      status = 'finished';
      result = { winner: 'draw', reason: 'insufficient_material' };
    } else if (chess.isThreefoldRepetition()) {
      status = 'finished';
      result = { winner: 'draw', reason: 'threefold_repetition' };
    } else if (chess.isDraw()) {
      status = 'finished';
      result = { winner: 'draw', reason: 'fifty_move_rule' };
    }

    setBotMatch((prev) =>
      prev
        ? {
            ...prev,
            status,
            result,
            fen: chess.fen(),
            turn: chess.turn(),
            inCheck: chess.inCheck(),
            firstMoveMade: true,
            lastMove: {
              from: moveResult.from,
              to: moveResult.to,
              captured: moveResult.captured || null,
              san: moveResult.san,
            },
            history: chess.history({ verbose: true }).map((m) => ({
              san: m.san,
              from: m.from,
              to: m.to,
              color: m.color,
            })),
          }
        : null
    );
  }

  function handleBotPlayerMove(from, to, promotion) {
    if (!botMatch || botMatch.status !== 'active') return;
    if (botMatch.turn !== botMatch.myColor) return;

    if (botMatch.mode === 'meteor_chaos') {
      const outcome = executeMeteorChaosMove(botMatch.fen, botMatch.chaosState, {
        from,
        to,
        promotion: promotion || 'q',
      });
      if (!outcome) return;
      setBotMatch((prev) =>
        prev
          ? {
              ...prev,
              fen: outcome.fen,
              turn: outcome.status.isGameOver ? prev.turn : (prev.turn === 'w' ? 'b' : 'w'),
              inCheck: outcome.status.inCheck,
              firstMoveMade: true,
              chaosState: outcome.chaosState,
              status: outcome.status.isGameOver ? 'finished' : 'active',
              result: outcome.status.isGameOver
                ? { winner: outcome.status.winner, reason: outcome.status.reason }
                : null,
              lastMove: {
                from: outcome.move.from,
                to: outcome.move.to,
                captured: outcome.move.captured || null,
                san: outcome.move.san,
              },
              history: [
                ...prev.history,
                { san: outcome.move.san, from: outcome.move.from, to: outcome.move.to, color: outcome.move.color },
              ],
            }
          : null
      );
      return;
    }

    const chess = botChessRef.current;
    if (!chess || chess.turn() !== botMatch.myColor) return;
    try {
      const res = chess.move({ from, to, promotion: promotion || 'q' });
      if (res) {
        applyBotMoveState(chess, res);
      }
    } catch {
      // ignore illegal
    }
  }

  function handleSaveProfile(updated) {
    const next = { ...profile, ...updated };
    setProfile(next);
    socketRef.current?.emit('player:update_profile', {
      roomId: roomId || null,
      playerName: next.name,
      playerAvatar: next.avatar,
      playerBio: next.bio,
    });
  }

  function handleAddFriend(friend) {
    if (!friend?.name) return;
    const key = friend.name.trim().toLowerCase();
    if (key === profile.name.trim().toLowerCase()) return;
    setFriends((prev) => {
      if (prev.some((f) => f.name.trim().toLowerCase() === key)) return prev;
      return [...prev, { name: friend.name.trim(), avatar: friend.avatar || null, addedAt: Date.now() }];
    });
  }

  function handleRemoveFriend(name) {
    const key = name.trim().toLowerCase();
    setFriends((prev) => prev.filter((f) => f.name.trim().toLowerCase() !== key));
  }

  function navigateToRoom(newRoomId) {
    const url = newRoomId ? `${window.location.pathname}?room=${newRoomId}` : window.location.pathname;
    window.history.pushState({}, '', url);
    setRoomState(null);
    setMyColor(null);
    setRoomError('');
    setChatMessages([]);
    setUnreadChat(0);
    setRoomId(newRoomId);
    setActiveTab('play');
  }

  async function createChallengeRoom() {
    setCreating(true);
    setRoomError('');
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: gameVariant,
          timeControlSeconds: selectedTime,
          preferredColor,
          playerId,
          playerName: profile.name,
          playerAvatar: profile.avatar,
          playerBio: profile.bio,
          friendCode: profile.friendCode,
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

  function handleCreateChallenge(e) {
    e.preventDefault();
    createChallengeRoom();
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
          text: `${profile.name} challenged you to a ${roomState?.timeControlLabel || ''} chess match!`,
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

  function handleSendChat(text) {
    if (!socketRef.current || !roomId) return;
    socketRef.current.emit('game:chat', {
      roomId,
      text,
      senderName: profile.name,
    });
  }

  // Orientation & player bar mapping
  const orientation = boardFlipped ? 'b' : 'w';
  const topColor = orientation === 'w' ? 'b' : 'w';
  const bottomColor = orientation === 'w' ? 'w' : 'b';

  const opponentColor = myColor === 'w' ? 'b' : myColor === 'b' ? 'w' : null;
  const opponentPlayer = opponentColor && roomState ? roomState.players[opponentColor] : null;
  const isOpponentFriend =
    opponentPlayer &&
    friends.some((f) => f.name.trim().toLowerCase() === opponentPlayer.name.trim().toLowerCase());

  // Pair up move history (online room or bot match)
  const activeHistory = botMatch ? botMatch.history : roomState?.history;
  const movePairs = useMemo(() => {
    if (!activeHistory) return [];
    const pairs = [];
    for (let i = 0; i < activeHistory.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        w: activeHistory[i]?.san || '',
        b: activeHistory[i + 1]?.san || '',
      });
    }
    return pairs;
  }, [activeHistory]);

  const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const lanInviteUrl =
    isLocalhost && lanIps.length > 0 && roomId
      ? `http://${lanIps[0]}:${window.location.port || 3000}/?room=${roomId}`
      : '';

  const gameOverInfo = roomState?.status === 'finished' ? getGameOverDetails(roomState.result, myColor) : null;
  const botGameOverInfo = botMatch?.status === 'finished' ? getGameOverDetails(botMatch.result, botMatch.myColor) : null;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-zinc-950 text-zinc-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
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
            <span className="hidden xs:inline sm:inline">BlitzLink</span>
          </button>

          <nav className="flex items-center gap-1 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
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
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition cursor-pointer ${
                activeTab === 'leaderboard'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Leaderboard</span>
            </button>
          </nav>

          {/* Friends & Profile Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowFriendsModal(true)}
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-200 transition cursor-pointer"
              title="Friends"
            >
              <Users className="w-4 h-4 text-emerald-400" />
              <span className="hidden sm:inline">Friends</span>
              {friends.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-zinc-800 text-zinc-300 font-mono">
                  {friends.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowProfileModal(true)}
              className="inline-flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 transition cursor-pointer"
              title="Edit Profile"
            >
              <Avatar avatar={profile.avatar} name={profile.name} size="xs" />
              <span className="text-xs font-medium text-zinc-200 max-w-[76px] sm:max-w-[110px] truncate">
                {profile.name}
              </span>
              <Pencil className="w-3 h-3 text-zinc-400" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col">
        {activeTab === 'leaderboard' ? (
          <div className="animate-fade-slide">
            <Leaderboard
              entries={leaderboard}
              currentName={profile.name}
              onRefresh={fetchLeaderboard}
              loading={loadingLb}
            />
          </div>
        ) : botMatch ? (
          /* LOCAL BOT MATCH */
          <div className="grid grid-cols-1 lg:grid-cols-[auto_330px] gap-4 sm:gap-6 items-start justify-center animate-fade-slide">
            {/* Left Column: Bot/Player Bars + Board */}
            <div className="flex flex-col items-center gap-2.5 w-full">
              {(() => {
                const botColor = botMatch.myColor === 'w' ? 'b' : 'w';
                const makeBotPlayerObj = (col) =>
                  col === botMatch.myColor
                    ? { name: profile.name, avatar: profile.avatar, bio: profile.bio, elo: 1200, connected: true }
                    : {
                        name: `${botMatch.botConfig.name} (Lv.${botMatch.botConfig.level})`,
                        avatar: botMatch.botConfig.avatar,
                        bio: botThinking ? 'Thinking...' : botMatch.botConfig.title,
                        elo: botMatch.botConfig.elo,
                        connected: true,
                      };
                return (
                  <>
                    <PlayerBar
                      player={makeBotPlayerObj(topColor)}
                      color={topColor}
                      clockMs={botMatch.clocks[topColor]}
                      isTurn={botMatch.status === 'active' && botMatch.turn === topColor}
                      isMe={botMatch.myColor === topColor}
                      canAddFriend={false}
                    />

                    <ChessBoard
                      fen={botMatch.fen}
                      myColor={botMatch.myColor}
                      orientation={orientation}
                      lastMove={botMatch.lastMove}
                      inCheck={botMatch.inCheck}
                      disabled={botMatch.status !== 'active'}
                      chaosState={botMatch.chaosState}
                      onMove={handleBotPlayerMove}
                    />

                    <PlayerBar
                      player={makeBotPlayerObj(bottomColor)}
                      color={bottomColor}
                      clockMs={botMatch.clocks[bottomColor]}
                      isTurn={botMatch.status === 'active' && botMatch.turn === bottomColor}
                      isMe={botMatch.myColor === bottomColor}
                      canAddFriend={false}
                    />
                  </>
                );
              })()}
            </div>

            {/* Right Column: Bot Match Status / Controls / Moves */}
            <div className="w-full max-w-[min(94vw,560px)] mx-auto lg:mx-0 space-y-3">
              {botMatch.mode === 'meteor_chaos' && botMatch.chaosState && (
                <MeteorChaosHud
                  chaosState={botMatch.chaosState}
                  onViewMovements={() =>
                    setChaosModalInfo({
                      movementMap: botMatch.chaosState.movementMap,
                      isInitialReveal: false,
                    })
                  }
                />
              )}
              {botMatch.status === 'finished' && botGameOverInfo && (
                <div
                  className={`rounded-2xl p-4 text-center space-y-3 shadow-xl border animate-pop-in ${
                    botGameOverInfo.tone === 'win'
                      ? 'bg-emerald-500/15 border-emerald-500/40'
                      : botGameOverInfo.tone === 'loss'
                        ? 'bg-rose-500/15 border-rose-500/40'
                        : 'bg-zinc-900 border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2">
                    {botGameOverInfo.tone === 'win' ? (
                      <Crown className="w-5 h-5 text-amber-400" />
                    ) : botGameOverInfo.tone === 'loss' ? (
                      <AlertTriangle className="w-5 h-5 text-rose-400" />
                    ) : null}
                    <div className="text-base font-bold text-zinc-100">{botGameOverInfo.title}</div>
                  </div>
                  <p className="text-xs text-zinc-300">{botGameOverInfo.subtitle}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => startBotMatch(botMatch.myColor === 'w' ? 'b' : 'w')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Rematch
                    </button>
                    <button
                      type="button"
                      onClick={() => setBotMatch(null)}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-200 transition cursor-pointer"
                    >
                      Lobby
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoardFlipped((f) => !f)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Flip
                  </button>

                  {botMatch.status === 'active' &&
                    (!confirmResign ? (
                      <button
                        type="button"
                        onClick={() => setConfirmResign(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 hover:bg-rose-600/20 hover:text-rose-300 text-xs font-medium text-zinc-200 transition cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        Resign
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmResign(false);
                          setBotMatch((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  status: 'finished',
                                  result: {
                                    winner: prev.myColor === 'w' ? 'b' : 'w',
                                    reason: 'resign',
                                  },
                                }
                              : null
                          );
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition cursor-pointer animate-pop-in"
                      >
                        Confirm?
                      </button>
                    ))}
                </div>

                <button
                  type="button"
                  onClick={() => setBotMatch(null)}
                  className="inline-flex items-center gap-1 px-2 py-2 rounded-xl text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Lobby
                </button>
              </div>

              {/* Move History */}
              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Moves ({botMatch.timeControlLabel})
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-emerald-300">
                    vs {botMatch.botConfig.title}
                  </span>
                </div>
                {movePairs.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-3 text-center">
                    White to move — clock starts after 1st move.
                  </p>
                ) : (
                  <div className="max-h-44 lg:max-h-64 overflow-y-auto thin-scroll space-y-1 font-mono text-xs">
                    {movePairs.map((pair) => (
                      <div
                        key={pair.num}
                        className="grid grid-cols-[32px_1fr_1fr] items-center px-2 py-1 rounded hover:bg-zinc-800/50 transition"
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
        ) : !roomId ? (
          /* LOBBY / CHALLENGE CREATOR */
          <div className="my-auto max-w-xl w-full mx-auto space-y-5 animate-fade-slide">
            <div className="text-center space-y-1.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                {playMode === 'friend' ? 'Play Chess via Link' : 'Play vs Chess Bot'}
              </h1>
              <p className="text-sm text-zinc-400">
                {playMode === 'friend'
                  ? 'Create a challenge link and send it to a friend on PC or mobile.'
                  : 'Practice against 5 difficulty levels from Beginner to Master.'}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (playMode === 'bot') {
                  startBotMatch();
                } else {
                  createChallengeRoom();
                }
              }}
              className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-5"
            >
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                <button
                  type="button"
                  onClick={() => setPlayMode('friend')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer ${
                    playMode === 'friend'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Swords className="w-4 h-4" />
                  Play Friend
                </button>
                <button
                  type="button"
                  onClick={() => setPlayMode('bot')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition cursor-pointer ${
                    playMode === 'bot'
                      ? 'bg-emerald-600 text-white shadow'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Bot className="w-4 h-4" />
                  Play vs Bot
                </button>
              </div>
              {/* Player Card */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar avatar={profile.avatar} name={profile.name} size="md" />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-zinc-100 truncate">{profile.name}</div>
                    <div className="text-xs text-zinc-400 truncate">
                      {profile.bio || 'Tap Edit to set profile pic & bio'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowProfileModal(true)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer shrink-0"
                >
                  Edit Profile
                </button>
              </div>

              {/* Game Mode Variant: Classic vs Meteor Chaos */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                  Chess Variant
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setGameVariant('classic')}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      gameVariant === 'classic'
                        ? 'bg-zinc-100 text-zinc-950 border-zinc-100'
                        : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="text-xs sm:text-sm font-bold">Classic Chess</div>
                    <div
                      className={`text-[10px] ${
                        gameVariant === 'classic' ? 'text-zinc-600' : 'text-zinc-400'
                      }`}
                    >
                      Standard FIDE rules
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameVariant('meteor_chaos')}
                    className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                      gameVariant === 'meteor_chaos'
                        ? 'bg-orange-500/20 border-orange-500 text-orange-200'
                        : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 text-xs sm:text-sm font-bold">
                      <Flame className="w-3.5 h-3.5 text-orange-400" />
                      Meteor Chaos Chess
                    </div>
                    <div className="text-[10px] text-zinc-400">
                      Random moves + meteors
                    </div>
                  </button>
                </div>
              </div>

              {/* Bot Difficulty (5 levels) when in Bot mode */}
              {playMode === 'bot' && (
                <div className="animate-fade-slide">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-2">
                    Bot Difficulty (5 Levels)
                  </label>
                  <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                    {BOT_LEVELS.map((b) => {
                      const active = botLevel === b.level;
                      return (
                        <button
                          key={b.level}
                          type="button"
                          onClick={() => setBotLevel(b.level)}
                          className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center gap-1 ${
                            active
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300 scale-[1.03]'
                              : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <Avatar avatar={b.avatar} name={b.name} size="xs" />
                          <div className="text-[11px] font-bold leading-tight">Lv.{b.level}</div>
                          <div className="text-[10px] text-zinc-400 leading-tight truncate w-full">
                            {b.title}
                          </div>
                          <div className="text-[9px] font-mono text-zinc-500">{b.elo}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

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
                        className={`p-3 rounded-xl border text-center transition-all duration-150 cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-300 shadow-sm scale-[1.02]'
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
                {playMode === 'bot'
                  ? 'Start Bot Match'
                  : creating
                    ? 'Creating Challenge...'
                    : 'Create Challenge Link'}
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
          <div className="my-auto max-w-md w-full mx-auto bg-zinc-900 border border-zinc-800 rounded-2xl p-6 text-center space-y-4 animate-pop-in">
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
          <div className="my-auto text-center text-zinc-400 text-sm animate-pulse">Connecting to match...</div>
        ) : (
          /* ACTIVE GAME / WAITING ROOM */
          <div className="grid grid-cols-1 lg:grid-cols-[auto_330px] gap-4 sm:gap-6 items-start justify-center animate-fade-slide">
            {/* Left Column: Opponent Bar + Board + Player Bar */}
            <div className="flex flex-col items-center gap-2.5 w-full">
              {/* Top Player Bar */}
              <PlayerBar
                player={roomState.players[topColor]}
                color={topColor}
                clockMs={displayClocks[topColor]}
                isTurn={roomState.status === 'active' && roomState.turn === topColor}
                isMe={myColor === topColor}
                canAddFriend={
                  myColor !== topColor &&
                  roomState.players[topColor] &&
                  !friends.some(
                    (f) => f.name.trim().toLowerCase() === roomState.players[topColor].name.trim().toLowerCase()
                  )
                }
                onAddFriend={() => handleAddFriend(roomState.players[topColor])}
              />

              {/* Chessboard */}
              <ChessBoard
                fen={roomState.fen}
                myColor={myColor}
                orientation={orientation}
                lastMove={roomState.lastMove}
                inCheck={roomState.inCheck}
                disabled={roomState.status !== 'active'}
                chaosState={roomState.chaosState}
                onMove={handleMove}
              />

              {/* Bottom Player Bar */}
              <PlayerBar
                player={roomState.players[bottomColor]}
                color={bottomColor}
                clockMs={displayClocks[bottomColor]}
                isTurn={roomState.status === 'active' && roomState.turn === bottomColor}
                isMe={myColor === bottomColor}
                canAddFriend={
                  myColor !== bottomColor &&
                  roomState.players[bottomColor] &&
                  !friends.some(
                    (f) => f.name.trim().toLowerCase() === roomState.players[bottomColor].name.trim().toLowerCase()
                  )
                }
                onAddFriend={() => handleAddFriend(roomState.players[bottomColor])}
              />
            </div>

            {/* Right Column: Challenge Link / Status / Controls / Chat / Moves */}
            <div className="w-full max-w-[min(94vw,560px)] mx-auto lg:mx-0 space-y-3">
              {roomState.mode === 'meteor_chaos' && roomState.chaosState && (
                <MeteorChaosHud
                  chaosState={roomState.chaosState}
                  onViewMovements={() =>
                    setChaosModalInfo({
                      movementMap: roomState.chaosState.movementMap,
                      isInitialReveal: false,
                    })
                  }
                />
              )}
              {/* Waiting for opponent banner */}
              {roomState.status === 'waiting' && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 space-y-3 animate-pop-in">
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

              {/* Expressive Game Result Banner */}
              {roomState.status === 'finished' && gameOverInfo && (
                <div
                  className={`rounded-2xl p-4 text-center space-y-3 shadow-xl border animate-pop-in ${
                    gameOverInfo.tone === 'win'
                      ? 'bg-emerald-500/15 border-emerald-500/40'
                      : gameOverInfo.tone === 'loss'
                        ? 'bg-rose-500/15 border-rose-500/40'
                        : 'bg-zinc-900 border-zinc-700'
                  }`}
                >
                  <div className="flex items-center justify-center gap-2">
                    {gameOverInfo.tone === 'win' ? (
                      <Crown className="w-5 h-5 text-amber-400" />
                    ) : gameOverInfo.tone === 'loss' ? (
                      <AlertTriangle className="w-5 h-5 text-rose-400" />
                    ) : null}
                    <div className="text-base font-bold text-zinc-100">{gameOverInfo.title}</div>
                  </div>
                  <p className="text-xs text-zinc-300">{gameOverInfo.subtitle}</p>

                  {gameOverInfo.delta !== null && gameOverInfo.delta !== 0 && (
                    <div
                      className={`inline-block text-xs font-mono font-bold px-2.5 py-0.5 rounded-full ${
                        gameOverInfo.delta > 0
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {gameOverInfo.delta > 0 ? `+${gameOverInfo.delta}` : gameOverInfo.delta} ELO
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {(myColor === 'w' || myColor === 'b') && (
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
                    )}

                    {opponentPlayer && !isOpponentFriend && (
                      <button
                        type="button"
                        onClick={() => handleAddFriend(opponentPlayer)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-200 transition cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4 text-emerald-400" />
                        Add Friend
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => navigateToRoom('')}
                      className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs sm:text-sm font-medium text-zinc-200 transition cursor-pointer"
                    >
                      New Link
                    </button>
                  </div>
                </div>
              )}

              {/* Incoming Draw Offer */}
              {roomState.status === 'active' &&
                roomState.drawOfferFrom &&
                myColor &&
                myColor !== 'spectator' &&
                roomState.drawOfferFrom !== myColor && (
                  <div className="bg-amber-500/15 border border-amber-500/30 rounded-2xl p-3 flex items-center justify-between gap-2 animate-pop-in">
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

              {/* Action Buttons (including Chat button) */}
              <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setBoardFlipped((f) => !f)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200 transition cursor-pointer"
                    title="Flip board"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Flip
                  </button>

                  <button
                    type="button"
                    onClick={() => setChatOpen((o) => !o)}
                    className={`relative inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                      chatOpen
                        ? 'bg-emerald-600 text-white'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
                    }`}
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Chat
                    {unreadChat > 0 && !chatOpen && (
                      <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-bold">
                        {unreadChat}
                      </span>
                    )}
                  </button>

                  {roomState.status === 'active' && (myColor === 'w' || myColor === 'b') && (
                    <>
                      <button
                        type="button"
                        onClick={() => socketRef.current?.emit('game:offer_draw', { roomId })}
                        disabled={roomState.drawOfferFrom === myColor}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-xs font-medium text-zinc-200 transition cursor-pointer"
                      >
                        <Handshake className="w-3.5 h-3.5" />
                        {roomState.drawOfferFrom === myColor ? 'Sent' : 'Draw'}
                      </button>

                      {!confirmResign ? (
                        <button
                          type="button"
                          onClick={() => setConfirmResign(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-800 hover:bg-rose-600/20 hover:text-rose-300 text-xs font-medium text-zinc-200 transition cursor-pointer"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          Resign
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => socketRef.current?.emit('game:resign', { roomId })}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white transition cursor-pointer animate-pop-in"
                        >
                          Confirm?
                        </button>
                      )}
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => navigateToRoom('')}
                  className="inline-flex items-center gap-1 px-2 py-2 rounded-xl text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Lobby
                </button>
              </div>

              {/* Chat Panel */}
              {chatOpen && (
                <ChatPanel
                  messages={chatMessages}
                  myPlayerId={playerId}
                  onSend={handleSendChat}
                  onClose={() => setChatOpen(false)}
                />
              )}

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
                  <div className="max-h-44 lg:max-h-64 overflow-y-auto thin-scroll space-y-1 font-mono text-xs">
                    {movePairs.map((pair) => (
                      <div
                        key={pair.num}
                        className="grid grid-cols-[32px_1fr_1fr] items-center px-2 py-1 rounded hover:bg-zinc-800/50 transition"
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

      {/* Modals */}
      {showProfileModal && (
        <ProfileModal
          profile={profile}
          onSave={handleSaveProfile}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      {showFriendsModal && (
        <FriendsModal
          friends={friends}
          onAddFriend={handleAddFriend}
          onRemoveFriend={handleRemoveFriend}
          onChallengeFriend={() => createChallengeRoom()}
          onClose={() => setShowFriendsModal(false)}
        />
      )}

      {chaosModalInfo && (
        <MeteorChaosModal
          movementMap={chaosModalInfo.movementMap}
          isInitialReveal={chaosModalInfo.isInitialReveal}
          onClose={() => setChaosModalInfo(null)}
        />
      )}
    </div>
  );
}

function MeteorChaosHud({ chaosState, onViewMovements }) {
  const { activeMeteor, completedTurns, meteorInterval, destroyedCount, movementMap } = chaosState;
  const turnsUntilNext = meteorInterval - (completedTurns % meteorInterval);

  return (
    <div className="bg-orange-500/10 border border-orange-500/30 rounded-2xl p-3 space-y-2.5 animate-fade-slide">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-300">
          <Flame className="w-4 h-4 text-orange-400" />
          Meteor Chaos
        </div>
        <button
          type="button"
          onClick={onViewMovements}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-[11px] font-medium text-zinc-200 transition cursor-pointer"
        >
          <Eye className="w-3 h-3 text-orange-400" />
          View Movements
        </button>
      </div>

      {/* Meteor Status & Destroyed Count */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="px-2.5 py-1.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Meteor Status</div>
          {activeMeteor ? (
            <div className="font-bold text-rose-400 animate-pulse">
              ☄ {activeMeteor.targetSquare.toUpperCase()} in {activeMeteor.countdownMoves}{' '}
              {activeMeteor.countdownMoves === 1 ? 'move' : 'moves'}
            </div>
          ) : (
            <div className="font-semibold text-zinc-200">
              Next in {turnsUntilNext} {turnsUntilNext === 1 ? 'turn' : 'turns'}
            </div>
          )}
        </div>
        <div className="px-2.5 py-1.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">Destroyed</div>
          <div className="font-bold text-orange-300 font-mono">🔥 {destroyedCount} pieces</div>
        </div>
      </div>

      {/* Compact Movement Chips */}
      <div className="flex flex-wrap gap-1">
        {PIECE_TYPES.map((orig) => (
          <span
            key={orig}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-950/80 border border-zinc-800 text-[10px] text-zinc-300 font-mono"
            title={`${MOVEMENT_LABELS[orig]} moves as ${MOVEMENT_LABELS[movementMap[orig]]}`}
          >
            {MOVEMENT_ICONS[orig]}→{MOVEMENT_ICONS[movementMap[orig]]}
          </span>
        ))}
      </div>
    </div>
  );
}

function PlayerBar({ player, color, clockMs, isTurn, isMe, canAddFriend, onAddFriend }) {
  const isLow = clockMs < 20000;
  return (
    <div className="w-full max-w-[min(94vw,62vh)] sm:max-w-[min(88vw,560px)] flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-900/80 border border-zinc-800 transition-all">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="relative shrink-0">
          <Avatar avatar={player?.avatar} name={player?.name || '?'} size="sm" />
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-zinc-900 ${
              color === 'w' ? 'bg-zinc-100' : 'bg-zinc-700'
            }`}
          />
        </div>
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
            {canAddFriend && (
              <button
                type="button"
                onClick={onAddFriend}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-emerald-600/25 text-[10px] text-emerald-300 cursor-pointer transition"
                title="Add to friends"
              >
                <UserPlus className="w-2.5 h-2.5" />
                Add
              </button>
            )}
          </div>
          {player && (
            <div className="text-[11px] text-zinc-400 font-mono truncate">
              ELO {player.elo}
              {player.bio ? ` • ${player.bio}` : ''}
            </div>
          )}
        </div>
      </div>

      <div
        className={`px-3 py-1.5 rounded-lg font-mono font-bold text-base sm:text-lg tracking-tight transition-colors duration-200 ${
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
