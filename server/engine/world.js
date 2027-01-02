import { ECONOMY_VERSION, WEEKLY_OPERATING_COST, financialOutlook } from './economy.js';
import { WORLD_VENUES, qualifiedTeamIds, teamCanEnterEvent, assertTransferWindow, transferWindowOpen, worldChampionshipStandings } from './competition.js';
import { canonicalVenue, venueLayout } from '../../shared/venues.js';
import { randomUUID } from 'node:crypto';
import { get, all, run, tx } from '../db.js';
import {
  COUNTRIES, COUNTRY_BY_CODE, COUNTRY_CODES, DIVISIONS, DIVISION_RULES, TEAMS_PER_DIVISION, RACE_TYPES,
  INFRA_DEFAULT, BUDGET_BY_DIVISION, LEVEL_BY_DIVISION, MAX_FOREIGN, RETENTION_RATE,
  PREVIOUSLY_GENERATED_FEMALE_NAMES, CATEGORIES, VENUE_TIERS, VENUE_INFO, VENUE_NAMES, SEASON_WEEKS,
  PURE_ATTRS, TRAITS, TRAINING_FOCUSES, DEFAULT_TRAINING, TEAM_STATUSES, COURSE_KINDS, MAX_ATHLETE_RATING, MIN_SHOOTING_RATING, SHOOTING_ATTRS,
  FACILITIES, INITIAL_INFRA_RANGES,
} from './data.js';
import { createRng, clamp, round1, hashStr } from './rng.js';
import {
  generateAthlete, generateAcademyAthlete, raceScore, developWeekly, ageOffseason, ratingOf, normalizeTraining,
  teamStatuses, weeklyMoraleUpdate, isPreferredVenue, hasTrait, fullName, moraleBaseline, computeValue, computeSalary, normalizeAthleteRatings,
} from './athletes.js';
import { generateCourse, repairCourseFacilities, normalizeCourse } from './course.js';

const now = () => Date.now();

// ---------------------------------------------------------------------------
// Conversions lignes SQLite <-> objets
// ---------------------------------------------------------------------------
function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

export function athleteFromRow(row) {
  if (!row) return null;
  const attrs = parseJson(row.attrs, {});
  const potentials = parseJson(row.potentials, {});
  if (attrs.recovery == null) attrs.recovery = 50;
  if (potentials.recovery == null) potentials.recovery = Math.min(MAX_ATHLETE_RATING, attrs.recovery + 8);
  normalizeAthleteRatings({ attrs, potentials });
  const hidden = parseJson(row.hidden, {});
  if (!hidden.preferredCourse) {
    const legacy = canonicalVenue(hidden.preferredVenue);
    hidden.preferredCourse = legacy && VENUE_INFO[legacy] ? legacy : VENUE_NAMES[hashStr(String(row.id)) % VENUE_NAMES.length];
  }
  hidden.preferredCourse = canonicalVenue(hidden.preferredCourse);
  if (!VENUE_INFO[hidden.preferredCourse]) {
    const mapped = { montagne: 'Oberhof', rouleur: 'Ruhpolding', technicien: 'Le Grand-Bornand' }[hidden.preferredCourse];
    hidden.preferredCourse = mapped || VENUE_NAMES[hashStr(String(row.id)) % VENUE_NAMES.length];
  }
  hidden.preferredVenue = hidden.preferredCourse;
  const character = parseJson(row.character, []).map((t) => ({
    ambitious: 'gagneur', professional: 'professionnel', fragile: 'negatif', clutch: 'gagneur',
    inconsistent: 'irregulier', workaholic: 'travailleur', leader: 'leader',
  }[t] || t)).filter((t, i, arr) => TRAITS[t] && arr.indexOf(t) === i);
  if (!character.length) {
    const keys = Object.keys(TRAITS);
    character.push(keys[hashStr(String(row.id)) % keys.length]);
  }
  const morale = row.morale ?? row.team_conf ?? moraleBaseline({ character });
  return {
    id: row.id,
    gameId: row.game_id,
    teamId: row.team_id,
    country: row.country,
    firstName: row.first_name,
    lastName: row.last_name,
    age: row.age,
    attrs,
    potentials,
    hidden,
    character,
    form: row.form,
    fatigue: row.fatigue,
    confLong: row.conf_long,
    confShort: row.conf_short,
    teamConf: morale,
    morale,
    training: normalizeTraining(parseJson(row.training, null), 1),
    value: row.value,
    salary: row.salary,
    seasonPoints: row.season_points,
    careerPoints: row.career_points,
    careerRaces: row.career_races,
    seasonRaces: row.season_races,
    academy: row.academy,
    retained: row.retained,
    retired: row.retired,
    transferListed: !!row.transfer_listed,
    transferLockedUntil: row.transfer_locked_until || 0,
  };
}

export function insertAthlete(gameId, teamId, a, id = randomUUID()) {
  normalizeAthleteRatings(a);
  const morale = round1(a.morale ?? a.teamConf ?? 50);
  run(
    `INSERT INTO athletes (id, game_id, team_id, country, first_name, last_name, age, attrs, potentials, hidden, character, form, fatigue, conf_long, conf_short, team_conf, morale, training, value, salary, season_points, career_points, career_races, season_races, academy, retained, retired, transfer_listed, transfer_locked_until)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, gameId, teamId, a.country, a.firstName, a.lastName, a.age, JSON.stringify(a.attrs), JSON.stringify(a.potentials),
    JSON.stringify(a.hidden), JSON.stringify(a.character), round1(a.form), round1(a.fatigue), round1(a.confLong), round1(a.confShort),
    morale, morale, JSON.stringify(normalizeTraining(a.training, 1)), a.value, a.salary,
    round1(a.seasonPoints || 0), round1(a.careerPoints || 0), a.careerRaces || 0, a.seasonRaces || 0, a.academy ? 1 : 0, a.retained ? 1 : 0, a.retired ? 1 : 0,
    a.transferListed ? 1 : 0, a.transferLockedUntil || 0,
  );
  return id;
}

export function saveAthleteState(a) {
  normalizeAthleteRatings(a);
  const morale = round1(a.morale ?? a.teamConf ?? 50);
  a.morale = morale;
  a.teamConf = morale;
  run(
    `UPDATE athletes SET team_id=?, age=?, attrs=?, potentials=?, hidden=?, character=?, form=?, fatigue=?, conf_long=?, conf_short=?, team_conf=?, morale=?, training=?, value=?, salary=?, season_points=?, career_points=?, career_races=?, season_races=?, academy=?, retained=?, retired=?, transfer_listed=?, transfer_locked_until=? WHERE id=?`,
    a.teamId, a.age, JSON.stringify(a.attrs), JSON.stringify(a.potentials), JSON.stringify(a.hidden), JSON.stringify(a.character),
    round1(a.form), round1(a.fatigue), round1(a.confLong), round1(a.confShort), morale, morale,
    JSON.stringify(normalizeTraining(a.training, 1)), a.value, a.salary,
    round1(a.seasonPoints || 0), round1(a.careerPoints || 0), a.careerRaces || 0, a.seasonRaces || 0, a.academy ? 1 : 0,
    a.retained ? 1 : 0, a.retired ? 1 : 0, a.transferListed ? 1 : 0, a.transferLockedUntil || 0, a.id,
  );
}

// Enregistre un point d'évolution d'un athlète pour l'espace d'entraînement.
export function recordAthleteHistory(gameId, a, info = {}) {
  if (!a || !a.id) return;
  const attrs = {};
  for (const k of PURE_ATTRS) attrs[k] = round1(a.attrs?.[k] ?? 0);
  run(
    `INSERT INTO training_history (game_id, athlete_id, season, event_index, week, label, reason, overall, attrs, form, fatigue, morale, value, salary, season_points, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    gameId, a.id, info.season ?? null, info.eventIndex ?? null, info.week ?? null, info.label || '', info.reason || '',
    round1(ratingOf(attrs)), JSON.stringify(attrs), round1(a.form ?? 50), round1(a.fatigue ?? 0),
    round1(a.morale ?? a.teamConf ?? 50), a.value ?? 0, a.salary ?? 0, round1(a.seasonPoints || 0), now(),
  );
}

export function teamFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    gameId: row.game_id,
    country: row.country,
    division: row.division,
    slot: row.slot,
    name: row.name,
    shortName: row.short_name,
    city: row.city,
    budget: row.budget,
    sponsorId: row.sponsor_id,
    sponsor: row.sponsor ? JSON.parse(row.sponsor) : null,
    isAi: row.is_ai,
    infra: { ...INFRA_DEFAULT, ...JSON.parse(row.infra || '{}') },
    intensity: row.intensity,
    reputation: row.reputation,
    seasonPoints: row.season_points,
    lastPoints: row.last_points,
    academyPool: row.academy_pool ?? 0,
  };
}

export function addNews(gameId, teamId, message) {
  run(`INSERT INTO news (id, game_id, team_id, message, created_at) VALUES (?,?,?,?,?)`, randomUUID(), gameId, teamId, message, now());
}

export function getGame(gameId) {
  return get(`SELECT * FROM games WHERE id=?`, gameId);
}

export function humanTeamIds(gameId) {
  return new Set(all(`SELECT team_id FROM members WHERE game_id=? AND team_id IS NOT NULL`, gameId).map((r) => r.team_id));
}

function selectionAthlete(row) {
  const athlete = athleteFromRow(row), attrs = athlete.attrs;
  return { id: row.id, name: fullName(athlete), age: row.age, country: row.country,
    flag: COUNTRY_BY_CODE[row.country]?.flag, overall: ratingOf(attrs),
    skiRating: round1((attrs.sprint + attrs.endurance + attrs.speed + attrs.power) / 4),
    shootingRating: round1((attrs.pronePrecision + attrs.standingPrecision + attrs.proneSpeed + attrs.standingSpeed) / 4),
    attrs: Object.fromEntries(PURE_ATTRS.map((key) => [key, round1(attrs[key] ?? 0)])) };
}

export function selectionRoster(gameId, teamId) {
  return all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, teamId)
    .map(selectionAthlete).sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
}

export function selectionTeams(game, viewerId = null) {
  const rosters = new Map();
  for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id IS NOT NULL AND academy=0 AND retired=0`, game.id)) {
    if (!rosters.has(row.team_id)) rosters.set(row.team_id, []);
    rosters.get(row.team_id).push({ ...selectionAthlete(row), value: row.value });
  }
  const qualified = new Set(qualifiedTeamIds(game, game.season + (game.phase === 'offseason' ? 1 : 0)));
  const teams = all(`SELECT t.*,m.user_id,u.name manager FROM teams t
    LEFT JOIN members m ON m.game_id=t.game_id AND m.team_id=t.id LEFT JOIN users u ON u.id=m.user_id
    WHERE t.game_id=? ORDER BY t.country,t.division,t.slot`, game.id).map((row) => {
    const roster = (rosters.get(row.id) || []).sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name));
    const starters = roster.slice(0, DIVISION_RULES[row.division].starters);
    const average = (athletes) => athletes.length ? round1(athletes.reduce((sum, a) => sum + a.overall, 0) / athletes.length) : 0;
    return { id: row.id, name: row.name, shortName: row.short_name, city: row.city, country: row.country,
      countryName: COUNTRY_BY_CODE[row.country]?.name, flag: COUNTRY_BY_CODE[row.country]?.flag,
      division: row.division, reputation: row.reputation, lastPoints: round1(row.last_points || 0), budget: row.budget,
      claimedBy: row.manager || null, claimed: !!row.user_id, isMine: row.user_id === viewerId,
      rosterCount: roster.length, squadValue: roster.reduce((sum, a) => sum + a.value, 0),
      averageRating: average(roster), startingRating: average(starters), bestRating: roster[0]?.overall || 0,
      topAthletes: roster.slice(0, 3).map(({ value, ...athlete }) => athlete), worldQualified: row.division === 1 && qualified.has(row.id) };
  });
  const groups = new Map();
  for (const team of teams) {
    const key = `${team.country}:${team.division}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(team);
  }
  for (const group of groups.values()) group.sort((a, b) => b.startingRating - a.startingRating || b.bestRating - a.bestRating || a.name.localeCompare(b.name))
    .forEach((team, i) => { team.strengthRank = i + 1; });
  return teams;
}

