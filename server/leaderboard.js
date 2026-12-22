import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');

const STARTING_ELO = 1200;
const K_FACTOR = 32;

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(LEADERBOARD_FILE)) {
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify({ players: {} }, null, 2), 'utf8');
  }
}

function loadStore() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(LEADERBOARD_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.players === 'object') {
      return parsed;
    }
  } catch {
    // Fallback to empty store if corrupted
  }
  return { players: {} };
}

function saveStore(store) {
  ensureDataFile();
  const tmpFile = `${LEADERBOARD_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, LEADERBOARD_FILE);
}

function normalizeKey(name) {
  return String(name || 'Anonymous').trim().toLowerCase();
}

function getOrCreatePlayer(store, name, avatar = null) {
  const cleanName = String(name || 'Anonymous').trim().slice(0, 24) || 'Anonymous';
  const key = normalizeKey(cleanName);
  if (!store.players[key]) {
    store.players[key] = {
      key,
      name: cleanName,
      avatar: avatar || null,
      elo: STARTING_ELO,
      wins: 0,
      losses: 0,
      draws: 0,
      games: 0,
      updatedAt: Date.now(),
    };
  } else {
    store.players[key].name = cleanName;
    if (avatar) {
      store.players[key].avatar = avatar;
    }
  }
  return store.players[key];
}

export function getPlayerElo(name) {
  const store = loadStore();
  const key = normalizeKey(name);
  return store.players[key]?.elo ?? STARTING_ELO;
}

export function updatePlayerProfileInStore(name, avatar) {
  if (!name) return;
  const store = loadStore();
  const key = normalizeKey(name);
  if (store.players[key]) {
    if (avatar !== undefined) store.players[key].avatar = avatar;
    store.players[key].updatedAt = Date.now();
    saveStore(store);
  }
}

export function getPlayersSummary(names = []) {
  const store = loadStore();
  return names.map((n) => {
    const key = normalizeKey(n);
    const p = store.players[key];
    return p
      ? { name: p.name, elo: p.elo, wins: p.wins, losses: p.losses, draws: p.draws, avatar: p.avatar || null }
      : { name: n, elo: STARTING_ELO, wins: 0, losses: 0, draws: 0, avatar: null };
  });
}

/**
 * Record a completed game result and update ELO ratings.
 * @param {string} whiteName
 * @param {string} blackName
 * @param {'w' | 'b' | 'draw'} winner
 * @param {string|null} whiteAvatar
 * @param {string|null} blackAvatar
 */
export function recordGameResult(whiteName, blackName, winner, whiteAvatar = null, blackAvatar = null) {
  if (normalizeKey(whiteName) === normalizeKey(blackName)) {
    return { leaderboard: getLeaderboard(), delta: { w: 0, b: 0 } };
  }

  const store = loadStore();
  const white = getOrCreatePlayer(store, whiteName, whiteAvatar);
  const black = getOrCreatePlayer(store, blackName, blackAvatar);

  const prevW = white.elo;
  const prevB = black.elo;

  const expectedWhite = 1 / (1 + Math.pow(10, (black.elo - white.elo) / 400));
  const expectedBlack = 1 - expectedWhite;

  let scoreWhite = 0.5;
  let scoreBlack = 0.5;

  if (winner === 'w') {
    scoreWhite = 1;
    scoreBlack = 0;
    white.wins += 1;
    black.losses += 1;
  } else if (winner === 'b') {
    scoreWhite = 0;
    scoreBlack = 1;
    black.wins += 1;
    white.losses += 1;
  } else {
    white.draws += 1;
    black.draws += 1;
  }

  white.elo = Math.max(100, Math.round(white.elo + K_FACTOR * (scoreWhite - expectedWhite)));
  black.elo = Math.max(100, Math.round(black.elo + K_FACTOR * (scoreBlack - expectedBlack)));
  white.games += 1;
  black.games += 1;
  white.updatedAt = Date.now();
  black.updatedAt = Date.now();

  saveStore(store);
  return {
    leaderboard: getLeaderboard(),
    delta: { w: white.elo - prevW, b: black.elo - prevB },
  };
}

export function getLeaderboard(limit = 50) {
  const store = loadStore();
  return Object.values(store.players)
    .sort((a, b) => {
      if (b.elo !== a.elo) return b.elo - a.elo;
      if (b.wins !== a.wins) return b.wins - a.wins;
      return a.losses - b.losses;
    })
    .slice(0, limit)
    .map((p, idx) => ({
      rank: idx + 1,
      name: p.name,
      avatar: p.avatar || null,
      elo: p.elo,
      wins: p.wins,
      losses: p.losses,
      draws: p.draws,
      games: p.games,
      winRate: p.games > 0 ? Math.round((p.wins / p.games) * 100) : 0,
    }));
}
