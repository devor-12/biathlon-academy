import { isWorldRace, qualifiedTeamIds, raceBelongsToTeam, teamCanEnterEvent } from './engine/competition.js';
import { WEEKLY_OPERATING_COST } from './engine/economy.js';
import { normalizeCourse } from './engine/course.js';
import { randomUUID } from 'node:crypto';
import { get, all, run, tx } from './db.js';
import {
  RACE_TYPES, DIVISION_RULES, SALARY_MONTHS_EVENTS, COUNTRY_BY_CODE, MAX_FOREIGN, RETENTION_RATE, FACILITIES,
  PURE_ATTRS, TRAITS, CATEGORIES,
} from './engine/data.js';
import { createRng, clamp, round1, round2, hashStr } from './engine/rng.js';
import {
  athleteFromRow, saveAthleteState, teamFromRow, addNews, getGame, worldOf, endSeason, autoSelectAthletes,
  humanTeamIds, autoSignBestSponsor, ensureStageRegistrations, getStageRegistration, aiTrainingPlan,
  recordAthleteHistory, refreshAcademyPools, ensureAiTransferListings,
} from './engine/world.js';
import { RaceSim, racePoints, racePrize, formatTime, formatGap } from './engine/race.js';
import {
  applyRaceOutcome, applyStageParticipation, raceScore, developWeekly, ratingOf, hasTrait, fullName, teamStatuses, weeklyMoraleUpdate, computeValue,
} from './engine/athletes.js';

const TICK_MS = 200;
const SIM_DT = 5; // simulation instantanée / avancement des autres ligues
// Temps de course subdivisé au 1/10 : en direct, un pas de 5 s est découpé en
// pas de 0,5 s. En ×1, 0,5 s de course s'écoule toutes les 200 ms (2,5× temps
// réel), ce qui laisse largement le temps de voir les cibles au pas de tir.
const LIVE_DT = SIM_DT / 10;
export const LIVE_SPEEDS = [1, 2, 4, 8, 16];
const FATIGUE_COST = { sprint: 6, pursuit: 7.5, individual: 11, mass: 8.5, relay: 5 };

// Coût de fatigue d'une course. En relais, la fatigue est adaptée à la longueur
// totale du relais et à la part courue par chaque relayeur (4 × 7,5 km = 30 km).
export function fatigueCostFor(race, course) {
  const base = FATIGUE_COST[race.type] || 10;
  if (race.type !== 'relay') return base;
  const def = RACE_TYPES.relay;
  const total = course?.total || def.distance;
  const legs = def.legs || 4;
  const legKm = total / legs / 1000;
  const lengthFactor = clamp(total / 10000, 1, 4); // 3 pour un relais de 30 km
  const relayRatePerKm = base / (def.legDistance / 1000);
  return round1(relayRatePerKm * legKm * (0.75 + 0.25 * lengthFactor));
}

// ---------------------------------------------------------------------------
// Construction des engagés d'une course
// ---------------------------------------------------------------------------
export function tacticBias(tactic) {
  if (tactic === 'aggressive') return 0.07;
  if (tactic === 'cautious') return -0.06;
  return 0;
}