function seedWorldChampions(gameId, countries, season) {
  const game = getGame(gameId), world = worldOf(game);
  const previous = parseJson(game.history, []).find((entry) => entry.season === season - 1);
  const actual = new Set((previous?.champions || []).filter((c) => c.division === 1 && c.teamId).map((c) => c.country));
  const seeded = [...(world.seededWorldChampions || [])];
  const teams = selectionTeams(game);
  for (const country of countries) {
    if (actual.has(country) || seeded.some((c) => c.country === country && c.season === season)) continue;
    const best = teams.find((team) => team.country === country && team.division === 1 && team.strengthRank === 1);
    if (best) seeded.push({ season, country, teamId: best.id });
  }
  run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...world, seededWorldChampions: seeded }), gameId);
}

// ---------------------------------------------------------------------------
// Calendrier & création de parties
// ---------------------------------------------------------------------------
const SEASON_START_MS = Date.UTC(2026, 10, 30); // lundi 30 novembre 2026
const DAY_MS = 86400000;

// Horloge virtuelle du jeu (en ms depuis l'époque Unix), utilisée pour les délais
// sportifs comme le verrou de 2 mois de la liste des transferts. Les horodatages
// techniques (created_at, updated_at, news) restent sur l'horloge réelle `now()`.
export function gameClockMs(game) {
  const g = game || {};
  const season = Number(g.season) || 1;
  const seasonOffset = Math.max(0, season - 1) * 364 * DAY_MS;
  const world = typeof g.world === 'string' ? parseJson(g.world, {}) : (g.world || {});
  const calendar = world.calendar || [];
  const parseDay = (s) => {
    const t = s ? Date.parse(`${s}T00:00:00Z`) : NaN;
    return Number.isFinite(t) ? t : null;
  };
  if (g.phase === 'season') {
    const idx = Math.max(0, Math.min(Math.max(0, calendar.length - 1), Number(g.current_event) || 0));
    const ev = calendar[idx];
    const fallback = SEASON_START_MS + idx * 4 * DAY_MS;
    return (ev ? (parseDay(ev.date || ev.dates?.[0]) ?? fallback) : fallback) + seasonOffset;
  }
  if (g.phase === 'offseason') {
    const last = calendar[calendar.length - 1];
    const endDay = last?.endDate || last?.dates?.[last.dates.length - 1] || last?.date || last?.dates?.[0];
    const base = parseDay(endDay) ?? (SEASON_START_MS + 105 * DAY_MS);
    return base + seasonOffset;
  }
  // Pré-saison : 30 jours avant le premier départ de la saison.
  return SEASON_START_MS + seasonOffset - 30 * DAY_MS;
}

function isoDate(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// Variantes de programme par catégorie. La poursuite n'apparaît qu'après un sprint
// et le mass start est toujours la dernière course individuelle de l'étape.
const PROGRAM_VARIANTS = {
  1: [
    ['sprint', 'pursuit', 'individual', 'mass'],
    ['sprint', 'individual', 'pursuit', 'mass'],
    ['individual', 'sprint', 'pursuit', 'mass'],
  ],
  2: [
    ['sprint', 'pursuit', 'mass'],
    ['sprint', 'individual', 'mass'],
    ['individual', 'sprint', 'mass'],
  ],
  3: [
    ['sprint', 'mass'],
    ['individual', 'mass'],
  ],
};

// 24 étapes classiques et 8 créneaux Mondiaux/repos sur 16 semaines.
// Chaque étape est entièrement contenue dans une semaine lundi-dimanche ; les jours de course
// se chevauchent le moins possible lorsque le total dépasse 7 jours.
export function generateCalendar(rng) {
  const catPairs = rng.shuffle([
    ...Array.from({ length: 8 }, () => [1, 2]),
    ...Array.from({ length: 8 }, () => [3, 'world']),
  ]);
  const worldSites = rng.shuffle(WORLD_VENUES);
  let worldIndex = 0;
  const pools = {
    1: rng.shuffle(VENUE_TIERS[1]),
    2: rng.shuffle(VENUE_TIERS[2]),
    3: rng.shuffle(VENUE_TIERS[3]),
  };
  const used = { 1: 0, 2: 0, 3: 0 };
  const variantIdx = { 1: 0, 2: 0, 3: 0 };
  const events = [];
  for (let week = 0; week < SEASON_WEEKS; week++) {
    const monday = SEASON_START_MS + week * 7 * DAY_MS;
    const defs = catPairs[week].map((category, slot) => {
      if (category === 'world') {
        const site = worldSites[worldIndex++];
        return { category: 1, competition: 'world', slot, venue: site.name, info: site,
          program: ['sprint', 'pursuit', 'individual', 'mass', 'relay'], kind: site.kind, rngSeed: rng.int(1, 2 ** 30) };
      }
      const venue = pools[category][used[category]++ % pools[category].length];
      const info = VENUE_INFO[venue];
      const vi = variantIdx[category]++;
      const variants = PROGRAM_VARIANTS[category];
      const base = variants[vi % variants.length];
      const program = [...base];
      const hasRelay = !!CATEGORIES[category].relayOptional && vi % 2 === 0;
      if (hasRelay) program.push('relay');
      const kind = venueLayout({ venue }).kind;
      const rngSeed = rng.int(1, 2 ** 30);
      return { category, slot, venue, info, program, kind, rngSeed };
    });
    // Place la première étape en début de semaine et la seconde en fin de semaine.
    defs.forEach((d, idx) => {
      const n = d.program.length;
      const startOffset = idx === 0 ? 0 : Math.max(0, 7 - n);
      d.dates = d.program.map((_, ri) => isoDate(monday + (startOffset + ri) * DAY_MS));
    });
    for (const d of defs) {
      events.push({
        index: events.length,
        competition: d.competition || 'classic',
        name: d.venue,
        venue: d.venue,
        hostCountry: d.info.country,
        hostFlag: d.info.flag,
        hostName: d.info.countryName || d.info.country,
        kind: d.kind,
        category: d.category,
        categoryName: CATEGORIES[d.category].name,
        pointsMultiplier: CATEGORIES[d.category].pointsMultiplier,
        week,
        weekSlot: d.slot,
        rngSeed: d.rngSeed,
        program: d.program,
        dates: d.dates,
        date: d.dates[0],
        endDate: d.dates[d.dates.length - 1],
      });
    }
  }
  return events;
}

function makeTeamNames(rng, c, count, used) {
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < 5000) {
    const city = rng.pick(c.cities);
    const pattern = rng.pick(c.patterns);
    const name = `${pattern} ${city}`;
    if (used.has(name)) continue;
    used.add(name);
    const prefix = pattern.slice(0, 2).toUpperCase();
    let short = `${prefix} ${city}`;
    if (short.length > 18) short = short.slice(0, 17) + '…';
    out.push({ name, shortName: short, city });
  }
  return out;
}

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function initialInfra(rng, div) {
  const infra = { ...INFRA_DEFAULT };
  const ranges = INITIAL_INFRA_RANGES[div];
  if (!ranges) return infra;
  for (const key of Object.keys(infra)) {
    const [min, max] = ranges[key] || [infra[key], infra[key]];
    const ceiling = Math.max(min, Math.min(max, (FACILITIES[key]?.max ?? 5) - 1));
    infra[key] = rng.int(min, ceiling);
  }
  return infra;
}

function createTeamWithRoster(gameId, rng, c, div, slot, nameInfo, nameUsage = null) {
  const teamId = randomUUID();
  const infra = initialInfra(rng, div);
  const level = LEVEL_BY_DIVISION[div] + (rng() - 0.5) * 0.04 + 0.1 - slot * 0.01;
  const budget = Math.round((BUDGET_BY_DIVISION[div] + rng.int(-15, 25) * 1000) / 1000) * 1000;
  const reputation = clamp(22 + (3 - div) * 12 + rng.int(0, 14) + (slot < 6 ? 6 : 0), 15, 85);
  run(
    `INSERT INTO teams (id, game_id, country, division, slot, name, short_name, city, budget, sponsor_id, sponsor, is_ai, infra, intensity, reputation, season_points, last_points, academy_pool)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    teamId, gameId, c.code, div, slot, nameInfo.name, nameInfo.shortName, nameInfo.city, budget, null, null, 1,
    JSON.stringify(infra), 1, reputation, 0, 0, 0,
  );
  run(`INSERT INTO standings (game_id, team_id, division, country, played, points, wins, podiums) VALUES (?,?,?,?,?,?,?,?)`, gameId, teamId, div, c.code, 0, 0, 0, 0);

  const range = DIVISION_RULES[div];
  const count = rng.int(range.min, range.max);
  const foreignCount = div === 1 ? rng.int(1, 2) : div === 2 ? rng.int(0, 2) : rng.int(0, 1);
  const homeCount = count - foreignCount;
  const others = COUNTRY_CODES.filter((x) => x !== c.code);
  const teamSurnames = new Set();
  const addAthlete = (opts) => {
    const a = generateAthlete(rng, { ...opts, nameUsage, excludedLastNames: teamSurnames });
    teamSurnames.add(a.lastName);
    a.retained = 1;
    insertAthlete(gameId, teamId, a);
  };
  for (let i = 0; i < homeCount; i++) {
    const age = rng.chance(0.3) ? rng.int(18, 21) : rng.int(21, 33);
    addAthlete({ country: c.code, division: div, level: level + (rng() - 0.5) * 0.08, age });
  }
  for (let i = 0; i < foreignCount; i++) {
    const age = rng.chance(0.25) ? rng.int(19, 22) : rng.int(22, 32);
    addAthlete({ country: rng.pick(others), division: div, level: level - 0.02 + (rng() - 0.5) * 0.08, age });
  }
  return teamId;
}

function prepareSeasonRaces(gameId, season, calendar, { countries = COUNTRIES, includeWorld = true, skipExisting = false } = {}) {
  const game = getGame(gameId);
  for (const event of calendar) {
    if (event.competition === 'world' && !includeWorld) continue;
    if (event.competition === 'world' && !qualifiedTeamIds(game, season).length) continue;
    const category = event.category || 3;
    const weight = CATEGORIES[category]?.pointsMultiplier || 1;
    event.program.forEach((type, raceIndex) => {
      const raceRng = createRng(event.rngSeed + raceIndex * 7919 + 13);
      const course = generateCourse(raceRng, type, event.kind, event.venue || event.name);
      const courseJson = JSON.stringify(course);
      const raceDate = event.dates?.[raceIndex] || event.date || null;
      const venue = event.venue || event.name;
      const hosts = event.competition === 'world' ? [{ code: 'WORLD' }] : countries;
      for (const c of hosts) {
        for (const div of event.competition === 'world' ? [1] : DIVISIONS) {
          if (skipExisting && get(`SELECT id FROM races WHERE game_id=? AND season=? AND event_index=? AND race_index=? AND country=? AND division=?`, gameId, season, event.index, raceIndex, c.code, div)) continue;
          run(
            `INSERT INTO races (id, game_id, season, event_index, race_index, type, country, division, category, race_date, venue, weight, course, status, results, created_at, competition)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            randomUUID(), gameId, season, event.index, raceIndex, type, c.code, div, category, raceDate, venue, weight, courseJson, 'pending', null, now(), event.competition || 'classic',
          );
        }
      }
    });
  }
}

