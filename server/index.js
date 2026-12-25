import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Chess } from 'chess.js';
import {
  getLeaderboard,
  getPlayerElo,
  getPlayersSummary,
  initLeaderboard,
  recordGameResult,
  updatePlayerProfileInStore,
} from './leaderboard.js';
import {
  INITIAL_FEN,
  createMeteorChaosState,
  executeMeteorChaosMove,
  parseFen,
} from '../shared/meteorChaosEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 3000;

// Strictly ONLY 3 min, 5 min, 10 min
export const ALLOWED_TIME_CONTROLS = {
  180: { seconds: 180, label: '3 min' },
  300: { seconds: 300, label: '5 min' },
  600: { seconds: 600, label: '10 min' },
};

const app = express();
app.use(express.json({ limit: '512kb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  maxHttpBufferSize: 512 * 1024,
});

/** @type {Map<string, any>} */
const rooms = new Map();

function generateRoomId() {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let id = '';
  for (let i = 0; i < 6; i += 1) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(id) ? generateRoomId() : id;
}

function sanitizeName(name) {
  const trimmed = String(name || '').trim().slice(0, 24);
  return trimmed || 'Player';
}

function sanitizeAvatar(avatar) {
  if (typeof avatar !== 'string') return null;
  if (avatar.length > 150000) return null;
  return avatar;
}

function sanitizeBio(bio) {
  return String(bio || '').trim().slice(0, 60);
}

function getRoomTurn(room) {
  if (room.mode === 'meteor_chaos') {
    return parseFen(room.fen).turn;
  }
  return room.chess.turn();
}

function getLiveClocks(room) {
  let w = room.clocks.w;
  let b = room.clocks.b;
  if (room.status === 'active' && room.firstMoveMade && room.lastTickAt) {
    const elapsed = Date.now() - room.lastTickAt;
    const turn = getRoomTurn(room);
    if (turn === 'w') {
      w = Math.max(0, w - elapsed);
    } else {
      b = Math.max(0, b - elapsed);
    }
  }
  return { w, b };
}

function serializePlayer(p) {
  if (!p) return null;
  return {
    playerId: p.playerId,
    name: p.name,
    avatar: p.avatar || null,
    bio: p.bio || '',
    friendCode: p.friendCode || '',
    elo: getPlayerElo(p.name),
    connected: p.connected,
  };
}

function serializeRoom(room) {
  const clocks = getLiveClocks(room);
  const isChaos = room.mode === 'meteor_chaos';
  return {
    id: room.id,
    mode: room.mode || 'classic',
    timeControlSeconds: room.timeControlSeconds,
    timeControlLabel: ALLOWED_TIME_CONTROLS[room.timeControlSeconds].label,
    status: room.status, // 'waiting' | 'active' | 'finished'
    fen: isChaos ? room.fen : room.chess.fen(),
    turn: getRoomTurn(room),
    inCheck: isChaos ? room.inCheck : room.chess.inCheck(),
    history: isChaos
      ? room.history
      : room.chess.history({ verbose: true }).map((m) => ({
          san: m.san,
          from: m.from,
          to: m.to,
          color: m.color,
          piece: m.piece,
          captured: m.captured || null,
        })),
    lastMove: room.lastMove,
    firstMoveMade: room.firstMoveMade,
    clocks,
    serverTime: Date.now(),
    players: {
      w: serializePlayer(room.players.w),
      b: serializePlayer(room.players.b),
    },
    result: room.result, // null | { winner, reason, eloDelta? }
    drawOfferFrom: room.drawOfferFrom,
    rematchVotes: Array.from(room.rematchVotes),
    spectatorCount: room.spectators.size,
    chat: room.chat,
    chaosState: isChaos ? room.chaosState : null,
  };
}

async function finishGame(room, winner, reason) {
  if (room.status === 'finished') return;
  const live = getLiveClocks(room);
  room.clocks.w = live.w;
  room.clocks.b = live.b;
  room.status = 'finished';
  room.drawOfferFrom = null;

  let eloDelta = { w: 0, b: 0 };
  if (room.players.w && room.players.b) {
    const res = await recordGameResult(
      room.players.w.name,
      room.players.b.name,
      winner,
      room.players.w.avatar,
      room.players.b.avatar
    );
    eloDelta = res.delta;
    io.emit('leaderboard:update', res.leaderboard);
  }

  room.result = { winner, reason, eloDelta };
  io.to(room.id).emit('room:state', serializeRoom(room));
}

function generateChaosSeed() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createRoom({ mode = 'classic', timeControlSeconds, preferredColor, creatorId, creatorName, creatorAvatar, creatorBio, creatorFriendCode }) {
  const validTc = ALLOWED_TIME_CONTROLS[timeControlSeconds] ? Number(timeControlSeconds) : 300;
  const cleanMode = mode === 'meteor_chaos' ? 'meteor_chaos' : 'classic';
  const id = generateRoomId();
  let assignedColor = preferredColor;
  if (assignedColor !== 'w' && assignedColor !== 'b') {
    assignedColor = Math.random() < 0.5 ? 'w' : 'b';
  }

  const room = {
    id,
    mode: cleanMode,
    timeControlSeconds: validTc,
    status: 'waiting',
    chess: new Chess(),
    fen: INITIAL_FEN,
    inCheck: false,
    history: [],
    chaosState: cleanMode === 'meteor_chaos' ? createMeteorChaosState(generateChaosSeed(), 5) : null,
    lastMove: null,
    firstMoveMade: false,
    lastTickAt: null,
    clocks: {
      w: validTc * 1000,
      b: validTc * 1000,
    },
    players: {
      w: null,
      b: null,
    },
    spectators: new Set(),
    result: null,
    drawOfferFrom: null,
    rematchVotes: new Set(),
    chat: [],
    createdAt: Date.now(),
  };

  if (creatorId) {
    room.players[assignedColor] = {
      playerId: creatorId,
      name: sanitizeName(creatorName),
      avatar: sanitizeAvatar(creatorAvatar),
      bio: sanitizeBio(creatorBio),
      friendCode: String(creatorFriendCode || '').slice(0, 16),
      socketId: null,
      connected: false,
    };
  }

  rooms.set(id, room);
  return room;
}

// REST Endpoints
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({ leaderboard: getLeaderboard() });
});

