import { financialOutlook } from './engine/economy.js';
import { individualStandings, athleteCompetitionResults } from './engine/individualStandings.js';
import { transferWindowOpen, assertTransferWindow, raceBelongsToTeam, teamCanEnterEvent, qualifiedTeamIds, worldChampionshipStandings } from './engine/competition.js';
import { notifyAcceptedCounterOffer } from './transferNotifications.js';
import 'dotenv/config';
import { serializeAthlete } from './serializers.js';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';
import { Server } from 'socket.io';
import { get, all, run, tx } from './db.js';
import * as W from './engine/world.js';
import * as RS from './raceService.js';
import {
  COUNTRIES, COUNTRY_BY_CODE, COUNTRY_CODES, DIVISIONS, DIVISION_RULES, RACE_TYPES, RACE_TYPE_LABELS, POINTS_TABLE, PURE_ATTRS,
  ATTR_LABELS, ATTR_FORMULAS, TRAITS, FACILITIES, facilityUpgradeCost, FACILITY_COST_MULTIPLIER, COURSE_KINDS, MAX_FOREIGN, RETENTION_RATE, SALARY_MONTHS_EVENTS,
  CATEGORIES, TRAINING_INTENSITIES, TRAINING_FOCUSES, TEAM_STATUSES, DEFAULT_TRAINING, VENUE_INFO, VENUE_NAMES,
  EVENT_COUNT, SEASON_WEEKS,
} from './engine/data.js';
import { fullName, ratingOf, computeSalary, computeValue, raceScore, normalizeTraining, teamStatuses } from './engine/athletes.js';
import { windInfo, normalizeCourse } from './engine/course.js';
import { formatTime, racePoints, racePrize } from './engine/race.js';
import { createRng, round1, clamp } from './engine/rng.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4500);
const MASTER_PASSWORD = process.env.MASTER_PASSWORD || 'biathlon';

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true, credentials: true } });
RS.setIo(io);

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const user = token ? get(`SELECT * FROM users WHERE token=?`, token) : null;
  if (!user) return res.status(401).json({ error: 'Non authentifié. Reconnectez-vous avec le mot de passe maître.' });
  req.user = user;
  next();
}

const wrap = (fn) => (req, res) => {
  try {
    const out = fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (err) {
    if (!res.headersSent) res.status(400).json({ error: err.message || 'Erreur serveur' });
    else console.error(err);
  }
};

const now = () => Date.now();
function getGameOr404(id) {
  const game = W.getGame(id);
  if (!game) throw new Error('Partie introuvable.');
  return game;
}
function membership(gameId, userId) {
  return get(`SELECT * FROM members WHERE game_id=? AND user_id=?`, gameId, userId);
}
function requireMember(gameId, user) {
  const m = membership(gameId, user.id);
  if (!m) throw new Error('Vous n’êtes pas membre de cette partie.');
  return m;
}
function requireTeam(gameId, user) {
  const m = requireMember(gameId, user);
  if (!m.team_id) throw new Error('Choisissez d’abord une équipe.');
  const team = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, m.team_id));
  return { member: m, team };
}
function requireOwner(gameId, user) {
  const game = getGameOr404(gameId);
  if (game.owner_id !== user.id) throw new Error('Seul le créateur de la partie peut effectuer cette action.');
  return game;
}

function broadcast(gameId, event, payload) {
  io.to(`game:${gameId}`).emit(event, payload);
}

// ---------------------------------------------------------------------------
// Sérialisation
// ---------------------------------------------------------------------------

function parseHistoryRow(row) {
  let attrs = {};
  try { attrs = JSON.parse(row.attrs || '{}'); } catch { attrs = {}; }
  return {
    id: row.id,
    athleteId: row.athlete_id,
    season: row.season,
    eventIndex: row.event_index,
    week: row.week,
    label: row.label || '',
    reason: row.reason || '',
    overall: round1(row.overall),
    attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, round1(attrs[k] ?? 0)])),
    form: round1(row.form),
    fatigue: round1(row.fatigue),
    morale: round1(row.morale),
    value: row.value,
    salary: row.salary,
    seasonPoints: round1(row.season_points),
    createdAt: row.created_at,
  };
}

function athleteTrainingHistory(gameId, athleteId, limit = 120) {
  return all(
    `SELECT * FROM training_history WHERE game_id=? AND athlete_id=? ORDER BY id DESC LIMIT ?`,
    gameId, athleteId, limit,
  ).reverse().map(parseHistoryRow);
}