// ---------------------------------------------------------------------------
// Inscriptions des équipes aux étapes & plans d'entraînement IA
// ---------------------------------------------------------------------------
export function getStageRegistration(gameId, season, eventIndex, teamId) {
  const row = get(
    `SELECT athlete_ids FROM stage_registrations WHERE game_id=? AND season=? AND event_index=? AND team_id=?`,
    gameId, season, eventIndex, teamId,
  );
  if (!row) return null;
  try {
    const ids = JSON.parse(row.athlete_ids || '[]');
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

export function setStageRegistration(gameId, season, eventIndex, teamId, athleteIds) {
  run(
    `INSERT INTO stage_registrations (game_id, season, event_index, team_id, athlete_ids, created_at)
     VALUES (?,?,?,?,?,?)
     ON CONFLICT(game_id, season, event_index, team_id) DO UPDATE SET athlete_ids=excluded.athlete_ids, created_at=excluded.created_at`,
    gameId, season, eventIndex, teamId, JSON.stringify(athleteIds || []), now(),
  );
}

export function stageRegistrationLocked(game, eventIndex) {
  const calendar = worldOf(game).calendar || [];
  if (!calendar[eventIndex]) return true;
  if (game.phase === 'preseason') return eventIndex !== 0;
  if (game.phase !== 'season') return true;
  if (eventIndex < game.current_event) return true;
  if (eventIndex === game.current_event) {
    const started = get(
      `SELECT 1 AS x FROM races WHERE game_id=? AND season=? AND event_index=? AND status != 'pending' LIMIT 1`,
      game.id, game.season, eventIndex,
    );
    if (started) return true;
  }
  return false;
}

function aiRegistrationScore(a, event, kind, status, venue) {
  const firstType = event.program.find((t) => t !== 'relay') || 'sprint';
  const base = raceScore(a, firstType, event.kind, { ignoreState: true, venue });
  const form = a.form ?? 50;
  const fat = a.fatigue ?? 0;
  const mor = a.morale ?? a.teamConf ?? 50;
  const used = a.seasonRaces || 0;
  const prefVenue = isPreferredVenue(a, venue);
  if (kind === 1) {
    return base * 0.55 + form * 0.35 + mor * 0.08 - fat * 0.55 + (prefVenue ? 5 : 0) - used * 0.08;
  }
  if (kind === 2) {
    const mix = status === 'rotation' ? 3 : status === 'espoir' ? 1.5 : 0;
    return base * 0.35 + form * 0.25 + mor * 0.1 - fat * 0.45 + mix - used * 0.18 + (prefVenue ? 3 : 0);
  }
  // Catégorie 3 : opportunité pour les athlètes plus faibles, peu utilisés ou en retour de forme.
  const lowStatus = status === 'espoir' ? 8 : status === 'rotation' ? 5 : status === 'cadre' ? 1 : -3;
  const returning = fat >= 25 && fat <= 75 ? 4 : 0;
  return -base * 0.35 + lowStatus - used * 0.25 + returning - fat * 0.2 + (form < 48 ? 3 : 0)
    - Math.min(20, (a.value || 0) / 200000) + (prefVenue ? 4 : 0);
}

export function registrationLimitFor(team, event = null) {
  const limit = DIVISION_RULES[team.division]?.registrationLimit ?? DIVISION_RULES[team.division]?.starters ?? 5;
  // Un relais a besoin de quatre relayeurs : ne jamais bloquer l'inscription
  // d'une équipe qui doit aligner un relais.
  const relay = (event?.program || []).includes('relay');
  return relay ? Math.max(limit, 4) : limit;
}

function aiRegistrationForTeam(game, season, event, team) {
  const maxRegister = registrationLimitFor(team, event);
  const roster = all(
    `SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`,
    game.id, team.id,
  ).map(athleteFromRow);
  if (!roster.length) return [];
  const rules = DIVISION_RULES[team.division];
  const needsRelay = (event.program || []).includes('relay');
  const minNeed = Math.min(roster.length, Math.max(1, needsRelay ? Math.max(4, rules.starters) : rules.starters));
  const category = event.category || 3;
  const venue = event.venue || event.name;
  const statuses = teamStatuses(roster);
  const sortBy = (kind) => roster.slice().sort((x, y) => {
    const sx = aiRegistrationScore(x, event, kind, statuses.get(x.id) || 'rotation', venue);
    const sy = aiRegistrationScore(y, event, kind, statuses.get(y.id) || 'rotation', venue);
    return sy - sx || y.value - x.value || x.id.localeCompare(y.id);
  });
  let pool = sortBy(category);
  if (category < 3) {
    const healthy = pool.filter((a) => (a.fatigue || 0) < 82);
    if (healthy.length >= minNeed) pool = healthy;
  } else {
    const ok = pool.filter((a) => (a.fatigue || 0) < 90);
    if (ok.length >= minNeed) pool = ok;
  }
  let target;
  if (category === 1) target = Math.min(roster.length, Math.max(minNeed, minNeed + Math.ceil((roster.length - minNeed) / 2)));
  else target = Math.min(roster.length, Math.max(minNeed, minNeed + 1));
  target = Math.min(target, maxRegister, pool.length);
  const chosen = pool.slice(0, Math.max(target, Math.min(minNeed, maxRegister, pool.length)));
  if (chosen.length < minNeed) {
    for (const a of roster) {
      if (chosen.length >= minNeed) break;
      if (!chosen.some((c) => c.id === a.id)) chosen.push(a);
    }
  }
  return chosen.map((a) => a.id);
}

// Crée les inscriptions des équipes IA pour une étape (idempotent, ne touche jamais aux équipes humaines).
export function ensureStageRegistrations(gameId, season, eventIndex) {
  const game = getGame(gameId);
  if (!game) return;
  const calendar = worldOf(game).calendar || [];
  const event = calendar[eventIndex];
  if (!event) return;
  const humans = humanTeamIds(gameId);
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  tx(() => {
    for (const team of teams) {
      if (humans.has(team.id) || !teamCanEnterEvent(game, event, team, season)) continue;
      const existing = get(
        `SELECT athlete_ids FROM stage_registrations WHERE game_id=? AND season=? AND event_index=? AND team_id=?`,
        gameId, season, eventIndex, team.id,
      );
      if (existing) continue;
      const ids = aiRegistrationForTeam(game, season, event, team);
      if (!ids.length) continue;
      setStageRegistration(gameId, season, eventIndex, team.id, ids);
    }
  });
}

// Plan d'entraînement géré par l'IA en fonction de la fatigue et du potentiel restant.
export function aiTrainingPlan(a, rng) {
  const fatigue = a.fatigue || 0;
  if (fatigue >= 62) return { intensity: 0, focus: 'recuperation' };
  if (fatigue >= 42) return { intensity: 0, focus: 'equilibre' };
  const room = {};
  for (const k of PURE_ATTRS) {
    room[k] = Math.max(0, (a.potentials?.[k] ?? a.attrs?.[k] ?? 50) - (a.attrs?.[k] ?? 0));
  }
  const groups = {
    tir: ['pronePrecision', 'standingPrecision', 'proneSpeed', 'standingSpeed'],
    vitesse: ['sprint', 'speed', 'power'],
    endurance: ['endurance', 'aspiration'],
    equilibre: ['recovery', 'mental'],
  };
  let best = 'equilibre';
  let bestScore = -1;
  for (const [focus, keys] of Object.entries(groups)) {
    const sc = keys.reduce((sum, k) => sum + (room[k] || 0), 0);
    if (sc > bestScore) { bestScore = sc; best = focus; }
  }
  if ((a.attrs?.recovery ?? 50) < 45 && fatigue > 20) best = 'recuperation';
  return { intensity: fatigue < 18 ? 2 : 1, focus: best };
}

export function createGame({ name, ownerId, seed }) {
  const gameId = randomUUID();
  let code = generateCode();
  while (get(`SELECT id FROM games WHERE code=?`, code)) code = generateCode();
  const s = seed ?? Math.floor(Math.random() * 2 ** 31);
  const rng = createRng(s);
  const calendar = generateCalendar(rng);
  tx(() => {
    run(
      `INSERT INTO games (id, code, name, owner_id, seed, season, phase, current_event, world, history, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      gameId, code, name, ownerId, s, 1, 'preseason', 0, JSON.stringify({ calendar, economyVersion: ECONOMY_VERSION, shootingRatingsVersion: 1, nationRulesVersion: 1 }), '[]', now(),
    );
    // Répartition équilibrée des noms de famille : on privilégie les noms les
    // moins utilisés dans la partie pour éviter les doublons à répétition.
    const nameUsage = new Map();
    for (const c of COUNTRIES) {
      const used = new Set();
      for (const div of DIVISIONS) {
        const names = makeTeamNames(rng, c, TEAMS_PER_DIVISION, used);
        for (let slot = 0; slot < TEAMS_PER_DIVISION; slot++) {
          createTeamWithRoster(gameId, rng, c, div, slot, names[slot], nameUsage);
        }
      }
    }
    seedWorldChampions(gameId, COUNTRIES.map((c) => c.code), 1);
    prepareSeasonRaces(gameId, 1, calendar);
    ensureAiTransferListings(gameId, rng);
    const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
    for (const t of teams) {
      generateSponsorOffers(gameId, t, 1, rng);
      autoSignBestSponsor(gameId, t, 1);
    }
  });
  return getGame(gameId);
}

export function worldOf(game) {
  return JSON.parse(game.world);
}

// ---------------------------------------------------------------------------
// Sponsors
// ---------------------------------------------------------------------------
export function generateSponsorOffers(gameId, team, season, rng) {
  const pool = COUNTRY_BY_CODE[team.country].sponsors;
  const divFactor = 2 ** (1 - team.division);
  const top = get(`SELECT MAX(value) v FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, team.id);
  const starFactor = 1 + Math.min(0.3, (top?.v || 0) / 2500000);
  const rep = (team.reputation || 40) + (team.division === 1 ? 20 : team.division === 2 ? 8 : 0);
  const tiers = [0, 1, 2].filter((t) => t === 0 || (t === 1 && rep >= 36) || (t === 2 && rep >= 62));
  const base = [80000, 130000, 190000];
  const chosen = [];
  let guard = 0;
  while (chosen.length < tiers.length && guard++ < 200) {
    const n = rng.pick(pool);
    if (!chosen.includes(n)) chosen.push(n);
  }
  tiers.forEach((tier, i) => {
    const fixed = Math.round((base[tier] * divFactor * (0.85 + rng() * 0.3) * starFactor) / 1000) * 1000;
    const nm = `${chosen[i] || pool[i % pool.length]}${tier === 2 ? ' Intl.' : ''}`;
    run(
      `INSERT INTO sponsors (id, game_id, team_id, season, name, tier, fixed, bonus_win, bonus_podium, bonus_point, signed) VALUES (?,?,?,?,?,?,?,?,?,?,0)`,
      randomUUID(), gameId, team.id, season, nm, tier, fixed,
      Math.round((fixed * 0.06) / 100) * 100, Math.round((fixed * 0.025) / 100) * 100, Math.round(fixed * 0.0001),
    );
  });
}

export function signSponsor(gameId, team, offerId) {
  const offer = get(`SELECT * FROM sponsors WHERE id=? AND team_id=? AND game_id=?`, offerId, team.id, gameId);
  if (!offer || offer.signed !== 0) throw new Error('Offre de sponsor invalide ou déjà traitée.');
  const game = getGame(gameId);
  if (!['preseason', 'offseason'].includes(game.phase)) throw new Error('Les sponsors se signent uniquement à l’intersaison.');
  if (offer.season !== game.season + (game.phase === 'offseason' ? 1 : 0)) throw new Error('Cette offre de sponsor appartient à une autre saison.');
  return applySponsorRow(gameId, team, offer);
}

function applySponsorRow(gameId, team, offer) {
  run(`UPDATE sponsors SET signed=-1 WHERE team_id=? AND season=? AND signed=0`, team.id, offer.season);
  run(`UPDATE sponsors SET signed=1 WHERE id=?`, offer.id);
  const sponsor = {
    name: offer.name, tier: offer.tier, fixed: offer.fixed, bonusWin: offer.bonus_win, bonusPodium: offer.bonus_podium, bonusPoint: offer.bonus_point,
  };
  run(`UPDATE teams SET sponsor_id=?, sponsor=?, budget=budget+? WHERE id=?`, offer.id, JSON.stringify(sponsor), offer.fixed, team.id);
  return sponsor;
}

export function autoSignBestSponsor(gameId, team, season) {
  const fresh = get(`SELECT * FROM teams WHERE id=?`, team.id);
  if (fresh.sponsor) return;
  const best = get(`SELECT * FROM sponsors WHERE game_id=? AND team_id=? AND season=? AND signed=0 ORDER BY fixed DESC LIMIT 1`, gameId, team.id, season);
  if (best) applySponsorRow(gameId, teamFromRow(fresh), best);
}

// ---------------------------------------------------------------------------
// Effectifs / alignements
// ---------------------------------------------------------------------------
export function rosterInfo(gameId, team) {
  const seniors = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, team.id);
  const active = seniors.filter((a) => !a.transfer_listed);
  const foreign = seniors.filter((a) => a.country !== team.country).length;
  const rules = DIVISION_RULES[team.division];
  let msg = null;
  if (seniors.length < rules.min) msg = `Effectif insuffisant : ${seniors.length}/${rules.min} athlètes minimum en ${rules.label}.`;
  else if (active.length > rules.max) msg = `Effectif trop grand : ${active.length}/${rules.max} athlètes actifs maximum en ${rules.label}.`;
  else if (foreign > MAX_FOREIGN) msg = `Trop de coureurs étrangers : ${foreign}/${MAX_FOREIGN} autorisés.`;
  return { count: active.length, total: seniors.length, listed: seniors.length - active.length, foreign, ok: !msg, msg };
}

export const TRANSFER_LOCK_MS = 60 * 24 * 60 * 60 * 1000; // 2 mois (horloge de jeu)
export const MAX_OFFER_COUNTERS = 4;

export function transferLockRemainingMs(a, at = now()) {
  return Math.max(0, (a?.transferLockedUntil || 0) - at);
}

export function transferLockLabel(a, at = now()) {
  const ms = transferLockRemainingMs(a, at);
  if (ms <= 0) return null;
  const days = Math.ceil(ms / DAY_MS);
  if (days >= 45) return '2 mois';
  if (days >= 30) return `${Math.ceil(days / 30)} mois`;
  return `${days} jour${days > 1 ? 's' : ''}`;
}

export function applyTransferLock(a, at = now()) {
  a.transferLockedUntil = Math.max(a.transferLockedUntil || 0, at + TRANSFER_LOCK_MS);
  return a.transferLockedUntil;
}

// Retire un athlète des inscriptions et compositions des étapes à venir.
// Schéma réel : stage_registrations (PK game_id, season, event_index, team_id, sans id),
// lineups (PK race_id, team_id, joint à races pour game_id/season/event_index).
export function clearAthleteFromFutureRaces(gameId, athleteId, fromEventIndex, teamId = null, season = null) {
  const regParams = [gameId, fromEventIndex];
  let regWhere = 'game_id=? AND event_index>=?';
  if (season != null) { regWhere += ' AND season=?'; regParams.push(season); }
  if (teamId != null) { regWhere += ' AND team_id=?'; regParams.push(teamId); }
  const regs = all(`SELECT rowid AS rid, athlete_ids FROM stage_registrations WHERE ${regWhere}`, ...regParams);
  for (const reg of regs) {
    const orig = parseJson(reg.athlete_ids, []);
    const ids = orig.filter((id) => id !== athleteId);
    if (ids.length !== orig.length) {
      run(`UPDATE stage_registrations SET athlete_ids=? WHERE rowid=?`, JSON.stringify(ids), reg.rid);
    }
  }

  const lParams = [gameId, fromEventIndex];
  let lWhere = 'r.game_id=? AND r.event_index>=?';
  if (season != null) { lWhere += ' AND r.season=?'; lParams.push(season); }
  if (teamId != null) { lWhere += ' AND l.team_id=?'; lParams.push(teamId); }
  const lineups = all(
    `SELECT l.race_id, l.team_id, l.athlete_ids FROM lineups l JOIN races r ON r.id=l.race_id WHERE ${lWhere}`,
    ...lParams,
  );
  for (const l of lineups) {
    const orig = parseJson(l.athlete_ids, []);
    const ids = orig.filter((id) => id !== athleteId);
    if (ids.length !== orig.length) {
      run(`UPDATE lineups SET athlete_ids=?, updated_at=? WHERE race_id=? AND team_id=?`, JSON.stringify(ids), now(), l.race_id, l.team_id);
    }
  }
}

// ---------------------------------------------------------------------------
// Liste des transferts (intersaison uniquement)
// ---------------------------------------------------------------------------
export function setAthleteTransferListed(gameId, team, athleteId, listed, options = {}) {
  assertTransferWindow(getGame(gameId));
  const row = get(
    `SELECT * FROM athletes WHERE id=? AND game_id=? AND team_id=? AND academy=0 AND retired=0`,
    athleteId, gameId, team.id,
  );
  if (!row) throw new Error('Athlète introuvable dans votre effectif professionnel.');
  const a = athleteFromRow(row);
  if (a.transferListed === !!listed) return a;
  const game = options.game || getGame(gameId);
  const at = options.at ?? gameClockMs(game);
  if (listed) {
    if (get(`SELECT 1 FROM races WHERE game_id=? AND season=? AND country=? AND division=? AND status='live' LIMIT 1`, gameId, game.season, team.country, team.division)) {
      throw new Error('Attendez la fin de la course en direct avant de mettre un athlète sur la liste des transferts.');
    }
    const remaining = transferLockRemainingMs(a, at);
    if (remaining > 0) {
      throw new Error(`Impossible de lister ${a.firstName} ${a.lastName} pour l’instant : délai de 2 mois après achat/promotion/retrait (${transferLockLabel(a, at)} restant).`);
    }
  } else {
    const activeCount = get(
      `SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`,
      gameId, team.id,
    ).c;
    const rules = DIVISION_RULES[team.division];
    if (activeCount >= rules.max) {
      throw new Error(`Effectif professionnel plein (${activeCount}/${rules.max}) : vendez ou libérez un athlète avant de retirer ${a.firstName} ${a.lastName} de la liste des transferts.`);
    }
    // Retirer un athlète de la liste déclenche aussi un délai de 2 mois avant remise en vente.
    applyTransferLock(a, at);
  }
  a.transferListed = !!listed;
  tx(() => {
    saveAthleteState(a);
    if (listed) {
      clearAthleteFromFutureRaces(gameId, athleteId, game?.current_event ?? 0, team.id, game?.season ?? null);
    } else {
      run(
        `UPDATE offers SET status='expired' WHERE game_id=? AND athlete_id=? AND from_team_id=? AND status='pending'`,
        gameId, athleteId, team.id,
      );
    }
  });
  return a;
}

// Les clubs IA placent sur la liste les athlètes qui ne leur servent pas
// (en dehors du noyau sportif), sans jamais passer sous le minimum de leur division
// ni +1 de marge, et en respectant le délai de 2 mois depuis leur acquisition.
export function ensureAiTransferListings(gameId, rng = createRng(hashStr(String(gameId)))) {
  const humans = humanTeamIds(gameId);
  const game = getGame(gameId);
  if (!game || !transferWindowOpen(game)) return 0;
  const clock = gameClockMs(game);
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  let listed = 0;
  tx(() => {
    for (const team of teams) {
      if (humans.has(team.id)) continue;
      const rules = DIVISION_RULES[team.division];
      const roster = all(
        `SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0 ORDER BY value DESC`,
        gameId, team.id,
      ).map(athleteFromRow);
      const activeCount = roster.length;
      if (activeCount <= rules.min + 1) continue;
      // Noyau conservé : au moins rules.min + 1 actifs, 65 % de l'effectif et 4 joueurs.
      const keep = Math.max(rules.min + 1, Math.ceil(activeCount * 0.65), 4);
      const candidates = (financialOutlook(gameId, team).fundingGap > 0 ? roster.slice(0, activeCount - rules.min - 1) : roster.slice(keep)).filter((a) => (a.transferLockedUntil || 0) <= clock);
      if (!candidates.length) continue;
      const maxToList = Math.min(2, activeCount - (rules.min + 1), candidates.length);
      if (maxToList <= 0) continue;
      const picks = rng.shuffle(candidates).slice(0, maxToList);
      for (const pick of picks) {
        run(`UPDATE athletes SET transfer_listed=1 WHERE id=?`, pick.id);
        clearAthleteFromFutureRaces(gameId, pick.id, game.current_event ?? 0, team.id, game.season ?? null);
        listed++;
      }
    }
  });
  return listed;
}

// Génère des offres de clubs IA pour un athlète humain listé à l'intersaison.
export function generateAiTransferOffers(gameId, sellerTeam, athlete, rng = null) {
  assertTransferWindow(getGame(gameId));
  if (!athlete?.transferListed) return [];
  const game = getGame(gameId);
  if (!game) return [];
  const random = rng || createRng(hashStr(`${gameId}:${athlete.id}:${athlete.transferListed ? 1 : 0}:${Date.now()}`));
  const humans = humanTeamIds(gameId);
  const buyers = all(`SELECT * FROM teams WHERE game_id=? AND id<>?`, gameId, sellerTeam.id)
    .map(teamFromRow)
    .filter((t) => !humans.has(t.id))
    .filter((t) => {
      const roster = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, t.id);
      const rules = DIVISION_RULES[t.division];
      const active = roster.filter((x) => !x.transfer_listed);
      if (active.length >= rules.max) return false;
      const foreign = roster.filter((x) => x.country !== t.country).length;
      if (athlete.country !== t.country && foreign >= MAX_FOREIGN) return false;
      return t.budget >= Math.round(athlete.value * 0.8);
    })
    .sort((a, b) => (b.division === sellerTeam.division ? 1 : 0) - (a.division === sellerTeam.division ? 1 : 0)
      || (b.country === sellerTeam.country ? 1 : 0) - (a.country === sellerTeam.country ? 1 : 0)
      || a.id.localeCompare(b.id));
  if (!buyers.length) return [];
  for (let i = buyers.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [buyers[i], buyers[j]] = [buyers[j], buyers[i]];
  }
  const sellerRoster = all(`SELECT value FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, sellerTeam.id)
    .map((r) => r.value).sort((a, b) => b - a);
  const isStar = sellerRoster.slice(0, 2).includes(athlete.value);
  const desired = isStar ? 1 + random() * 0.25 : 0.82 + random() * 0.25;
  const created = [];
  const maxOffers = Math.min(2, buyers.length);
  for (const buyer of buyers) {
    if (created.length >= maxOffers) break;
    const amount = Math.max(1000, Math.round((athlete.value * desired) / 1000) * 1000);
    if (buyer.budget < amount) continue;
    const existing = get(
      `SELECT id FROM offers WHERE game_id=? AND athlete_id=? AND from_team_id=? AND to_team_id=? AND status='pending'`,
      gameId, athlete.id, sellerTeam.id, buyer.id,
    );
    if (existing) continue;
    const offerId = randomUUID();
    run(
      `INSERT INTO offers (id, game_id, athlete_id, from_team_id, to_team_id, amount, status, season, created_at, kind, last_proposer, updated_at, counter_count)
       VALUES (?,?,?,?,?,?,'pending',?,?,'transfer','buyer',?,0)`,
      offerId, gameId, athlete.id, sellerTeam.id, buyer.id, amount, game.season, now(), now(),
    );
    created.push({ id: offerId, buyerId: buyer.id, buyerName: buyer.name, amount });
  }
  return created;
}

// ---------------------------------------------------------------------------
// Négociation des offres de transfert (humain <-> humain et humain <-> IA)
// ---------------------------------------------------------------------------
export function isHumanTeam(gameId, teamId) {
  if (!teamId) return false;
  return !!get(`SELECT 1 AS x FROM members WHERE game_id=? AND team_id=? LIMIT 1`, gameId, teamId);
}

export function createTransferOffer(game, buyer, seller, athlete, amount) {
  assertTransferWindow(getGame(game.id) || game);
  const amt = Math.round(Number(amount));
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('Montant invalide.');
  if (seller.id === buyer.id) throw new Error('Impossible de faire une offre à votre propre club.');
  const existing = get(
    `SELECT id FROM offers WHERE game_id=? AND athlete_id=? AND to_team_id=? AND status='pending'`,
    game.id, athlete.id, buyer.id,
  );
  if (existing) throw new Error('Vous avez déjà une offre en attente pour cet athlète.');
  const id = randomUUID();
  run(
    `INSERT INTO offers (id, game_id, athlete_id, from_team_id, to_team_id, amount, status, season, created_at, kind, last_proposer, updated_at, counter_count)
     VALUES (?,?,?,?,?,?,'pending',?,?,'transfer','buyer',?,0)`,
    id, game.id, athlete.id, seller.id, buyer.id, amt, game.season, now(), now(),
  );
  return get(`SELECT * FROM offers WHERE id=?`, id);
}

export function applyAcceptedTransferOffer(gameArg, offer) {
  const game = getGame(gameArg.id) || gameArg;
  assertTransferWindow(game);
  const clock = gameClockMs(game);
  const athleteRow = get(`SELECT * FROM athletes WHERE id=? AND game_id=? AND retired=0 AND academy=0`, offer.athlete_id, game.id);
  if (!athleteRow) throw new Error('L’athlète n’existe plus.');
  if (offer.from_team_id && athleteRow.team_id !== offer.from_team_id) throw new Error('L’athlète n’appartient plus au club vendeur.');
  if (game.phase === 'season' && !athleteRow.transfer_listed) throw new Error('Cet athlète n’est plus sur la liste des transferts.');
  const a = athleteFromRow(athleteRow);
  const buyer = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.to_team_id));
  const seller = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.from_team_id));
  if (!buyer || !seller) throw new Error('Club acheteur ou vendeur introuvable.');
  if (buyer.budget < offer.amount) throw new Error(`${buyer.name} n’a plus les moyens de payer ${offer.amount.toLocaleString('fr-FR')} €.`);
  const buyerRoster = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, buyer.id);
  const buyerActive = buyerRoster.filter((x) => !x.transfer_listed);
  if (buyerActive.length >= DIVISION_RULES[buyer.division].max) throw new Error(`${buyer.name} a un effectif plein.`);
  const foreign = buyerRoster.filter((x) => x.country !== buyer.country).length;
  if (a.country !== buyer.country && foreign >= MAX_FOREIGN) throw new Error(`${buyer.name} a atteint sa limite de joueurs étrangers.`);
  // Un vendeur peut financer son remplacement avec le produit de la vente.
  // L'effectif minimum est contrôlé à la reprise de la saison.
  tx(() => {
    // Nettoyage des inscriptions et compositions futures du club vendeur.
    clearAthleteFromFutureRaces(game.id, a.id, game.phase === 'season' ? (game.current_event || 0) : 0, seller.id, game.season ?? null);
    run(`UPDATE offers SET status='accepted', updated_at=? WHERE id=?`, now(), offer.id);
    run(`UPDATE teams SET budget=budget+? WHERE id=?`, offer.amount, seller.id);
    run(`UPDATE teams SET budget=budget-? WHERE id=?`, offer.amount, buyer.id);
    a.teamId = buyer.id;
    a.retained = 1;
    a.transferListed = false;
    applyTransferLock(a, clock);
    saveAthleteState(a);
    addNews(game.id, seller.id, `💰 ${fullName(a)} vendu à ${buyer.name} pour ${offer.amount.toLocaleString('fr-FR')} €.`);
    if (isHumanTeam(game.id, buyer.id)) {
      addNews(game.id, buyer.id, `✍️ ${fullName(a)} vous rejoint depuis ${seller.name} pour ${offer.amount.toLocaleString('fr-FR')} €.`);
    }
    run(`UPDATE offers SET status='expired', updated_at=? WHERE game_id=? AND athlete_id=? AND status='pending' AND id<>?`, now(), game.id, a.id, offer.id);
  });
  return { athlete: a, buyer, seller };
}

// Réponse immédiate d'un club IA à une proposition adverse (offre ou contre-offre).
export function aiRespondToTransferOffer(gameArg, offerId, rng = null) {
  const game = getGame(gameArg.id) || gameArg;
  assertTransferWindow(game);
  const offer = get(`SELECT * FROM offers WHERE id=? AND game_id=?`, offerId, game.id);
  if (!offer || offer.status !== 'pending') {
    return { ok: false, accepted: false, rejected: false, countered: false, message: 'Offre déjà traitée.' };
  }
  const random = rng || createRng(hashStr(`${offer.id}:${offer.counter_count || 0}:${offer.amount}:${offer.last_proposer}`));
  const lastProposer = offer.last_proposer || 'buyer';

  // IA vendeuse : répond à l'offre ou à la contre-proposition de l'acheteur.
  if (lastProposer === 'buyer' && !isHumanTeam(game.id, offer.from_team_id)) {
    const seller = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.from_team_id));
    const buyer = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.to_team_id));
    const aRow = get(`SELECT * FROM athletes WHERE id=? AND game_id=?`, offer.athlete_id, game.id);
    if (!seller || !buyer || !aRow || aRow.team_id !== seller.id || aRow.academy || aRow.retired) {
      run(`UPDATE offers SET status='expired', updated_at=? WHERE id=?`, now(), offer.id);
      return { ok: true, expired: true, accepted: false, rejected: false, countered: false, message: 'Cet athlète n’est plus disponible à la vente.' };
    }
    if (game.phase === 'season' && !aRow.transfer_listed) {
      run(`UPDATE offers SET status='expired', updated_at=? WHERE id=?`, now(), offer.id);
      return { ok: true, expired: true, accepted: false, rejected: false, countered: false, message: 'Cet athlète n’est plus sur la liste des transferts : offre expirée.' };
    }
    const a = athleteFromRow(aRow);
    const sellerRules = DIVISION_RULES[seller.division];
    const sellerCount = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, seller.id).c;
    if (sellerCount - 1 < sellerRules.min) {
      run(`UPDATE offers SET status='rejected', updated_at=? WHERE id=?`, now(), offer.id);
      return { ok: true, accepted: false, rejected: true, countered: false, amount: offer.amount, message: `${seller.name} refuse de vendre : son effectif passerait sous le minimum de ${sellerRules.min} athlètes.` };
    }
    const topValues = all(`SELECT value FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC LIMIT 2`, game.id, seller.id).map((r) => r.value);
    const isStar = topValues.includes(a.value) && sellerCount >= 3;
    const counterCount = offer.counter_count || 0;
    const floor = Math.round(a.value * (isStar ? (counterCount >= 1 ? 1.06 : 1.1) : (counterCount >= 1 ? 0.96 : 0.98)));
    const ask = Math.round(a.value * (isStar ? 1.2 : 1.0));

    if (offer.amount >= floor) {
      applyAcceptedTransferOffer(game, offer);
      return { ok: true, accepted: true, rejected: false, countered: false, amount: offer.amount, message: `${seller.name} accepte ! ${fullName(a)} rejoint ${buyer.name} pour ${offer.amount.toLocaleString('fr-FR')} €.` };
    }
    if (counterCount < MAX_OFFER_COUNTERS) {
      const target = Math.round((ask * (counterCount >= 1 ? 0.98 : 1)) / 1000) * 1000;
      const counterAmount = Math.max(offer.amount + 1000, target);
      run(`UPDATE offers SET amount=?, last_proposer='seller', counter_count=?, updated_at=? WHERE id=?`, counterAmount, counterCount + 1, now(), offer.id);
      if (isHumanTeam(game.id, buyer.id)) {
        addNews(game.id, buyer.id, `📨 ${seller.name} vous fait une contre-proposition à ${counterAmount.toLocaleString('fr-FR')} € pour ${fullName(a)}.`);
      }
      return {
        ok: true, accepted: false, rejected: false, countered: true, aiCountered: true, amount: counterAmount,
        message: `${seller.name} juge l’offre trop basse et contre-propose ${counterAmount.toLocaleString('fr-FR')} € pour ${fullName(a)}.`,
      };
    }
    run(`UPDATE offers SET status='rejected', updated_at=? WHERE id=?`, now(), offer.id);
    return {
      ok: true, accepted: false, rejected: true, countered: false, amount: offer.amount,
      message: `${seller.name} refuse de descendre davantage pour ${fullName(a)} (minimum exigé ${floor.toLocaleString('fr-FR')} €).`,
    };
  }

  // IA acheteuse : répond à la contre-proposition du vendeur humain.
  if (lastProposer === 'seller' && !isHumanTeam(game.id, offer.to_team_id)) {
    const buyer = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.to_team_id));
    const seller = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, offer.from_team_id));
    const aRow = get(`SELECT * FROM athletes WHERE id=? AND game_id=?`, offer.athlete_id, game.id);
    if (!buyer || !seller || !aRow || aRow.team_id !== seller.id) {
      run(`UPDATE offers SET status='expired', updated_at=? WHERE id=?`, now(), offer.id);
      return { ok: true, expired: true, accepted: false, rejected: false, countered: false, message: 'Cet athlète n’est plus disponible.' };
    }
    const a = athleteFromRow(aRow);
    const counterCount = offer.counter_count || 0;
    const topValues = all(`SELECT value FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC LIMIT 2`, game.id, seller.id).map((r) => r.value);
    const isStar = topValues.includes(a.value);
    const buyerRoster = all(`SELECT country, transfer_listed FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, buyer.id);
    const buyerActive = buyerRoster.filter((x) => !x.transfer_listed).length;
    const foreign = buyerRoster.filter((x) => x.country !== buyer.country).length;
    const sellerCount = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, seller.id).c;
    const sellerRules = DIVISION_RULES[seller.division];
    const rules = DIVISION_RULES[buyer.division];
    const inSeasonOk = game.phase !== 'season' || aRow.transfer_listed;
    const rosterOk = buyerActive < rules.max && sellerCount - 1 >= sellerRules.min && (a.country === buyer.country || foreign < MAX_FOREIGN) && inSeasonOk;

    const rejectWith = (message) => {
      run(`UPDATE offers SET status='rejected', updated_at=? WHERE id=?`, now(), offer.id);
      if (isHumanTeam(game.id, seller.id)) addNews(game.id, seller.id, `❌ ${buyer.name} a refusé votre contre-proposition pour ${fullName(a)}.`);
      return { ok: true, accepted: false, rejected: true, countered: false, amount: offer.amount, message };
    };

    if (!rosterOk) {
      const msg = !inSeasonOk
        ? `${fullName(a)} n’est plus sur la liste des transferts : ${buyer.name} retire son offre.`
        : `${buyer.name} retire son offre (effectif, quota d’étrangers ou minimum du vendeur atteint).`;
      return rejectWith(msg);
    }
    if (buyer.budget < offer.amount) {
      return rejectWith(`${buyer.name} ne peut pas s’aligner sur ${offer.amount.toLocaleString('fr-FR')} € : offre retirée.`);
    }

    const ceiling = Math.round(a.value * (isStar ? 1.22 : 1.12) * (0.95 + random() * 0.2));
    if (offer.amount <= ceiling) {
      applyAcceptedTransferOffer(game, offer);
      return {
        ok: true, accepted: true, rejected: false, countered: false, amount: offer.amount,
        message: `${buyer.name} accepte votre contre-proposition ! ${fullName(a)} rejoint ${buyer.name} pour ${offer.amount.toLocaleString('fr-FR')} €.`,
      };
    }
    if (offer.amount <= ceiling * 1.45 && counterCount < MAX_OFFER_COUNTERS) {
      const mid = (offer.amount + ceiling) / 2;
      const nextAmount = Math.max(1000, Math.min(Math.round(ceiling / 1000) * 1000, Math.round(mid / 1000) * 1000, buyer.budget, offer.amount - 1000));
      run(`UPDATE offers SET amount=?, last_proposer='buyer', counter_count=?, updated_at=? WHERE id=?`, nextAmount, counterCount + 1, now(), offer.id);
      if (isHumanTeam(game.id, seller.id)) {
        addNews(game.id, seller.id, `📨 ${buyer.name} propose ${nextAmount.toLocaleString('fr-FR')} € pour ${fullName(a)} (contre-offre).`);
      }
      return {
        ok: true, accepted: false, rejected: false, countered: true, aiCountered: true, amount: nextAmount,
        message: `${buyer.name} ne peut pas monter aussi haut : nouvelle proposition à ${nextAmount.toLocaleString('fr-FR')} €.`,
      };
    }
    return rejectWith(`${buyer.name} refuse de payer ${offer.amount.toLocaleString('fr-FR')} € pour ${fullName(a)} et retire son offre.`);
  }

  return { ok: true, waiting: true, accepted: false, rejected: false, countered: false, message: 'En attente de la réponse du club partenaire.' };
}