app.post('/api/friends/summary', (req, res) => {
  const names = Array.isArray(req.body?.names) ? req.body.names.slice(0, 50) : [];
  res.json({ friends: getPlayersSummary(names) });
});

app.get('/api/lan-ip', (_req, res) => {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  res.json({ ips, port: PORT });
});

app.post('/api/rooms', (req, res) => {
  const { mode, timeControlSeconds, preferredColor, playerId, playerName, playerAvatar, playerBio, friendCode } = req.body || {};
  if (!ALLOWED_TIME_CONTROLS[timeControlSeconds]) {
    return res.status(400).json({ error: 'Time control must be 3 min (180), 5 min (300), or 10 min (600).' });
  }
  const room = createRoom({
    mode,
    timeControlSeconds: Number(timeControlSeconds),
    preferredColor,
    creatorId: playerId,
    creatorName: playerName,
    creatorAvatar: playerAvatar,
    creatorBio: playerBio,
    creatorFriendCode: friendCode,
  });
  return res.json({ roomId: room.id });
});

// Socket.IO Real-Time Chess
io.on('connection', (socket) => {
  socket.on('room:join', ({ roomId, playerId, playerName, playerAvatar, playerBio, friendCode }) => {
    const cleanId = String(roomId || '').trim().toLowerCase();
    const room = rooms.get(cleanId);
    if (!room) {
      socket.emit('room:error', { message: 'Challenge room not found or expired.' });
      return;
    }

    const cleanName = sanitizeName(playerName);
    const cleanAvatar = sanitizeAvatar(playerAvatar);
    const cleanBio = sanitizeBio(playerBio);
    const cleanCode = String(friendCode || '').slice(0, 16);
    let myColor = null;

    if (room.players.w?.playerId === playerId) {
      myColor = 'w';
      room.players.w.socketId = socket.id;
      room.players.w.connected = true;
      room.players.w.name = cleanName;
      if (cleanAvatar !== null) room.players.w.avatar = cleanAvatar;
      room.players.w.bio = cleanBio;
      room.players.w.friendCode = cleanCode;
    } else if (room.players.b?.playerId === playerId) {
      myColor = 'b';
      room.players.b.socketId = socket.id;
      room.players.b.connected = true;
      room.players.b.name = cleanName;
      if (cleanAvatar !== null) room.players.b.avatar = cleanAvatar;
      room.players.b.bio = cleanBio;
      room.players.b.friendCode = cleanCode;
    } else if (!room.players.w && room.status === 'waiting') {
      myColor = 'w';
      room.players.w = {
        playerId,
        name: cleanName,
        avatar: cleanAvatar,
        bio: cleanBio,
        friendCode: cleanCode,
        socketId: socket.id,
        connected: true,
      };
    } else if (!room.players.b && room.status === 'waiting') {
      myColor = 'b';
      room.players.b = {
        playerId,
        name: cleanName,
        avatar: cleanAvatar,
        bio: cleanBio,
        friendCode: cleanCode,
        socketId: socket.id,
        connected: true,
      };
    } else {
      myColor = 'spectator';
      room.spectators.add(socket.id);
    }

    if (room.status === 'waiting' && room.players.w && room.players.b) {
      room.status = 'active';
      room.lastTickAt = Date.now();
    }

    socket.join(room.id);
    socket.data.roomId = room.id;
    socket.data.playerId = playerId;
    socket.data.color = myColor;
    socket.data.playerName = cleanName;

    socket.emit('room:role', { color: myColor });
    io.to(room.id).emit('room:state', serializeRoom(room));
  });

  socket.on('player:update_profile', ({ roomId, playerName, playerAvatar, playerBio }) => {
    const cleanName = sanitizeName(playerName);
    const cleanAvatar = sanitizeAvatar(playerAvatar);
    const cleanBio = sanitizeBio(playerBio);
    updatePlayerProfileInStore(cleanName, cleanAvatar);

    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;
    const myColor = socket.data.color;
    if ((myColor === 'w' || myColor === 'b') && room.players[myColor]) {
      room.players[myColor].name = cleanName;
      room.players[myColor].avatar = cleanAvatar;
      room.players[myColor].bio = cleanBio;
      socket.data.playerName = cleanName;
      io.to(room.id).emit('room:state', serializeRoom(room));
    }
  });

  socket.on('game:chat', ({ roomId, text, senderName }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const cleanText = String(text || '').trim().slice(0, 240);
    if (!cleanText) return;

    const myColor = socket.data.color;
    const name =
      (myColor === 'w' || myColor === 'b') && room.players[myColor]
        ? room.players[myColor].name
        : sanitizeName(senderName || socket.data.playerName || 'Spectator');

    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      senderId: socket.data.playerId || socket.id,
      senderName: name,
      color: myColor || 'spectator',
      text: cleanText,
      timestamp: Date.now(),
    };

    room.chat.push(msg);
    if (room.chat.length > 100) room.chat.shift();
    io.to(room.id).emit('game:chat_message', msg);
  });

  socket.on('game:move', ({ roomId, from, to, promotion }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'active') return;

    const myColor = socket.data.color;
    if (myColor !== 'w' && myColor !== 'b') return;
    if (getRoomTurn(room) !== myColor) return;

    const now = Date.now();
    if (room.firstMoveMade && room.lastTickAt) {
      const elapsed = now - room.lastTickAt;
      room.clocks[myColor] = Math.max(0, room.clocks[myColor] - elapsed);
      if (room.clocks[myColor] <= 0) {
        finishGame(room, myColor === 'w' ? 'b' : 'w', 'timeout');
        return;
      }
    }

    if (room.mode === 'meteor_chaos') {
      const outcome = executeMeteorChaosMove(room.fen, room.chaosState, {
        from,
        to,
        promotion: promotion || 'q',
      });
      if (!outcome) {
        socket.emit('game:illegal_move', { from, to });
        return;
      }

      room.fen = outcome.fen;
      room.chaosState = outcome.chaosState;
      room.inCheck = outcome.status.inCheck;
      room.firstMoveMade = true;
      room.lastTickAt = now;
      room.lastMove = {
        from: outcome.move.from,
        to: outcome.move.to,
        captured: outcome.move.captured || null,
        san: outcome.move.san,
      };
      room.history.push({
        san: outcome.move.san,
        from: outcome.move.from,
        to: outcome.move.to,
        color: outcome.move.color,
        piece: outcome.move.piece,
        captured: outcome.move.captured || null,
      });
      room.drawOfferFrom = null;

      if (outcome.status.isGameOver) {
        finishGame(room, outcome.status.winner, outcome.status.reason);
      } else {
        io.to(room.id).emit('room:state', serializeRoom(room));
      }
      return;
    }

    let moveResult;
    try {
      moveResult = room.chess.move({
        from,
        to,
        promotion: promotion || 'q',
      });
    } catch {
      socket.emit('game:illegal_move', { from, to });
      return;
    }

    if (!moveResult) {
      socket.emit('game:illegal_move', { from, to });
      return;
    }

    room.firstMoveMade = true;
    room.lastTickAt = now;
    room.lastMove = {
      from: moveResult.from,
      to: moveResult.to,
      captured: moveResult.captured || null,
      san: moveResult.san,
    };
    room.drawOfferFrom = null;

    if (room.chess.isCheckmate()) {
      finishGame(room, myColor, 'checkmate');
    } else if (room.chess.isStalemate()) {
      finishGame(room, 'draw', 'stalemate');
    } else if (room.chess.isInsufficientMaterial()) {
      finishGame(room, 'draw', 'insufficient_material');
    } else if (room.chess.isThreefoldRepetition()) {
      finishGame(room, 'draw', 'threefold_repetition');
    } else if (room.chess.isDraw()) {
      finishGame(room, 'draw', 'fifty_move_rule');
    } else {
      io.to(room.id).emit('room:state', serializeRoom(room));
    }
  });

  socket.on('game:resign', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const myColor = socket.data.color;
    if (myColor !== 'w' && myColor !== 'b') return;
    finishGame(room, myColor === 'w' ? 'b' : 'w', 'resign');
  });

  socket.on('game:offer_draw', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const myColor = socket.data.color;
    if (myColor !== 'w' && myColor !== 'b') return;
    room.drawOfferFrom = myColor;
    io.to(room.id).emit('room:state', serializeRoom(room));
  });

  socket.on('game:respond_draw', ({ roomId, accept }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'active' || !room.drawOfferFrom) return;
    const myColor = socket.data.color;
    if (myColor !== 'w' && myColor !== 'b') return;
    if (myColor === room.drawOfferFrom) return;

    if (accept) {
      finishGame(room, 'draw', 'agreement');
    } else {
      room.drawOfferFrom = null;
      io.to(room.id).emit('room:state', serializeRoom(room));
    }
  });

  socket.on('game:rematch', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.status !== 'finished') return;
    const myColor = socket.data.color;
    if (myColor !== 'w' && myColor !== 'b') return;

    room.rematchVotes.add(myColor);
    if (room.rematchVotes.has('w') && room.rematchVotes.has('b')) {
      const prevW = room.players.w;
      const prevB = room.players.b;
      room.players.w = prevB;
      room.players.b = prevW;

      room.chess = new Chess();
      room.fen = INITIAL_FEN;
      room.inCheck = false;
      room.history = [];
      room.chaosState =
        room.mode === 'meteor_chaos' ? createMeteorChaosState(generateChaosSeed(), 5) : null;
      room.status = 'active';
      room.lastMove = null;
      room.firstMoveMade = false;
      room.lastTickAt = Date.now();
      room.clocks = {
        w: room.timeControlSeconds * 1000,
        b: room.timeControlSeconds * 1000,
      };
      room.result = null;
      room.drawOfferFrom = null;
      room.rematchVotes.clear();

      for (const s of io.sockets.sockets.values()) {
        if (s.data.roomId === room.id) {
          if (room.players.w?.socketId === s.id) {
            s.data.color = 'w';
            s.emit('room:role', { color: 'w' });
          } else if (room.players.b?.socketId === s.id) {
            s.data.color = 'b';
            s.emit('room:role', { color: 'b' });
          }
        }
      }
    }
    io.to(room.id).emit('room:state', serializeRoom(room));
  });

  socket.on('disconnect', () => {
    const { roomId, color } = socket.data;
    if (!roomId) return;
    const room = rooms.get(roomId);
    if (!room) return;

    if (color === 'w' && room.players.w?.socketId === socket.id) {
      room.players.w.connected = false;
    } else if (color === 'b' && room.players.b?.socketId === socket.id) {
      room.players.b.connected = false;
    } else {
      room.spectators.delete(socket.id);
    }
    io.to(room.id).emit('room:state', serializeRoom(room));
  });
});

// Check timeouts every 250ms & clean up stale rooms (> 6h)
setInterval(() => {
  const now = Date.now();
  for (const [id, room] of rooms.entries()) {
    if (room.status === 'active' && room.firstMoveMade && room.lastTickAt) {
      const clocks = getLiveClocks(room);
      if (clocks.w <= 0) {
        finishGame(room, 'b', 'timeout');
      } else if (clocks.b <= 0) {
        finishGame(room, 'w', 'timeout');
      }
    }
    if (now - room.createdAt > 6 * 60 * 60 * 1000 && room.status !== 'active') {
      rooms.delete(id);
    }
  }
}, 250);

// Serve built frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

await initLeaderboard();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Online Chess server listening on http://0.0.0.0:${PORT}`);
});