function dateLabel(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function teamsInDivision(gameId, country, division) {
  return all(
    `SELECT t.id, t.name, t.short_name, t.country, t.division, t.budget, t.is_ai, u.name AS manager
     FROM teams t LEFT JOIN members m ON m.game_id=t.game_id AND m.team_id=t.id LEFT JOIN users u ON u.id=m.user_id
     WHERE t.game_id=? AND t.country=? AND t.division=? ORDER BY t.name`,
    gameId, country, division,
  );
}

function teamStandings(gameId, country, division) {
  return all(
    `SELECT t.id AS teamId, t.name, t.short_name AS shortName, t.country, t.division, t.is_ai AS isAi, u.name AS manager,
            s.played, s.points, s.wins, s.podiums
     FROM standings s JOIN teams t ON t.id=s.team_id LEFT JOIN members m ON m.game_id=t.game_id AND m.team_id=t.id
     LEFT JOIN users u ON u.id=m.user_id
     WHERE s.game_id=? AND s.country=? AND s.division=? ORDER BY s.points DESC, s.wins DESC, s.podiums DESC, t.name`,
    gameId, country, division,
  ).map((r, i) => ({ ...r, rank: i + 1, points: round1(r.points) }));
}

function eventOfRace(race) {
  const game = W.getGame(race.game_id);
  const calendar = W.worldOf(game).calendar;
  return calendar[race.event_index] || null;
}

function raceMeta(race, myTeamId, game) {
  const course = JSON.parse(race.course);
  const def = RACE_TYPES[race.type];
  const event = W.worldOf(game).calendar[race.event_index];
  const lineup = myTeamId ? get(`SELECT * FROM lineups WHERE race_id=? AND team_id=?`, race.id, myTeamId) : null;
  const results = race.results ? JSON.parse(race.results) : null;
  const host = COUNTRY_BY_CODE[race.country];
  const category = race.category || event?.category || 3;
  const catDef = CATEGORIES[category] || CATEGORIES[3];
  const venue = race.venue || event?.venue || event?.name || null;
  const raceDate = race.race_date || event?.dates?.[race.race_index] || event?.date || null;
  return {
    id: race.id,
    season: race.season,
    eventIndex: race.event_index,
    raceIndex: race.race_index,
    type: race.type,
    typeName: def.name,
    pack: !!def.pack,
    description: def.description,
    weight: race.weight ?? catDef.pointsMultiplier,
    pointsMultiplier: catDef.pointsMultiplier,
    category,
    categoryName: race.competition === 'world' ? 'Championnats du monde' : catDef.name,
    distance: def.distance,
    lapCount: course.lapCount || def.laps || 1,
    lapLen: course.lapLen || def.distance,
    startMode: def.startMode || 'mass',
    startInterval: def.startInterval || 0,
    penalty: course.penalty || { mode: def.penaltyMode || 'loop', loop: def.penaltyLoop || 0, seconds: def.penaltySeconds || 0 },
    country: race.country,
    competition: race.competition || 'classic',
    division: race.division,
    status: race.status,
    eventName: venue || `Étape ${race.event_index + 1}`,
    venue,
    raceDate,
    dateLabel: dateLabel(raceDate),
    eventKind: event?.kind,
    eventCategory: event?.category || category,
    eventPointsMultiplier: catDef.pointsMultiplier,
    hostCountry: event?.hostCountry,
    hostFlag: event?.hostFlag || COUNTRY_BY_CODE[event?.hostCountry]?.flag || host?.flag || '',
    courseInfo: {
      kind: course.kind,
      kindName: COURSE_KINDS[course.kind]?.name || course.kind,
      wind: windInfo(course.wind),
      temp: course.temp,
      snow: course.snow,
      lapCount: course.lapCount,
      lapLen: course.lapLen,
      penalty: course.penalty,
    },
    course,
    lineup: lineup ? { athleteIds: JSON.parse(lineup.athlete_ids), tactic: lineup.tactic } : null,
    results: results ? trimResults(results, myTeamId) : null,
    live: race.status === 'live' && RS.isRaceLive(race.id),
  };
}

function trimResults(results, myTeamId) {
  if (results.type === 'relay') {
    const rows = results.results.map((r) => ({ ...r, isMine: r.teamId === myTeamId }));
    const mine = rows.find((r) => r.isMine) || null;
    return { type: 'relay', results: rows, myTeamId, mine };
  }
  const allRows = results.results;
  // classement par équipe de la course
  const agg = new Map();
  for (const r of allRows) {
    if (!agg.has(r.teamId)) agg.set(r.teamId, { teamId: r.teamId, teamName: r.teamName, country: r.country, points: 0, prize: 0, bestRank: 999, athletes: [] });
    const a = agg.get(r.teamId);
    a.points += r.points;
    a.prize += r.prize;
    a.bestRank = Math.min(a.bestRank, r.rank);
    a.athletes.push({ athleteId: r.athleteId, name: r.name, rank: r.rank, time: r.time, gap: r.gap, gapLabel: r.gapLabel, misses: r.misses, points: r.points, prize: r.prize });
  }
  const teamRows = [...agg.values()].map((a) => ({ ...a, points: round1(a.points) })).sort((x, y) => y.points - x.points || x.bestRank - y.bestRank);
  teamRows.forEach((t, i) => (t.teamRank = i + 1));
  const kept = allRows.filter((r) => r.rank <= 10 || r.teamId === myTeamId).map((r) => ({ ...r, isMine: r.teamId === myTeamId }));
  const mine = teamRows.find((t) => t.teamId === myTeamId) || null;
  return { type: results.type, results: kept, teamStandings: teamRows, myTeamId, mine, totalAthletes: allRows.length };
}

function leagueSummary(gameId, user) {
  const teams = all(`SELECT DISTINCT country, division FROM standings WHERE game_id=? ORDER BY country, division`, gameId);
  const member = membership(gameId, user.id);
  const myTeam = member?.team_id ? get(`SELECT * FROM teams WHERE id=?`, member.team_id) : null;
  return teams.map((r) => {
    const c = COUNTRY_BY_CODE[r.country];
    return {
      country: r.country, countryName: c?.name, flag: c?.flag, division: r.division, label: DIVISION_RULES[r.division].label,
      isMine: !!(myTeam && myTeam.country === r.country && myTeam.division === r.division),
    };
  });
}

function stateFor(game, user) {
  const member = membership(game.id, user.id);
  const calendar = W.worldOf(game).calendar;
  if (game.phase === 'season') W.ensureStageRegistrations(game.id, game.season, game.current_event);
  let team = null;
  let roster = [];
  let league = null;
  let events = [];
  let sponsorOffers = [];
  let offers = { incoming: [], outgoing: [] };
  let news = [];
  let ownedIncomingOffers = [];
  let ownedLeagues = [];
  let myTeamId = null;
  let academy = null;
  const trainingHistory = {};

  if (member?.team_id) {
    const tRow = get(`SELECT * FROM teams WHERE id=?`, member.team_id);
    if (tRow) {
      const t = W.teamFromRow(tRow);
      myTeamId = t.id;
      const rules = DIVISION_RULES[t.division];
      const clockMs = W.gameClockMs(game);
      const athRows = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND retired=0 ORDER BY academy ASC, value DESC`, game.id, t.id);
      const allAth = athRows.map(W.athleteFromRow);
      const seniors = allAth.filter((a) => !a.academy);
      const activeSeniors = seniors.filter((a) => !a.transferListed);
      const statusMap = teamStatuses(allAth);
      const foreignCount = seniors.filter((a) => a.country !== t.country).length;
      const info = W.rosterInfo(game.id, t);
      team = {
        ...t,
        finances: financialOutlook(game.id, t),
        transferWindowOpen: transferWindowOpen(game),
        worldQualified: qualifiedTeamIds(game).includes(t.id),
        countryName: COUNTRY_BY_CODE[t.country]?.name,
        flag: COUNTRY_BY_CODE[t.country]?.flag,
        rules,
        rosterCount: activeSeniors.length,
        listedCount: seniors.length - activeSeniors.length,
        foreignCount,
        foreignMax: MAX_FOREIGN,
        rosterOk: info.ok,
        rosterMsg: info.msg,
        retentionRate: RETENTION_RATE,
        canClaimPhase: ['preseason', 'offseason'].includes(game.phase) || (game.phase === 'season' && game.season === 1 && game.current_event === 0),
      };
      roster = allAth.map((a) => ({
        ...serializeAthlete(a, { own: true, teamCountry: t.country, retentionFee: Math.round(a.value * RETENTION_RATE), status: statusMap.get(a.id), clockMs }),
        salary: a.salary,
      }));
      for (const a of allAth) trainingHistory[a.id] = athleteTrainingHistory(game.id, a.id, 40);
      league = { country: t.country, division: t.division, standings: teamStandings(game.id, t.country, t.division) };
      const myRaces = all(
        `SELECT * FROM races WHERE game_id=? AND season=? AND ((country=? AND division=?) OR competition='world') ORDER BY event_index, race_index`,
        game.id, game.season, t.country, t.division,
      ).filter((race) => raceBelongsToTeam(game, race, t));
      const rosterIds = new Set(seniors.map((a) => a.id));
      const startedEvents = new Set(all(
        `SELECT DISTINCT event_index FROM races WHERE game_id=? AND season=? AND status != 'pending'`,
        game.id, game.season,
      ).map((r) => r.event_index));
      events = calendar.map((ev) => {
        const def = CATEGORIES[ev.category || 3] || CATEGORIES[3];
        const rawReg = W.getStageRegistration(game.id, game.season, ev.index, t.id);
        const regIds = Array.isArray(rawReg) ? rawReg.filter((id) => rosterIds.has(id)) : [];
        const evRaces = myRaces.filter((r) => r.event_index === ev.index);
        const evDates = ev.dates || [];
        const date = ev.date || evDates[0] || null;
        const endDate = ev.endDate || evDates[evDates.length - 1] || date;
        let sprintAthleteIds = null;
        const sprintRow = evRaces.find((r) => r.type === 'sprint' && r.status === 'finished' && r.season === game.season);
        if (sprintRow?.results) {
          try {
            const sr = JSON.parse(sprintRow.results);
            sprintAthleteIds = [...new Set((sr.results || []).map((r) => r.athleteId).filter(Boolean))];
          } catch { sprintAthleteIds = null; }
        }
        return {
          index: ev.index,
          competition: ev.competition || 'classic',
          rest: ev.competition === 'world' && (!teamCanEnterEvent(game, ev, t) || !evRaces.length),
          name: ev.name,
          venue: ev.venue || ev.name,
          hostCountry: ev.hostCountry,
          hostName: ev.hostName || COUNTRY_BY_CODE[ev.hostCountry]?.name,
          hostFlag: ev.hostFlag || COUNTRY_BY_CODE[ev.hostCountry]?.flag,
          kind: ev.kind,
          kindName: COURSE_KINDS[ev.kind]?.name,
          category: ev.category || 3,
          categoryName: ev.competition === 'world' ? 'Championnats du monde' : def.name,
          pointsMultiplier: def.pointsMultiplier,
          categoryDesc: def.desc,
          week: ev.week,
          weekLabel: ev.week != null ? `Semaine ${ev.week + 1}` : null,
          dates: evDates,
          date,
          endDate,
          dateLabel: dateLabel(date),
          endDateLabel: dateLabel(endDate),
          isCurrent: game.phase === 'season' && ev.index === game.current_event,
          done: (ev.competition === 'world' && !evRaces.length && ev.index < game.current_event) || evRaces.length > 0 && evRaces.every((r) => r.status === 'finished'),
          sprintAthleteIds,
          registration: {
            registered: regIds.length > 0,
            athleteIds: regIds,
            minAthletes: 1,
            maxAthletes: rules.max,
            locked: !teamCanEnterEvent(game, ev, t) || !evRaces.length || W.stageRegistrationLocked(game, ev.index),
            started: startedEvents.has(ev.index),
          },
          races: evRaces.map((r) => raceMeta(r, t.id, game)),
        };
      });
      const offerSeason = game.phase === 'offseason' ? game.season + 1 : game.season;
      sponsorOffers = all(`SELECT * FROM sponsors WHERE game_id=? AND team_id=? AND season=? ORDER BY signed DESC, fixed DESC`, game.id, t.id, offerSeason)
        .map((s) => ({
          id: s.id, name: s.name, tier: s.tier, fixed: s.fixed, bonusWin: s.bonus_win, bonusPodium: s.bonus_podium, bonusPoint: s.bonus_point, signed: s.signed,
        }));
      const offerRows = all(
        `SELECT o.*, a.first_name, a.last_name, a.country, a.age, a.value, a.salary, a.attrs, a.hidden, a.character, a.potentials, a.academy, a.form, a.fatigue, a.conf_short, a.conf_long, a.team_conf, a.morale, a.season_points, a.season_races, a.career_races, a.career_points, a.retained, a.retired, a.transfer_listed, a.transfer_locked_until,
                ft.name AS from_name, tt.name AS to_name
         FROM offers o JOIN athletes a ON a.id=o.athlete_id
         LEFT JOIN teams ft ON ft.id=o.from_team_id LEFT JOIN teams tt ON tt.id=o.to_team_id
         WHERE o.game_id=? AND o.status='pending' AND (o.from_team_id=? OR o.to_team_id=?) ORDER BY o.updated_at DESC, o.created_at DESC`,
        game.id, t.id, t.id,
      );
      const mapOffer = (o) => {
        const ath = W.athleteFromRow({ ...o, id: o.athlete_id, team_id: o.from_team_id, game_id: game.id });
        return {
          id: o.id, athleteId: o.athlete_id, athlete: serializeAthlete(ath, { own: o.from_team_id === t.id, teamCountry: t.country }),
          fromTeamId: o.from_team_id, fromTeamName: o.from_name, toTeamId: o.to_team_id, toTeamName: o.to_name,
          amount: o.amount, season: o.season, createdAt: o.created_at, updatedAt: o.updated_at || o.created_at, kind: o.kind,
          status: o.status,
          lastProposer: o.last_proposer || 'buyer',
          counterCount: o.counter_count || 0,
          maxCounters: W.MAX_OFFER_COUNTERS,
          iAmSeller: o.from_team_id === t.id, iAmBuyer: o.to_team_id === t.id,
          canRespond: o.from_team_id === t.id && (o.last_proposer || 'buyer') === 'buyer',
          canAcceptCounter: o.to_team_id === t.id && o.last_proposer === 'seller',
          canCounter:
            ((o.from_team_id === t.id && (o.last_proposer || 'buyer') === 'buyer') || (o.to_team_id === t.id && o.last_proposer === 'seller'))
            && (o.counter_count || 0) < W.MAX_OFFER_COUNTERS,
        };
      };
      const mapped = offerRows.map(mapOffer);
      offers = {
        incoming: mapped.filter((o) => o.iAmSeller),
        outgoing: mapped.filter((o) => o.iAmBuyer),
      };
      news = all(`SELECT * FROM news WHERE game_id=? AND team_id=? ORDER BY created_at DESC LIMIT 40`, game.id, t.id);
      const pool = W.getAcademyPool(game.id, t.id);
      academy = {
        level: t.infra.academy,
        capacity: W.academyCapacity(t.infra.academy),
        count: W.academyProspectCount(game.id, t.id),
        recruitCost: 30000,
        pool,
        prospects: roster.filter((a) => a.academy),
      };
    }
  }

  // Bourse d'offres reçues pour mes joueurs : toutes les offres où je suis vendeur (déjà dans offers.incoming)

  const history = JSON.parse(game.history || '[]');
  return {
    serverTime: now(),
    user: { id: user.id, name: user.name },
    game: {
      id: game.id, code: game.code, name: game.name, ownerId: game.owner_id, isOwner: game.owner_id === user.id,
      season: game.season, phase: game.phase, currentEvent: game.current_event, eventCount: calendar.length,
      createdAt: game.created_at, isMember: !!member, clockMs: W.gameClockMs(game),
    },
    team,
    roster,
    league,
    events,
    sponsors: sponsorOffers,
    offers,
    news,
    academy,
    worldChampionship: worldChampionshipStandings(game),
    trainingHistory,
    history,
    leagues: leagueSummary(game.id, user),
    meta: {
      raceTypes: RACE_TYPES,
      divisions: DIVISIONS.map((d) => ({ division: d, ...DIVISION_RULES[d] })),
      maxForeign: MAX_FOREIGN,
      salaryMonthsEvents: calendar.length === 30 ? [9, 19, 29] : SALARY_MONTHS_EVENTS,
      eventCount: calendar.length,
      categories: CATEGORIES,
      trainingIntensities: TRAINING_INTENSITIES,
      trainingFocuses: TRAINING_FOCUSES,
      teamStatuses: TEAM_STATUSES,
      defaultTraining: DEFAULT_TRAINING,
      venueNames: VENUE_NAMES,
    },
  };
}

// ---------------------------------------------------------------------------
// Meta & auth
// ---------------------------------------------------------------------------
app.get('/api/meta', (req, res) => {
  res.json({
    countries: COUNTRIES.map((c) => ({ code: c.code, name: c.name, flag: c.flag })),
    divisions: DIVISIONS.map((d) => ({ division: d, ...DIVISION_RULES[d] })),
    pureAttrs: PURE_ATTRS,
    attrLabels: ATTR_LABELS,
    attrFormulas: ATTR_FORMULAS,
    raceTypes: Object.values(RACE_TYPES),
    traits: TRAITS,
    facilities: Object.fromEntries(Object.entries(FACILITIES).map(([key, def]) => [
      key,
      {
        ...def,
        upgradeCosts: Array.from({ length: def.max }, (_, level) => facilityUpgradeCost(def, level)),
      },
    ])),
    facilityCostMultiplier: FACILITY_COST_MULTIPLIER,
    courseKinds: COURSE_KINDS,
    maxForeign: MAX_FOREIGN,
    retentionRate: RETENTION_RATE,
    pointsTable: POINTS_TABLE,
    salaryMonthsEvents: SALARY_MONTHS_EVENTS,
    eventCount: EVENT_COUNT,
    seasonWeeks: SEASON_WEEKS,
    categories: CATEGORIES,
    trainingIntensities: TRAINING_INTENSITIES,
    trainingFocuses: TRAINING_FOCUSES,
    teamStatuses: TEAM_STATUSES,
    defaultTraining: DEFAULT_TRAINING,
    venueNames: VENUE_NAMES,
    venueInfo: VENUE_INFO,
    phases: { preseason: 'Pré-saison', season: 'Saison', offseason: 'Intersaison' },
  });
});

app.post('/api/auth/login', wrap((req, res) => {
  const { name, password } = req.body || {};
  const clean = String(name || '').trim();
  if (clean.length < 2 || clean.length > 24) throw new Error('Le nom de manager doit contenir entre 2 et 24 caractères.');
  if (!safeEqual(password ?? '', MASTER_PASSWORD)) {
    const e = new Error('Mot de passe maître incorrect.');
    e.status = 403;
    throw Object.assign(new Error('Mot de passe maître incorrect.'), { status: 403 });
  }
  const key = clean.toLowerCase();
  let user = get(`SELECT * FROM users WHERE name_key=?`, key);
  if (!user) {
    user = { id: randomUUID(), name: clean, name_key: key, token: randomBytes(24).toString('hex'), created_at: now() };
    run(`INSERT INTO users (id, name, name_key, token, created_at) VALUES (?,?,?,?,?)`, user.id, user.name, user.name_key, user.token, user.created_at);
  }
  res.json({ token: user.token, user: { id: user.id, name: user.name } });
}));

app.get('/api/me', auth, (req, res) => {
  res.json({ user: { id: req.user.id, name: req.user.name } });
});

// ---------------------------------------------------------------------------
// Parties
// ---------------------------------------------------------------------------
function gameSummary(g, userId) {
  const players = all(
    `SELECT m.user_id, m.team_id, u.name AS uname, t.name AS tname, t.country, t.division
     FROM members m JOIN users u ON u.id=m.user_id LEFT JOIN teams t ON t.id=m.team_id WHERE m.game_id=? ORDER BY m.joined_at`,
    g.id,
  );
  return {
    id: g.id, code: g.code, name: g.name, ownerId: g.owner_id, season: g.season, phase: g.phase, currentEvent: g.current_event,
    createdAt: g.created_at, eventCount: W.worldOf(g).calendar.length,
    players: players.map((p) => ({ userId: p.user_id, name: p.uname, teamId: p.team_id, teamName: p.tname, country: p.country, division: p.division })),
    myTeam: players.find((p) => p.userId === userId) || null,
    isOwner: g.owner_id === userId,
    playerCount: players.filter((p) => p.team_id).length,
  };
}

app.get('/api/games', auth, wrap((req, res) => {
  const games = all(`SELECT * FROM games ORDER BY created_at DESC LIMIT 60`);
  res.json({ games: games.map((g) => gameSummary(g, req.user.id)) });
}));

app.post('/api/games', auth, wrap((req, res) => {
  const name = String(req.body?.name || '').trim();
  if (name.length < 2 || name.length > 40) throw new Error('Le nom de la partie doit contenir entre 2 et 40 caractères.');
  const game = W.createGame({ name, ownerId: req.user.id });
  run(`INSERT INTO members (game_id, user_id, team_id, joined_at) VALUES (?,?,NULL,?)`, game.id, req.user.id, now());
  res.json({ game: gameSummary(game, req.user.id) });
}));

app.post('/api/games/join', auth, wrap((req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const game = get(`SELECT * FROM games WHERE code=?`, code);
  if (!game) throw new Error('Aucune partie ne correspond à ce code.');
  const existing = membership(game.id, req.user.id);
  if (!existing) {
    run(`INSERT INTO members (game_id, user_id, team_id, joined_at) VALUES (?,?,NULL,?)`, game.id, req.user.id, now());
  }
  res.json({ game: gameSummary(game, req.user.id) });
}));

app.get('/api/games/:id', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  res.json({ game: gameSummary(game, req.user.id) });
}));

// Suppression d'une partie créée par soi-même (cascade sur toutes les données de la partie).
app.delete('/api/games/:id', auth, wrap((req, res) => {
  const game = requireOwner(req.params.id, req.user);
  const stoppedLive = RS.discardLiveRaces(game.id);
  W.deleteGameData(game.id);
  broadcast(game.id, 'game:deleted', { gameId: game.id });
  io.in(`game:${game.id}`).socketsLeave(`game:${game.id}`);
  res.json({ ok: true, gameId: game.id, stoppedLive });
}));

app.get('/api/games/:id/teams', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  requireMember(game.id, req.user);
  const rows = all(
    `SELECT t.id, t.name, t.short_name, t.city, t.country, t.division, t.reputation, t.last_points, t.budget, m.user_id, u.name AS manager,
            (SELECT COUNT(*) FROM athletes a WHERE a.team_id=t.id AND a.academy=0 AND a.retired=0) AS roster_count,
            (SELECT COALESCE(SUM(a.value),0) FROM athletes a WHERE a.team_id=t.id AND a.academy=0 AND a.retired=0) AS squad_value
     FROM teams t LEFT JOIN members m ON m.game_id=t.game_id AND m.team_id=t.id LEFT JOIN users u ON u.id=m.user_id
     WHERE t.game_id=? ORDER BY t.country, t.division, t.slot`,
    game.id,
  );
  res.json({
    teams: rows.map((r) => ({
      id: r.id, name: r.name, shortName: r.short_name, city: r.city, country: r.country, countryName: COUNTRY_BY_CODE[r.country]?.name,
      flag: COUNTRY_BY_CODE[r.country]?.flag, division: r.division, reputation: r.reputation, lastPoints: round1(r.last_points || 0),
      budget: r.budget, claimedBy: r.manager || null, claimed: !!r.user_id, isMine: r.user_id === req.user.id, rosterCount: r.roster_count, squadValue: r.squad_value,
    })),
    phase: game.phase, season: game.season, currentEvent: game.current_event, canClaim: ['preseason', 'offseason'].includes(game.phase) || (game.phase === 'season' && game.season === 1 && game.current_event === 0),
  });
}));

app.post('/api/games/:id/claim', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const member = requireMember(game.id, req.user);
  if (member.team_id) throw new Error('Vous managez déjà une équipe dans cette partie.');
  const allowed = ['preseason', 'offseason'].includes(game.phase) || (game.phase === 'season' && game.season === 1 && game.current_event === 0);
  if (!allowed) throw new Error('Les équipes ne peuvent être rejointes qu’avant le début de la saison.');
  const team = get(`SELECT * FROM teams WHERE id=? AND game_id=?`, req.body?.teamId, game.id);
  if (!team) throw new Error('Équipe introuvable.');
  const taken = get(`SELECT * FROM members WHERE game_id=? AND team_id=?`, game.id, team.id);
  if (taken) throw new Error('Cette équipe est déjà dirigée par un autre manager.');
  tx(() => {
    run(`UPDATE members SET team_id=? WHERE game_id=? AND user_id=?`, team.id, game.id, req.user.id);
    run(`UPDATE teams SET is_ai=0 WHERE id=?`, team.id);
    W.addNews(game.id, team.id, `👋 ${req.user.name} prend les rênes de ${team.name} (${DIVISION_RULES[team.division].label}, ${COUNTRY_BY_CODE[team.country]?.name}).`);
  });
  broadcast(game.id, 'game:update', { reason: 'claim' });
  res.json({ ok: true, teamId: team.id });
}));

// Ajoute des IA : toutes les équipes non humaines sont (re)confiées à l'IA
app.post('/api/games/:id/ai', auth, wrap((req, res) => {
  const game = requireOwner(req.params.id, req.user);
  const humans = W.humanTeamIds(game.id);
  const teams = all(`SELECT id FROM teams WHERE game_id=?`, game.id);
  let count = 0;
  for (const t of teams) {
    if (!humans.has(t.id)) {
      run(`UPDATE teams SET is_ai=1 WHERE id=?`, t.id);
      count++;
    }
  }
  res.json({ ok: true, aiTeams: count });
}));

app.get('/api/games/:id/state', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  requireMember(game.id, req.user);
  res.json(stateFor(game, req.user));
}));

app.get('/api/games/:id/athletes/:athleteId/history', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const member = requireMember(game.id, req.user);
  if (!member.team_id) throw new Error('Choisissez d’abord une équipe.');
  const athlete = get(
    `SELECT id, first_name, last_name FROM athletes WHERE id=? AND game_id=? AND team_id=? AND retired=0`,
    req.params.athleteId, game.id, member.team_id,
  );
  if (!athlete) throw new Error('Athlète introuvable dans votre effectif.');
  return {
    athleteId: athlete.id,
    athleteName: `${athlete.first_name} ${athlete.last_name}`,
    history: athleteTrainingHistory(game.id, athlete.id, 160),
  };
}));

app.get('/api/games/:id/athletes/:athleteId/results', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  requireMember(game.id, req.user);
  if (!get(`SELECT id FROM athletes WHERE game_id=? AND id=?`, game.id, req.params.athleteId)) throw new Error('Athlète introuvable.');
  const season = req.query.season == null ? game.season : Number(req.query.season);
  if (!Number.isInteger(season) || season < 1 || season > game.season) throw new Error('Saison invalide.');
  res.json(athleteCompetitionResults(game, req.params.athleteId, season));
}));

app.get('/api/games/:id/standings', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  requireMember(game.id, req.user);
  const member = membership(game.id, req.user.id);
  const myTeam = member?.team_id ? get(`SELECT * FROM teams WHERE id=?`, member.team_id) : null;
  const country = String(req.query.country || myTeam?.country || COUNTRY_CODES[0]);
  const division = Number(req.query.division || myTeam?.division || 1);
  if (!COUNTRY_BY_CODE[country] || !DIVISIONS.includes(division)) throw new Error('Ligue invalide.');
  res.json({
    country, division, label: `${DIVISION_RULES[division].label} – ${COUNTRY_BY_CODE[country].name}`,
    standings: teamStandings(game.id, country, division).map((r) => ({ ...r, isMine: !!(myTeam && myTeam.id === r.teamId) })),
    myTeamId: myTeam?.id || null,
  });
}));

app.get('/api/games/:id/scorers', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  requireMember(game.id, req.user);
  const member = membership(game.id, req.user.id);
  const myTeam = member?.team_id ? get(`SELECT * FROM teams WHERE id=?`, member.team_id) : null;
  const country = String(req.query.country || myTeam?.country || COUNTRY_CODES[0]);
  const division = Number(req.query.division || myTeam?.division || 1);
  const category = req.query.category == null ? null : Number(req.query.category);
  if (!COUNTRY_BY_CODE[country] || !DIVISIONS.includes(division)) throw new Error('Ligue invalide.');
  if (category != null && ![1, 2, 3].includes(category)) throw new Error('Catégorie invalide.');
  const rows = individualStandings(game.id, { season: game.season, country, division, category });
  res.json({
    category, scorers: rows.map((r) => ({ ...r, isMine: !!(myTeam && myTeam.id === r.teamId) })),
  });
}));

// ---------------------------------------------------------------------------
// Avancement de saison
// ---------------------------------------------------------------------------
app.post('/api/games/:id/advance', auth, wrap((req, res) => {
  const game = requireOwner(req.params.id, req.user);
  const action = req.body?.action;
  if (action === 'startSeason') {
    if (game.phase === 'preseason') W.startPreseason(game.id);
    else if (game.phase === 'offseason') W.startNextSeason(game.id);
    else throw new Error('La saison est déjà en cours.');
    broadcast(game.id, 'game:update', { reason: 'season-start' });
    return { ok: true };
  }
  if (action === 'simulateEvent') {
    const summary = RS.simulateEvent(game.id);
    broadcast(game.id, 'game:update', { reason: 'event-simulated', summary });
    return { ok: true, summary };
  }
  throw new Error('Action inconnue.');
}));

// ---------------------------------------------------------------------------
// Équipe : alignements, tactique, infrastructures, academy, sponsors, contrats
// ---------------------------------------------------------------------------
app.post('/api/games/:id/lineup', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const { raceId, athleteIds, tactic = 'balanced' } = req.body || {};
  const race = get(`SELECT * FROM races WHERE id=? AND game_id=?`, raceId, game.id);
  if (!race) throw new Error('Course introuvable.');
  if (race.season !== game.season || game.phase !== 'season') throw new Error('Cette course n’est pas dans la saison en cours.');
  if (race.event_index !== game.current_event) throw new Error('Vous ne pouvez composer que pour l’étape en cours.');
  if (!raceBelongsToTeam(game, race, team)) throw new Error('Votre équipe n’est pas qualifiée pour cette course.');
  if (race.status !== 'pending') throw new Error('Cette course a déjà commencé ou est terminée.');
  if (!['balanced', 'aggressive', 'cautious'].includes(tactic)) throw new Error('Tactique invalide.');
  const def = RACE_TYPES[race.type];
  const rules = DIVISION_RULES[team.division];
  const maxStarters = race.type === 'relay' ? 4 : rules.starters;
  const ids = Array.isArray(athleteIds) ? athleteIds : [];
  if (ids.length < 1 || ids.length > maxStarters) {
    throw new Error(race.type === 'relay' ? 'Un relais nécessite exactement 4 athlètes.' : `Cette course nécessite entre 1 et ${maxStarters} athlète(s) (${def.name}).`);
  }
  if (race.type === 'relay' && ids.length !== 4) throw new Error('Un relais nécessite exactement 4 athlètes.');
  if (new Set(ids).size !== ids.length) throw new Error('Un athlète ne peut être aligné qu’une seule fois.');
  if (race.type === 'mass') throw new Error('Le mass start est composé automatiquement des 30 meilleurs de l’étape.');
  const regIds = W.getStageRegistration(game.id, game.season, race.event_index, team.id) || [];
  for (const id of ids) {
    const row = get(`SELECT id, first_name, last_name, transfer_listed FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=0 AND retired=0`, id, game.id, team.id);
    if (!row) throw new Error('Athlète invalide dans votre sélection.');
    if (row.transfer_listed) throw new Error(`${row.first_name} ${row.last_name} est sur la liste des transferts et ne peut pas être aligné.`);
    if (!regIds.includes(id)) throw new Error('Cet athlète n’est pas inscrit à cette étape. Inscrivez-le d’abord auprès de l’étape.');
  }
  if (race.type === 'pursuit') {
    const sprint = get(
      `SELECT results FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=? AND type='sprint' AND status='finished' ORDER BY race_index LIMIT 1`,
      game.id, game.season, race.event_index, race.country, race.division,
    );
    if (!sprint || !sprint.results) throw new Error('La poursuite se court après le sprint de l’étape.');
    const sprintIds = new Set((JSON.parse(sprint.results).results || []).map((r) => r.athleteId));
    if (!ids.every((id) => sprintIds.has(id))) throw new Error('Seuls les athlètes ayant couru le sprint de l’étape peuvent disputer la poursuite.');
  }
  run(
    `INSERT INTO lineups (race_id, team_id, athlete_ids, tactic, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(race_id, team_id) DO UPDATE SET athlete_ids=excluded.athlete_ids, tactic=excluded.tactic, updated_at=excluded.updated_at`,
    race.id, team.id, JSON.stringify(ids), tactic, now(),
  );
  res.json({ ok: true, lineup: { athleteIds: ids, tactic } });
}));

app.post('/api/games/:id/lineup/auto', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const { raceId, tactic = 'balanced' } = req.body || {};
  const race = get(`SELECT * FROM races WHERE id=? AND game_id=?`, raceId, game.id);
  if (!race) throw new Error('Course introuvable.');
  if (race.season !== game.season || race.event_index !== game.current_event || game.phase !== 'season') throw new Error('Course non modifiable.');
  if (!raceBelongsToTeam(game, race, team)) throw new Error('Votre équipe n’est pas qualifiée pour cette course.');
  if (race.status !== 'pending') throw new Error('Cette course a déjà commencé ou est terminée.');
  if (race.type === 'mass') throw new Error('Le mass start est composé automatiquement des 30 meilleurs de l’étape.');
  W.ensureStageRegistrations(game.id, game.season, race.event_index);
  const regIds = W.getStageRegistration(game.id, game.season, race.event_index, team.id) || [];
  if (!regIds.length) throw new Error('Inscrivez d’abord votre équipe et vos athlètes à l’étape.');
  const allAth = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`, game.id, team.id).map(W.athleteFromRow);
  const byId = new Map(allAth.map((a) => [a.id, a]));
  let pool = regIds.map((id) => byId.get(id)).filter(Boolean);
  const required = race.type === 'relay' ? 4 : DIVISION_RULES[team.division].starters;
  if (race.type === 'pursuit') {
    const sprint = get(
      `SELECT results FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=? AND type='sprint' AND status='finished' ORDER BY race_index LIMIT 1`,
      game.id, game.season, race.event_index, race.country, race.division,
    );
    const sprintIds = sprint?.results ? new Set((JSON.parse(sprint.results).results || []).map((r) => r.athleteId)) : new Set();
    pool = pool.filter((a) => sprintIds.has(a.id));
  }
  if (pool.length < (race.type === 'relay' ? 4 : 1)) throw new Error('Aucun athlète éligible inscrit à l’étape.');
  if (race.type === 'relay' && pool.length < 4) throw new Error('Il faut 4 relayeurs inscrits à l’étape pour aligner un relais.');
  const course = JSON.parse(race.course);
  const event = W.worldOf(game).calendar[race.event_index];
  const selected = W.autoSelectAthletes(pool, race, Math.min(required, pool.length), course, { venue: race.venue || event?.venue }).map((a) => a.id);
  run(
    `INSERT INTO lineups (race_id, team_id, athlete_ids, tactic, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(race_id, team_id) DO UPDATE SET athlete_ids=excluded.athlete_ids, tactic=excluded.tactic, updated_at=excluded.updated_at`,
    race.id, team.id, JSON.stringify(selected), tactic, now(),
  );
  res.json({ ok: true, lineup: { athleteIds: selected, tactic } });
}));

// Inscriptions d'une équipe à une étape (1 à max athlètes ; liste vide = désinscription).
app.post('/api/games/:id/registration', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const eventIndex = Number(req.body?.eventIndex);
  const calendar = W.worldOf(game).calendar || [];
  const event = calendar[eventIndex];
  if (!event) throw new Error('Étape introuvable.');
  if (!teamCanEnterEvent(game, event, team)) throw new Error('Cette étape est réservée aux champions nationaux de D1 de la saison précédente.');
  if (W.stageRegistrationLocked(game, eventIndex)) throw new Error('Les inscriptions à cette étape sont closes.');
  const raw = req.body?.athleteIds;
  if (!Array.isArray(raw)) throw new Error('Liste d’athlètes invalide.');
  const ids = [...new Set(raw.filter((id) => typeof id === 'string'))];
  const rules = DIVISION_RULES[team.division];
  if (ids.length > rules.max) throw new Error(`Vous pouvez inscrire au maximum ${rules.max} athlètes à une étape.`);
  for (const id of ids) {
    const row = get(`SELECT id, first_name, last_name, transfer_listed FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=0 AND retired=0`, id, game.id, team.id);
    if (!row) throw new Error('Athlète invalide dans votre liste d’inscription.');
    if (row.transfer_listed) throw new Error(`${row.first_name} ${row.last_name} est sur la liste des transferts et ne peut pas être inscrit.`);
  }
  W.setStageRegistration(game.id, game.season, eventIndex, team.id, ids);
  if (ids.length) W.addNews(game.id, team.id, `📝 Inscription à l’étape ${event.name} : ${ids.length} athlète(s).`);
  res.json({
    ok: true,
    registration: { eventIndex, registered: ids.length > 0, athleteIds: ids, minAthletes: 1, maxAthletes: rules.max },
  });
}));