export function respondToTransferOffer(gameArg, team, offerId, decision, amount = null, rng = null) {
  const game = getGame(gameArg.id) || gameArg;
  assertTransferWindow(game);
  const offer = get(`SELECT * FROM offers WHERE id=? AND game_id=?`, offerId, game.id);
  if (!offer || offer.status !== 'pending') throw new Error('Offre introuvable ou déjà traitée.');
  const isSeller = offer.from_team_id === team.id;
  const isBuyer = offer.to_team_id === team.id;
  if (!isSeller && !isBuyer) throw new Error('Vous ne pouvez pas répondre à cette offre.');

  const lastProposer = offer.last_proposer || 'buyer';
  const myTurn = (isSeller && lastProposer === 'buyer') || (isBuyer && lastProposer === 'seller');
  if (!myTurn) {
    throw new Error(isSeller
      ? 'Votre contre-proposition est en attente de réponse de l’acheteur.'
      : 'Votre dernière offre est en attente de réponse du club vendeur.');
  }

  let action = String(decision || '').toLowerCase();
  if (decision === true || action === 'accepted') action = 'accept';
  if (action === 'refuse' || action === 'refused' || action === 'rejected') action = 'reject';
  if (action === 'negotiate') action = 'counter';
  if (!['accept', 'reject', 'counter'].includes(action)) throw new Error('Décision invalide (accept, reject ou counter).');

  const partnerId = isSeller ? offer.to_team_id : offer.from_team_id;
  const partner = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, partnerId));
  const partnerIsHuman = isHumanTeam(game.id, partnerId);

  if (action === 'reject') {
    run(`UPDATE offers SET status='rejected', updated_at=? WHERE id=?`, now(), offer.id);
    if (partnerIsHuman) addNews(game.id, partnerId, `❌ ${team.name} a refusé votre ${isSeller ? 'offre' : 'contre-proposition'}.`);
    return {
      ok: true, accepted: false, rejected: true, countered: false, amount: offer.amount,
      message: isSeller ? 'Offre refusée.' : 'Contre-proposition refusée : la négociation est terminée.',
    };
  }

  if (action === 'counter') {
    const counterCount = offer.counter_count || 0;
    if (counterCount >= MAX_OFFER_COUNTERS) {
      throw new Error(`Nombre maximal de contre-propositions atteint (${MAX_OFFER_COUNTERS}) : acceptez ou refusez l’offre.`);
    }
    const amt = Math.round(Number(amount));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Montant de contre-proposition invalide.');
    if (isSeller && amt < offer.amount + 1000) {
      throw new Error(`La contre-proposition doit être supérieure à l’offre actuelle (minimum ${(offer.amount + 1000).toLocaleString('fr-FR')} €).`);
    }
    if (isBuyer) {
      if (amt >= offer.amount) throw new Error('Votre nouvelle proposition doit être inférieure à la demande actuelle du vendeur.');
      const freshBudget = get(`SELECT budget FROM teams WHERE id=?`, team.id)?.budget ?? 0;
      if (amt > freshBudget) throw new Error('Budget insuffisant pour cette contre-proposition.');
    }
    run(
      `UPDATE offers SET amount=?, last_proposer=?, counter_count=?, updated_at=? WHERE id=?`,
      amt, isSeller ? 'seller' : 'buyer', counterCount + 1, now(), offer.id,
    );
    if (partnerIsHuman) {
      addNews(game.id, partnerId, `📨 ${team.name} vous fait une ${isSeller ? 'contre-proposition' : 'nouvelle proposition'} à ${amt.toLocaleString('fr-FR')} €.`);
      return {
        ok: true, accepted: false, rejected: false, countered: true, amount: amt,
        message: `Contre-proposition de ${amt.toLocaleString('fr-FR')} € envoyée à ${partner?.name || 'l’autre club'}.`,
      };
    }
    // Partenaire IA : répond immédiatement (accepte, re-contre-propose ou refuse).
    return aiRespondToTransferOffer(game, offer.id, rng);
  }

  applyAcceptedTransferOffer(game, offer);
  return {
    ok: true, accepted: true, rejected: false, countered: false, amount: offer.amount,
    message: `Transfert conclu pour ${offer.amount.toLocaleString('fr-FR')} € !`,
  };
}

