import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'biathlon.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_key TEXT UNIQUE NOT NULL,
  token TEXT UNIQUE NOT NULL,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  seed INTEGER NOT NULL,
  season INTEGER DEFAULT 1,
  phase TEXT DEFAULT 'preseason',
  current_event INTEGER DEFAULT 0,
  world TEXT NOT NULL,
  history TEXT DEFAULT '[]',
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS members (
  game_id TEXT,
  user_id TEXT,
  team_id TEXT,
  joined_at INTEGER,
  PRIMARY KEY (game_id, user_id)
);
CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  country TEXT,
  division INTEGER,
  slot INTEGER,
  name TEXT,
  short_name TEXT,
  city TEXT,
  budget INTEGER,
  sponsor_id TEXT,
  sponsor TEXT,
  is_ai INTEGER DEFAULT 1,
  infra TEXT,
  intensity INTEGER DEFAULT 1,
  reputation INTEGER DEFAULT 40,
  season_points REAL DEFAULT 0,
  last_points REAL DEFAULT 0,
  academy_pool INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS athletes (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  team_id TEXT,
  country TEXT,
  first_name TEXT,
  last_name TEXT,
  age INTEGER,
  attrs TEXT,
  potentials TEXT,
  hidden TEXT,
  character TEXT,
  form REAL,
  fatigue REAL,
  conf_long REAL,
  conf_short REAL,
  team_conf REAL,
  morale REAL DEFAULT 50,
  training TEXT,
  value INTEGER,
  salary INTEGER,
  season_points REAL DEFAULT 0,
  career_points REAL DEFAULT 0,
  career_races INTEGER DEFAULT 0,
  season_races INTEGER DEFAULT 0,
  academy INTEGER DEFAULT 0,
  retained INTEGER DEFAULT 0,
  retired INTEGER DEFAULT 0,
  transfer_listed INTEGER DEFAULT 0,
  transfer_locked_until INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS standings (
  game_id TEXT,
  team_id TEXT,
  division INTEGER,
  country TEXT,
  played INTEGER DEFAULT 0,
  points REAL DEFAULT 0,
  wins INTEGER DEFAULT 0,
  podiums INTEGER DEFAULT 0,
  PRIMARY KEY (game_id, team_id)
);
CREATE TABLE IF NOT EXISTS races (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  season INTEGER,
  event_index INTEGER,
  race_index INTEGER,
  type TEXT,
  country TEXT,
  division INTEGER,
  category INTEGER,
  race_date TEXT,
  venue TEXT,
  weight REAL,
  course TEXT,
  status TEXT DEFAULT 'pending',
  results TEXT,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS stage_registrations (
  game_id TEXT,
  season INTEGER,
  event_index INTEGER,
  team_id TEXT,
  athlete_ids TEXT,
  created_at INTEGER,
  PRIMARY KEY (game_id, season, event_index, team_id)
);
CREATE TABLE IF NOT EXISTS stage_processing (
  game_id TEXT,
  season INTEGER,
  event_index INTEGER,
  kind TEXT,
  created_at INTEGER,
  PRIMARY KEY (game_id, season, event_index, kind)
);
CREATE TABLE IF NOT EXISTS lineups (
  race_id TEXT,
  team_id TEXT,
  athlete_ids TEXT,
  tactic TEXT DEFAULT 'balanced',
  updated_at INTEGER,
  PRIMARY KEY (race_id, team_id)
);
CREATE TABLE IF NOT EXISTS sponsors (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  team_id TEXT,
  season INTEGER,
  name TEXT,
  tier INTEGER,
  fixed INTEGER,
  bonus_win INTEGER,
  bonus_podium INTEGER,
  bonus_point INTEGER,
  signed INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  athlete_id TEXT,
  from_team_id TEXT,
  to_team_id TEXT,
  amount INTEGER,
  status TEXT DEFAULT 'pending',
  season INTEGER,
  created_at INTEGER,
  kind TEXT DEFAULT 'transfer',
  last_proposer TEXT DEFAULT 'buyer',
  updated_at INTEGER,
  counter_count INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS news (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  team_id TEXT,
  message TEXT,
  created_at INTEGER
);
CREATE TABLE IF NOT EXISTS training_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id TEXT NOT NULL,
  athlete_id TEXT NOT NULL,
  season INTEGER,
  event_index INTEGER,
  week INTEGER,
  label TEXT,
  reason TEXT,
  overall REAL,
  attrs TEXT,
  form REAL,
  fatigue REAL,
  morale REAL,
  value INTEGER,
  salary INTEGER,
  season_points REAL,
  created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_athletes_game ON athletes(game_id, team_id);
CREATE INDEX IF NOT EXISTS idx_races_game ON races(game_id, season, event_index, country, division);
CREATE INDEX IF NOT EXISTS idx_sponsors_game ON sponsors(game_id, team_id, season);
CREATE INDEX IF NOT EXISTS idx_offers_game ON offers(game_id, status);
CREATE INDEX IF NOT EXISTS idx_stage_reg ON stage_registrations(game_id, season, event_index);
CREATE INDEX IF NOT EXISTS idx_training_history_athlete ON training_history(game_id, athlete_id, id);
CREATE INDEX IF NOT EXISTS idx_training_history_game ON training_history(game_id);
`);

// Migrations de schéma douces pour les bases déjà existantes.
function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
ensureColumn('athletes', 'morale', 'REAL DEFAULT 50');
ensureColumn('athletes', 'training', 'TEXT');
ensureColumn('races', 'competition', "TEXT DEFAULT 'classic'");
ensureColumn('races', 'category', 'INTEGER');
ensureColumn('races', 'race_date', 'TEXT');
ensureColumn('races', 'venue', 'TEXT');
ensureColumn('athletes', 'transfer_listed', 'INTEGER DEFAULT 0');
ensureColumn('athletes', 'transfer_locked_until', 'INTEGER DEFAULT 0');
ensureColumn('teams', 'academy_pool', 'INTEGER DEFAULT 0');
ensureColumn('offers', 'last_proposer', "TEXT DEFAULT 'buyer'");
ensureColumn('offers', 'updated_at', 'INTEGER');
ensureColumn('offers', 'counter_count', 'INTEGER DEFAULT 0');
db.exec('UPDATE offers SET updated_at = created_at WHERE updated_at IS NULL');

export const get = (sql, ...params) => db.prepare(sql).get(...params);
export const all = (sql, ...params) => db.prepare(sql).all(...params);
export const run = (sql, ...params) => db.prepare(sql).run(...params);
export const tx = (fn) => db.transaction(fn)();