// Plan d'entraînement individuel d'un ou plusieurs athlètes (séparé des infrastructures du club).
app.post('/api/games/:id/training', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const updates = Array.isArray(req.body?.athletes)
    ? req.body.athletes
    : [{ athleteId: req.body?.athleteId, intensity: req.body?.intensity, focus: req.body?.focus }];
  if (!updates.length) throw new Error('Aucun athlète à entraîner.');
  const seen = new Set();
  const saved = [];
  for (const u of updates) {
    const athleteId = u?.athleteId;
    if (!athleteId || seen.has(athleteId)) continue;
    seen.add(athleteId);
    const row = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND team_id=? AND retired=0`, athleteId, game.id, team.id);
    if (!row) throw new Error('Athlète introuvable dans votre effectif.');
    const a = W.athleteFromRow(row);
    if (u.intensity != null) {
      const level = Number(u.intensity);
      if (![0, 1, 2].includes(level)) throw new Error('Intensité d’entraînement invalide.');
      a.training = { ...a.training, intensity: level };
    }
    if (u.focus != null) {
      if (!TRAINING_FOCUSES[u.focus]) throw new Error('Axe d’entraînement invalide.');
      a.training = { ...a.training, focus: u.focus };
    }
    saved.push({ athleteId, training: normalizeTraining(a.training, 1), a });
  }
  tx(() => {
    for (const { a } of saved) W.saveAthleteState(a);
  });
  res.json({ ok: true, trained: saved.map((s) => ({ athleteId: s.athleteId, training: s.training })) });
}));

app.post('/api/games/:id/facilities/upgrade', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const key = req.body?.key;
  const def = FACILITIES[key];
  if (!def) throw new Error('Infrastructure inconnue.');
  const level = team.infra[key] ?? 0;
  if (level >= def.max) throw new Error('Niveau maximum atteint.');
  const cost = facilityUpgradeCost(def, level);
  if (team.budget < cost) throw new Error(`Budget insuffisant : il faut ${cost.toLocaleString('fr-FR')} €.`);
  const newLevel = level + 1;
  tx(() => {
    run(`UPDATE teams SET budget=budget-?, infra=? WHERE id=?`, cost, JSON.stringify({ ...team.infra, [key]: newLevel }), team.id);
    W.addNews(game.id, team.id, `${def.icon} ${def.name} ${level === 0 ? 'construit' : `amélioré au niveau ${newLevel}`} pour ${cost.toLocaleString('fr-FR')} €.`);
    if (key === 'academy') {
      // Construction / amélioration du réseau de détection : de nouveaux talents
      // deviennent disponibles au recrutement dans le pool (sans générer de jeunes gratuits).
      const poolCap = W.academyPoolCap(newLevel);
      const bonus = level === 0 ? Math.min(2, poolCap) : 1;
      W.setAcademyPool(game.id, team.id, Math.min(poolCap, W.getAcademyPool(game.id, team.id) + bonus));
    }
  });
  res.json({ ok: true, key, level: newLevel, cost });
}));

app.post('/api/games/:id/academy/recruit', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const level = team.infra.academy;
  if (level < 1) throw new Error('Construisez d’abord l’Academy (150 000 €).');
  const capacity = W.academyCapacity(level);
  const count = W.academyProspectCount(game.id, team.id);
  if (count >= capacity) throw new Error(`Capacité de l’academy atteinte (${count}/${capacity}). Améliorez-la pour accueillir plus de jeunes.`);
  const pool = W.getAcademyPool(game.id, team.id);
  if (pool <= 0) throw new Error('Aucun jeune talent n’est disponible au recrutement pour le moment. De nouveaux talents arrivent au fil de la saison.');
  const cost = 30000;
  if (team.budget < cost) throw new Error('Budget insuffisant (30 000 €).');
  const rng = createRng(game.seed + Date.now() + Math.floor(Math.random() * 1e6));
  let youthName = '';
  tx(() => {
    run(`UPDATE teams SET budget=budget-? WHERE id=?`, cost, team.id);
    W.setAcademyPool(game.id, team.id, Math.max(0, pool - 1));
    const ids = W.generateProspects(game.id, team, rng, 1);
    const row = get(`SELECT * FROM athletes WHERE id=?`, ids[0]);
    youthName = `${row.first_name} ${row.last_name}`;
    W.addNews(game.id, team.id, `🎓 Nouveau jeune recruté à l’academy : ${youthName} (${row.age} ans).`);
  });
  res.json({ ok: true, message: `🎓 ${youthName} rejoint votre academy (${W.getAcademyPool(game.id, team.id)} talent(s) encore disponible(s) au recrutement).` });
}));

app.post('/api/games/:id/academy/promote', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  assertTransferWindow(game);
  const { team } = requireTeam(game.id, req.user);
  const youthCount = W.academyProspectCount(game.id, team.id);
  if (!req.body?.athleteId || youthCount === 0) {
    throw new Error('Aucun jeune disponible à la promotion dans votre academy. Recrutez d’abord un jeune talent détecté (s’il y en a en pool) avant de le promouvoir.');
  }
  const row = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=1 AND retired=0`, req.body.athleteId, game.id, team.id);
  if (!row) throw new Error('Aucun jeune disponible à la promotion avec cet identifiant dans votre academy.');
  const info = W.rosterInfo(game.id, team);
  if (info.count >= DIVISION_RULES[team.division].max) throw new Error('Effectif professionnel plein.');
  const a = W.athleteFromRow(row);
  if (a.country !== team.country && info.foreign >= MAX_FOREIGN) throw new Error(`Limite de ${MAX_FOREIGN} coureurs étrangers atteinte.`);
  a.academy = 0;
  a.retained = 1;
  a.value = computeValue(a);
  a.salary = computeSalary(a.value);
  a.teamId = team.id;
  W.applyTransferLock(a, W.gameClockMs(game));
  W.saveAthleteState(a);
  W.addNews(game.id, team.id, `🎓 ${a.firstName} ${a.lastName} intègre l’équipe première !`);
  res.json({ ok: true, message: `${a.firstName} ${a.lastName} intègre l’équipe première (inscriptible sur la liste des transferts dans 2 mois de temps de jeu).` });
}));