// Supprime définitivement une partie et toutes ses données liées.
export function deleteGameData(gameId) {
  return tx(() => {
    run(`DELETE FROM lineups WHERE race_id IN (SELECT id FROM races WHERE game_id=?)`, gameId);
    run(`DELETE FROM offers WHERE game_id=?`, gameId);
    run(`DELETE FROM news WHERE game_id=?`, gameId);
    run(`DELETE FROM sponsors WHERE game_id=?`, gameId);
    run(`DELETE FROM stage_registrations WHERE game_id=?`, gameId);
    run(`DELETE FROM stage_processing WHERE game_id=?`, gameId);
    run(`DELETE FROM training_history WHERE game_id=?`, gameId);
    run(`DELETE FROM standings WHERE game_id=?`, gameId);
    run(`DELETE FROM races WHERE game_id=?`, gameId);
    run(`DELETE FROM athletes WHERE game_id=?`, gameId);
    run(`DELETE FROM teams WHERE game_id=?`, gameId);
    run(`DELETE FROM members WHERE game_id=?`, gameId);
    const res = run(`DELETE FROM games WHERE id=?`, gameId);
    return res.changes > 0;
  });
}

export function autoSelectAthletes(athletes, race, count, course, opts = {}) {
  const c = course || JSON.parse(race.course);
  const venue = opts.venue || race.venue || null;
  let pool = athletes.filter((a) => !a.academy && !a.retired && !a.transferListed);
  const fresh = pool.filter((a) => (a.fatigue ?? 0) < 92);
  if (fresh.length >= Math.min(count, pool.length)) pool = fresh;
  const scored = pool
    .map((a) => ({ a, score: raceScore(a, race.type, c.kind, { venue }) }))
    .sort((x, y) => y.score - x.score);
  const chosen = scored.slice(0, count).map((x) => x.a);
  if (race.type === 'relay') {
    chosen.sort((a, b) => b.attrs.endurance + b.attrs.speed + b.attrs.pronePrecision - (a.attrs.endurance + a.attrs.speed + a.attrs.pronePrecision));
  }
  return chosen;
}