function parseLineupIds(lineup) {
  if (!lineup) return [];
  try {
    const ids = JSON.parse(lineup.athlete_ids || '[]');
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

function stageTop30(gameId, season, eventIndex, country, division, beforeRaceIndex) {
  const prior = all(
    `SELECT * FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=?
       AND status='finished' AND type!='relay' AND race_index < ? ORDER BY race_index`,
    gameId, season, eventIndex, country, division, beforeRaceIndex,
  );
  const agg = new Map();
  for (const pr of prior) {
    if (!pr.results) continue;
    let stored;
    try { stored = JSON.parse(pr.results); } catch { continue; }
    for (const r of stored.results || []) {
      if (!r.athleteId) continue;
      const cur = agg.get(r.athleteId) || { athleteId: r.athleteId,
        teamId: r.teamId || get(`SELECT team_id FROM athletes WHERE id=? AND game_id=?`, r.athleteId, gameId)?.team_id,
        points: 0, bestRank: 999, races: 0 };
      cur.points += r.points || 0;
      cur.bestRank = Math.min(cur.bestRank, r.rank || 999);
      cur.races += 1;
      agg.set(r.athleteId, cur);
    }
  }
  const ranked = [...agg.values()].sort((a, b) => b.points - a.points || a.bestRank - b.bestRank || b.races - a.races);
  const counts = new Map(), qualifiers = [];
  for (const athlete of ranked) {
    const count = counts.get(athlete.teamId) || 0;
    if (count >= DIVISION_RULES[division].starters) continue;
    qualifiers.push(athlete.athleteId);
    counts.set(athlete.teamId, count + 1);
    if (qualifiers.length === 30) break;
  }
  return new Set(qualifiers);
}

// Vérifie les prérequis sportifs d'une course (poursuite après sprint, mass start après les courses individuelles).
export function assertRacePrerequisites(race) {
  if (race.type === 'pursuit') {
    const sprint = get(
      `SELECT * FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=?
         AND type='sprint' ORDER BY race_index LIMIT 1`,
      race.game_id, race.season, race.event_index, race.country, race.division,
    );
    if (!sprint || sprint.status !== 'finished') {
      throw new Error('La poursuite ne peut se courir qu’après le sprint de l’étape.');
    }
  }
  if (race.type === 'mass') {
    const prior = all(
      `SELECT id, status FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=?
         AND type!='relay' AND race_index < ?`,
      race.game_id, race.season, race.event_index, race.country, race.division, race.race_index,
    );
    if (!prior.length) throw new Error('Le mass start se dispute après les courses individuelles de l’étape.');
    if (prior.some((r) => r.status !== 'finished')) {
      throw new Error('Le mass start se dispute après toutes les courses individuelles précédentes de l’étape.');
    }
  }
  return true;
}

export function buildEntrants(race, course) {
  const game = getGame(race.game_id);
  const calendar = worldOf(game).calendar || [];
  const event = calendar[race.event_index] || null;
  const venue = race.venue || event?.venue || event?.name || null;
  ensureStageRegistrations(race.game_id, race.season, race.event_index);
  const teams = isWorldRace(race)
    ? all(`SELECT * FROM teams WHERE game_id=? AND division=1`, race.game_id).map(teamFromRow).filter((t) => raceBelongsToTeam(game, race, t))
    : all(`SELECT * FROM teams WHERE game_id=? AND country=? AND division=?`, race.game_id, race.country, race.division).map(teamFromRow);
  const rules = DIVISION_RULES[race.division];
  const maxForRace = race.type === 'relay' ? 4 : rules.starters;
  const lineupRows = all(`SELECT * FROM lineups WHERE race_id=?`, race.id);
  const lineupByTeam = new Map(lineupRows.map((l) => [l.team_id, l]));

  // Poursuite : temps du sprint de la même étape et mêmes athlètes partants.
  let sprintTimes = null;
  if (race.type === 'pursuit') {
    const sprint = get(
      `SELECT * FROM races WHERE game_id=? AND season=? AND event_index=? AND country=? AND division=?
         AND type='sprint' AND status='finished' ORDER BY race_index LIMIT 1`,
      race.game_id, race.season, race.event_index, race.country, race.division,
    );
    if (!sprint || !sprint.results) throw new Error('La poursuite ne peut se courir qu’après le sprint de l’étape.');
    const stored = JSON.parse(sprint.results);
    sprintTimes = new Map();
    for (const r of stored.results || []) {
      if (r.athleteId && Number.isFinite(Number(r.time))) sprintTimes.set(r.athleteId, Number(r.time));
    }
    if (!sprintTimes.size) throw new Error('Résultats du sprint indisponibles pour la poursuite.');
  }
  const sprintMin = sprintTimes ? Math.min(...sprintTimes.values()) : 0;

  // Mass start : uniquement les 30 meilleurs skieurs du classement de l'étape (courses individuelles précédentes).
  let massTop = null;
  if (race.type === 'mass') {
    massTop = stageTop30(race.game_id, race.season, race.event_index, race.country, race.division, race.race_index);
  }

  const entrants = [];
  const managedTeams = humanTeamIds(race.game_id);
  let bib = 1;
  for (const team of teams) {
    const regIds = getStageRegistration(race.game_id, race.season, race.event_index, team.id);
    if (!regIds || !regIds.length) continue;
    const athletes = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`, race.game_id, team.id).map(athleteFromRow);
    if (!athletes.length) continue;
    const byId = new Map(athletes.map((a) => [a.id, a]));
    let pool = regIds.map((id) => byId.get(id)).filter(Boolean);
    if (!pool.length) continue;

    const lineup = lineupByTeam.get(team.id);
    const tactic = lineup?.tactic || 'balanced';
    let selected = [];

    if (race.type === 'pursuit') {
      pool = pool.filter((a) => sprintTimes.has(a.id));
      if (!pool.length) continue;
    }
    if (race.type === 'mass') {
      if (!massTop || !massTop.size) throw new Error('Classement de l’étape indisponible pour le mass start.');
      pool = pool.filter((a) => massTop.has(a.id));
      if (!pool.length) continue;
      selected = pool.slice();
    } else {
      const lineupIds = parseLineupIds(lineup);
      if (lineupIds.length) {
        const poolIds = new Set(pool.map((a) => a.id));
        selected = lineupIds.filter((id) => poolIds.has(id)).map((id) => pool.find((a) => a.id === id)).filter(Boolean).slice(0, maxForRace);
      }
      if (!selected.length) {
        selected = autoSelectAthletes(pool, race, maxForRace, course, { venue });
      }
      if (race.type === 'relay' && selected.length < 4) {
        const rest = pool.filter((a) => !selected.some((s) => s.id === a.id));
        selected = [...selected, ...autoSelectAthletes(rest, race, 4 - selected.length, course, { venue })].slice(0, 4);
      }
      if (race.type === 'relay' && selected.length < 4) continue;
      if (!selected.length) continue;
    }

    let startAt = (a) => {
      if (race.type !== 'pursuit' || !sprintTimes?.has(a.id)) return 0;
      return Math.max(0, round1(sprintTimes.get(a.id) - sprintMin));
    };
    const pushEntrant = (a, leg) => {
      entrants.push({
        key: `${a.id}:${leg}`, athleteId: a.id, teamId: team.id, teamName: team.name, bib: bib++, name: fullName(a), country: a.country,
        leg, age: a.age, attrs: a.attrs, potentials: a.potentials, hidden: a.hidden, character: a.character, form: a.form,
        fatigue: a.fatigue, confShort: a.confShort, confLong: a.confLong, teamConf: a.teamConf, morale: a.morale ?? a.teamConf,
        value: a.value, salary: a.salary,
        seasonPoints: a.seasonPoints, careerPoints: a.careerPoints, seasonRaces: a.seasonRaces, careerRaces: a.careerRaces,
        retained: a.retained, playerControlled: managedTeams.has(team.id), autoBias: tacticBias(tactic), startAt: startAt(a),
      });
    };
    if (race.type === 'relay') selected.slice(0, 4).forEach((a, leg) => pushEntrant(a, leg));
    else selected.forEach((a) => pushEntrant(a, 0));
  }
  // Sprint et individuel : départs échelonnés un par un dans un ordre aléatoire
  // déterministe (même tirage pour une course donnée), temps de parcours propre à chacun.
  const def = RACE_TYPES[race.type];
  if (massTop) {
    const positions = new Map([...massTop].map((id, index) => [id, index]));
    entrants.sort((a, b) => positions.get(a.athleteId) - positions.get(b.athleteId));
    entrants.forEach((entrant, index) => { entrant.bib = index + 1; });
  }
  if (def.startMode === 'interval') {
    assignIntervalStarts(entrants, race.id, def.startInterval || 10);
  }
  return entrants;
}

// Ne transmet que les informations publiques de la liste de départ.
export function raceStartList(race) {
  assertRacePrerequisites(race);
  const entrants = buildEntrants(race, courseOf(race));
  const ordered = [...entrants].sort((a, b) => a.startAt - b.startAt || a.bib - b.bib);
  return ordered.map((entry, index) => ({
    athleteId: entry.athleteId, name: entry.name, country: entry.country,
    teamId: entry.teamId, teamName: entry.teamName, bib: entry.bib,
    position: race.type === 'relay' ? Math.floor(index / 4) + 1 : index + 1,
    startAt: entry.startAt, leg: entry.leg,
  }));
}

export function assignIntervalStarts(entrants, seedKey, interval = 10) {
  const rng = createRng(hashStr(`${seedKey}:start-order`));
  const slots = rng.shuffle(entrants.map((_, i) => i));
  entrants.forEach((e, idx) => { e.startAt = round1(slots[idx] * interval); });
  return entrants;
}

function courseOf(race) {
  return normalizeCourse({ ...(typeof race.course === 'string' ? JSON.parse(race.course) : race.course), venue: race.venue }, race.type);
}

// ---------------------------------------------------------------------------
// Finalisation d'une course : points, primes, sponsors, développement
// ---------------------------------------------------------------------------
export function finalizeRace(raceId, sim) {
  return tx(() => {
    const race = get(`SELECT * FROM races WHERE id=?`, raceId);
    if (!race || race.status === 'finished') return race ? JSON.parse(race.results) : null;
    const game = getGame(race.game_id);
    const res = sim.results();
    const weight = race.weight;
    const teamAgg = new Map(); // teamId -> {points, prize, rank, sponsorBonus}
    const finalResults = [];

    if (res.type === 'relay') {
      for (const t of res.teams) {
        const points = racePoints(t.rank, weight);
        const prize = racePrize('relay', t.rank, weight, race.division, race.competition);
        teamAgg.set(t.teamId, { points, prize, rank: t.rank, wins: t.rank === 1 ? 1 : 0, podium: t.rank <= 3 ? 1 : 0 });
        finalResults.push({
          rank: t.rank, teamId: t.teamId, teamName: t.teamName, country: t.country, time: t.time, gap: t.gap, gapLabel: t.gapLabel,
          misses: t.misses, spares: t.spares || 0, points, prize,
          // En relais, seuls les points d'équipe existent : aucun point individuel n'est crédité aux relayeurs.
          members: t.members.map((m) => ({ ...m, points: 0 })),
        });
      }
    } else {
      for (const r of res.individuals) {
        const points = racePoints(r.rank, weight);
        const prize = racePrize(race.type, r.rank, weight, race.division, race.competition);
        const agg = teamAgg.get(r.teamId) || { points: 0, prize: 0, rank: 999, wins: 0, podium: 0 };
        agg.points += points;
        agg.prize += prize;
        agg.rank = Math.min(agg.rank, r.rank);
        if (r.rank === 1) agg.wins += 1;
        if (r.rank <= 3) agg.podium += 1;
        teamAgg.set(r.teamId, agg);
        finalResults.push({ ...r, points, prize });
      }
      // Classement par équipe pour ce relais de course
      const teamsSorted = [...teamAgg.entries()].sort((a, b) => b[1].points - a[1].points || a[1].rank - b[1].rank);
      teamsSorted.forEach(([, agg], idx) => {
        agg.teamRank = idx + 1;
        agg.winsTeam = idx === 0 ? 1 : 0;
        agg.podiumTeam = idx < 3 ? 1 : 0;
        // Le bonus "victoire" du sponsor récompense le premier athlète (déjà compté via agg.wins)
      });
    }

    // Mise à jour des équipes (classement, budget, sponsor)
    const teamBonus = new Map();
    for (const [teamId, agg] of teamAgg.entries()) {
      const team = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, teamId));
      if (!team) continue;
      const sponsor = team.sponsor;
      let bonus = 0;
      if (sponsor) {
        const win = agg.wins > 0 ? sponsor.bonusWin : 0;
        const podium = agg.wins > 0 ? sponsor.bonusPodium : agg.podium > 0 ? sponsor.bonusPodium : 0;
        bonus = Math.round(win + podium + agg.points * sponsor.bonusPoint);
      }
      teamBonus.set(teamId, bonus);
      if (!isWorldRace(race)) run(
        `UPDATE standings SET played=played+1, points=points+?, wins=wins+?, podiums=podiums+? WHERE game_id=? AND team_id=?`,
        agg.points, agg.wins, agg.podium, race.game_id, teamId,
      );
      run(`UPDATE teams SET season_points=season_points+?, budget=budget+? WHERE id=?`, (isWorldRace(race) ? 0 : agg.points), agg.prize + bonus, teamId);
    }

    // Attendus (pour la confiance) calculés avant d'appliquer les résultats
    const participants = new Map();
    const athleteIds = [];
    if (res.type === 'relay') {
      for (const tm of finalResults) for (const m of tm.members) athleteIds.push(m.athleteId);
    } else {
      for (const r of finalResults) athleteIds.push(r.athleteId);
    }
    for (const id of athleteIds) {
      const row = get(`SELECT * FROM athletes WHERE id=?`, id);
      if (row) participants.set(id, athleteFromRow(row));
    }
    const teamExpected = new Map();
    let expectedIndividuals = new Map();
    const course = courseOf(race);
    const calendar = worldOf(game).calendar || [];
    const event = calendar[race.event_index] || null;
    const venue = race.venue || event?.venue || event?.name || null;
    const category = race.category || event?.category || 3;
    if (res.type === 'relay') {
      const strengths = [];
      for (const tm of finalResults) {
        const scores = tm.members.map((m) => raceScore(participants.get(m.athleteId), 'relay', course.kind, { ignoreState: true, venue }));
        strengths.push({ teamId: tm.teamId, avg: scores.reduce((s, x) => s + x, 0) / Math.max(1, scores.length) });
      }
      strengths.sort((a, b) => b.avg - a.avg);
      strengths.forEach((s, i) => teamExpected.set(s.teamId, i + 1));
    } else {
      const strengths = finalResults.map((r) => ({ id: r.athleteId, score: raceScore(participants.get(r.athleteId), race.type, course.kind, { ignoreState: true, venue }) }));
      strengths.sort((a, b) => b.score - a.score);
      strengths.forEach((s, i) => expectedIndividuals.set(s.id, i + 1));
    }
    const fieldSize = res.type === 'relay' ? finalResults.length : finalResults.length;
    const fatigueCost = fatigueCostFor(race, course);

    // Développement des athlètes
    const humans = humanTeamIds(race.game_id);
    const touched = new Map();
    if (res.type === 'relay') {
      for (const tm of finalResults) {
        for (const m of tm.members) {
          const a = participants.get(m.athleteId);
          if (!a) continue;
          applyRaceOutcome(a, {
            rank: tm.rank, fieldSize, expectedRank: teamExpected.get(tm.teamId) || fieldSize,
            points: 0, fatigueCost, raced: true, venue, category,
          });
          a.teamId = tm.teamId;
          touched.set(a.id, { a, teamId: tm.teamId });
        }
      }
    } else {
      for (const r of finalResults) {
        const a = participants.get(r.athleteId);
        if (!a) continue;
        applyRaceOutcome(a, {
          rank: r.rank, fieldSize, expectedRank: expectedIndividuals.get(r.athleteId) || fieldSize,
          points: isWorldRace(race) ? 0 : r.points, fatigueCost, raced: true, venue, category,
        });
        if (isWorldRace(race)) { a.careerPoints += r.points; a.value = computeValue(a); }
        a.teamId = r.teamId;
        touched.set(a.id, { a, teamId: r.teamId });
      }
    }
    // Mentalité de groupe après la course : leader / jovial influencent leurs coéquipiers présents.
    const groups = new Map();
    for (const { a, teamId } of touched.values()) {
      if (!groups.has(teamId)) groups.set(teamId, []);
      groups.get(teamId).push(a);
    }
    for (const arr of groups.values()) {
      const hasLeader = arr.some((a) => hasTrait(a, 'leader'));
      const hasJovial = arr.some((a) => hasTrait(a, 'jovial'));
      if (!hasLeader && !hasJovial) continue;
      for (const a of arr) {
        let mood = 0;
        let conf = 0;
        if (hasLeader && !hasTrait(a, 'leader')) { mood += 0.5; conf += 0.45; }
        if (hasJovial && !hasTrait(a, 'jovial')) { mood += 0.25; conf += 0.1; }
        if (mood) {
          a.morale = clamp(round1((a.morale ?? a.teamConf ?? 50) + mood), 5, 100);
          a.teamConf = a.morale;
        }
        if (conf) a.confShort = clamp(round1(a.confShort + conf), 5, 100);
      }
    }
    for (const { a, teamId } of touched.values()) {
      saveAthleteState(a);
      if (humans.has(teamId)) {
        recordAthleteHistory(race.game_id, a, {
          season: race.season,
          eventIndex: race.event_index,
          week: event?.week ?? null,
          label: `${RACE_TYPES[race.type].name} · ${event?.name || `Étape ${race.event_index + 1}`}`,
          reason: 'race',
        });
      }
    }

    // News pour les équipes humaines
    const eventName = event?.name || `Étape ${race.event_index + 1}`;
    const raceName = RACE_TYPES[race.type].name;
    const myTeamRows = all(`SELECT team_id FROM members WHERE game_id=? AND team_id IS NOT NULL`, race.game_id).map((r) => r.team_id);
    for (const teamId of myTeamRows) {
      if (!humans.has(teamId)) continue;
      const team = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, teamId));
      if (!team) continue;
      if (!raceBelongsToTeam(game, race, team)) continue;
      const agg = teamAgg.get(teamId);
      const bonus = teamBonus.get(teamId) || 0;
      const label = `${raceName} – ${eventName}`;
      if (res.type === 'relay') {
        const mine = finalResults.find((r) => r.teamId === teamId);
        addNews(
          race.game_id, teamId,
          `🏁 ${label} : votre relais termine ${mine ? `${mine.rank}e` : 'non classé'} avec ${mine?.points || 0} pts (prime ${(mine?.prize || 0).toLocaleString('fr-FR')} €${bonus ? ` + bonus sponsor ${bonus.toLocaleString('fr-FR')} €` : ''}).`,
        );
      } else {
        const mine = finalResults.filter((r) => r.teamId === teamId);
        const best = mine[0];
        const desc = mine.slice(0, 3).map((r) => {
          const a = participants.get(r.athleteId);
          return `${a ? fullName(a) : r.name} ${r.rank}e (${formatTime(r.time)}, ${r.misses} fautes)`;
        }).join(' · ');
        if (best && best.rank === 1) {
          addNews(
            race.game_id, teamId,
            `🏆 ${label} : VICTOIRE de ${best.name} ! ${desc}. Équipe : ${round1(agg?.points || 0)} pts (prime ${(agg?.prize || 0).toLocaleString('fr-FR')} €${bonus ? ` + bonus sponsor ${bonus.toLocaleString('fr-FR')} €` : ''}).`,
          );
        } else {
          addNews(
            race.game_id, teamId,
            `🏁 ${label} : ${desc}. Équipe : ${round1(agg?.points || 0)} pts (prime ${(agg?.prize || 0).toLocaleString('fr-FR')} €${bonus ? ` + bonus sponsor ${bonus.toLocaleString('fr-FR')} €` : ''}).`,
          );
        }
      }
    }

    const stored = {
      type: race.type, competition: race.competition || 'classic', eventIndex: race.event_index, raceIndex: race.race_index, category, venue, results: finalResults, finishedAt: Date.now(),
    };
    run(`UPDATE races SET status='finished', results=? WHERE id=?`, JSON.stringify(stored), raceId);
    return stored;
  });
}

// ---------------------------------------------------------------------------
// Courses : direct (Socket.IO) et simulation instantanée
// ---------------------------------------------------------------------------
let ioRef = null;
const live = new Map(); // raceId -> { sim, raceId, gameId, entrants, timer }

export function setIo(io) {
  ioRef = io;
}

export function getLiveInfo(raceId, viewerTeamId = null) {
  const l = live.get(raceId);
  if (!l) return null;
  return {
    raceId, gameId: l.gameId, type: l.sim.race.type, course: l.sim.course, entrants: raceEntrantMeta(l.sim, viewerTeamId),
    // Lecture non destructive : les événements en attente seront diffusés au prochain tick
    // (et ne sont pas volés par une simple synchronisation REST / reprise mobile).
    snapshot: raceSnapshotFor(l.sim, l.sim.snapshot(false), viewerTeamId), live: true, speed: l.speed || 1, paused: !!l.paused, pauseVersion: l.pauseVersion || 0,
  };
}

// Les snapshots internes gardent les réserves nécessaires à la simulation.
// Aucun niveau d’énergie adverse ne doit sortir par REST ou le canal public.
export function raceSnapshotFor(sim, snapshot, viewerTeamId = null) {
  const ownKeys = new Set(sim.runners.filter((r) => viewerTeamId && r.teamId === viewerTeamId).map((r) => r.key));
  return {
    ...snapshot,
    r: snapshot.r.map((row) => ownKeys.has(row[0]) ? [...row] : row.map((value, i) => i === 3 ? null : value)),
    energies: Object.fromEntries(Object.entries(snapshot.energies || {}).filter(([key]) => ownKeys.has(key))),
  };
}

export function broadcastRaceTick(sim, snapshot, speed = 1, paused = false, pauseVersion = 0) {
  if (!ioRef) return;
  const raceId = sim.race.id, gameId = sim.race.game_id;
  ioRef.to(`game:${gameId}`).emit('race:tick', { raceId, ...raceSnapshotFor(sim, snapshot), speed, paused, pauseVersion });
  // L'appartenance est relue à chaque diffusion : un changement d'équipe ne
  // laisse pas d'accès aux réserves de l'ancienne équipe sur une socket ouverte.
  const byTeam = new Map();
  for (const member of all(`SELECT user_id, team_id FROM members WHERE game_id=? AND team_id IS NOT NULL`, gameId)) {
    if (!byTeam.has(member.team_id)) byTeam.set(member.team_id, raceSnapshotFor(sim, snapshot, member.team_id).energies);
    ioRef.to(`user:${member.user_id}`).emit('race:energies', { raceId, t: snapshot.t, energies: byTeam.get(member.team_id) });
  }
}

export function isRaceLive(raceId) {
  return live.has(raceId);
}

export function gameHasLive(gameId) {
  for (const l of live.values()) if (l.gameId === gameId) return true;
  return false;
}

// Arrête et retire toutes les courses en direct d'une partie (suppression de partie).
export function discardLiveRaces(gameId) {
  let removed = 0;
  for (const [raceId, entry] of [...live.entries()]) {
    if (entry.gameId !== gameId) continue;
    try { clearInterval(entry.timer); } catch {}
    live.delete(raceId);
    removed++;
  }
  return removed;
}

export function raceEntrantMeta(sim, viewerTeamId = null) {
  return sim.runners.map((r) => {
    const raw = r.rawAttrs || r.attrs || {};
    const c = COUNTRY_BY_CODE[r.country];
    const own = !!viewerTeamId && r.teamId === viewerTeamId;
    const out = {
      key: r.key, athleteId: r.athleteId, name: r.name, teamId: r.teamId, teamName: r.teamName, bib: r.bib,
      country: r.country, flag: c?.flag || '', countryName: c?.name || r.country, leg: r.leg, legStart: round1(r.legStart),
      startAt: Number.isFinite(r.startAt) ? round1(r.startAt) : 0,
      age: r.age,
      attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, round1(raw[k] ?? 0)])),
      overall: ratingOf(raw),
      character: r.character || [],
      traitLabels: (r.character || []).map((t) => ({ key: t, ...(TRAITS[t] || {}) })),
      form: round1(r.form ?? 50), fatigue: own ? round1(r.fatigue ?? 0) : undefined,
      confShort: round1(r.confShort ?? 50), confLong: round1(r.confLong ?? 50), teamConf: round1(r.teamConf ?? 50),
      morale: round1(r.morale ?? r.teamConf ?? 50),
      value: r.value, salary: r.salary,
      seasonPoints: round1(r.seasonPoints || 0), seasonRaces: r.seasonRaces || 0,
      careerRaces: r.careerRaces || 0, careerPoints: round1(r.careerPoints || 0),
      shootSpeed: r.shootSpeed == null ? null : round1(r.shootSpeed),
    };
    if (own) {
      const potentials = r.potentials || {};
      out.potentials = Object.fromEntries(PURE_ATTRS.map((k) => [k, round1(potentials[k] ?? raw[k] ?? 0)]));
      const avgPot = PURE_ATTRS.reduce((s, k) => s + (potentials[k] ?? raw[k] ?? 0), 0) / PURE_ATTRS.length;
      out.potentialOverall = round1(avgPot);
      out.hidden = r.hidden;
      out.retained = !!r.retained;
    }
    return out;
  });
}

function makeSim(race) {
  const course = courseOf(race);
  const game = getGame(race.game_id);
  const event = (worldOf(game).calendar || [])[race.event_index] || null;
  const venue = race.venue || event?.venue || event?.name || null;
  const raceInfo = { ...race, venue };
  const entrants = buildEntrants(raceInfo, course);
  const rng = createRng(hashStr(`${race.id}:${race.type}:${race.weight}`));
  const sim = new RaceSim({ race: raceInfo, course, entrants, rng });
  return { sim, course, entrants };
}

export function simulateRaceInstant(raceId) {
  const race = get(`SELECT * FROM races WHERE id=?`, raceId);
  if (!race) throw new Error('Course introuvable.');
  if (race.status === 'finished') return JSON.parse(race.results);
  if (live.has(raceId)) throw new Error('Cette course est en direct, impossible de la simuler.');
  assertRacePrerequisites(race);
  const { sim } = makeSim(race);
  sim.runToEnd(SIM_DT, 4500);
  const result = finalizeRace(raceId, sim);
  const advancement = maybeAutoAdvance(race.game_id, raceId);
  if (ioRef) {
    ioRef.to(`game:${race.game_id}`).emit('game:update', {
      reason: advancement ? 'event-auto-advanced' : 'race-finished', raceId, advancement,
    });
  }
  return result;
}

export function startRace({ raceId, mode }) {
  const race = get(`SELECT * FROM races WHERE id=?`, raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGame(race.game_id);
  if (race.season !== game.season) throw new Error('Cette course appartient à une saison terminée.');
  if (race.status === 'finished') throw new Error('Cette course est déjà terminée.');
  if (live.has(raceId)) {
    return { live: true, alreadyLive: true, speed: live.get(raceId).speed || 1, paused: !!live.get(raceId).paused, pauseVersion: live.get(raceId).pauseVersion || 0 };
  }
  assertRacePrerequisites(race);
  const { sim, entrants, course } = makeSim(race);
  if (mode !== 'live') {
    sim.runToEnd(SIM_DT, 4500);
    const result = finalizeRace(raceId, sim);
    const advancement = maybeAutoAdvance(race.game_id, raceId);
    if (ioRef) {
      ioRef.to(`game:${race.game_id}`).emit('game:update', {
        reason: advancement ? 'event-auto-advanced' : 'race-finished', raceId, advancement,
      });
    }
    return { live: false, result, advancement };
  }
  run(`UPDATE races SET status='live' WHERE id=?`, raceId);
  const meta = raceEntrantMeta(sim, null);
  const entry = { sim, raceId, gameId: race.game_id, timer: null, speed: 1, paused: false, pauseVersion: 0 };
  live.set(raceId, entry);
  if (ioRef) {
    ioRef.to(`game:${race.game_id}`).emit('race:started', { raceId, gameId: race.game_id });
    broadcastRaceTick(sim, sim.snapshot(), entry.speed);
  }
  entry.timer = setInterval(() => {
    try {
      if (entry.paused) return;
      // Contrat de timing : tick fixe de 200 ms et pas de course subdivisé de
      // 0,5 s (1/10 de 5 s). x2/x4/x8/x16 enchaînent 2/4/8/16 pas de 0,5 s.
      const steps = entry.speed || 1;
      for (let i = 0; i < steps && !sim.done; i++) sim.step(LIVE_DT);
      const snap = sim.snapshot();
      broadcastRaceTick(sim, snap, entry.speed || 1, entry.paused, entry.pauseVersion);
      if (sim.done) {
        clearInterval(entry.timer);
        live.delete(raceId);
        finalizeRace(raceId, sim);
        const advancement = maybeAutoAdvance(race.game_id, raceId);
        if (ioRef) {
          ioRef.to(`game:${race.game_id}`).emit('race:finished', { raceId, gameId: race.game_id, advancement });
          ioRef.to(`game:${race.game_id}`).emit('game:update', {
            reason: advancement ? 'event-auto-advanced' : 'race-finished', raceId, advancement,
          });
        }
      }
    } catch (err) {
      console.error('[live race]', err);
      clearInterval(entry.timer);
      live.delete(raceId);
      try {
        run(`UPDATE races SET status='pending' WHERE id=? AND status='live'`, raceId);
      } catch {}
      if (ioRef) ioRef.to(`game:${race.game_id}`).emit('race:error', { raceId, message: 'Erreur pendant la course.' });
    }
  }, TICK_MS);
  return { live: true, alreadyLive: false, meta, course, type: race.type, speed: entry.speed, paused: entry.paused, pauseVersion: entry.pauseVersion };
}

// Vitesse de diffusion d'une course en direct : x1 / x2 / x4 / x8 / x16 (contrôle serveur).
export function applyPause({ raceId, userId, paused }) {
  const entry = live.get(raceId);
  if (!entry) return { ok: false, error: 'Course terminée ou introuvable.' };
  const member = get(`SELECT * FROM members WHERE game_id=? AND user_id=?`, entry.gameId, userId);
  if (!member) return { ok: false, error: 'Vous n’êtes pas membre de cette partie.' };
  if (typeof paused !== 'boolean') return { ok: false, error: 'État de pause invalide.' };
  if (entry.paused !== paused) {
    entry.paused = paused;
    entry.pauseVersion++;
    if (ioRef) {
      ioRef.to(`game:${entry.gameId}`).emit('race:pause', { raceId, paused, speed: entry.speed, pauseVersion: entry.pauseVersion });
      broadcastRaceTick(entry.sim, entry.sim.snapshot(), entry.speed, paused, entry.pauseVersion);
    }
  }
  return { ok: true, paused: entry.paused, speed: entry.speed, pauseVersion: entry.pauseVersion };
}

export function applySpeed({ raceId, userId, speed, multiplier }) {
  const entry = live.get(raceId);
  if (!entry) return { ok: false, error: 'Course terminée ou introuvable.' };
  const member = get(`SELECT * FROM members WHERE game_id=? AND user_id=?`, entry.gameId, userId);
  if (!member) return { ok: false, error: 'Vous n’êtes pas membre de cette partie.' };
  const raw = speed !== undefined ? speed : multiplier;
  const value = Number(raw);
  if (!LIVE_SPEEDS.includes(value)) return { ok: false, error: 'Vitesse invalide (x1, x2, x4, x8 ou x16).' };
  entry.speed = value;
  if (entry.paused) applyPause({ raceId, userId, paused: false });
  const state = { speed: value, paused: entry.paused, pauseVersion: entry.pauseVersion };
  if (ioRef) ioRef.to(`game:${entry.gameId}`).emit('race:speed', { raceId, ...state });
  return { ok: true, ...state };
}

export function applyEffort({ raceId, userId, athleteId, effort, effortMin, effortMax, min, max }) {
  const entry = live.get(raceId);
  if (!entry) return { ok: false, error: 'Course terminée ou introuvable.' };
  const member = get(`SELECT * FROM members WHERE game_id=? AND user_id=?`, entry.gameId, userId);
  if (!member || !member.team_id) return { ok: false, error: 'Vous ne managez aucune équipe.' };
  const runner = entry.sim.runners.find((r) => r.athleteId === athleteId);
  if (!runner || runner.teamId !== member.team_id) return { ok: false, error: 'Cet athlète n’est pas dans votre équipe.' };

  const lo = effortMin ?? min;
  const hi = effortMax ?? max;
  const hasRange = lo !== undefined && lo !== null || hi !== undefined && hi !== null;
  const isAuto = effort === null || effort === undefined || effort === 'auto'
    || (effort && typeof effort === 'object' && effort.effort === 'auto');
  let spec;
  if (hasRange) {
    spec = { min: lo, max: hi };
  } else if (isAuto) {
    spec = null;
  } else if (effort && typeof effort === 'object') {
    spec = effort.effort !== undefined ? effort.effort : effort;
  } else {
    spec = effort;
  }
  if (spec && typeof spec === 'object') {
    const a = spec.min ?? spec.effortMin;
    const b = spec.max ?? spec.effortMax;
    if (a === undefined && b === undefined) return { ok: false, error: 'Effort invalide.' };
    if ((a !== undefined && !Number.isFinite(Number(a))) || (b !== undefined && !Number.isFinite(Number(b)))) {
      return { ok: false, error: 'Effort invalide.' };
    }
  } else if (spec !== null && !Number.isFinite(Number(spec))) {
    return { ok: false, error: 'Effort invalide.' };
  }
  const ok = entry.sim.setEffort(athleteId, spec);
  return { ok, error: ok ? undefined : 'Effort invalide.' };
}

export function applyShootSpeed({ raceId, userId, athleteId, speed, shootSpeed }) {
  const entry = live.get(raceId);
  if (!entry) return { ok: false, error: 'Course terminée ou introuvable.' };
  const member = get(`SELECT * FROM members WHERE game_id=? AND user_id=?`, entry.gameId, userId);
  if (!member || !member.team_id) return { ok: false, error: 'Vous ne managez aucune équipe.' };
  const runner = entry.sim.runners.find((r) => r.athleteId === athleteId);
  if (!runner || runner.teamId !== member.team_id) return { ok: false, error: 'Cet athlète n’est pas dans votre équipe.' };
  const raw = speed !== undefined ? speed : shootSpeed;
  if (raw === null || raw === undefined || raw === 'auto') {
    const ok = entry.sim.setShootSpeed(athleteId, null);
    return { ok, error: ok ? undefined : 'Réglage de tir invalide.' };
  }
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    return { ok: false, error: 'Rapidité de tir invalide.' };
  }
  if (typeof raw === 'string' && (raw.trim() === '' || (raw !== 'auto' && !Number.isFinite(Number(raw))))) {
    return { ok: false, error: 'Rapidité de tir invalide.' };
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) return { ok: false, error: 'Rapidité de tir invalide.' };
  const clamped = clamp(value, 0, 100);
  const ok = entry.sim.setShootSpeed(athleteId, clamped);
  return { ok, error: ok ? undefined : 'Rapidité de tir invalide.', speed: clamped };
}

// ---------------------------------------------------------------------------
// Retour d'étape par athlète : ceux qui sont venus sans courir et ceux restés à la maison.
// ---------------------------------------------------------------------------
export function applyStageParticipationEffects(gameId, season, eventIndex) {
  // Effet appliqué une seule fois par étape (l'avancement peut être redemandé sans risque).
  const marker = `participation:${season}:${eventIndex}`;
  const already = get(
    `SELECT 1 AS x FROM stage_processing WHERE game_id=? AND season=? AND event_index=? AND kind=?`,
    gameId, season, eventIndex, marker,
  );
  if (already) return false;
  const races = all(
    `SELECT type, results FROM races WHERE game_id=? AND season=? AND event_index=? AND status='finished'`,
    gameId, season, eventIndex,
  );
  const racedIds = new Set();
  for (const rc of races) {
    if (!rc.results) continue;
    let rj;
    try { rj = JSON.parse(rc.results); } catch { continue; }
    if (rc.type === 'relay') {
      for (const tm of rj.results || []) for (const m of tm.members || []) if (m.athleteId) racedIds.add(m.athleteId);
    } else {
      for (const r of rj.results || []) if (r.athleteId) racedIds.add(r.athleteId);
    }
  }
  const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
  tx(() => {
    const again = get(
      `SELECT 1 AS x FROM stage_processing WHERE game_id=? AND season=? AND event_index=? AND kind=?`,
      gameId, season, eventIndex, marker,
    );
    if (again) return;
    for (const team of teams) {
      const roster = all(
        `SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`,
        gameId, team.id,
      ).map(athleteFromRow);
      if (!roster.length) continue;
      if (!teamCanEnterEvent(getGame(gameId), worldOf(getGame(gameId)).calendar[eventIndex], team, season)) {
        for (const a of roster) {
          a.fatigue = Math.max(0, round1(a.fatigue - 10 - (a.attrs.recovery || 50) * .08));
          saveAthleteState(a);
        }
        continue;
      }
      const statuses = teamStatuses(roster);
      const reg = getStageRegistration(gameId, season, eventIndex, team.id);
      const brought = new Set(Array.isArray(reg) ? reg : []);
      for (const a of roster) {
        if (racedIds.has(a.id)) continue;
        applyStageParticipation(a, {
          brought: brought.has(a.id),
          status: statuses.get(a.id) || 'rotation',
        });
        saveAthleteState(a);
      }
    }
    run(
      `INSERT OR IGNORE INTO stage_processing (game_id, season, event_index, kind, created_at) VALUES (?,?,?,?,?)`,
      gameId, season, eventIndex, marker, Date.now(),
    );
  });
  return true;
}

// Vérifie si toutes les courses des ligues humaines de l'étape en cours sont
// terminées ; si oui, simule les autres ligues et avance automatiquement.
function humanLeaguePending(gameId, season, eventIndex) {
  const game = getGame(gameId);
  const teams = all(`SELECT t.* FROM members m JOIN teams t ON t.id=m.team_id WHERE m.game_id=?`, gameId).map(teamFromRow);
  const races = all(`SELECT * FROM races WHERE game_id=? AND season=? AND event_index=?`, gameId, season, eventIndex)
    .filter((race) => !teams.length || teams.some((team) => raceBelongsToTeam(game, race, team)));
  return { total: races.length, pending: races.filter((race) => race.status !== 'finished').length };
}

export function maybeAutoAdvance(gameId, triggerRaceId = null) {
  const game = getGame(gameId);
  if (!game || game.phase !== 'season') return null;
  if (gameHasLive(gameId)) return null;
  if (triggerRaceId) {
    const trigger = get(`SELECT season, event_index FROM races WHERE id=?`, triggerRaceId);
    if (trigger && (trigger.season !== game.season || trigger.event_index !== game.current_event)) return null;
  }
  const { total, pending } = humanLeaguePending(gameId, game.season, game.current_event);
  if (!total || pending > 0) return null;
  return simulateEvent(gameId, { eventIndex: game.current_event });
}

// ---------------------------------------------------------------------------
// Simulation d'un week-end complet
// ---------------------------------------------------------------------------
export function simulateEvent(gameId, opts = {}) {
  const game = getGame(gameId);
  if (game.phase !== 'season') throw new Error('La saison n’est pas en cours.');
  if (gameHasLive(gameId)) throw new Error('Une course est actuellement en direct. Attendez la fin de la course pour avancer.');
  const eventIndex = opts.eventIndex != null ? Number(opts.eventIndex) : game.current_event;
  if (!Number.isInteger(eventIndex) || eventIndex !== game.current_event) {
    throw new Error('Cette étape a déjà été avancée.');
  }
  const season = game.season;
  const advanceMarker = `advance:${season}:${eventIndex}`;
  const alreadyProcessed = get(
    `SELECT 1 AS x FROM stage_processing WHERE game_id=? AND season=? AND event_index=? AND kind=?`,
    gameId, season, eventIndex, advanceMarker,
  );
  if (alreadyProcessed) throw new Error('Cette étape a déjà été avancée.');
  const calendar = worldOf(game).calendar;
  const event = calendar[eventIndex];
  ensureStageRegistrations(gameId, season, eventIndex);

  let simulated = 0;
  // 1) Simuler toutes les courses non terminées de l'étape (toutes ligues), dans l'ordre du programme.
  const pending = all(
    `SELECT * FROM races WHERE game_id=? AND season=? AND event_index=? AND status!='finished'
     ORDER BY race_index, country, division`,
    gameId, season, eventIndex,
  );
  for (const race of pending) {
    const { sim } = makeSim(race);
    sim.runToEnd(SIM_DT, 4500);
    finalizeRace(race.id, sim);
    simulated++;
  }

  // 1 bis) Effet d'étape pour les athlètes qui n'ont pas couru (amenés sur place ou laissés au repos).
  applyStageParticipationEffects(gameId, season, eventIndex);

  // 2) Développement hebdomadaire uniquement à la dernière étape de la semaine (2 étapes par semaine).
  const nextEvent = calendar[eventIndex + 1];
  const isLastOfWeek = !nextEvent || nextEvent.week !== event?.week;
  let weeklyDeveloped = false;
  if (isLastOfWeek) {
    const rng = createRng(game.seed + season * 1009 + eventIndex * 37 + 5);
    tx(() => {
      const weekEvents = calendar.filter((e) => e.week === event.week && e.index <= eventIndex).map((e) => e.index);
      const placeholders = weekEvents.map(() => '?').join(',');
      const racedIds = new Set();
      const traveledIds = new Set();
      for (const registration of all(
        `SELECT athlete_ids FROM stage_registrations WHERE game_id=? AND season=? AND event_index IN (${placeholders})`,
        gameId, season, ...weekEvents,
      )) {
        for (const id of JSON.parse(registration.athlete_ids || '[]')) traveledIds.add(id);
      }
      const races = all(
        `SELECT results, type FROM races WHERE game_id=? AND season=? AND event_index IN (${placeholders}) AND status='finished'`,
        gameId, season, ...weekEvents,
      );
      for (const rc of races) {
        if (!rc.results) continue;
        let rj;
        try { rj = JSON.parse(rc.results); } catch { continue; }
        if (rc.type === 'relay') {
          for (const tm of rj.results || []) for (const m of tm.members || []) if (m.athleteId) racedIds.add(m.athleteId);
        } else {
          for (const r of rj.results || []) if (r.athleteId) racedIds.add(r.athleteId);
        }
      }
      const teams = new Map(all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow).map((t) => [t.id, t]));
      const humans = humanTeamIds(gameId);
      const allAth = all(`SELECT * FROM athletes WHERE game_id=? AND retired=0`, gameId).map(athleteFromRow);
      const byTeam = new Map();
      for (const a of allAth) {
        if (!a.teamId) continue;
        if (!byTeam.has(a.teamId)) byTeam.set(a.teamId, []);
        byTeam.get(a.teamId).push(a);
      }
      const statusMaps = new Map();
      for (const [tid, arr] of byTeam) statusMaps.set(tid, teamStatuses(arr));
      const teamRacesSoFar = calendar
        .filter((e) => e.index <= eventIndex)
        .reduce((sum, e) => sum + (e.program?.length || 1), 0);

      for (const a of allAth) {
        const team = a.teamId ? teams.get(a.teamId) : null;
        const raced = racedIds.has(a.id);
        if (team) {
          if (!humans.has(team.id) && !a.academy) {
            a.training = aiTrainingPlan(a, rng);
          }
          if (!a.academy) {
            weeklyMoraleUpdate(a, {
              raced,
              status: statusMaps.get(team.id)?.get(a.id) || null,
              teamMaxRaces: calendar.filter((e) => e.index <= eventIndex && teamCanEnterEvent(game, e, team, season)).reduce((sum, e) => sum + (e.program?.length || 0), 0),
              offseason: false,
            });
          } else {
            weeklyMoraleUpdate(a, { raced: false, status: null, teamMaxRaces: 0, offseason: false });
          }
          developWeekly(a, { rng, plan: a.training, infra: team.infra, raced, traveled: raced || traveledIds.has(a.id) });
        } else {
          weeklyMoraleUpdate(a, { raced: false, status: null, teamMaxRaces: 0, offseason: false });
          developWeekly(a, { rng, plan: a.training, infra: {}, raced: false });
        }
        saveAthleteState(a);
        if (team && humans.has(team.id)) {
          recordAthleteHistory(gameId, a, {
            season,
            eventIndex,
            week: event?.week ?? null,
            label: `Semaine ${event?.week != null ? event.week + 1 : ''} · ${event?.name || `Étape ${eventIndex + 1}`}`.trim(),
            reason: 'weekly',
          });
        }
      }
    });
    // Arrivée progressive des jeunes talents détectés (1 fois par semaine max)
    // et placement par l'IA de coureurs inutiles sur la liste des transferts.
    refreshAcademyPools(gameId, createRng(game.seed + season * 1009 + eventIndex * 17 + 31));
    ensureAiTransferListings(gameId, createRng(game.seed + season * 777 + eventIndex * 19 + 7));
    tx(() => {
      for (const team of all(`SELECT id,division FROM teams WHERE game_id=?`, gameId)) {
        run(`UPDATE teams SET budget=budget-? WHERE id=?`, WEEKLY_OPERATING_COST[team.division], team.id);
      }
    });
    weeklyDeveloped = true;
  }

  // 3) Quatre échéances mensuelles ; cadence historique pour une saison déjà commencée.
  const salaryEvents = calendar.length === 30 ? [9, 19, 29] : SALARY_MONTHS_EVENTS;
  if (salaryEvents.includes(eventIndex)) {
    paySalaries(gameId, `Mois ${salaryEvents.indexOf(eventIndex) + 1}`);
  }

  // 4) Avancer / clôturer la saison (marqueur pour garantir l'idempotence)
  const seasonEnded = eventIndex + 1 >= calendar.length;
  tx(() => {
    if (seasonEnded) {
      endSeason(gameId);
    } else {
      run(`UPDATE games SET current_event=? WHERE id=?`, eventIndex + 1, gameId);
      ensureStageRegistrations(gameId, season, eventIndex + 1);
    }
    run(
      `INSERT OR IGNORE INTO stage_processing (game_id, season, event_index, kind, created_at) VALUES (?,?,?,?,?)`,
      gameId, season, eventIndex, advanceMarker, Date.now(),
    );
  });
  return {
    eventIndex, eventName: event?.name, simulated, seasonEnded, weeklyDeveloped,
    week: event?.week != null ? event.week + 1 : null,
    autoAdvanced: opts.eventIndex != null,
  };
}

export function paySalaries(gameId, label = 'Mensuel') {
  tx(() => {
    const teams = all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow);
    const humans = humanTeamIds(gameId);
    for (const t of teams) {
      const total = get(`SELECT COALESCE(SUM(salary),0) s FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, gameId, t.id).s;
      if (!total) continue;
      run(`UPDATE teams SET budget=budget-? WHERE id=?`, total, t.id);
      if (humans.has(t.id)) {
        addNews(gameId, t.id, `💶 Salaires (${label}) versés : -${Math.round(total).toLocaleString('fr-FR')} €.`);
      }
    }
  });
}