app.post('/api/games/:id/sponsor', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const sponsor = W.signSponsor(game.id, team, req.body?.offerId);
  W.addNews(game.id, team.id, `🤝 Nouveau sponsor : ${sponsor.name} – ${sponsor.fixed.toLocaleString('fr-FR')} € fixes + primes de résultats.`);
  res.json({ ok: true, sponsor });
}));

app.post('/api/games/:id/retain', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  if (game.phase !== 'offseason') throw new Error('La conservation des athlètes se fait à l’intersaison.');
  const row = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=0 AND retired=0`, req.body?.athleteId, game.id, team.id);
  if (!row) throw new Error('Athlète introuvable.');
  const a = W.athleteFromRow(row);
  if (a.retained) throw new Error('Cet athlète est déjà conservé.');
  const fee = Math.round(a.value * RETENTION_RATE);
  if (team.budget < fee) throw new Error(`Budget insuffisant pour conserver ${fullName(a)} (${fee.toLocaleString('fr-FR')} € requis).`);
  tx(() => {
    run(`UPDATE teams SET budget=budget-? WHERE id=?`, fee, team.id);
    a.retained = 1;
    W.saveAthleteState(a);
    W.addNews(game.id, team.id, `✍️ ${fullName(a)} conservé pour la saison suivante (prime de ${fee.toLocaleString('fr-FR')} €).`);
  });
  res.json({ ok: true, fee });
}));

app.post('/api/games/:id/release', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  if (game.phase !== 'offseason') throw new Error('La libération d’un athlète se fait à l’intersaison.');
  const row = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=0 AND retired=0`, req.body?.athleteId, game.id, team.id);
  if (!row) throw new Error('Athlète introuvable.');
  const a = W.athleteFromRow(row);
  tx(() => {
    a.teamId = null;
    a.retained = 0;
    a.transferListed = false;
    W.saveAthleteState(a);
    W.addNews(game.id, team.id, `👋 ${fullName(a)} libéré et placé sur le marché des agents libres.`);
  });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------------------
