import { randomUUID } from 'node:crypto';
import { get, all, run, tx } from '../db.js';
import {
  COUNTRIES, COUNTRY_BY_CODE, COUNTRY_CODES, DIVISIONS, DIVISION_RULES, TEAMS_PER_DIVISION, RACE_TYPES,
  EVENT_PROGRAM, EVENT_COUNT, INFRA_DEFAULT, BUDGET_BY_DIVISION, LEVEL_BY_DIVISION, MAX_FOREIGN, RETENTION_RATE,
  PREVIOUSLY_GENERATED_FEMALE_NAMES,
} from './data.js';
import { createRng, clamp, round1, hashStr } from './rng.js';
import {
  generateAthlete, raceScore, developWeekly, ageOffseason, ratingOf,
} from './athletes.js';
import { generateCourse } from './course.js';

const now = () => Date.now();

// ---------------------------------------------------------------------------
// Conversions lignes SQLite <-> objets
// ---------------------------------------------------------------------------
export function athleteFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    gameId: row.game_id,
    teamId: row.team_id,
    country: row.country,
    firstName: row.first_name,
    lastName: row.last_name,
    age: row.age,
    attrs: JSON.parse(row.attrs),
    potentials: JSON.parse(row.potentials),
    hidden: JSON.parse(row.hidden),
    character: JSON.parse(row.character),
    form: row.form,
    fatigue: row.fatigue,
    confLong: row.conf_long,
    confShort: row.conf_short,
    teamConf: row.team_conf,
    value: row.value,
    salary: row.salary,
    seasonPoints: row.season_points,
    careerPoints: row.career_points,
    careerRaces: row.career_races,
    seasonRaces: row.season_races,
    academy: row.academy,
    retained: row.retained,
    retired: row.retired,
  };
}

export function insertAthlete(gameId, teamId, a, id = randomUUID()) {
  run(
    `INSERT INTO athletes (id, game_id, team_id, country, first_name, last_name, age, attrs, potentials, hidden, character, form, fatigue, conf_long, conf_short, team_conf, value, salary, season_points, career_points, career_races, season_races, academy, retained, retired)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, gameId, teamId, a.country, a.firstName, a.lastName, a.age, JSON.stringify(a.attrs), JSON.stringify(a.potentials),
    JSON.stringify(a.hidden), JSON.stringify(a.character), a.form, a.fatigue, a.confLong, a.confShort, a.teamConf, a.value, a.salary,
    a.seasonPoints || 0, a.careerPoints || 0, a.careerRaces || 0, a.seasonRaces || 0, a.academy ? 1 : 0, a.retained ? 1 : 0, a.retired ? 1 : 0,
  );
  return id;
}

export function saveAthleteState(a) {
  run(
    `UPDATE athletes SET team_id=?, age=?, attrs=?, potentials=?, hidden=?, character=?, form=?, fatigue=?, conf_long=?, conf_short=?, team_conf=?, value=?, salary=?, season_points=?, career_points=?, career_races=?, season_races=?, academy=?, retained=?, retired=? WHERE id=?`,
    a.teamId, a.age, JSON.stringify(a.attrs), JSON.stringify(a.potentials), JSON.stringify(a.hidden), JSON.stringify(a.character),
    round1(a.form), round1(a.fatigue), round1(a.confLong), round1(a.confShort), round1(a.teamConf), a.value, a.salary,
    round1(a.seasonPoints || 0), round1(a.careerPoints || 0), a.careerRaces || 0, a.seasonRaces || 0, a.academy ? 1 : 0,
    a.retained ? 1 : 0, a.retired ? 1 : 0, a.id,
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

// ---------------------------------------------------------------------------
// Calendrier & création de parties
// ---------------------------------------------------------------------------
export function generateCalendar(rng) {
  const hostSeq = ['FRA', 'GER', 'NOR', 'FRA', 'GER', 'NOR', 'FRA', 'GER', 'NOR', 'FRA'];
  const events = [];
  for (let i = 0; i < EVENT_COUNT; i++) {
    const host = COUNTRY_BY_CODE[hostSeq[i % hostSeq.length]];
    const kind = rng.pick(['montagne', 'rouleur', 'technicien']);
    events.push({
      index: i,
      name: host.eventNames[i % host.eventNames.length],
      hostCountry: host.code,
      kind,
      rngSeed: rng.int(1, 2 ** 30),
      program: EVENT_PROGRAM[i],
    });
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

function createTeamWithRoster(gameId, rng, c, div, slot, nameInfo) {
  const teamId = randomUUID();
  const infra = { ...INFRA_DEFAULT };
  const level = LEVEL_BY_DIVISION[div] + (rng() - 0.5) * 0.1 - slot * 0.002;
  const budget = Math.round((BUDGET_BY_DIVISION[div] + rng.int(-15, 25) * 1000) / 1000) * 1000;
  const reputation = clamp(22 + (3 - div) * 12 + rng.int(0, 14) + (slot < 6 ? 6 : 0), 15, 85);
  run(
    `INSERT INTO teams (id, game_id, country, division, slot, name, short_name, city, budget, sponsor_id, sponsor, is_ai, infra, intensity, reputation, season_points, last_points)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    teamId, gameId, c.code, div, slot, nameInfo.name, nameInfo.shortName, nameInfo.city, budget, null, null, 1,
    JSON.stringify(infra), 1, reputation, 0, 0,
  );
  run(`INSERT INTO standings (game_id, team_id, division, country, played, points, wins, podiums) VALUES (?,?,?,?,?,?,?,?)`, gameId, teamId, div, c.code, 0, 0, 0, 0);

  const range = DIVISION_RULES[div];
  const count = rng.int(range.min, range.max);
  const foreignCount = div === 1 ? rng.int(1, 2) : div === 2 ? rng.int(0, 2) : rng.int(0, 1);
  const homeCount = count - foreignCount;
  const others = COUNTRY_CODES.filter((x) => x !== c.code);
  for (let i = 0; i < homeCount; i++) {
    const age = rng.chance(0.3) ? rng.int(18, 21) : rng.int(21, 33);
    const a = generateAthlete(rng, { country: c.code, level: level + (rng() - 0.5) * 0.08, age });
    insertAthlete(gameId, teamId, a);
  }
  for (let i = 0; i < foreignCount; i++) {
    const age = rng.chance(0.25) ? rng.int(19, 22) : rng.int(22, 32);
    const a = generateAthlete(rng, { country: rng.pick(others), level: level - 0.02 + (rng() - 0.5) * 0.08, age });
    insertAthlete(gameId, teamId, a);
  }
  return teamId;
}