// ---------------------------------------------------------------------------
// Fin de saison : montées/descentes, historique, intersaison
// ---------------------------------------------------------------------------
export function endSeason(gameId) {
  tx(() => {
    const game = getGame(gameId);
    const rng = createRng(game.seed + game.season * 7919 + 17);
    const history = JSON.parse(game.history || '[]');
    const calendar = worldOf(game).calendar;
    const champions = [];
    for (const c of COUNTRIES) {
      const teams = all(
        `SELECT t.*, s.points, s.wins, s.podiums FROM teams t JOIN standings s ON s.team_id=t.id AND s.game_id=t.game_id
         WHERE t.game_id=? AND t.country=? ORDER BY t.division, s.points DESC, s.wins DESC, t.name`,
        gameId, c.code,
      );
      for (const div of DIVISIONS) {
        const arr = teams.filter((t) => t.division === div);
        champions.push({
          country: c.code, division: div, teamId: arr[0]?.id, name: arr[0]?.name, points: arr[0]?.points || 0,
          podium: arr.slice(0, 3).map((t) => ({ teamId: t.id, name: t.name, points: t.points || 0 })),
        });
        arr.forEach((t, idx) => {
          let nd = div;
          if (idx < 3 && div > 1) nd = div - 1;
          else if (idx >= arr.length - 3 && div < 3) nd = div + 1;
          const rep = clamp(Math.round((t.reputation || 40) * 0.65 + (20 + Math.min(60, (t.points || 0) / 18) + (4 - div) * 8) * 0.35), 15, 92);
          run(`UPDATE teams SET division=?, last_points=?, season_points=0, reputation=?, sponsor_id=NULL, sponsor=NULL WHERE id=?`, nd, t.points || 0, rep, t.id);
          run(`UPDATE standings SET division=?, country=?, played=0, points=0, wins=0, podiums=0 WHERE game_id=? AND team_id=?`, nd, c.code, gameId, t.id);
        });
      }
    }
    const topAthletes = all(
      `SELECT a.first_name, a.last_name, a.season_points, a.country, t.name team_name, t.division FROM athletes a
       LEFT JOIN teams t ON t.id=a.team_id WHERE a.game_id=? AND a.academy=0 AND a.retired=0 ORDER BY a.season_points DESC LIMIT 12`,
      gameId,
    ).map((r) => ({ name: `${r.first_name} ${r.last_name}`, points: r.season_points, team: r.team_name || 'Libre', division: r.division }));
    history.push({
      season: game.season, worldChampionship: worldChampionshipStandings(game), lastEvent: calendar[calendar.length - 1]?.name, champions, topAthletes, recordedAt: now(),
    });
    run(`UPDATE games SET history=?, phase='offseason' WHERE id=?`, JSON.stringify(history), gameId);
    run(`UPDATE offers SET status='expired' WHERE game_id=? AND status='pending'`, gameId);
    run(`UPDATE athletes SET retained=0 WHERE game_id=? AND retired=0`, gameId);

    // Jeunes diplômés disponibles sur le marché
    for (const c of COUNTRIES) {
      for (let i = 0; i < 10; i++) {
        const a = generateAthlete(rng, { country: c.code, level: 0.22 + rng() * 0.38, age: rng.int(18, 23) });
        insertAthlete(gameId, null, a);
      }
    }

    const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
    const humans = humanTeamIds(gameId);
    const nextSeason = game.season + 1;
    // Photo de fin de saison pour le suivi d'évolution dans l'espace d'entraînement.
    for (const teamId of humans) {
      for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND retired=0`, gameId, teamId)) {
        recordAthleteHistory(gameId, athleteFromRow(row), {
          season: game.season,
          eventIndex: calendar.length - 1,
          week: calendar[calendar.length - 1]?.week ?? null,
          label: `Fin de saison ${game.season}`,
          reason: 'season-end',
        });
      }
    }
    for (const t of teams) {
      generateSponsorOffers(gameId, t, nextSeason, rng);
      if (!humans.has(t.id)) autoSignBestSponsor(gameId, t, nextSeason);
    }

    balanceAiTransferMarket(gameId);
    ensureAiTransferListings(gameId, rng);

    // Offres de transfert de l'IA vers les équipes humaines
    for (const t of teams) {
      if (!humans.has(t.id)) continue;
      const best = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC LIMIT 4`, gameId, t.id).map(athleteFromRow);
      for (const a of best) {
        if (rng.chance(0.45)) continue;
        if (get(`SELECT id FROM offers WHERE game_id=? AND athlete_id=? AND status='pending'`, gameId, a.id)) continue;
        const amount = Math.round((a.value * (1.0 + rng() * 0.4)) / 1000) * 1000;
        const buyers = rng.shuffle(teams.filter((b) => !humans.has(b.id) && b.id !== t.id && b.budget >= amount));
        const buyer = buyers.find((b) => {
          const cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, b.id).c;
          const foreign = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND country<>?`, gameId, b.id, b.country).c;
          const pendingForBuyer = get(`SELECT COUNT(*) c FROM offers WHERE game_id=? AND to_team_id=? AND status='pending'`, gameId, b.id).c;
          return cnt < DIVISION_RULES[b.division].max && foreign + (a.country !== b.country ? 1 : 0) <= MAX_FOREIGN && pendingForBuyer < 2;
        });
        if (!buyer) continue;
        run(
          `INSERT INTO offers (id, game_id, athlete_id, from_team_id, to_team_id, amount, status, season, created_at, kind, last_proposer, updated_at, counter_count)
           VALUES (?,?,?,?,?,?,'pending',?,?,'transfer','buyer',?,0)`,
          randomUUID(), gameId, a.id, t.id, buyer.id, amount, nextSeason, now(), now(),
        );
      }
    }
  });
}

function ageAndRetireAll(gameId, rng) {
  const humans = humanTeamIds(gameId);
  const athletes = all(`SELECT * FROM athletes WHERE game_id=? AND retired=0`, gameId).map(athleteFromRow);
  for (const a of athletes) {
    ageOffseason(a, rng);
    // Les athlètes des équipes humaines ne prennent leur retraite que si le manager choisit de les libérer
    // (leur niveau décline naturellement avec l'âge). Les joueurs IA, eux, raccrochent automatiquement.
    const humanOwned = a.teamId && humans.has(a.teamId);
    if (!humanOwned && (a.age >= 37 || (a.age >= 35 && ratingOf(a.attrs) < 58))) {
      a.retired = 1;
      a.teamId = null;
    }
    saveAthleteState(a);
  }
}

function finalizeHumanRosters(gameId, rng, phase) {
  const humans = humanTeamIds(gameId);
  for (const teamId of humans) {
    const team = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, teamId));
    if (!team) continue;
    // Un athlète laissé sur la liste des transferts à la bascule de saison libère sa place :
    // s'il y a surnombre, les athlètes listés (les moins valorisés d'abord) quittent le club.
    const rules = DIVISION_RULES[team.division];
    const allPros = all(
      `SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value ASC`,
      gameId, teamId,
    ).map(athleteFromRow);
    if (allPros.length > rules.max) {
      let excess = allPros.length - rules.max;
      for (const a of allPros) {
        if (excess <= 0) break;
        if (!a.transferListed) continue;
        a.teamId = null;
        a.retained = 0;
        a.transferListed = false;
        saveAthleteState(a);
        addNews(gameId, teamId, `📋 ${a.firstName} ${a.lastName} quitte le club à l’issue de la liste des transferts.`);
        excess--;
      }
    }
    if (phase === 'offseason') {
      const seniors = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, teamId).map(athleteFromRow);
      for (const a of seniors) {
        if (!a.retained) {
          a.teamId = null;
          a.retained = 0;
          saveAthleteState(a);
          addNews(gameId, teamId, `Fin de contrat : ${a.firstName} ${a.lastName} quitte le club (non conservé).`);
        }
      }
      // Jeunes de l'academy : promotion automatique à 20 ans si place disponible
      const youths = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=1 AND retired=0 ORDER BY age DESC, value DESC`, gameId, teamId).map(athleteFromRow);
      for (const y of youths) {
        if (y.age >= 21) {
          y.academy = 0;
          y.teamId = null;
          saveAthleteState(y);
          addNews(gameId, teamId, `${y.firstName} ${y.lastName} (${y.age} ans) quitte l’academy sans contrat professionnel.`);
          continue;
        }
        if (y.age >= 20) {
          const cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`, gameId, teamId).c;
          const foreign = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND country<>?`, gameId, teamId, team.country).c;
          const foreignOk = y.country === team.country || foreign < MAX_FOREIGN;
          if (cnt < rules.max && foreignOk) {
            y.academy = 0;
            y.retained = 1;
            y.value = computeValue(y);
            y.salary = computeSalary(y.value);
            applyTransferLock(y, gameClockMs(getGame(gameId)));
            saveAthleteState(y);
            addNews(gameId, teamId, `🎓 ${y.firstName} ${y.lastName} sort de l’academy et intègre l’équipe première !`);
          }
        }
      }
    }
    const info = rosterInfo(gameId, team);
    if (!info.ok) {
      throw new Error(`Effectif de « ${team.name} » invalide : ${info.msg} Conservez/libérez vos athlètes ou recrutez avant de démarrer la saison.`);
    }
    if (!team.sponsor) autoSignBestSponsor(gameId, team, getGame(gameId).season + (phase === 'offseason' ? 1 : 0));
    const finances = financialOutlook(gameId, team);
    const cash = get(`SELECT budget FROM teams WHERE id=?`, team.id).budget;
    if (cash < finances.requiredReserve) throw new Error(`Trésorerie insuffisante pour « ${team.name} » : ${Math.ceil(finances.requiredReserve - cash).toLocaleString('fr-FR')} € à trouver pour couvrir le premier mois. Vendez des coureurs ou réduisez la masse salariale avant de démarrer la saison.`);
  }
}

