import { randomUUID } from 'node:crypto';
import { get, all, run, tx } from './db.js';
import {
  RACE_TYPES, DIVISION_RULES, SALARY_MONTHS_EVENTS, COUNTRY_BY_CODE, MAX_FOREIGN, RETENTION_RATE, FACILITIES,
  PURE_ATTRS, TRAITS,
} from './engine/data.js';
import { createRng, clamp, round1, hashStr } from './engine/rng.js';
import {
  athleteFromRow, saveAthleteState, teamFromRow, addNews, getGame, worldOf, endSeason, autoSelectAthletes, humanTeamIds, autoSignBestSponsor,
} from './engine/world.js';
import { RaceSim, racePoints, racePrize, formatTime } from './engine/race.js';
import { applyRaceOutcome, raceScore, developWeekly, ratingOf, hasTrait, fullName } from './engine/athletes.js';

const TICK_MS = 200;
const SIM_DT = 5; // 25x temps réel
const FATIGUE_COST = { sprint: 9, pursuit: 11, individual: 17, mass: 13, relay: 8 };

// ---------------------------------------------------------------------------
// Construction des engagés d'une course
// ---------------------------------------------------------------------------
export function tacticBias(tactic) {
  if (tactic === 'aggressive') return 0.07;
  if (tactic === 'cautious') return -0.06;
  return 0;
}

export function buildEntrants(race, course) {
  const game = getGame(race.game_id);
  const teams = all(`SELECT * FROM teams WHERE game_id=? AND country=? AND division=?`, race.game_id, race.country, race.division).map(teamFromRow);
  const rules = DIVISION_RULES[race.division];
  const required = race.type === 'relay' ? 4 : rules.starters;
  const lineupRows = all(`SELECT * FROM lineups WHERE race_id=?`, race.id);
  const lineupByTeam = new Map(lineupRows.map((l) => [l.team_id, l]));
  const entrants = [];
  let bib = 1;
  for (const team of teams) {
    const athletes = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, race.game_id, team.id).map(athleteFromRow);
    if (!athletes.length) continue;
    const lineup = lineupByTeam.get(team.id);
    let selected = [];
    let tactic = 'balanced';
    if (lineup) {
      tactic = lineup.tactic || 'balanced';
      const ids = JSON.parse(lineup.athlete_ids || '[]');
      selected = ids.map((id) => athletes.find((a) => a.id === id)).filter(Boolean).slice(0, required);
    }
    if (selected.length < required) {
      const extra = autoSelectAthletes(athletes, race, required, course).filter((a) => !selected.some((s) => s.id === a.id));
      selected = [...selected, ...extra].slice(0, required);
    }
    const pushEntrant = (a, leg) => {
      entrants.push({
        key: `${a.id}:${leg}`, athleteId: a.id, teamId: team.id, teamName: team.name, bib: bib++, name: fullName(a), country: a.country,
        leg, age: a.age, attrs: a.attrs, potentials: a.potentials, hidden: a.hidden, character: a.character, form: a.form,
        fatigue: a.fatigue, confShort: a.confShort, confLong: a.confLong, teamConf: a.teamConf, value: a.value, salary: a.salary,
        seasonPoints: a.seasonPoints, careerPoints: a.careerPoints, seasonRaces: a.seasonRaces, careerRaces: a.careerRaces,
        retained: a.retained, autoBias: tacticBias(tactic), startAt: 0,
      });
    };
    if (race.type === 'relay') selected.forEach((a, leg) => pushEntrant(a, leg));
    else selected.forEach((a) => pushEntrant(a, 0));
  }
  return entrants;
}

