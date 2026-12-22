import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', 'data');
const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');

const STARTING_ELO = 1200;
const K_FACTOR = 32;

const DATABASE_URL = process.env.DATABASE_URL || '';
let pool = null;
let dbReady = false;

/** @type {Record<string, any>} */
let memoryPlayers = {};

function normalizeKey(name) {
  return String(name || 'Anonymous').trim().toLowerCase();
}

function ensureDataFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(LEADERBOARD_FILE)) {
    fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify({ players: {} }, null, 2), 'utf8');
  }
}

function loadFileStore() {
  ensureDataFile();
  try {
    const raw = fs.readFileSync(LEADERBOARD_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.players === 'object') {
      return parsed.players;
    }
  } catch {
    // ignore
  }
  return {};
}

function saveFileStore(players) {
  ensureDataFile();
  const tmpFile = `${LEADERBOARD_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify({ players }, null, 2), 'utf8');
  fs.renameSync(tmpFile, LEADERBOARD_FILE);
}

export async function initLeaderboard() {
  if (!DATABASE_URL) {
    memoryPlayers = loadFileStore();
    return;
  }

  try {
    pool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1')
        ? false
        : { rejectUnauthorized: false },
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chess_leaderboard (
        key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        avatar TEXT,
        elo INTEGER NOT NULL DEFAULT 1200,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        draws INTEGER NOT NULL DEFAULT 0,
        games INTEGER NOT NULL DEFAULT 0,
        updated_at BIGINT NOT NULL DEFAULT 0
      );
    `);

    const { rows } = await pool.query('SELECT * FROM chess_leaderboard');
    const loaded = {};
    for (const r of rows) {
      loaded[r.key] = {
        key: r.key,
        name: r.name,
        avatar: r.avatar || null,
        elo: Number(r.elo),
        wins: Number(r.wins),
        losses: Number(r.losses),
        draws: Number(r.draws),
        games: Number(r.games),
        updatedAt: Number(r.updated_at),
      };
    }
    memoryPlayers = loaded;
    dbReady = true;
    console.log(`Leaderboard connected to PostgreSQL (${rows.length} players loaded).`);
  } catch (err) {
    console.error('PostgreSQL leaderboard init failed, falling back to local JSON:', err.message);
    memoryPlayers = loadFileStore();
    dbReady = false;
  }
}

async function upsertDbPlayer(p) {
  if (!dbReady || !pool) return;
  try {
    await pool.query(
      `INSERT INTO chess_leaderboard (key, name, avatar, elo, wins, losses, draws, games, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (key) DO UPDATE SET
         name = EXCLUDED.name,
         avatar = COALESCE(EXCLUDED.avatar, chess_leaderboard.avatar),
         elo = EXCLUDED.elo,
         wins = EXCLUDED.wins,
         losses = EXCLUDED.losses,
         draws = EXCLUDED.draws,
         games = EXCLUDED.games,
         updated_at = EXCLUDED.updated_at`,
      [p.key, p.name, p.avatar, p.elo, p.wins, p.losses, p.draws, p.games, p.updatedAt]
    );
  } catch (err) {
    console.error('Failed to persist player to PostgreSQL:', err.message);
  }
}

function getOrCreatePlayer(name, avatar = null) {
  const cleanName = String(name || 'Anonymous').trim().slice(0, 24) || 'Anonymous';
  const key = normalizeKey(cleanName);
  if (!memoryPlayers[key]) {
    memoryPlayers[key] = {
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
    memoryPlayers[key].name = cleanName;
    if (avatar) {
      memoryPlayers[key].avatar = avatar;
    }
  }
  return memoryPlayers[key];
}

export function getPlayerElo(name) {
  const key = normalizeKey(name);
  return memoryPlayers[key]?.elo ?? STARTING_ELO;
}

export async function updatePlayerProfileInStore(name, avatar) {
  if (!name) return;
  const key = normalizeKey(name);
  const p = memoryPlayers[key];
  if (p) {
    if (avatar !== undefined) p.avatar = avatar;
    p.updatedAt = Date.now();
    if (dbReady) {
      await upsertDbPlayer(p);
    } else {
      saveFileStore(memoryPlayers);
    }
  }
}

export function getPlayersSummary(names = []) {
  return names.map((n) => {
    const key = normalizeKey(n);
    const p = memoryPlayers[key];
    return p
      ? { name: p.name, elo: p.elo, wins: p.wins, losses: p.losses, draws: p.draws, avatar: p.avatar || null }
      : { name: n, elo: STARTING_ELO, wins: 0, losses: 0, draws: 0, avatar: null };
  });
}

export async function recordGameResult(whiteName, blackName, winner, whiteAvatar = null, blackAvatar = null) {
  if (normalizeKey(whiteName) === normalizeKey(blackName)) {
    return { leaderboard: getLeaderboard(), delta: { w: 0, b: 0 } };
  }

  const white = getOrCreatePlayer(whiteName, whiteAvatar);
  const black = getOrCreatePlayer(blackName, blackAvatar);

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

  if (dbReady) {
    await Promise.all([upsertDbPlayer(white), upsertDbPlayer(black)]);
  } else {
    saveFileStore(memoryPlayers);
  }

  return {
    leaderboard: getLeaderboard(),
    delta: { w: white.elo - prevW, b: black.elo - prevB },
  };
}

export function getLeaderboard(limit = 50) {
  return Object.values(memoryPlayers)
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