// Marché des transferts
// ---------------------------------------------------------------------------
app.get('/api/games/:id/market', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const { country, division, q, free, sort = 'value_desc', page = '1', foreign } = req.query;
  const windowOpen = ['preseason', 'offseason'].includes(game.phase);
  const midSeason = game.phase === 'season';
  const where = [`a.game_id=?`, `a.retired=0`, `a.academy=0`, `(a.team_id IS NULL OR a.team_id<>?)`];
  const params = [game.id, team.id];
  if (!windowOpen) where.push('0=1');
  if (country) { where.push(`a.country=?`); params.push(String(country)); }
  if (division) { where.push(`t.division=?`); params.push(Number(division)); }
  if (q) { where.push(`(a.first_name LIKE ? OR a.last_name LIKE ? OR t.name LIKE ?)`); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (free === '1') where.push(`a.team_id IS NULL`);
  if (foreign === '0') { where.push(`a.country=?`); params.push(team.country); }
  const order = { value_desc: 'a.value DESC', value_asc: 'a.value ASC', age_asc: 'a.age ASC', points_desc: 'a.season_points DESC', salary_asc: 'a.salary ASC' }[sort] || 'a.value DESC';
  const pageN = Math.max(1, Number(page) || 1);
  const limit = 30;
  const total = get(`SELECT COUNT(*) c FROM athletes a LEFT JOIN teams t ON t.id=a.team_id WHERE ${where.join(' AND ')}`, ...params).c;
  const rows = all(
    `SELECT a.*, t.name AS team_name, t.division AS team_division, t.country AS team_country, m.user_id AS owner_user
     FROM athletes a LEFT JOIN teams t ON t.id=a.team_id LEFT JOIN members m ON m.game_id=t.game_id AND m.team_id=t.id
     WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`,
    ...params, limit, (pageN - 1) * limit,
  );
  const seniors = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id);
  const activeSeniors = seniors.filter((s) => !s.transfer_listed);
  const clockMs = W.gameClockMs(game);
  const items = rows.map((r) => {
    const a = W.athleteFromRow(r);
    return {
      ...serializeAthlete(a, { own: false, teamCountry: team.country, clockMs }),
      teamId: r.team_id, teamName: r.team_name || null, teamDivision: r.team_division || null, isFree: !r.team_id,
      ownedByHuman: !!r.owner_user, foreignForMe: r.country !== team.country,
      transferListed: !!r.transfer_listed,
      transferLockedUntil: r.transfer_locked_until || 0,
      transferLockRemainingMs: Math.max(0, (r.transfer_locked_until || 0) - clockMs),
    };
  });
  res.json({
    items, total, page: pageN, limit, pages: Math.max(1, Math.ceil(total / limit)),
    myTeam: { id: team.id, name: team.name, budget: team.budget, country: team.country, division: team.division, rosterCount: activeSeniors.length, listedCount: seniors.length - activeSeniors.length, rosterMax: DIVISION_RULES[team.division].max, foreignCount: seniors.filter((s) => s.country !== team.country).length, foreignMax: MAX_FOREIGN },
    canTransfer: windowOpen, windowOpen, midSeason, phase: game.phase,
  });
}));