// Les clubs déficitaires cèdent des actifs aux clubs disposant d'un vrai excédent.
// Aucun solde négatif n'est effacé et les remplaçants sont payés à leur valeur.
export function balanceAiTransferMarket(gameId) {
  const game = getGame(gameId);
  assertTransferWindow(game);
  const humans = humanTeamIds(gameId), clock = gameClockMs(game);
  const states = new Map(all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow)
    .map((team) => [team.id, { team, budget: team.budget, roster: [] }]));
  const free = new Map();
  for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND academy=0 AND retired=0`, gameId)) {
    const athlete = athleteFromRow(row);
    if (athlete.teamId) states.get(athlete.teamId)?.roster.push(athlete);
    else free.set(athlete.id, athlete);
  }
  const ratings = new Map();
  const rating = (a) => { if (!ratings.has(a.id)) ratings.set(a.id, ratingOf(a.attrs)); return ratings.get(a.id); };
  const finances = (state) => {
    const reserve = state.roster.reduce((s, a) => s + a.salary, 0) + 4 * WEEKLY_OPERATING_COST[state.team.division];
    const fees = state.roster.reduce((s, a) => s + (a.retained ? 0 : Math.round(a.value * RETENTION_RATE)), 0);
    return { available: state.budget - reserve - fees, gap: Math.max(0, reserve + fees - state.budget) };
  };
  const clubs = [...states.values()].filter((s) => !humans.has(s.team.id));
  let trades = 0;
  for (const seller of [...clubs].sort((a, b) => a.budget - b.budget)) {
    for (let attempt = 0; attempt < 5 && finances(seller).gap > 0; attempt++) {
      let sold = false;
      for (const a of [...seller.roster].sort((a, b) => b.value - a.value).filter((a) => transferLockRemainingMs(a, clock) === 0)) {
        const price = Math.round(a.value * .95 / 1000) * 1000;
        let replacement = null;
        if (seller.roster.length <= DIVISION_RULES[seller.team.division].min) {
          replacement = [...free.values()].filter((r) => r.country === seller.team.country && r.value < price * .4).sort((a, b) => a.value - b.value)[0];
          if (!replacement) continue;
        }
        for (const buyer of [...clubs].filter((b) => b !== seller && finances(b).available >= price + a.salary).sort((a, b) => b.budget - a.budget)) {
          const weak = [...buyer.roster].sort((a, b) => rating(a) - rating(b))[0];
          if (weak && rating(a) < rating(weak) + 1.5) continue;
          const full = buyer.roster.length >= DIVISION_RULES[buyer.team.division].max;
          const foreign = buyer.roster.filter((x) => x.country !== buyer.team.country).length - (full && weak?.country !== buyer.team.country ? 1 : 0);
          if (a.country !== buyer.team.country && foreign >= MAX_FOREIGN) continue;
          tx(() => {
            if (full && weak) { weak.teamId = null; weak.retained = 0; weak.transferListed = false; saveAthleteState(weak); }
            a.teamId = buyer.team.id; a.retained = 1; a.transferListed = false; applyTransferLock(a, clock); saveAthleteState(a);
            run(`UPDATE teams SET budget=budget-? WHERE id=?`, price, buyer.team.id);
            run(`UPDATE teams SET budget=budget+? WHERE id=?`, price, seller.team.id);
            if (replacement) {
              replacement.teamId = seller.team.id; replacement.retained = 1; applyTransferLock(replacement, clock); saveAthleteState(replacement);
              run(`UPDATE teams SET budget=budget-? WHERE id=?`, replacement.value, seller.team.id);
            }
            run(`UPDATE offers SET status='expired' WHERE game_id=? AND athlete_id=? AND status='pending'`, gameId, a.id);
          });
          if (full && weak) { buyer.roster = buyer.roster.filter((r) => r.id !== weak.id); free.set(weak.id, weak); }
          seller.roster = seller.roster.filter((r) => r.id !== a.id);
          buyer.roster.push(a); buyer.budget -= price; seller.budget += price;
          if (replacement) { free.delete(replacement.id); seller.roster.push(replacement); seller.budget -= replacement.value; }
          trades++; sold = true; break;
        }
        if (sold) break;
      }
      if (!sold) break;
    }
  }
  return trades;
}

function aiOffseason(gameId, rng) {
  balanceAiTransferMarket(gameId);
  const clock = gameClockMs(getGame(gameId));
  const humans = humanTeamIds(gameId);
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  // 1) Conservation des joueurs par l'IA (prime de 6 % de la valeur)
  for (const t of teams) {
    if (humans.has(t.id)) continue;
    const seniors = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC`, gameId, t.id).map(athleteFromRow);
    const rules = DIVISION_RULES[t.division];
    let budget = t.budget;
    let kept = 0;
    for (const a of seniors) {
      const fee = a.retained ? 0 : Math.round(a.value * RETENTION_RATE);
      const mustKeep = kept < rules.min;
      if (kept < rules.max && (budget >= fee || mustKeep)) {
        a.retained = 1;
        saveAthleteState(a);
        budget -= fee;
        kept++;
      } else {
        a.teamId = null;
        a.retained = 0;
        saveAthleteState(a);
      }
    }
    run(`UPDATE teams SET budget=? WHERE id=?`, budget, t.id);
  }
  // 2) Recrutement des agents libres par l'IA
  for (const t of teams) {
    if (humans.has(t.id)) continue;
    const rules = DIVISION_RULES[t.division];
    const target = Math.max(rules.min, Math.min(rules.max, Math.round(rules.min + (rules.max - rules.min) * 0.6)));
    const roster = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, t.id);
    if (roster.length >= target) continue;
    const needs = target - roster.length;
    const foreign = roster.filter((a) => a.country !== t.country).length;
    const budget = get(`SELECT budget FROM teams WHERE id=?`, t.id).budget;
    const pool = all(`SELECT * FROM athletes WHERE game_id=? AND team_id IS NULL AND academy=0 AND retired=0 ORDER BY value DESC`, gameId).map(athleteFromRow);
    let count = 0;
    let foreignLeft = MAX_FOREIGN - foreign;
    let spent = 0;
    for (let i = 0; i < pool.length && count < needs; i++) {
      const a = pool[i];
      if (a.country !== t.country) {
        if (foreignLeft <= 0) continue;
      }
      const remainingBudget = budget - spent;
      const mustFill = roster.length + count < rules.min;
      if (remainingBudget < a.value) continue;
      if (remainingBudget - a.value < financialOutlook(gameId, t).requiredReserve && !mustFill) continue;
      const lockUntil = Math.max(a.transferLockedUntil || 0, clock + TRANSFER_LOCK_MS);
      run(`UPDATE athletes SET team_id=?, transfer_locked_until=? WHERE id=?`, t.id, lockUntil, a.id);
      spent += a.value;
      count++;
      if (a.country !== t.country) foreignLeft--;
    }
    run(`UPDATE teams SET budget=? WHERE id=?`, budget - spent, t.id);
  }
  // 3) Sécurité : compléter les effectifs IA trop courts avec des jeunes du cru
  for (const t of teams) {
    if (humans.has(t.id)) continue;
    const rules = DIVISION_RULES[t.division];
    let cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, t.id).c;
    while (cnt < rules.min) {
      const a = generateAthlete(rng, { country: t.country, level: 0.3, age: rng.int(18, 22) });
      insertAthlete(gameId, t.id, a);
      run(`UPDATE teams SET budget=budget-? WHERE id=?`, a.value, t.id);
      cnt++;
    }
  }
}

function resetForNewSeason(gameId) {
  run(`UPDATE standings SET played=0, points=0, wins=0, podiums=0 WHERE game_id=?`, gameId);
  run(`UPDATE teams SET season_points=0 WHERE game_id=?`, gameId);
  run(`UPDATE offers SET status='expired' WHERE game_id=? AND status='pending'`, gameId);
  run(`UPDATE athletes SET transfer_listed=0 WHERE game_id=?`, gameId);
}

export function seedAcademyPools(gameId, rng = null) {
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  tx(() => {
    for (const team of teams) {
      const level = team.infra?.academy || 0;
      // Au démarrage de la saison, quelques talents sont déjà détectés (en pool de
      // recrutement, sans créer gratuitement de jeunes dans l'academy) ; les autres
      // arrivent au fil des semaines via refreshAcademyPools.
      const initial = level >= 1 ? Math.min(academyPoolCap(level), Math.max(2, level)) : 0;
      setAcademyPool(gameId, team.id, initial);
    }
    const game = getGame(gameId);
    if (game) {
      const world = parseJson(game.world, {});
      if (!world.academyPoolSeeded) {
        run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...world, academyPoolSeeded: true }), gameId);
      }
    }
  });
}

export function startPreseason(gameId) {
  tx(() => {
    const game = getGame(gameId);
    if (game.phase !== 'preseason') throw new Error('La saison a déjà démarré.');
    const rng = createRng(game.seed + 555);
    finalizeHumanRosters(gameId, rng, 'preseason');
    run(`UPDATE athletes SET transfer_listed=0 WHERE game_id=?`, gameId);
    run(`UPDATE offers SET status='expired' WHERE game_id=? AND status='pending'`, gameId);
    const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
    const humans = humanTeamIds(gameId);
    for (const t of teams) {
      if (!humans.has(t.id)) autoSignBestSponsor(gameId, t, 1);
    }
    const world = { ...parseJson(game.world, {}), academyPoolSeeded: true };
    run(`UPDATE games SET phase='season', current_event=0, world=? WHERE id=?`, JSON.stringify(world), gameId);
    ensureStageRegistrations(gameId, 1, 0);
  });
  seedAcademyPools(gameId);
  for (const teamId of humanTeamIds(gameId)) {
    addNews(gameId, teamId, `🚀 La saison 1 démarre ! Bonne chance à tous les clubs.`);
    for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND retired=0`, gameId, teamId)) {
      recordAthleteHistory(gameId, athleteFromRow(row), { season: 1, eventIndex: 0, week: 0, label: 'Début de saison 1', reason: 'season-start' });
    }
  }
}

export function startNextSeason(gameId) {
  tx(() => {
    const game = getGame(gameId);
    if (game.phase !== 'offseason') throw new Error('L’intersaison n’est pas en cours.');
    const nextSeason = game.season + 1;
    const rng = createRng(game.seed + nextSeason * 100003 + 7);

    // Reset des sponsors pour la nouvelle saison (les offres de la saison N+1 sont déjà créées)
    ageAndRetireAll(gameId, rng);
    aiOffseason(gameId, rng);
    finalizeHumanRosters(gameId, rng, 'offseason');

    const calendar = generateCalendar(rng);
    prepareSeasonRaces(gameId, nextSeason, calendar);
    resetForNewSeason(gameId);
    run(
      `UPDATE games SET season=?, phase='season', current_event=0, world=? WHERE id=?`,
      nextSeason, JSON.stringify({ ...worldOf(game), calendar, academyPoolSeeded: true }), gameId,
    );
    ensureStageRegistrations(gameId, nextSeason, 0);
  });
  seedAcademyPools(gameId);
  const game = getGame(gameId);
  for (const teamId of humanTeamIds(gameId)) {
    addNews(gameId, teamId, `🏁 La saison ${game.season} démarre ! Consultez le calendrier et composez vos alignements.`);
    for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND retired=0`, gameId, teamId)) {
      recordAthleteHistory(gameId, athleteFromRow(row), { season: game.season, eventIndex: 0, week: 0, label: `Début de saison ${game.season}`, reason: 'season-start' });
    }
  }
}

// ---------------------------------------------------------------------------
// Academy
// ---------------------------------------------------------------------------
export function academyCapacity(level) {
  return level <= 0 ? 0 : 2 + level * 2;
}