function courseOf(race) {
  return typeof race.course === 'string' ? JSON.parse(race.course) : race.course;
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
        const prize = racePrize('relay', t.rank);
        teamAgg.set(t.teamId, { points, prize, rank: t.rank, wins: t.rank === 1 ? 1 : 0, podium: t.rank <= 3 ? 1 : 0 });
        finalResults.push({
          rank: t.rank, teamId: t.teamId, teamName: t.teamName, country: t.country, time: t.time, misses: t.misses, points, prize,
          members: t.members.map((m) => ({ ...m, points: Math.round(points * 0.5 * 10) / 10 })),
        });
      }
    } else {
      for (const r of res.individuals) {
        const points = racePoints(r.rank, weight);
        const prize = racePrize(race.type, r.rank);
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
      run(
        `UPDATE standings SET played=played+1, points=points+?, wins=wins+?, podiums=podiums+? WHERE game_id=? AND team_id=?`,
        agg.points, agg.wins, agg.podium, race.game_id, teamId,
      );
      run(`UPDATE teams SET season_points=season_points+?, budget=budget+? WHERE id=?`, agg.points, agg.prize + bonus, teamId);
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
    if (res.type === 'relay') {
      const strengths = [];
      for (const tm of finalResults) {
        const scores = tm.members.map((m) => raceScore(participants.get(m.athleteId), 'relay', course.kind, { ignoreState: true }));
        strengths.push({ teamId: tm.teamId, avg: scores.reduce((s, x) => s + x, 0) / Math.max(1, scores.length) });
      }
      strengths.sort((a, b) => b.avg - a.avg);
      strengths.forEach((s, i) => teamExpected.set(s.teamId, i + 1));
    } else {
      const strengths = finalResults.map((r) => ({ id: r.athleteId, score: raceScore(participants.get(r.athleteId), race.type, course.kind, { ignoreState: true }) }));
      strengths.sort((a, b) => b.score - a.score);
      strengths.forEach((s, i) => expectedIndividuals.set(s.id, i + 1));
    }
    const fieldSize = res.type === 'relay' ? finalResults.length : finalResults.length;
    const fatigueCost = FATIGUE_COST[race.type] || 10;

    // Développement des athlètes
    if (res.type === 'relay') {
      for (const tm of finalResults) {
        for (const m of tm.members) {
          const a = participants.get(m.athleteId);
          if (!a) continue;
          applyRaceOutcome(a, {
            rank: tm.rank, fieldSize, expectedRank: teamExpected.get(tm.teamId) || fieldSize, points: Math.round(tm.points * 0.5 * 10) / 10,
            fatigueCost, raced: true,
          });
          a.teamId = tm.teamId;
          saveAthleteState(a);
        }
      }
    } else {
      for (const r of finalResults) {
        const a = participants.get(r.athleteId);
        if (!a) continue;
        applyRaceOutcome(a, {
          rank: r.rank, fieldSize, expectedRank: expectedIndividuals.get(r.athleteId) || fieldSize, points: r.points, fatigueCost, raced: true,
        });
        a.teamId = r.teamId;
        saveAthleteState(a);
      }
    }

    // News pour les équipes humaines
    const humans = humanTeamIds(race.game_id);
    const calendar = worldOf(game).calendar;
    const eventName = calendar[race.event_index]?.name || `Étape ${race.event_index + 1}`;
    const raceName = RACE_TYPES[race.type].name;
    const myTeamRows = all(`SELECT team_id FROM members WHERE game_id=? AND team_id IS NOT NULL`, race.game_id).map((r) => r.team_id);
    for (const teamId of myTeamRows) {
      if (!humans.has(teamId)) continue;
      const team = teamFromRow(get(`SELECT * FROM teams WHERE id=?`, teamId));
      if (!team) continue;
      if (team.country !== race.country || team.division !== race.division) continue;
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
      type: race.type, eventIndex: race.event_index, raceIndex: race.race_index, results: finalResults, finishedAt: Date.now(),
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
    raceId, gameId: l.gameId, type: l.sim.race.type, course: l.sim.course, entrants: metaOf(l.sim, viewerTeamId),
    snapshot: l.sim.snapshot(), live: true,
  };
}

export function isRaceLive(raceId) {
  return live.has(raceId);
}

export function gameHasLive(gameId) {
  for (const l of live.values()) if (l.gameId === gameId) return true;
  return false;
}

function metaOf(sim, viewerTeamId = null) {
  return sim.runners.map((r) => {
    const raw = r.rawAttrs || r.attrs || {};
    const c = COUNTRY_BY_CODE[r.country];
    const own = !!viewerTeamId && r.teamId === viewerTeamId;
    const out = {
      key: r.key, athleteId: r.athleteId, name: r.name, teamId: r.teamId, teamName: r.teamName, bib: r.bib,
      country: r.country, flag: c?.flag || '', countryName: c?.name || r.country, leg: r.leg, legStart: round1(r.legStart),
      age: r.age,
      attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, round1(raw[k] ?? 0)])),
      overall: ratingOf(raw),
      character: r.character || [],
      traitLabels: (r.character || []).map((t) => ({ key: t, ...(TRAITS[t] || {}) })),
      form: round1(r.form ?? 50), fatigue: round1(r.fatigue ?? 0),
      confShort: round1(r.confShort ?? 50), confLong: round1(r.confLong ?? 50), teamConf: round1(r.teamConf ?? 50),
      value: r.value, salary: r.salary,
      seasonPoints: round1(r.seasonPoints || 0), seasonRaces: r.seasonRaces || 0,
      careerRaces: r.careerRaces || 0, careerPoints: round1(r.careerPoints || 0),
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
  const entrants = buildEntrants(race, course);
  const rng = createRng(hashStr(`${race.id}:${race.type}:${race.weight}`));
  const sim = new RaceSim({ race, course, entrants, rng });
  return { sim, course, entrants };
}

export function simulateRaceInstant(raceId) {
  const race = get(`SELECT * FROM races WHERE id=?`, raceId);
  if (!race) throw new Error('Course introuvable.');
  if (race.status === 'finished') return JSON.parse(race.results);
  if (live.has(raceId)) throw new Error('Cette course est en direct, impossible de la simuler.');
  const { sim } = makeSim(race);
  sim.runToEnd(SIM_DT, 4500);
  const result = finalizeRace(raceId, sim);
  return result;
}

export function startRace({ raceId, mode }) {
  const race = get(`SELECT * FROM races WHERE id=?`, raceId);
  if (!race) throw new Error('Course introuvable.');
  const game = getGame(race.game_id);
  if (race.season !== game.season) throw new Error('Cette course appartient à une saison terminée.');
  if (race.status === 'finished') throw new Error('Cette course est déjà terminée.');
  if (live.has(raceId)) {
    return { live: true, alreadyLive: true };
  }
  const { sim, entrants, course } = makeSim(race);
  if (mode !== 'live') {
    sim.runToEnd(SIM_DT, 4500);
    const result = finalizeRace(raceId, sim);
    if (ioRef) ioRef.to(`game:${race.game_id}`).emit('game:update', { reason: 'race-finished', raceId });
    return { live: false, result };
  }
  run(`UPDATE races SET status='live' WHERE id=?`, raceId);
  const meta = metaOf(sim, null);
  const entry = { sim, raceId, gameId: race.game_id, timer: null };
  live.set(raceId, entry);
  if (ioRef) {
    ioRef.to(`game:${race.game_id}`).emit('race:started', { raceId, gameId: race.game_id });
    ioRef.to(`game:${race.game_id}`).emit('race:tick', { raceId, ...sim.snapshot() });
  }
  entry.timer = setInterval(() => {
    try {
      sim.step(SIM_DT);
      const snap = sim.snapshot();
      if (ioRef) ioRef.to(`game:${race.game_id}`).emit('race:tick', { raceId, ...snap });
      if (sim.done) {
        clearInterval(entry.timer);
        live.delete(raceId);
        finalizeRace(raceId, sim);
        if (ioRef) {
          ioRef.to(`game:${race.game_id}`).emit('race:finished', { raceId, gameId: race.game_id });
          ioRef.to(`game:${race.game_id}`).emit('game:update', { reason: 'race-finished', raceId });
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
  return { live: true, alreadyLive: false, meta, course, type: race.type };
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

// ---------------------------------------------------------------------------
// Simulation d'un week-end complet
// ---------------------------------------------------------------------------
export function simulateEvent(gameId) {
  const game = getGame(gameId);
  if (game.phase !== 'season') throw new Error('La saison n’est pas en cours.');
  if (gameHasLive(gameId)) throw new Error('Une course est actuellement en direct. Attendez la fin de la course pour avancer.');
  const eventIndex = game.current_event;
  const calendar = worldOf(game).calendar;
  const event = calendar[eventIndex];
  const season = game.season;

  let simulated = 0;
  // 1) Simuler toutes les courses non terminées du week-end (toutes ligues)
  const pending = all(`SELECT * FROM races WHERE game_id=? AND season=? AND event_index=? AND status!='finished' ORDER BY country, division, race_index`, gameId, season, eventIndex);
  for (const race of pending) {
    const { sim } = makeSim(race);
    sim.runToEnd(SIM_DT, 4500);
    finalizeRace(race.id, sim);
    simulated++;
  }

  // 2) Développement hebdomadaire + confiance
  const rng = createRng(game.seed + season * 1009 + eventIndex * 37 + 5);
  tx(() => {
    const racedRows = all(
      `SELECT DISTINCT a.id, a.team_id FROM athletes a WHERE a.game_id=? AND a.team_id IS NOT NULL`,
      gameId,
    );
    // Athlètes ayant couru ce week-end : présents dans les résultats des courses de l'événement
    const racedIds = new Set();
    const races = all(`SELECT results, type FROM races WHERE game_id=? AND season=? AND event_index=? AND status='finished'`, gameId, season, eventIndex);
    for (const rc of races) {
      if (!rc.results) continue;
      const rj = JSON.parse(rc.results);
      if (rc.type === 'relay') {
        for (const tm of rj.results) for (const m of tm.members) racedIds.add(m.athleteId);
      } else {
        for (const r of rj.results) racedIds.add(r.athleteId);
      }
    }
    const teams = new Map(all(`SELECT * FROM teams WHERE game_id=?`, gameId).map(teamFromRow).map((t) => [t.id, t]));
    const athleteRows = all(`SELECT * FROM athletes WHERE game_id=? AND retired=0`, gameId);
    for (const row of athleteRows) {
      const a = athleteFromRow(row);
      const team = a.teamId ? teams.get(a.teamId) : null;
      const raced = racedIds.has(a.id);
      if (team) {
        if (!raced && !a.academy) {
          const drop = hasTrait(a, 'ambitious') ? 4 : 1.5;
          a.teamConf = clamp(round1(a.teamConf - drop), 5, 100);
        }
        developWeekly(a, { rng, intensity: team.intensity, infra: team.infra, raced });
      } else {
        developWeekly(a, { rng, intensity: 0, infra: {}, raced: false });
      }
      saveAthleteState(a);
    }
  });

  // 3) Salaires mensuels
  if (SALARY_MONTHS_EVENTS.includes(eventIndex)) {
    paySalaries(gameId, `Mois ${SALARY_MONTHS_EVENTS.indexOf(eventIndex) + 1}`);
  }

  // 4) Avancer / clôturer la saison
  if (eventIndex + 1 >= calendar.length) {
    endSeason(gameId);
  } else {
    run(`UPDATE games SET current_event=? WHERE id=?`, eventIndex + 1, gameId);
  }
  return { eventIndex, eventName: event?.name, simulated, seasonEnded: eventIndex + 1 >= calendar.length };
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