// Liste des transferts : un athlète de son effectif peut être listé / retiré,
// à l’intersaison, pour libérer une place ou attirer des offres.
app.post('/api/games/:id/market/list', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const athleteId = req.body?.athleteId;
  let listed;
  let aiOffers = [];
  tx(() => {
    listed = W.setAthleteTransferListed(game.id, team, athleteId, true, { game, at: W.gameClockMs(game) });
    aiOffers = W.generateAiTransferOffers(game.id, team, listed);
    W.addNews(game.id, team.id, `📋 ${fullName(listed)} placé sur la liste des transferts.`);
  });
  broadcast(game.id, 'game:update', { reason: 'transfer-list' });
  const offerMsg = aiOffers.length
    ? ` ${aiOffers.length} club${aiOffers.length > 1 ? 's' : ''} IA ${aiOffers.length > 1 ? 'ont' : 'a'} déjà fait une offre.`
    : '';
  res.json({
    ok: true, athleteId, listed: true, aiOffers,
    message: `${fullName(listed)} est sur la liste des transferts.${offerMsg}`,
  });
}));

app.post('/api/games/:id/market/unlist', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const athleteId = req.body?.athleteId;
  let unlisted;
  tx(() => {
    unlisted = W.setAthleteTransferListed(game.id, team, athleteId, false, { game, at: W.gameClockMs(game) });
    W.addNews(game.id, team.id, `📋 ${fullName(unlisted)} retiré de la liste des transferts.`);
  });
  broadcast(game.id, 'game:update', { reason: 'transfer-list' });
  res.json({ ok: true, athleteId, listed: false, message: `${fullName(unlisted)} n’est plus sur la liste des transferts (il peut courir, mais ne pourra pas être relisté avant 2 mois de temps de jeu).` });
}));