function prepareSeasonRaces(gameId, season, calendar) {
  for (const event of calendar) {
    event.program.forEach((type, raceIndex) => {
      const raceRng = createRng(event.rngSeed + raceIndex * 7919 + 13);
      const course = generateCourse(raceRng, type, event.kind);
      const courseJson = JSON.stringify(course);
      for (const c of COUNTRIES) {
        for (const div of DIVISIONS) {
          run(
            `INSERT INTO races (id, game_id, season, event_index, race_index, type, country, division, weight, course, status, results, created_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            randomUUID(), gameId, season, event.index, raceIndex, type, c.code, div, RACE_TYPES[type].weight, courseJson, 'pending', null, now(),
          );
        }
      }
    });
  }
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
      gameId, code, name, ownerId, s, 1, 'preseason', 0, JSON.stringify({ calendar }), '[]', now(),
    );
    for (const c of COUNTRIES) {
      const used = new Set();
      for (const div of DIVISIONS) {
        const names = makeTeamNames(rng, c, TEAMS_PER_DIVISION, used);
        for (let slot = 0; slot < TEAMS_PER_DIVISION; slot++) {
          createTeamWithRoster(gameId, rng, c, div, slot, names[slot]);
        }
      }
    }
    prepareSeasonRaces(gameId, 1, calendar);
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
  const divFactor = { 1: 1.2, 2: 0.8, 3: 0.5 }[team.division] || 0.5;
  const top = get(`SELECT MAX(value) v FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, team.id);
  const starFactor = 1 + Math.min(0.3, (top?.v || 0) / 2500000);
  const rep = (team.reputation || 40) + (team.division === 1 ? 20 : team.division === 2 ? 8 : 0);
  const tiers = [0, 1, 2].filter((t) => t === 0 || (t === 1 && rep >= 36) || (t === 2 && rep >= 62));
  const base = [180000, 450000, 950000];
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
  const seniors = all(`SELECT country FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, team.id);
  const foreign = seniors.filter((a) => a.country !== team.country).length;
  const rules = DIVISION_RULES[team.division];
  let msg = null;
  if (seniors.length < rules.min) msg = `Effectif insuffisant : ${seniors.length}/${rules.min} athlètes minimum en ${rules.label}.`;
  else if (seniors.length > rules.max) msg = `Effectif trop grand : ${seniors.length}/${rules.max} athlètes maximum en ${rules.label}.`;
  else if (foreign > MAX_FOREIGN) msg = `Trop de coureurs étrangers : ${foreign}/${MAX_FOREIGN} autorisés.`;
  return { count: seniors.length, foreign, ok: !msg, msg };
}

export function autoSelectAthletes(athletes, race, count, course) {
  const c = course || JSON.parse(race.course);
  let pool = athletes.filter((a) => !a.academy && !a.retired && a.fatigue < 92);
  if (pool.length < count) pool = athletes.filter((a) => !a.academy && !a.retired);
  const scored = pool
    .map((a) => ({ a, score: raceScore(a, race.type, c.kind) }))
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
      season: game.season, lastEvent: calendar[calendar.length - 1]?.name, champions, topAthletes, recordedAt: now(),
    });
    run(`UPDATE games SET history=?, phase='offseason' WHERE id=?`, JSON.stringify(history), gameId);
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
    for (const t of teams) {
      generateSponsorOffers(gameId, t, nextSeason, rng);
      if (!humans.has(t.id)) autoSignBestSponsor(gameId, t, nextSeason);
    }

    // Offres de transfert de l'IA vers les équipes humaines
    for (const t of teams) {
      if (!humans.has(t.id)) continue;
      const best = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC LIMIT 4`, gameId, t.id).map(athleteFromRow);
      for (const a of best) {
        if (rng.chance(0.45)) continue;
        if (get(`SELECT id FROM offers WHERE game_id=? AND athlete_id=? AND status='pending'`, gameId, a.id)) continue;
        const amount = Math.round((a.value * (1.0 + rng() * 0.4)) / 1000) * 1000;
        const buyers = rng.shuffle(teams.filter((b) => !humans.has(b.id) && b.id !== t.id && b.budget >= amount * 0.5));
        const buyer = buyers.find((b) => {
          const cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, b.id).c;
          const foreign = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND country<>?`, gameId, b.id, b.country).c;
          const pendingForBuyer = get(`SELECT COUNT(*) c FROM offers WHERE game_id=? AND to_team_id=? AND status='pending'`, gameId, b.id).c;
          return cnt < DIVISION_RULES[b.division].max && foreign + (a.country !== b.country ? 1 : 0) <= MAX_FOREIGN && pendingForBuyer < 2;
        });
        if (!buyer) continue;
        run(
          `INSERT INTO offers (id, game_id, athlete_id, from_team_id, to_team_id, amount, status, season, created_at, kind) VALUES (?,?,?,?,?,?,'pending',?,?,'transfer')`,
          randomUUID(), gameId, a.id, t.id, buyer.id, amount, nextSeason, now(),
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
          const cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, teamId).c;
          if (cnt < DIVISION_RULES[team.division].max) {
            y.academy = 0;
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
  }
}

function aiOffseason(gameId, rng) {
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
      const fee = Math.round(a.value * RETENTION_RATE);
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
      if (remainingBudget < a.value * 0.55 && !mustFill) continue;
      run(`UPDATE athletes SET team_id=? WHERE id=?`, t.id, a.id);
      spent += Math.min(a.value, Math.max(0, remainingBudget));
      count++;
      if (a.country !== t.country) foreignLeft--;
    }
    run(`UPDATE teams SET budget=? WHERE id=?`, Math.max(0, budget - spent), t.id);
  }
  // 3) Sécurité : compléter les effectifs IA trop courts avec des jeunes du cru
  for (const t of teams) {
    if (humans.has(t.id)) continue;
    const rules = DIVISION_RULES[t.division];
    let cnt = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, t.id).c;
    while (cnt < rules.min) {
      const a = generateAthlete(rng, { country: t.country, level: 0.3, age: rng.int(18, 22) });
      insertAthlete(gameId, t.id, a);
      cnt++;
    }
  }
}

function resetForNewSeason(gameId) {
  run(`UPDATE standings SET played=0, points=0, wins=0, podiums=0 WHERE game_id=?`, gameId);
  run(`UPDATE teams SET season_points=0 WHERE game_id=?`, gameId);
  run(`UPDATE offers SET status='expired' WHERE game_id=? AND status='pending'`, gameId);
}

export function startPreseason(gameId) {
  tx(() => {
    const game = getGame(gameId);
    if (game.phase !== 'preseason') throw new Error('La saison a déjà démarré.');
    const rng = createRng(game.seed + 555);
    finalizeHumanRosters(gameId, rng, 'preseason');
    const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
    const humans = humanTeamIds(gameId);
    for (const t of teams) {
      if (!humans.has(t.id)) autoSignBestSponsor(gameId, t, 1);
    }
    run(`UPDATE games SET phase='season', current_event=0 WHERE id=?`, gameId);
    for (const teamId of humans) addNews(gameId, teamId, `🚀 La saison 1 démarre ! Bonne chance à tous les clubs.`);
  });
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
      nextSeason, JSON.stringify({ ...worldOf(game), calendar }), gameId,
    );
    for (const teamId of humanTeamIds(gameId)) {
      addNews(gameId, teamId, `🏁 La saison ${nextSeason} démarre ! Consultez le calendrier et composez vos alignements.`);
    }
  });
}

// ---------------------------------------------------------------------------
// Academy
// ---------------------------------------------------------------------------
export function academyCapacity(level) {
  return level <= 0 ? 0 : 2 + level * 2;
}

export function academyProspectCount(gameId, teamId) {
  return get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=1 AND retired=0`, gameId, teamId).c;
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
    const a = generateAthlete(rng, {
      country, level: 0.12 + level * 0.09 + rng() * 0.1, age: rng.int(16, 18), academy: true,
    });
    ids.push(insertAthlete(gameId, team.id, a));
  }
  return ids;
}