// Taille maximale du bassin de talents détectés disponibles au recrutement.
export function academyPoolCap(level) {
  const cap = academyCapacity(level);
  return level <= 0 ? 0 : Math.max(2, Math.min(8, cap));
}

export function academyProspectCount(gameId, teamId) {
  return get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=1 AND retired=0`, gameId, teamId).c;
}

export function getAcademyPool(gameId, teamId) {
  const row = get(`SELECT academy_pool FROM teams WHERE id=? AND game_id=?`, teamId, gameId);
  return Math.max(0, row?.academy_pool ?? 0);
}

export function setAcademyPool(gameId, teamId, value) {
  run(`UPDATE teams SET academy_pool=? WHERE id=? AND game_id=?`, Math.max(0, Math.round(value)), teamId, gameId);
}

// Les talents de l'academy sont détectés au fur et à mesure de la saison (appelé
// une fois par semaine en fin de semaine sportive, soit au plus 15 vagues/saison).
// Le pool compte les jeunes détectés disponibles au recrutement, indépendamment du
// nombre de jeunes déjà formés dans l'academy (plafonné à poolCap).
export function refreshAcademyPools(gameId, rng = createRng(hashStr(`${gameId}:${Date.now()}`))) {
  const game = getGame(gameId);
  if (!game || game.phase !== 'season') return 0;
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  let added = 0;
  tx(() => {
    for (const team of teams) {
      const level = team.infra?.academy || 0;
      if (level < 1) continue;
      const poolCap = academyPoolCap(level);
      const pool = getAcademyPool(gameId, team.id);
      const room = Math.max(0, poolCap - pool);
      if (room <= 0) continue;
      const chance = 0.75 + level * 0.03;
      let incoming = rng() < chance ? 1 : 0;
      if (level >= 3 && rng() < 0.12 * (level - 2)) incoming += 1;
      incoming = Math.min(incoming, room, 2);
      if (incoming <= 0) continue;
      setAcademyPool(gameId, team.id, pool + incoming);
      added += incoming;
    }
  });
  return added;
}

// Migration douce des parties existantes : remplace les prénoms féminins générés
// avant le passage à un monde 100 % masculin par un prénom masculin du même pays.
export function migrateToMaleOnlyNames() {
  const banned = new Set(PREVIOUSLY_GENERATED_FEMALE_NAMES);
  const rows = all(`SELECT id, country, first_name FROM athletes`);
  let changed = 0;
  tx(() => {
    for (const row of rows) {
      if (!banned.has(row.first_name)) continue;
      const pool = COUNTRY_BY_CODE[row.country]?.firstNames || COUNTRY_BY_CODE.FRA.firstNames;
      const replacement = pool[hashStr(String(row.id)) % pool.length];
      if (replacement && replacement !== row.first_name) {
        run(`UPDATE athletes SET first_name=? WHERE id=?`, replacement, row.id);
        changed++;
      }
    }
  });
  return changed;
}

export function generateProspects(gameId, team, rng, count) {
  const level = team.infra.academy;
  const others = COUNTRY_CODES.filter((x) => x !== team.country);
  const ids = [];
  for (let i = 0; i < count; i++) {
    const country = rng.chance(0.85) ? team.country : rng.pick(others);
    const a = generateAcademyAthlete(rng, { country, academyLevel: level });
    ids.push(insertAthlete(gameId, team.id, a));
  }
  return ids;
}

// Migrations douces des données des parties existantes : caractéristique récupération,
// nouveaux traits de personnalité, sites préférés (au lieu des profils de parcours),
// moral et plans d'entraînement individuels, initialisation unique du pool academy.
// Idempotente : ne re-remplit jamais un pool déjà initialisé à chaque démarrage serveur.
export function migrateLegacyData() {
  const rows = all(`SELECT * FROM athletes`);
  let changed = 0;
  tx(() => {
    for (const row of rows) {
      const a = athleteFromRow(row);
      let needsSave = row.morale == null || row.training == null || row.morale !== row.team_conf;
      const rawAttrs = parseJson(row.attrs, {});
      const rawPot = parseJson(row.potentials, {});
      const rawHidden = parseJson(row.hidden, {});
      const rawChar = parseJson(row.character, []);
      if (rawAttrs.recovery == null || rawPot.recovery == null) needsSave = true;
      if (!VENUE_INFO[rawHidden.preferredCourse] || rawHidden.preferredVenue !== rawHidden.preferredCourse) needsSave = true;
      if (JSON.stringify(rawChar) !== JSON.stringify(a.character)) needsSave = true;
      if (!needsSave) continue;
      if (rawAttrs.recovery == null) a.attrs.recovery = 50;
      if (rawPot.recovery == null) a.potentials.recovery = Math.min(MAX_ATHLETE_RATING, a.attrs.recovery + 8);
      saveAthleteState(a);
      changed++;
    }
    for (const { venue } of all(`SELECT DISTINCT venue FROM races WHERE venue IS NOT NULL`)) {
      const replacement = canonicalVenue(venue);
      if (replacement !== venue) {
        run(`UPDATE races SET venue=? WHERE venue=?`, replacement, venue);
        changed++;
      }
    }
    for (const race of all(`SELECT id,type,course,venue FROM races WHERE status IN ('pending','live')`)) {
      const course = parseJson(race.course, null);
      if (!course) continue;
      const repaired = repairCourseFacilities(course, race.type);
      if (repaired !== course) {
        run(`UPDATE races SET course=? WHERE id=?`, JSON.stringify(normalizeCourse({ ...repaired, venue: race.venue }, race.type)), race.id);
        changed++;
      }
    }
    for (const g of all(`SELECT id, world, phase FROM games`)) {
      const world = parseJson(g.world, {});
      let venuesChanged = false;
      for (const event of world.calendar || []) {
        const venue = canonicalVenue(event.venue || event.name);
        if (venue === (event.venue || event.name)) continue;
        event.venue = venue;
        event.name = venue;
        event.hostCountry = VENUE_INFO[venue]?.country || event.hostCountry;
        venuesChanged = true;
        changed++;
      }
      if (venuesChanged) run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify(world), g.id);
      if (world.academyPoolSeeded) continue;
      const teams = all(`SELECT * FROM teams WHERE game_id=?`, g.id).map(teamFromRow);
      for (const team of teams) {
        const level = team.infra?.academy || 0;
        const initial = level >= 1 ? Math.min(academyPoolCap(level), Math.max(2, level)) : 0;
        if (getAcademyPool(g.id, team.id) === 0 && initial > 0) {
          setAcademyPool(g.id, team.id, initial);
          changed++;
        }
      }
      run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...world, academyPoolSeeded: true }), g.id);
    }
  });
  return changed;
}

// Préserve les résultats, les contrats signés et la trésorerie des sauvegardes.
// Un calendrier en cours reste jouable jusqu'à sa dernière étape.
export function migrateSeasonRules() {
  let changed = 0;
  tx(() => {
    for (const game of all(`SELECT * FROM games`)) {
      const world = worldOf(game);
      if (world.economyVersion >= ECONOMY_VERSION) continue;
      for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND retired=0`, game.id)) {
        const athlete = athleteFromRow(row);
        athlete.value = computeValue(athlete);
        athlete.salary = computeSalary(athlete.value);
        saveAthleteState(athlete);
      }
      if (game.phase === 'preseason' && !get(`SELECT id FROM races WHERE game_id=? AND season=? AND status<>'pending' LIMIT 1`, game.id, game.season)) {
        run(`DELETE FROM lineups WHERE race_id IN (SELECT id FROM races WHERE game_id=? AND season=?)`, game.id, game.season);
        run(`DELETE FROM stage_registrations WHERE game_id=? AND season=?`, game.id, game.season);
        run(`DELETE FROM races WHERE game_id=? AND season=?`, game.id, game.season);
        world.calendar = generateCalendar(createRng(game.seed + game.season * 7919));
        run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify(world), game.id);
        prepareSeasonRaces(game.id, game.season, world.calendar);
      }
      if (transferWindowOpen(game)) {
        const sponsorSeason = game.season + (game.phase === 'offseason' ? 1 : 0);
        run(`DELETE FROM sponsors WHERE game_id=? AND season=? AND signed=0`, game.id, sponsorSeason);
        const rng = createRng(game.seed + 555);
        for (const team of all(`SELECT * FROM teams WHERE game_id=? AND sponsor IS NULL`, game.id).map(teamFromRow)) generateSponsorOffers(game.id, team, sponsorSeason, rng);
      }
      run(`UPDATE offers SET status='expired' WHERE game_id=? AND status='pending'`, game.id);
      if (!transferWindowOpen(game)) run(`UPDATE athletes SET transfer_listed=0 WHERE game_id=?`, game.id);
      run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...world, economyVersion: ECONOMY_VERSION }), game.id);
      changed++;
    }
  });
  return changed;
}

// Recaler une seule fois les anciennes échelles (précision 35–95, vitesse 22–95)
// sur 45–95. Lire les valeurs brutes avant toute normalisation au nouveau minimum.
export function migrateShootingRatings() {
  let changed = 0;
  tx(() => {
    for (const game of all(`SELECT id,world FROM games`)) {
      const world = parseJson(game.world, {});
      if (world.shootingRatingsVersion >= 1) continue;
      for (const row of all(`SELECT * FROM athletes WHERE game_id=?`, game.id)) {
        const attrs = parseJson(row.attrs, {}), potentials = parseJson(row.potentials, {});
        for (const key of SHOOTING_ATTRS) {
          const oldMinimum = key.endsWith('Precision') ? 35 : 22;
          const rescale = (value) => round1(MIN_SHOOTING_RATING +
            (clamp(Number.isFinite(Number(value)) ? Number(value) : 50, oldMinimum, MAX_ATHLETE_RATING) - oldMinimum) *
            (MAX_ATHLETE_RATING - MIN_SHOOTING_RATING) / (MAX_ATHLETE_RATING - oldMinimum));
          potentials[key] = rescale(potentials[key] ?? attrs[key]);
          attrs[key] = rescale(attrs[key]);
        }
        const athlete = athleteFromRow({ ...row, attrs, potentials });
        athlete.value = computeValue(athlete);
        saveAthleteState(athlete);
        changed++;
      }
      run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...world, shootingRatingsVersion: 1 }), game.id);
    }
  });
  return changed;
}

export function migrateNationRules() {
  let changed = 0;
  tx(() => {
    for (const game of all(`SELECT * FROM games`)) {
      const world = worldOf(game);
      const present = new Set(all(`SELECT DISTINCT country FROM teams WHERE game_id=?`, game.id).map((t) => t.country));
      const missing = COUNTRIES.filter((country) => !present.has(country.code));
      if (world.nationRulesVersion >= 1 && !missing.length) continue;
      const rng = createRng(game.seed + 819173);
      for (const country of missing) {
        const used = new Set();
        for (const division of DIVISIONS) {
          const names = makeTeamNames(rng, country, TEAMS_PER_DIVISION, used);
          for (let slot = 0; slot < TEAMS_PER_DIVISION; slot++) {
            const id = createTeamWithRoster(game.id, rng, country, division, slot, names[slot]);
            const team = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, id));
            const sponsorSeason = game.season + (game.phase === 'offseason' ? 1 : 0);
            generateSponsorOffers(game.id, team, sponsorSeason, rng);
            autoSignBestSponsor(game.id, team, sponsorSeason);
          }
        }
      }
      const season = game.season + (game.phase === 'offseason' ? 1 : 0);
      seedWorldChampions(game.id, game.season === 1 ? COUNTRY_CODES : missing.map((c) => c.code), season);
      if (game.phase !== 'offseason') {
        const remaining = (world.calendar || []).filter((event) => game.phase === 'preseason' || event.index >= game.current_event);
        prepareSeasonRaces(game.id, game.season, remaining, { countries: missing, skipExisting: true });
      }
      const latest = worldOf(getGame(game.id));
      run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify({ ...latest, nationRulesVersion: 1 }), game.id);
      changed++;
    }
  });
  return changed;
}

export function migrateAthleteRatings() {
  let changed = 0;
  tx(() => {
    for (const row of all(`SELECT * FROM athletes`)) {
      const athlete = athleteFromRow(row);
      const previous = parseJson(row.attrs, {}), potentials = parseJson(row.potentials, {});
      if (!PURE_ATTRS.some((key) => previous[key] !== athlete.attrs[key] || potentials[key] !== athlete.potentials[key])) continue;
      athlete.value = computeValue(athlete);
      saveAthleteState(athlete);
      changed++;
    }
  });
  return changed;
}