app.post('/api/games/:id/market/offer', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  assertTransferWindow(game);
  const { team } = requireTeam(game.id, req.user);
  const amount = Math.round(Number(req.body?.amount));
  const row = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND retired=0 AND academy=0`, req.body?.athleteId, game.id);
  if (!row) throw new Error('Athlète introuvable.');
  if (row.team_id === team.id) throw new Error('Cet athlète appartient déjà à votre équipe.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide.');
  const a = W.athleteFromRow(row);
  if (amount < a.value) throw new Error(`Le montant minimum est la valeur de l’athlète : ${a.value.toLocaleString('fr-FR')} €.`);
  if (team.budget < amount) throw new Error(`Budget insuffisant : vous avez ${team.budget.toLocaleString('fr-FR')} €.`);
  const myRoster = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id);
  const myActive = myRoster.filter((x) => !x.transfer_listed);
  if (myActive.length >= DIVISION_RULES[team.division].max) throw new Error(`Effectif plein : maximum ${DIVISION_RULES[team.division].max} athlètes actifs en ${DIVISION_RULES[team.division].label}.`);
  const foreignCount = myRoster.filter((x) => x.country !== team.country).length;
  if (a.country !== team.country && foreignCount >= MAX_FOREIGN) throw new Error(`Limite de ${MAX_FOREIGN} coureurs étrangers atteinte.`);

  // Agent libre : signature immédiate
  if (!row.team_id) {
    tx(() => {
      run(`UPDATE teams SET budget=budget-? WHERE id=?`, amount, team.id);
      a.teamId = team.id;
      a.retained = 1;
      a.transferListed = false;
      W.applyTransferLock(a, W.gameClockMs(game));
      W.saveAthleteState(a);
      run(`UPDATE offers SET status='expired' WHERE game_id=? AND athlete_id=? AND status='pending'`, game.id, a.id);
      W.addNews(game.id, team.id, `✍️ Signature de l’agent libre ${fullName(a)} pour ${amount.toLocaleString('fr-FR')} €.`);
    });
    broadcast(game.id, 'game:update', { reason: 'transfer' });
    return { ok: true, accepted: true, pending: false, message: `${fullName(a)} rejoint votre équipe pour ${amount.toLocaleString('fr-FR')} € !` };
  }

  const seller = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, row.team_id));
  const sellerIsHuman = W.isHumanTeam(game.id, seller.id);
  const sellerRoster = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, seller.id);
  const sellerRules = DIVISION_RULES[seller.division];
  if (!sellerIsHuman && sellerRoster.length - 1 < sellerRules.min) {
    throw new Error(`${seller.name} refuse de vendre : son effectif passerait sous le minimum de ${sellerRules.min} athlètes.`);
  }

  const createdOffer = W.createTransferOffer(game, team, seller, a, amount);

  if (sellerIsHuman) {
    broadcast(game.id, 'game:update', { reason: 'offer' });
    return { ok: true, accepted: false, pending: true, offerId: createdOffer.id, message: `Offre de ${amount.toLocaleString('fr-FR')} € envoyée à ${seller.name} pour ${fullName(a)}. Le club peut accepter, refuser ou négocier.` };
  }

  // Club IA vendeur : répond immédiatement (accepte, contre-propose ou refuse) — négociation possible.
  const aiRes = W.aiRespondToTransferOffer(game, createdOffer.id);
  broadcast(game.id, 'game:update', { reason: aiRes.accepted ? 'transfer' : 'offer' });
  return { ...aiRes, offerId: createdOffer.id, pending: !aiRes.accepted && !aiRes.rejected };
}));

app.post('/api/games/:id/offers/:offerId/respond', auth, wrap((req, res) => {
  const game = getGameOr404(req.params.id);
  const { team } = requireTeam(game.id, req.user);
  const body = req.body || {};
  const decision = body.decision || (body.accept ? 'accept' : 'reject');
  const out = W.respondToTransferOffer(game, team, req.params.offerId, decision, body.amount);
  if (out.accepted) out.transferNotice = notifyAcceptedCounterOffer(game.id, req.params.offerId, io);
  broadcast(game.id, 'game:update', { reason: out.accepted ? 'transfer' : 'offer' });
  res.json(out);
}));

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
app.get('/api/races/:raceId/start-list', auth, wrap((req, res) => {
  const race = get(`SELECT * FROM races WHERE id=?`, req.params.raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGameOr404(race.game_id);
  if (!membership(game.id, req.user.id)) throw new Error('Vous n’êtes pas membre de cette partie.');
  if (race.status !== 'pending' || race.season !== game.season) return res.json({ ready: false, entrants: [], message: 'Cette course a déjà commencé.' });
  try { RS.assertRacePrerequisites(race); }
  catch (error) { return res.json({ ready: false, entrants: [], message: error.message }); }
  res.json({ ready: true, entrants: RS.raceStartList(race) });
}));

app.get('/api/races/:raceId', auth, wrap((req, res) => {
  const race = get(`SELECT * FROM races WHERE id=?`, req.params.raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGameOr404(race.game_id);
  const member = membership(game.id, req.user.id);
  if (!member) throw new Error('Vous n’êtes pas membre de cette partie.');
  const myTeamId = member.team_id || null;
  const meta = raceMeta(race, myTeamId, game);
  const liveInfo = RS.getLiveInfo(race.id, myTeamId);
  res.json({
    ...meta,
    gameId: race.game_id,
    course: normalizeCourse({ ...JSON.parse(race.course), venue: race.venue }, race.type),
    rawResults: liveInfo ? null : race.results ? JSON.parse(race.results) : null,
    liveInfo: liveInfo ? { t: liveInfo.snapshot.t, snap: liveInfo.snapshot, entrants: liveInfo.entrants, course: liveInfo.course, type: liveInfo.type, speed: liveInfo.speed, paused: liveInfo.paused, pauseVersion: liveInfo.pauseVersion } : null,
    myTeamId,
    isOwner: game.owner_id === req.user.id,
    eventName: eventOfRace(race)?.name,
    teamName: myTeamId ? get(`SELECT name FROM teams WHERE id=?`, myTeamId)?.name : null,
  });
}));

app.post('/api/races/:raceId/start', auth, wrap((req, res) => {
  const race = get(`SELECT * FROM races WHERE id=?`, req.params.raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGameOr404(race.game_id);
  const member = requireMember(game.id, req.user);
  const mode = req.body?.mode === 'live' ? 'live' : 'instant';
  const meta = raceMeta(race, member.team_id || null, game);
  let allowed = game.owner_id === req.user.id;
  if (!allowed && member.team_id) {
    const t = get(`SELECT * FROM teams WHERE id=?`, member.team_id);
    allowed = t && raceBelongsToTeam(game, race, t);
  }
  if (!allowed) throw new Error('Vous ne pouvez lancer que les courses de votre ligue.');
  if (race.status === 'live' && mode !== 'live') throw new Error('Cette course est en direct.');
  const out = RS.startRace({ raceId: race.id, mode });
  if (mode === 'instant' || out.result) {
    return { ok: true, live: false, result: out.result, advancement: out.advancement || null };
  }
  res.json({ ok: true, live: true, raceId: race.id, alreadyLive: out.alreadyLive, speed: out.speed || 1, paused: !!out.paused, pauseVersion: out.pauseVersion || 0 });
}));

app.post('/api/races/:raceId/pause', auth, wrap((req, res) => {
  const out = RS.applyPause({ raceId: req.params.raceId, userId: req.user.id, paused: req.body?.paused });
  if (!out.ok) throw new Error(out.error || 'Pause refusée.');
  return out;
}));

app.post('/api/races/:raceId/speed', auth, wrap((req, res) => {
  const race = get(`SELECT * FROM races WHERE id=?`, req.params.raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGameOr404(race.game_id);
  requireMember(game.id, req.user);
  const out = RS.applySpeed({ raceId: race.id, userId: req.user.id, speed: req.body?.speed, multiplier: req.body?.multiplier });
  if (!out.ok) throw new Error(out.error || 'Vitesse invalide.');
  return out;
}));

// ---------------------------------------------------------------------------
// Socket.IO
// ---------------------------------------------------------------------------
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  const user = token ? get(`SELECT * FROM users WHERE token=?`, token) : null;
  if (!user) return next(new Error('unauthorized'));
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.user.id}`);
  socket.on('game:join', ({ gameId } = {}) => {
    const m = membership(gameId, socket.user.id);
    if (m) socket.join(`game:${gameId}`);
  });
  socket.on('race:effort', (payload = {}) => {
    try {
      const r = RS.applyEffort({
        raceId: payload.raceId, userId: socket.user.id, athleteId: payload.athleteId,
        effort: payload.effort, effortMin: payload.effortMin, effortMax: payload.effortMax,
        min: payload.min, max: payload.max,
      });
      if (payload.reqId) socket.emit('race:effort:ack', { reqId: payload.reqId, ok: r.ok, error: r.error });
    } catch (err) {
      if (payload.reqId) socket.emit('race:effort:ack', { reqId: payload.reqId, ok: false, error: err.message });
    }
  });
  socket.on('race:shootSpeed', (payload = {}) => {
    try {
      const r = RS.applyShootSpeed({
        raceId: payload.raceId, userId: socket.user.id, athleteId: payload.athleteId,
        speed: payload.speed, shootSpeed: payload.shootSpeed,
      });
      if (payload.reqId) socket.emit('race:shootSpeed:ack', { reqId: payload.reqId, ok: r.ok, error: r.error });
    } catch (err) {
      if (payload.reqId) socket.emit('race:shootSpeed:ack', { reqId: payload.reqId, ok: false, error: err.message });
    }
  });
  socket.on('race:pause', (payload = {}) => {
    try {
      const out = RS.applyPause({ raceId: payload.raceId, userId: socket.user.id, paused: payload.paused });
      if (payload.reqId) socket.emit('race:pause:ack', { reqId: payload.reqId, raceId: payload.raceId, ...out });
    } catch (err) {
      if (payload.reqId) socket.emit('race:pause:ack', { reqId: payload.reqId, raceId: payload.raceId, ok: false, error: err.message });
    }
  });
  socket.on('race:speed', (payload = {}) => {
    try {
      const r = RS.applySpeed({
        raceId: payload.raceId, userId: socket.user.id, speed: payload.speed, multiplier: payload.multiplier,
      });
      if (payload.reqId) socket.emit('race:speed:ack', { reqId: payload.reqId, raceId: payload.raceId, ...r });
    } catch (err) {
      if (payload.reqId) socket.emit('race:speed:ack', { reqId: payload.reqId, ok: false, error: err.message });
    }
  });
});

// ---------------------------------------------------------------------------
// Fichiers statiques (client compilé)
// ---------------------------------------------------------------------------
const publicDir = [path.join(__dirname, 'public'), path.join(__dirname, '..', 'client', 'dist')].find((p) => fs.existsSync(path.join(p, 'index.html')));
if (publicDir) {
  app.use(express.static(publicDir, { index: false, maxAge: '1h' }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => res.send('Biathlon Academy API — le client n’est pas compilé (npm run build).'));
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'Erreur serveur' });
});

const migratedShooting = W.migrateShootingRatings();
if (migratedShooting) console.log(`Migration des notes de tir vers 45–95 : ${migratedShooting} athlète(s) mis à jour.`);
const migratedNames = W.migrateToMaleOnlyNames();
if (migratedNames) console.log(`Migration prénoms masculins : ${migratedNames} athlète(s) mis à jour.`);
const migratedLegacy = W.migrateLegacyData();
if (migratedLegacy) console.log(`Migration des données (récupération, traits, sites, circuits, moral, entraînement) : ${migratedLegacy} athlète(s) mis à jour.`);
const migratedSeasons = W.migrateSeasonRules();
if (migratedSeasons) console.log(`Migration économie et calendrier : ${migratedSeasons} partie(s) mise(s) à jour.`);
const migratedRatings = W.migrateAthleteRatings();
if (migratedRatings) console.log(`Plafond des caractéristiques à 95 : ${migratedRatings} athlète(s) mis à jour.`);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`🎿 Biathlon Academy server prêt sur http://0.0.0.0:${PORT}`);
});
