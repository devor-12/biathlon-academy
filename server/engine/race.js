import { advanceShortEnergy, shortEnergyRate, shortEnergyAccuracyPenalty, downhillLongEnergyDrain } from './energy.js';
import { timingPoints } from '../../shared/course.js';
import { RACE_TYPES } from './data.js';
import { clamp, round1, round2 } from './rng.js';
import { effectiveAttrs, isPreferredVenue } from './athletes.js';
import { windInfo } from './course.js';
import { courseHeadings } from '../../shared/courseHeading.js';
import { createWindField, relativeWind, shootingWindPenalty, draftingWindFactor } from '../../shared/wind.js';

const has = (r, t) => r.character.includes(t);

// Aspiration : on reste dans les skis d'un skieur devant (0 à 25 m).
const DRAFT_MAX_GAP = 25;
const DRAFT_FULL_GAP = 5;
const PACK_TARGET_GAP = 5;

// Chronos de course affichés au 1/10 de seconde : hh:mm:ss.d
export function formatTime(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const tenths = Math.max(0, Math.round(Number(sec) * 10));
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const d = tenths % 10;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
}

// Écart lisible au 1/10 de seconde près (minimum +0,1 s), puis mm:ss.d / hh:mm:ss.d.
export function formatGap(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const raw = Math.max(0, Number(sec));
  if (raw <= 0) return '—';
  const tenths = Math.max(1, Math.round(raw * 10));
  if (tenths < 600) return `+${(tenths / 10).toFixed(1)} s`;
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const d = tenths % 10;
  if (h > 0) return `+${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${d}`;
  return `+${m}:${String(s).padStart(2, '0')}.${d}`;
}

const POINTS = [90, 75, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

export function racePoints(rank, weight) {
  if (rank < 1 || rank > POINTS.length) return 0;
  return Math.round(POINTS[rank - 1] * weight * 10) / 10;
}

export function racePrize(type, rank, weight = 1, division = 1, competition = 'classic') {
  const def = RACE_TYPES[type];
  if (!def || rank < 1 || rank > POINTS.length) return 0;
  const share = POINTS[rank - 1] / 90;
  const catFactor = 0.55 + 0.15 * (Number(weight) || 1);
  const divisionThreePrize = Math.round((def.prizeBase * share * catFactor) / 40) * 10;
  return divisionThreePrize * 2 ** (3 - division) * (competition === 'world' ? 3 : 1);
}

export class RaceSim {
  constructor({ race, course, entrants, rng }) {
    this.race = race;
    this.course = course;
    this.rng = rng;
    this.def = RACE_TYPES[race.type];
    this.isRelay = race.type === 'relay';
    this.pack = !!this.def.pack;
    this.intervalStart = this.def.startMode === 'interval';
    this.penaltyMode = this.def.penaltyMode || 'time';
    this.penaltyLoop = this.def.penaltyLoop || 150;
    this.penaltySeconds = this.def.penaltySeconds || 60;
    this.lapLen = course.lapLen || course.total;
    this.lapCount = course.lapCount || 1;
    this.lapsPerLeg = this.isRelay ? (this.def.lapsPerLeg || 2) : this.lapCount;
    this.legCount = this.isRelay ? this.def.legs : 1;
    this.legLen = this.isRelay ? this.def.legDistance : course.total;
    this.total = course.total;
    // Adaptation des courses de relais à la longueur totale du relais : la course
    // de 4 × 7,5 km est plus longue qu'un sprint, chaque relayeur skie sa jambe
    // avec un effort de base et une dépense d'énergie ajustés à cette distance.
    this.raceLengthFactor = this.isRelay ? clamp(this.total / 10000, 1, 4) : 1;
    this.relayEffortBonus = this.isRelay ? clamp(0.04 * (this.raceLengthFactor - 1), 0, 0.08) : 0;
    this.relayEnergyFactor = this.isRelay ? 0.85 + 0.15 * this.raceLengthFactor : 1;
    this.headings = courseHeadings(course);
    this.windAt = createWindField(course.wind, `${course.venue || ''}:${course.kind || ''}`);
    this.wind = this.windAt(0);
    this.t = 0;
    this.done = false;
    this.pendingEvents = [];
    this.stops = course.segments
      .filter((s) => s.kind === 'range')
      .map((s) => ({ entry: s.start, start: s.start + s.len / 2, end: s.start + s.len, shoot: s.shoot, lap: s.lap }));
    this.timingStops = Array.from({ length: this.lapCount }, (_, lap) =>
      timingPoints(course, lap).map((p) => ({ ...p, lap, id: lap * 5 + p.point, dist: lap * this.lapLen + p.local })),
    ).flat();
    this.runners = entrants.map((e, i) => this.makeRunner(e, i));
    this.teamRunners = new Map();
    for (const r of this.runners) {
      if (!this.teamRunners.has(r.teamId)) this.teamRunners.set(r.teamId, []);
      this.teamRunners.get(r.teamId).push(r);
    }
    for (const arr of this.teamRunners.values()) arr.sort((a, b) => a.leg - b.leg);
    // Mentalité de groupe : un leader et/ou un jovial aligné booste la confiance de ses coéquipiers.
    for (const arr of this.teamRunners.values()) {
      const hasLeader = arr.some((r) => r.character.includes('leader'));
      const hasJovial = arr.some((r) => r.character.includes('jovial'));
      if (!hasLeader && !hasJovial) continue;
      for (const r of arr) {
        let boost = 0;
        if (hasLeader && !r.character.includes('leader')) boost += 3;
        if (hasJovial && !r.character.includes('jovial')) boost += 1.5;
        if (boost) {
          r.confShort = clamp(r.confShort + boost, 0, 100);
          if (hasLeader) r.mental = clamp(r.mental + 2, 0, 100);
        }
      }
    }
    const startWindow = entrants.length * (this.def.startInterval || 0);
    this.maxT = startWindow + this.total / 1.6 + 4200;
  }

  makeRunner(e, i) {
    const venue = this.race.venue || this.venue || null;
    const eff = effectiveAttrs({ attrs: e.attrs, hidden: e.hidden }, this.race.type, this.course.kind, venue);
    const pref = e.hidden && e.hidden.preferredType === this.race.type;
    const prefVenue = isPreferredVenue({ hidden: e.hidden }, venue);
    // Caractéristiques mentales dues aux traits de personnalité.
    const character = e.character || [];
    if (character.includes('stable')) eff.mental = Math.min(99, eff.mental + 3);
    if (character.includes('negatif')) eff.mental = Math.max(1, eff.mental - 2);
    if (character.includes('gagneur')) eff.sprint = Math.min(99, eff.sprint + 2);
    if (character.includes('professionnel')) eff.endurance = Math.min(99, eff.endurance + 1);
    const leg = e.leg || 0;
    const legStart = leg * this.legLen;
    const legEnd = legStart + this.legLen;
    const startAt = e.startAt != null ? e.startAt : 0;
    let base =
      0.7 + (e.attrs.endurance - 50) * 0.0015 + (pref ? 0.015 : 0) + (prefVenue ? 0.01 : 0) + (e.autoBias || 0) +
      (character.includes('professionnel') ? 0.025 : 0) + (character.includes('gagneur') ? 0.01 : 0);
    if (this.isRelay) base -= 0.02;
    base = clamp(base, 0.55, 0.92);
    const stops = this.stops.filter((s) => s.start >= legStart && s.start < legEnd);
    return {
      key: e.key,
      index: i,
      athleteId: e.athleteId,
      teamId: e.teamId,
      teamName: e.teamName || '',
      bib: e.bib,
      name: e.name,
      country: e.country,
      age: e.age,
      value: e.value,
      salary: e.salary,
      seasonPoints: e.seasonPoints || 0,
      seasonRaces: e.seasonRaces || 0,
      careerRaces: e.careerRaces || 0,
      careerPoints: e.careerPoints || 0,
      potentials: e.potentials || null,
      hidden: e.hidden || null,
      retained: !!e.retained,
      rawAttrs: e.attrs || {},
      leg,
      legStart,
      legEnd,
      stops,
      nextStopIdx: 0,
      rangeEntered: false,
      rangeExitDist: null,
      dist: legStart,
      energy: 100,
      shortEnergy: 100,
      shortLimitedUntil: -1,
      speed: 0,
      effort: base,
      manual: false,
      playerControlled: !!e.playerControlled,
      groupRole: null,
      paceGroup: null,
      pullStartDist: null,
      relayIncomingKey: null,
      relayIncomingSince: 0,
      nextPullAt: 0,
      attackReason: null,
      attackRivals: [],
      recoverAfterAttack: false,
      manualEffort: 0.7,
      manualMin: 0.6,
      manualMax: 0.9,
      shootSpeed: null,
      autoBase: base,
      noise: 0,
      attrs: eff,
      character,
      mental: eff.mental,
      form: e.form ?? 50,
      fatigue: e.fatigue ?? 0,
      confShort: clamp((e.confShort ?? 50) + (pref ? 5 : 0) + (prefVenue ? 3 : 0), 0, 100),
      morale: e.morale ?? e.teamConf ?? 50,
      inconsistent: character.includes('irregulier'),
      gagneur: character.includes('gagneur'),
      stable: character.includes('stable'),
      misses: 0,
      spares: 0,
      timePenalty: 0,
      stage: null,
      lastShootStage: null,
      lastShootLap: null,
      lastShotMisses: 0,
      inRange: false,
      inPenalty: false,
      penaltyLeft: 0,
      penaltyTotal: 0,
      pendingPenalty: 0,
      rangeLeft: 0,
      rangeTotal: 0,
      shootTime: 0,
      shootStartT: null,
      shootSchedule: null,
      splits: [],
      timingPassages: [],
      nextTimingIndex: leg * this.lapsPerLeg * 5,
      started: leg === 0 && startAt <= 0,
      startAt: leg === 0 ? startAt : Infinity,
      legDone: false,
      finished: false,
      finishTime: null,
      draft: 0,
      draftBy: null,
      ahead: null,
      aheadGap: null,
      behind: null,
      behindGap: null,
      tactic: 'pace',
      tacticUntil: 0,
      nextAttackAt: startAt + 90 + (i % 7) * 7,
      prevSpeed: 0,
      avgSpeed: 0,
      skied: 0,
      skiTime: 0,
      segIdx: 0,
    };
  }

  // Temps de parcours total : depuis le départ individuel pour sprint/individuel,
  // depuis le coup de pistolet pour les départs en masse/poursuite/relais.
  elapsedOf(r) {
    const elapsed = this.intervalStart ? Math.max(0, (r.finishTime ?? this.t) - (r.startAt || 0)) : (r.finishTime ?? this.t);
    return elapsed + (r.timePenalty || 0);
  }

  displayTime(r) {
    return round1(this.elapsedOf(r));
  }

  // Temps affiché en direct : temps intermédiaire écoulé depuis le départ pour
  // les départs échelonnés, temps de course depuis le coup de pistolet sinon.
  liveTime(r) {
    if (r.finished) return this.displayTime(r);
    if (!r.started) return 0;
    return this.displayTime(r);
  }

  // Estimation du temps restant avant l'arrivée (tirs, boucles et distance restante).
  remainingTime(r) {
    if (r.finished || r.legDone) return 0;
    const rem = Math.max(0, r.legEnd - r.dist);
    const estSpeed = Math.max(3.2, r.avgSpeed || r.speed || 4.8);
    let extra = 0;
    if (r.inRange) {
      extra += Math.max(0, r.rangeLeft);
      if (this.penaltyMode === 'loop' && r.pendingPenalty) {
        extra += (r.pendingPenalty * this.penaltyLoop) / Math.max(3.4, this.penaltySpeed(r));
      }
      extra += rem / estSpeed;
    } else if (r.inPenalty) {
      extra += Math.max(0, r.penaltyLeft) / Math.max(3.4, this.penaltySpeed(r));
      extra += rem / Math.max(3.2, r.speed || 4.8);
    } else {
      extra += rem / estSpeed;
    }
    if (this.isRelay && r.leg < this.legCount - 1) {
      const legsLeft = this.legCount - 1 - r.leg;
      extra += legsLeft * (this.legLen / 4.8);
    }
    return extra;
  }

  penaltySpeed(r, effort = r.effort ?? 0.75) {
    const a = r.attrs;
    let v = (4.8 + (a.speed || 50) * 0.03) * (0.74 + 0.26 * ((a.sprint || 50) / 100));
    if (r.energy < 25) v *= 0.84 + 0.16 * (r.energy / 25);
    v *= 1 - Math.min(0.1, (r.fatigue || 0) / 900);
    return Math.max(1.7, v * (0.55 + 0.55 * effort) / 1.1);
  }

  segmentFor(r) {
    const segs = this.course.segments;
    let idx = r.segIdx;
    if (idx < 0 || idx >= segs.length || r.dist < segs[idx].start) idx = 0;
    while (idx < segs.length - 1 && r.dist >= segs[idx].start + segs[idx].len) idx++;
    r.segIdx = idx;
    return segs[idx];
  }

  relayWilling(r) {
    // Chaque volontaire décide à partir de ses propres réserves ; le meneur
    // ne compare jamais les niveaux d'énergie cachés de ses adversaires.
    return !r.manual && !r.playerControlled && this.t >= r.nextPullAt
      && r.energy >= 58 && r.shortEnergy >= 75 && !r.recoverAfterAttack && r.tactic !== 'attack';
  }

  updatePaceGroups(moving) {
    for (const r of this.runners) { r.paceGroup = null; r.groupRole = null; }
    let group = [];
    const assign = () => {
      if (group.length < 2) return;
      const leader = group[0];
      const state = { members: group, leader };
      for (const r of group) { r.paceGroup = state; r.groupRole = 'follow'; }
      if (leader.pullStartDist == null) leader.pullStartDist = leader.dist;
      leader.groupRole = 'pull';
      let incoming = group.find((r) => r.key === leader.relayIncomingKey && r !== leader);
      if (incoming && (incoming.manual || incoming.playerControlled || incoming.energy < 35 || incoming.shortEnergy < 45
        || this.t - leader.relayIncomingSince > 35)) {
        incoming.nextPullAt = this.t + 60;
        incoming = null;
      }
      if (!incoming && leader.tactic !== 'attack' && (leader.dist - leader.pullStartDist >= 120 || leader.shortEnergy < 45)) {
        incoming = group.slice(1).find((r) => leader.dist - r.dist <= DRAFT_MAX_GAP && this.relayWilling(r));
        if (incoming) {
          leader.relayIncomingSince = this.t;
          leader.nextPullAt = this.t + 30;
        }
      }
      leader.relayIncomingKey = incoming?.key || null;
      if (incoming && !leader.attackReason && leader.tactic !== 'attack') {
        incoming.groupRole = 'takeRelay';
        leader.groupRole = 'yieldRelay';
      }
    };
    for (const r of moving) {
      if (group.length && group.at(-1).dist - r.dist > DRAFT_MAX_GAP) { assign(); group = []; }
      group.push(r);
    }
    assign();
    for (const r of this.runners) {
      if (r.paceGroup?.leader !== r) { r.pullStartDist = null; r.relayIncomingKey = null; }
    }
  }

  stopGroupAttack(r) {
    r.attackReason = null;
    r.attackRivals = [];
    r.recoverAfterAttack = true;
    r.nextAttackAt = this.t + 120;
    r.pullStartDist = r.dist;
    r.tactic = 'recover';
    r.tacticUntil = 0;
  }

  autoEffort(r, seg) {
    const frac = clamp((r.legEnd - r.dist) / this.legLen, 0, 1);
    let e = r.autoBase + r.noise + this.relayEffortBonus;
    if (r.attackReason === 'uncooperative' && (r.shortEnergy <= 40 + 1e-8 || r.energy < 30
      || r.attackRivals.every((rival) => rival.inRange || rival.inPenalty || rival.finished || rival.legDone || r.dist - rival.dist > 35))) {
      this.stopGroupAttack(r);
    }
    if (r.recoverAfterAttack) {
      if (r.shortEnergy < 65) { r.tactic = 'recover'; return Math.min(e, 0.6); }
      r.recoverAfterAttack = false;
    }
    if (r.shortEnergy < 25) {
      r.tactic = 'recover';
      r.tacticUntil = 0;
      return Math.min(e, 0.58);
    }
    if (r.shortEnergy < 50) e = Math.min(e, 0.65);
    if (r.energy < 28 && frac > 0.15) e -= 0.14;
    else if (r.energy < 48 && frac > 0.4) e -= 0.07;
    if (frac < 0.1) e += 0.28;
    else if (frac < 0.22) e += 0.12;
    else if (frac < 0.4) e += 0.04;
    if (seg.grad > 3) e += (r.attrs.power - 55) * 0.002;
    if (r.misses >= 2 && r.mental < 55) e -= 0.05;
    if (has(r, 'gagneur') && frac < 0.1) e += 0.08;
    const baseEffort = clamp(e, 0.35, 1.0);
    const nearRange = r.stops[r.nextStopIdx] && r.stops[r.nextStopIdx].entry - r.dist < 120;
    if (frac < 0.1 || nearRange || seg.kind === 'range') {
      if (r.attackReason) this.stopGroupAttack(r);
      r.tactic = frac < 0.1 ? 'sprint' : 'pace';
      r.tacticUntil = 0;
      return nearRange && r.shortEnergy < 85 ? Math.min(baseEffort, 0.62) : baseEffort;
    }

    if (r.attackReason === 'uncooperative') {
      r.tactic = 'attack';
      return clamp(0.9 + r.mental / 1000 + r.noise, 0.9, 1);
    }
    if (!r.playerControlled && r.paceGroup) {
      const { leader, members } = r.paceGroup;
      if (r.groupRole === 'takeRelay') {
        r.tactic = 'takeRelay';
        const pace = Math.max(1, leader.prevSpeed || leader.speed || 4.8);
        return this.effortForSpeed(r, seg, pace + 0.65, 0.7, 0.88);
      }
      if (r.groupRole === 'yieldRelay') { r.tactic = 'yieldRelay'; return Math.min(baseEffort, 0.6); }
      if (r.groupRole === 'pull') {
        const rivals = members.filter((other) => other.teamId !== r.teamId);
        if (r.dist - r.pullStartDist >= 300 && !r.relayIncomingKey && rivals.length
          && this.t >= r.nextAttackAt && r.energy >= 62 && r.shortEnergy >= 75) {
          r.attackReason = 'uncooperative';
          r.attackRivals = rivals;
          r.tactic = 'attack';
          return clamp(0.9 + r.mental / 1000 + r.noise, 0.9, 1);
        }
        r.tactic = 'pull';
        return baseEffort;
      }
    }

    const reserve = 20 + frac * 55;
    const surplus = r.energy - reserve;
    const rivalAhead = r.ahead && r.aheadGap <= 40 && r.ahead.teamId !== r.teamId;
    const rivalBehind = r.behind && r.behindGap <= 12 && r.behind.teamId !== r.teamId;
    if (r.tactic === 'attack' && (this.t >= r.tacticUntil || r.energy < 42 || r.shortEnergy <= 40)) r.tactic = 'pace';
    if (!r.paceGroup && r.tactic !== 'attack' && this.t >= r.nextAttackAt && frac < 0.75
      && r.energy >= 62 && r.shortEnergy >= 75 && surplus > 18 && (rivalAhead || rivalBehind)) {
      r.tactic = 'attack';
      r.tacticUntil = this.t + 14 + r.mental * 0.12;
      r.nextAttackAt = r.tacticUntil + 90 + (r.index % 5) * 7;
    }
    if (r.tactic === 'attack') return clamp(Math.max(0.94, baseEffort + 0.2), 0.35, 1);

    // Se caler sur la vitesse observée, plutôt que diminuer arbitrairement l'effort.
    if (r.ahead && r.aheadGap <= DRAFT_MAX_GAP) {
      r.tactic = 'follow';
      const aheadSpeed = Math.max(1, r.ahead.prevSpeed || r.ahead.speed || 4.8);
      const correction = clamp((r.aheadGap - PACK_TARGET_GAP) * 0.08, -0.3, 0.65);
      return this.effortForSpeed(r, seg, aheadSpeed + correction, 0.35, Math.min(r.shortEnergy < 50 ? 0.66 : 0.92, baseEffort + 0.12));
    }
    if (r.ahead && r.aheadGap <= 80 && r.energy > 38 && r.shortEnergy >= 50) {
      r.tactic = 'bridge';
      const aheadSpeed = Math.max(1, r.ahead.prevSpeed || r.ahead.speed || 4.8);
      return this.effortForSpeed(r, seg, aheadSpeed + Math.min(1, (r.aheadGap - PACK_TARGET_GAP) * 0.025), baseEffort, Math.max(baseEffort, Math.min(0.94, baseEffort + 0.16)));
    }
    r.tactic = 'pace';
    return baseEffort;
  }

  effortForSpeed(r, seg, targetSpeed, lo, hi) {
    const vLo = this.computeSpeed(r, seg, lo);
    const vHi = this.computeSpeed(r, seg, hi);
    if (targetSpeed <= vLo) return lo;
    if (targetSpeed >= vHi || vHi <= vLo + 1e-6) return hi;
    return clamp(lo + (targetSpeed - vLo) / (vHi - vLo) * (hi - lo), lo, hi);
  }

  skiEnergyDrain(r, seg) {
    const a = r.attrs;
    const effort = r.effort;
    let drain = (0.006 + 0.04 * Math.pow(effort, 1.9)) * (1.35 - a.endurance / 160) * (1 + Math.max(seg.grad, 0) * 0.06);
    if (effort > 0.9) drain *= 1 + (effort - 0.9) * 3;
    const wind = relativeWind(this.wind, this.headings.tangentAt(r.dist));
    const draftSave = r.draft * (0.08 + 0.24 * (a.aspiration / 100)) * draftingWindFactor(wind);
    drain *= 1 - draftSave;
    drain *= 1 + r.fatigue / 400;
    drain *= this.relayEnergyFactor;
    return downhillLongEnergyDrain(drain, effort, seg.grad);
  }

  limitEffort(r, requested, at) {
    const exhausted = r.shortEnergy <= 1e-8 || at < r.shortLimitedUntil - 1e-8;
    if (!exhausted) return requested;
    return Math.min(requested, r.manual ? r.manualMin ?? requested : requested, 0.5);
  }

  limitEnergyStep(r, seconds, grade = 0) {
    const rate = shortEnergyRate(r.effort, grade);
    if (rate < 0 && r.attackReason === 'uncooperative' && r.shortEnergy > 40 + 1e-8) {
      return Math.min(seconds, (r.shortEnergy - 40) / -rate);
    }
    return rate < 0 && r.shortEnergy > 1e-8 ? Math.min(seconds, r.shortEnergy / -rate) : seconds;
  }

  useShortEnergy(r, seconds, tickEnd, grade = 0) {
    r.shortEnergy = advanceShortEnergy(r.shortEnergy, r.effort, seconds, false, grade);
    if (r.shortEnergy <= 1e-8) {
      r.shortEnergy = 0;
      r.shortLimitedUntil = tickEnd;
      r.effort = this.limitEffort(r, r.effort, tickEnd);
    }
  }

  // Effort manuel : entre min et max, on cherche à rester
  // dans les skis du skieur devant (gap cible ≈ 5 m) ; hors aspiration, effort min.
  manualPackEffort(r, seg) {
    const lo = clamp(r.manualMin ?? 0.6, 0.3, 1.0);
    const hi = clamp(r.manualMax ?? 0.9, lo, 1.0);
    if (hi <= lo + 1e-6) return lo;
    if (!r.ahead || r.aheadGap == null || r.aheadGap <= 0.3 + 1e-8 || r.aheadGap > DRAFT_MAX_GAP || r.draft <= 0 || r.draftBy !== r.ahead.key) return lo;
    const aheadSpeed = Math.max(2.5, r.ahead.prevSpeed || r.ahead.speed || 4.8);
    let targetSpeed = aheadSpeed;
    if (r.aheadGap > PACK_TARGET_GAP) {
      targetSpeed = aheadSpeed + Math.min(1.35, (r.aheadGap - PACK_TARGET_GAP) / 12);
    } else if (r.aheadGap < PACK_TARGET_GAP - 0.5) {
      targetSpeed = aheadSpeed - 0.35;
    }
    return this.effortForSpeed(r, seg, targetSpeed, lo, hi);
  }

  computeSpeed(r, seg, eff = r.effort) {
    const a = r.attrs;
    const i = eff;
    let v = 4.3 + a.speed * 0.035;
    v *= 0.55 + 0.55 * i;
    const grad = seg.grad;
    if (grad > 0) v /= 1 + (grad * 0.085 * (1 - a.power / 170));
    else if (grad < 0) v *= Math.min(1.45, 1 + -grad * 0.045);
    const remain = this.total - r.dist;
    // Sprint final après le dernier tir et la sortie des éventuelles pénalités.
    // En relais, seule l'arrivée du dernier relayeur termine la course.
    if (remain >= 0 && remain <= 200 && r.leg === this.legCount - 1
      && r.stops.length > 0 && r.nextStopIdx >= r.stops.length
      && !r.inRange && !r.inPenalty && r.rangeExitDist == null) {
      v *= 1 + (a.sprint / 100) * 0.1 * (1 - remain / 200) * i * (has(r, 'gagneur') ? 1.35 : 1);
    }
    const asp = a.aspiration / 100;
    const wind = relativeWind(this.wind, this.headings.tangentAt(r.dist));
    if (wind.head > 0) {
      // L'aspiration protège partiellement du vent de face.
      const shelter = r.draft * (0.35 + 0.45 * asp);
      v *= 1 - 0.012 * wind.head * (1 - shelter);
    } else {
      v *= 1 - 0.012 * wind.head;
    }
    // L'abri et l'économie d'énergie suivent le même effet du vent.
    if (r.draft > 0) v *= 1 + 0.02 * r.draft * asp * draftingWindFactor(wind);
    if (r.energy < 20) v *= 0.62 + 0.38 * (r.energy / 20);
    v *= 1 - Math.min(0.12, r.fatigue / 800);
    v *= 1 + (r.confShort - 50) / 2500;
    v *= 1 + (r.form - 50) / 3000;
    v *= 1 + ((r.morale ?? 50) - 50) / 6000;
    v *= 1 + r.noise * 0.6;
    return Math.max(1.0, v);
  }

  // Rapidité de tir réglée par le manager (0 = très lent et précis, 100 = très rapide
  // et imprécis, null = automatique). Les IA prennent davantage de temps pour
  // stabiliser leur visée par vent gênant, particulièrement au tir debout.
  shootRapidity(r, stage = r.stage || 'prone', at = this.t) {
    if (r.shootSpeed != null) return clamp(r.shootSpeed, 0, 100);
    if (r.playerControlled) return 50;
    const prone = stage === 'prone';
    const precision = prone ? r.attrs.pronePrecision : r.attrs.standingPrecision;
    const penalty = shootingWindPenalty(this.windAt(at), this.headings.rangeDirection, precision, prone);
    return clamp(50 - penalty * 220, 10, 50);
  }

  setShootSpeed(athleteId, speed) {
    const rs = this.runners.filter((r) => r.athleteId === athleteId);
    if (!rs.length) return false;
    if (speed === null || speed === undefined || speed === 'auto') {
      for (const r of rs) r.shootSpeed = null;
      return true;
    }
    const value = Number(speed);
    if (!Number.isFinite(value)) return false;
    const v = clamp(value, 0, 100);
    for (const r of rs) r.shootSpeed = v;
    return true;
  }

  // Entrée d'un coureur/tour au pas de tir à l'instant exact (utile aux temps intermédiaires).
  enterRange(r, stop, atT = null) {
    const isProne = stop.shoot === 'prone';
    const rangeStageIndex = stop.lap != null ? stop.lap : r.leg * this.lapsPerLeg;
    const runT = atT != null ? atT : this.t;
    const prec = isProne ? r.attrs.pronePrecision : r.attrs.standingPrecision;
    const spd = isProne ? r.attrs.proneSpeed : r.attrs.standingSpeed;
    const rapidity = this.shootRapidity(r, stop.shoot, runT);
    const rapidityDelta = (rapidity - 50) / 50; // -1 (lent) .. +1 (rapide)
    const fatPenalty = r.fatigue / 600 + (r.energy < 25 ? 0.05 : 0);
    const confBonus = (r.confShort - 50) / 450;
    const mentalBonus = (r.mental - 50) / 650;
    const base = isProne ? 0.94 : 0.87;
    // Tirer plus vite dégrade la précision, tirer plus lentement l'améliore.
    const accuracy = base + (prec - 50) / 210 + confBonus + mentalBonus - fatPenalty;
    const shotRolls = Array.from({ length: 5 }, () => this.rng());

    // Temps de tir réaliste : installation au poste, puis 4 intervalles entre
    // les 5 balles, puis départ du pas de tir. Les attributs de vitesse de tir
    // (couché/debout), la rapidité choisie, la fatigue et un léger bruit propre
    // à chaque athlète déterminent chaque intervalle (≈ 3 à 5 s entre deux tirs).
    const speedDelta = (50 - clamp(spd, 0, 100)) / 50; // -1 (rapide) .. +1 (lent)
    const setup = clamp(
      (isProne ? 5.8 : 6.8) + speedDelta * 1.6 - rapidityDelta * 2.2 + r.fatigue * 0.006 + (this.rng() - 0.5) * 0.7,
      3.0, 11.0,
    );
    const baseInterval = clamp(
      (isProne ? 3.4 : 3.9) + speedDelta * 1.15 - rapidityDelta * 1.15 + r.fatigue * 0.0025 + (this.rng() - 0.5) * 0.5,
      1.8, 7.0,
    );
    const exitDelay = clamp(
      (isProne ? 2.0 : 1.7) + speedDelta * 0.55 - rapidityDelta * 0.55 + (this.rng() - 0.5) * 0.4,
      1.0, 3.6,
    );
    const shotsAt = [];
    const rapidities = [];
    let clock = setup;
    for (let s = 0; s < 5; s++) {
      const shotRapidity = this.shootRapidity(r, stop.shoot, runT + clock);
      if (s > 0) {
        const jitter = (this.rng() - 0.5) * 0.45;
        clock += clamp(baseInterval + jitter - (shotRapidity - rapidity) / 50 * 1.15, 1.6, 7.4);
      }
      shotsAt.push(round2(clock));
      rapidities.push(shotRapidity);
    }
    let shootTime = clamp(clock + exitDelay, 10, 55);
    // Si le bornage global a raccourci/allongé le passage, on garde des tirs
    // ordonnés dans la durée réelle de tir.
    const scale = shootTime > 0 ? shootTime / Math.max(0.001, clock + exitDelay) : 1;
    const finalShotsAt = shotsAt.map((x) => round2(Math.min(shootTime - 0.2, Math.max(0.1, x * scale))));
    const rollShot = (at, shotRapidity, roll) => {
      const windPenalty = shootingWindPenalty(this.windAt(runT + at), this.headings.rangeDirection, prec, isProne);
      const p = clamp(accuracy - windPenalty - (shotRapidity - 50) / 50 * 0.085, 0.05, 0.985);
      const recovered = advanceShortEnergy(r.shortEnergy, 0, at, true);
      return roll < clamp(p - shortEnergyAccuracyPenalty(recovered), 0.05, 0.985) ? 1 : 0;
    };
    const shots = finalShotsAt.map((at, i) => rollShot(at, rapidities[i], shotRolls[i]));
    const targets = [0, 1, 2, 3, 4];
    const targetHits = shots.slice();
    const reloadsAt = [];
    let sparesUsed = 0;
    if (this.isRelay) {
      clock = finalShotsAt[4];
      while (targetHits.includes(0) && sparesUsed < 3) {
        const target = targetHits.indexOf(0);
        const reloadTime = clamp(4.5 + speedDelta * 0.8 + r.fatigue * 0.004, 3.5, 6.5);
        reloadsAt.push({ start: round2(clock), end: round2(clock + reloadTime), shot: shots.length });
        clock += reloadTime;
        const shotRapidity = this.shootRapidity(r, stop.shoot, runT + clock);
        clock += clamp(baseInterval - (shotRapidity - rapidity) / 50 * 1.15, 1.6, 7.4);
        const hit = rollShot(clock, shotRapidity, this.rng());
        targets.push(target); shots.push(hit); finalShotsAt.push(round2(clock));
        if (hit) targetHits[target] = 1;
        sparesUsed++;
      }
      shootTime = clock + exitDelay;
    }
    const misses = targetHits.filter((hit) => !hit).length;
    const loopPenalty = this.penaltyMode === 'loop';
    const penValue = loopPenalty ? this.penaltyLoop : this.penaltySeconds;
    r.shootTime = round1(shootTime);
    r.shootStartT = round2(runT);
    r.shootSchedule = {
      stage: stop.shoot,
      prone: isProne,
      hits: shots.slice(),
      targets,
      reloadsAt,
      sparesUsed,
      sparesAllowed: this.isRelay ? 3 : 0,
      missesBefore: r.misses,
      timePenaltyBefore: r.timePenalty,
      misses,
      shotsAt: finalShotsAt,
      shootDur: r.shootTime,
      rapidity: round1(rapidity),
    };
    r.rangeTotal = r.shootTime;
    r.rangeLeft = r.rangeTotal;
    r.stage = stop.shoot;
    r.lastShootStage = stop.shoot;
    r.lastShootLap = rangeStageIndex;
    r.lastShotMisses = misses;
    r.inRange = true;
    r.rangeExitDist = stop.end;
    r.inPenalty = false;
    r.pendingPenalty = loopPenalty ? misses : 0;
    r.speed = 0;
    // Temps de passage sur le tapis (les cinq pointages de piste restent distincts).
    const elapsed = round1((this.intervalStart ? Math.max(0, runT - (r.startAt || 0)) : runT) + r.timePenalty);
    const prev = r.splits.length ? r.splits[r.splits.length - 1].elapsed : 0;
    const splitLap = (stop.lap % this.lapsPerLeg) + 1;
    const split = { lap: splitLap, laps: this.lapsPerLeg, leg: r.leg, stage: stop.shoot, elapsed, lapTime: round1(elapsed - prev) };
    r.splits.push(split);
    // Classe immédiatement les temps intermédiaires déjà connus sur ce tour.
    this.rankSplits();
    this.pendingEvents.push({ k: r.key, type: 'split', ...split, t: round1(runT) });
    if (!r.rangeEntered) this.pendingEvents.push({
      k: r.key, type: 'rangeEnter', stage: stop.shoot, lap: rangeStageIndex, lapIndex: rangeStageIndex,
      leg: r.leg, t: round1(runT),
    });
    r.rangeEntered = false;
    return {
      k: r.key, type: 'shoot', stage: stop.shoot, hits: shots, misses,
      targets, reloadsAt, sparesUsed, sparesAllowed: this.isRelay ? 3 : 0, missesBefore: r.misses, timePenaltyBefore: r.timePenalty,
      pen: penValue, penMode: this.penaltyMode, dur: r.rangeTotal, shootDur: r.shootTime,
      shotsAt: finalShotsAt, t: round1(runT),
      lap: rangeStageIndex, lapIndex: rangeStageIndex, leg: r.leg,
    };
  }

  completeShooting(r) {
    const plan = r.shootSchedule;
    if (!plan || plan.committed) return;
    r.misses += plan.misses;
    r.spares += plan.sparesUsed || 0;
    if (this.penaltyMode === 'time') r.timePenalty += plan.misses * this.penaltySeconds;
    plan.committed = true;
  }

  nextRangeBoundary(r) {
    if (r.rangeExitDist != null) return { kind: 'exit', dist: r.rangeExitDist };
    const stop = r.stops[r.nextStopIdx];
    if (!stop) return null;
    return { kind: r.rangeEntered ? 'mat' : 'entry', dist: r.rangeEntered ? stop.start : stop.entry, stop };
  }

  reachRangeBoundary(r, boundary, at, events) {
    if (boundary.kind === 'entry') {
      r.rangeEntered = true;
      const stop = boundary.stop;
      events.push({ k: r.key, type: 'rangeEnter', stage: stop.shoot, lap: stop.lap, lapIndex: stop.lap, leg: r.leg, t: round1(at) });
    } else if (boundary.kind === 'mat') {
      r.nextStopIdx++;
      events.push(this.enterRange(r, boundary.stop, at));
    } else {
      r.rangeExitDist = null;
      const misses = r.pendingPenalty || 0;
      r.pendingPenalty = 0;
      events.push({ k: r.key, type: 'rangeExit', stage: r.lastShootStage, lap: r.lastShootLap,
        misses: r.lastShotMisses || 0, afterPenalty: false, leg: r.leg, t: round1(at) });
      if (misses > 0 && this.penaltyMode === 'loop') {
        r.inPenalty = true;
        r.penaltyTotal = misses * this.penaltyLoop;
        r.penaltyLeft = r.penaltyTotal;
        r.rangeLeft = r.penaltyTotal;
        r.rangeTotal = r.penaltyTotal;
        r.speed = 0;
        events.push({ k: r.key, type: 'penalty', misses, loops: misses, distance: r.penaltyTotal,
          loop: this.penaltyLoop, t: round1(at), leg: r.leg });
      }
    }
  }

  finishLeg(r, events, atT = null) {
    const at = atT != null ? atT : this.t;
    r.speed = 0;
    if (this.isRelay && r.leg < this.legCount - 1) {
      r.legDone = true;
      r.legFinishTime = round1(at);
      const next = this.teamRunners.get(r.teamId).find((x) => x.leg === r.leg + 1);
      if (next) {
        next.startAt = at;
        next.dist = next.legStart;
        next.started = true;
        next._relayReadyAt = at;
      }
      events.push({
        k: r.key,
        type: 'handoff',
        t: round1(at),
        fromKey: r.key,
        toKey: next?.key || null,
        fromName: r.name,
        toName: next?.name || null,
        teamId: r.teamId,
        teamName: r.teamName,
        leg: r.leg,
        nextLeg: next ? next.leg : null,
        legTime: round1(at),
      });
    } else {
      r.finished = true;
      r.finishTime = round1(at);
      r.dist = r.legEnd;
      events.push({ k: r.key, type: 'finish', t: round1(at), time: this.displayTime(r) });
    }
  }

  updateNoise(r) {
    const noiseFactor = r.stable ? 0.65 : 1;
    r.noise = clamp(
      (r.noise * 0.985 + (this.rng() - 0.5) * 0.006) * noiseFactor + (r.inconsistent ? (this.rng() - 0.5) * 0.022 : 0),
      -0.08,
      0.08,
    );
  }

  step(dt) {
    if (this.done) return;
    const oldT = this.t;
    this.wind = this.windAt(oldT);
    const newT = round2(oldT + dt);
    const events = this.pendingEvents;
    const moveFrom = new Map();
    const noiseDone = new Set();

    // Départ des coureurs dont l'heure de départ tombe dans ce pas de temps.
    for (const r of this.runners) {
      if (!r.started && !r.finished && !r.legDone && r.startAt <= newT) {
        r.started = true;
        r.dist = r.legStart;
        const st = Math.max(oldT, r.startAt || 0);
        moveFrom.set(r, st);
        events.push({ k: r.key, type: 'start', t: round1(st), startAt: round1(r.startAt || 0) });
      }
    }

    // Aspiration : le skieur juste derrière profite de celui qui est devant.
    const moving = [];
    for (const r of this.runners) {
      r.draft = 0;
      r.draftBy = null;
      r.ahead = null;
      r.aheadGap = null;
      r.behind = null;
      r.behindGap = null;
      if (r.started && !r.finished && !r.legDone && !r.inRange && !r.inPenalty) moving.push(r);
    }
    moving.sort((a, b) => b.dist - a.dist);
    for (let i = 1; i < moving.length; i++) {
      const r = moving[i];
      const ahead = moving[i - 1];
      const gap = ahead.dist - r.dist;
      r.ahead = ahead;
      r.aheadGap = gap;
      ahead.behind = r;
      ahead.behindGap = gap;
      if (gap > 0.3 + 1e-8 && gap <= DRAFT_MAX_GAP) {
        r.draft = gap <= DRAFT_FULL_GAP ? 1 : clamp((DRAFT_MAX_GAP - gap) / (DRAFT_MAX_GAP - DRAFT_FULL_GAP), 0, 1);
        r.draftBy = ahead.key;
      }
    }

    this.updatePaceGroups(moving);
    for (const r of this.runners) r.prevSpeed = r.speed;

    for (const r of this.runners) {
      if (r.finished || r.legDone || !r.started) continue;
      let curT = moveFrom.get(r) ?? oldT;
      if (r._relayReadyAt != null) {
        curT = Math.max(curT, r._relayReadyAt);
        r._relayReadyAt = null;
      }
      let guard = 0;
      while (curT < newT - 1e-9 && !r.finished && !r.legDone && guard++ < 60) {
        let avail = newT - curT;
        if (r.inRange) {
          const stepTime = Math.min(avail, Math.max(0, r.rangeLeft));
          r.shortEnergy = advanceShortEnergy(r.shortEnergy, 0, stepTime, true);
          r.rangeLeft = Math.max(0, r.rangeLeft - stepTime);
          curT += stepTime;
          if (r.rangeLeft <= 1e-9) {
            this.completeShooting(r);
            r.inRange = false;
            r.stage = null;
            r.shootSchedule = null;
            r.shootStartT = null;
          }
          if (stepTime <= 1e-12 && r.inRange) break;
          continue;
        }
        if (r.inPenalty) {
          r.effort = this.limitEffort(r, r.shortEnergy < 35 ? 0.6 : 0.75, curT);
          avail = this.limitEnergyStep(r, avail);
          const vPen = this.penaltySpeed(r);
          const aPen = r.attrs;
          r.speed = vPen;
          let drainPen = (0.012 + 0.022 * Math.pow((aPen.speed || 50) / 100, 1.2)) * (1.35 - (aPen.endurance || 50) / 160);
          drainPen *= 1 + r.fatigue / 400;
          const moveTime = vPen > 0 ? Math.min(avail, Math.max(0, r.penaltyLeft) / vPen) : avail;
          r.energy = clamp(r.energy - drainPen * moveTime, 0, 100);
          this.useShortEnergy(r, moveTime, newT);
          r.penaltyLeft = Math.max(0, r.penaltyLeft - vPen * moveTime);
          r.rangeLeft = Math.max(0, r.penaltyLeft);
          curT += moveTime;
          if (r.penaltyLeft <= 1e-9) {
            r.inPenalty = false;
            r.penaltyLeft = 0;
            r.rangeLeft = 0;
            r.rangeTotal = 0;
            r.speed = 0;
            events.push({ k: r.key, type: 'penaltyEnd', t: round1(curT), leg: r.leg });
            events.push({
              k: r.key, type: 'rangeExit', stage: r.lastShootStage, lap: r.lastShootLap,
              misses: r.lastShotMisses || 0, afterPenalty: true, leg: r.leg, t: round1(curT),
            });
          }
          if (moveTime <= 1e-12 && r.inPenalty) break;
          continue;
        }

        if (!noiseDone.has(r.key)) {
          noiseDone.add(r.key);
          this.updateNoise(r);
        }
        const seg = this.segmentFor(r);
        r.effort = r.manual
          ? this.manualPackEffort(r, seg)
          : this.autoEffort(r, seg);
        r.effort = this.limitEffort(r, r.effort, curT);
        avail = this.limitEnergyStep(r, avail, seg.grad);
        const v = this.computeSpeed(r, seg);
        r.speed = v;

        const drain = this.skiEnergyDrain(r, seg);

        const stop = this.nextRangeBoundary(r);
        const toStop = stop ? stop.dist - r.dist : Infinity;
        if (stop && toStop <= 1e-9) {
          r.dist = stop.dist;
          this.reachRangeBoundary(r, stop, curT, events);
          continue;
        }
        const toEnd = r.legEnd - r.dist;
        if (toEnd <= 1e-9) {
          r.dist = r.legEnd;
          this.finishLeg(r, events, curT);
          break;
        }
        if (v <= 1e-9) {
          curT = newT;
          break;
        }
        const stopFirst = stop && toStop <= toEnd;
        const target = stopFirst ? toStop : toEnd;
        const timeToTarget = Math.max(0, target) / v;
        if (timeToTarget <= avail + 1e-9) {
          const dtMove = Math.min(avail, Math.max(0, timeToTarget));
          r.energy = clamp(r.energy - drain * dtMove, 0, 100);
          this.useShortEnergy(r, dtMove, newT, seg.grad);
          r.skied += v * dtMove;
          r.skiTime += dtMove;
          r.avgSpeed = r.skiTime > 0 ? r.skied / r.skiTime : v;
          this.recordTimingPassages(r, r.dist, r.dist + v * dtMove, curT, dtMove);
          curT += dtMove;
          if (stopFirst) {
            r.dist = stop.dist;
            this.reachRangeBoundary(r, stop, curT, events);
          } else {
            r.dist = r.legEnd;
            this.finishLeg(r, events, curT);
            break;
          }
          continue;
        }
        const move = v * avail;
        r.energy = clamp(r.energy - drain * avail, 0, 100);
        this.useShortEnergy(r, avail, newT, seg.grad);
        this.recordTimingPassages(r, r.dist, r.dist + move, curT, avail);
        r.dist += move;
        r.skied += move;
        r.skiTime += avail;
        r.avgSpeed = r.skied / r.skiTime;
        curT += avail;
      }
    }

    this.t = newT;
    // Sécurité : si la course s'éternise, on termine de force
    const allDone = this.runners.filter((r) => r.leg === this.legCount - 1).every((r) => r.finished);
    if (allDone) {
      this.done = true;
      return;
    }
    if (this.t > this.maxT) {
      const remaining = this.runners.filter((r) => !r.finished && !r.legDone).sort((a, b) => b.dist - a.dist);
      let extra = 0;
      for (const r of remaining) {
        extra += 30;
        r.finished = true;
        this.completeShooting(r);
        r.finishTime = round1(this.t + extra);
        r.inRange = false;
        r.shootSchedule = null;
        r.shootStartT = null;
        r.speed = 0;
        if (this.isRelay && r.leg < this.legCount - 1) r.legDone = true;
      }
      this.done = true;
    }
  }

  runToEnd(dt = 5, maxIter = 4500) {
    let iter = 0;
    while (!this.done && iter++ < maxIter) this.step(dt);
    if (!this.done) {
      this.t = this.maxT + 1;
      this.step(0.01);
    }
    return this.results();
  }

  resetTacticalCommitment(r) {
    r.attackReason = null;
    r.attackRivals = [];
    r.recoverAfterAttack = false;
    r.pullStartDist = null;
    r.relayIncomingKey = null;
    r.relayIncomingSince = 0;
  }

  setEffort(athleteId, effort, opts = {}) {
    const rs = this.runners.filter((r) => r.athleteId === athleteId);
    if (!rs.length) return false;
    let spec = effort;
    if (spec && typeof spec === 'object' && spec.effort !== undefined) spec = spec.effort;
    const optMin = opts.effortMin ?? opts.min;
    const optMax = opts.effortMax ?? opts.max;
    const objMin = spec && typeof spec === 'object' ? (spec.effortMin ?? spec.min) : undefined;
    const objMax = spec && typeof spec === 'object' ? (spec.effortMax ?? spec.max) : undefined;
    const rawMin = optMin ?? objMin;
    const rawMax = optMax ?? objMax;
    const isAuto = (spec === null || spec === undefined || spec === 'auto') && rawMin === undefined && rawMax === undefined;
    if (isAuto) {
      for (const r of rs) { this.resetTacticalCommitment(r); r.manual = false; r.tactic = 'pace'; r.tacticUntil = 0; }
      return true;
    }
    if (rawMin !== undefined || rawMax !== undefined) {
      const nMin = Number(rawMin ?? rawMax);
      const nMax = Number(rawMax ?? rawMin);
      if (!Number.isFinite(nMin) || !Number.isFinite(nMax)) return false;
      const lo = clamp(nMin / 100, 0.3, 1.0);
      const hi = clamp(Math.max(nMax / 100, lo), lo, 1.0);
      for (const r of rs) {
        this.resetTacticalCommitment(r);
        r.manual = true;
        r.tactic = 'manual';
        r.tacticUntil = 0;
        r.manualMin = lo;
        r.manualMax = hi;
        r.manualEffort = this.pack ? (lo + hi) / 2 : hi;
      }
      return true;
    }
    const value = Number(spec);
    if (!Number.isFinite(value)) return false;
    const v = clamp(value / 100, 0.3, 1.0);
    for (const r of rs) {
      this.resetTacticalCommitment(r);
      r.manual = true;
      r.tactic = 'manual';
      r.tacticUntil = 0;
      r.manualEffort = v;
      r.manualMin = v;
      r.manualMax = v;
    }
    return true;
  }

  // Classe les temps intermédiaires par tour (et par jambe en relais) au sein
  // des athlètes déjà passés au point de chronométrage.
  rankSplits() {
    const groups = new Map();
    for (const r of this.runners) {
      for (const sp of r.splits) {
        const key = `${sp.leg || 0}:${sp.lap}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push({ r, sp });
      }
    }
    for (const arr of groups.values()) {
      arr.sort((a, b) => a.sp.elapsed - b.sp.elapsed || a.r.index - b.r.index);
      const best = arr[0]?.sp.elapsed ?? 0;
      arr.forEach((x, i) => {
        x.sp.rank = i + 1;
        x.sp.gap = round1(Math.max(0, x.sp.elapsed - best));
      });
    }
    // Les événements de passage déjà en file (pas encore envoyés au client)
    // partagent la même référence de split : on reporte le rang/écart courant.
    for (const ev of this.pendingEvents) {
      if (ev.type !== 'split') continue;
      const r = this.runners.find((x) => x.key === ev.k);
      const sp = r?.splits.find((x) => (x.leg || 0) === (ev.leg || 0) && x.lap === ev.lap && x.stage === ev.stage && x.elapsed === ev.elapsed);
      if (sp) {
        ev.rank = sp.rank;
        ev.gap = sp.gap;
      }
    }
    return groups;
  }

  computeRanks() {
    const rankByKey = new Map();
    if (this.intervalStart) {
      this.rankTimingPassages();
      const finished = this.runners.filter((r) => r.finished)
        .sort((a, b) => this.displayTime(a) - this.displayTime(b) || a.finishTime - b.finishTime || a.index - b.index);
      for (const r of this.runners) rankByKey.set(r.key, r.timingPassages.at(-1)?.rank || 0);
      finished.forEach((r, i) => rankByKey.set(r.key, i + 1));
      return rankByKey;
    }
    if (this.isRelay) {
      const teams = [];
      for (const [teamId, arr] of this.teamRunners.entries()) {
        const last = arr[arr.length - 1];
        // Avancement réel de l'équipe : seule la jambe en cours (ou terminée) compte.
        // Les relayeurs pas encore partis ne doivent pas être comptés avec leur distance de départ.
        const progress = Math.max(...arr.map((x) => {
          if (x.finished || x.legDone) return x.legStart + this.legLen;
          if (!x.started) return 0;
          return x.legStart + clamp(x.dist - x.legStart, 0, this.legLen);
        }));
        teams.push({
          teamId, arr, finished: !!last.finished, finishTime: last.finishTime ?? Infinity, progress, order: arr[0].index,
        });
      }
      // Classement réel : les équipes arrivées par temps, puis les équipes en
      // course par avancement effectif sur le parcours (et non une projection).
      teams.sort((a, b) => {
        if (a.finished && b.finished) return a.finishTime - b.finishTime || a.order - b.order;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.progress - a.progress || a.order - b.order;
      });
      teams.forEach((tm, idx) => {
        for (const x of tm.arr) rankByKey.set(x.key, idx + 1);
      });
      return rankByKey;
    }

    const arr = [...this.runners];
    arr.sort((a, b) => {
      // Départs groupés : les arrivés par temps de course, puis la place réelle
      // sur le parcours (avancement effectif).
      if (a.finished && b.finished) {
        return this.displayTime(a) - this.displayTime(b) || (a.finishTime ?? 0) - (b.finishTime ?? 0) || a.index - b.index;
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      if (a.started && !b.started) return -1;
      if (!a.started && b.started) return 1;
      if (!a.started && !b.started) return (a.startAt ?? Infinity) - (b.startAt ?? Infinity) || a.index - b.index;
      return b.dist - a.dist || a.index - b.index;
    });
    arr.forEach((r, idx) => rankByKey.set(r.key, idx + 1));
    return rankByKey;
  }

  // Passages chronométrés par interpolation au franchissement, indépendants du tick.
  recordTimingPassages(r, from, to, startT, duration) {
    while (r.nextTimingIndex < this.timingStops.length) {
      const point = this.timingStops[r.nextTimingIndex];
      if (point.dist > to + 1e-8 || point.dist > r.legEnd) break;
      r.nextTimingIndex++;
      if (point.dist < from - 1e-8) continue;
      const at = startT + duration * clamp((point.dist - from) / Math.max(1e-9, to - from), 0, 1);
      const elapsed = round1((this.intervalStart ? at - r.startAt : at) + (r.timePenalty || 0));
      const passage = {
        id: point.id, point: point.point, lap: point.lap % this.lapsPerLeg + 1,
        laps: this.lapsPerLeg, leg: r.leg, dist: round1(point.dist), elapsed,
      };
      r.timingPassages.push(passage);
      this.pendingEvents.push({ ...passage, k: r.key, type: 'checkpoint', t: round1(at) });
    }
  }

  rankTimingPassages() {
    const groups = new Map();
    for (const r of this.runners) for (const passage of r.timingPassages) {
      if (!groups.has(passage.id)) groups.set(passage.id, []);
      groups.get(passage.id).push({ r, passage });
    }
    for (const group of groups.values()) {
      group.sort((a, b) => a.passage.elapsed - b.passage.elapsed || a.r.index - b.r.index);
      group.forEach(({ passage }, i) => {
        passage.rank = i + 1;
        passage.gap = round1(passage.elapsed - group[0].passage.elapsed);
      });
    }
    for (const event of this.pendingEvents) {
      if (event.type !== 'checkpoint') continue;
      const passage = this.runners.find((r) => r.key === event.k)?.timingPassages.find((p) => p.id === event.id);
      if (passage) Object.assign(event, { rank: passage.rank, gap: passage.gap });
    }
  }

  // Aucun écart projeté : comparer chaque passage au meilleur temps au même point.
  // Entre deux cellules, la dernière mesure reste affichée.
  computeGaps() {
    this.rankTimingPassages();
    const gaps = {};
    this.gapPoints = {};
    if (this.isRelay) {
      const finished = [...this.teamRunners.values()].map((arr) => arr.at(-1)).filter((r) => r.finished);
      const bestFinish = Math.min(...finished.map((r) => r.finishTime));
      for (const arr of this.teamRunners.values()) {
        const last = arr.at(-1);
        const passage = arr.flatMap((r) => r.timingPassages).at(-1);
        const gap = last.finished ? round1(last.finishTime - bestFinish) : passage?.gap ?? null;
        for (const r of arr) {
          gaps[r.key] = gap;
          this.gapPoints[r.key] = last.finished ? { finish: true } : passage ? { point: passage.point, lap: passage.lap, leg: passage.leg } : null;
        }
      }
    } else {
      const finished = this.runners.filter((r) => r.finished);
      const bestFinish = Math.min(...finished.map((r) => this.displayTime(r)));
      for (const r of this.runners) {
        const passage = r.timingPassages.at(-1);
        gaps[r.key] = r.finished ? round1(this.displayTime(r) - bestFinish) : passage?.gap ?? null;
        this.gapPoints[r.key] = r.finished ? { finish: true } : passage ? { point: passage.point, lap: passage.lap, leg: passage.leg } : null;
      }
    }
    return gaps;
  }

  projection(r) {
    if (r.finished) return this.displayTime(r);
    if (this.intervalStart) {
      // Classement en temps de course : un coureur pas encore parti est estimé sur son temps
      // total prévu (indépendant de l'heure de départ), un coureur parti sur son temps écoulé
      // depuis son propre départ + le temps restant estimé.
      if (!r.started) return this.total / 4.8;
      const rem = Math.max(0, r.legEnd - r.dist);
      let extra = rem / Math.max(3.2, r.avgSpeed || r.speed || 4.8);
      if (r.inPenalty && r.penaltyLeft > 0) extra += r.penaltyLeft / Math.max(3.4, this.penaltySpeed(r));
      if (r.inRange) extra += Math.max(0, r.rangeLeft);
      if (r.inRange && this.penaltyMode === 'loop' && r.pendingPenalty) {
        extra += (r.pendingPenalty * this.penaltyLoop) / Math.max(3.4, this.penaltySpeed(r));
      }
      return Math.max(0, this.t - (r.startAt || 0)) + (r.timePenalty || 0) + extra;
    }
    if (!r.started) return Math.max(0, r.startAt || 0) + this.total / 4.8;
    const rem = Math.max(0, r.legEnd - r.dist);
    let extra = r.inRange ? Math.max(0, r.rangeLeft) : 0;
    if (r.inPenalty && r.penaltyLeft > 0) extra += r.penaltyLeft / Math.max(3.4, this.penaltySpeed(r));
    if (r.inRange && this.penaltyMode === 'loop' && r.pendingPenalty) {
      extra += (r.pendingPenalty * this.penaltyLoop) / Math.max(3.4, this.penaltySpeed(r));
    }
    return this.t + extra + rem / Math.max(3.2, r.avgSpeed || r.speed || 4.8);
  }

  snapshot(consumeEvents = true) {
    this.rankSplits();
    const rankByKey = this.computeRanks();
    const snap = {
      t: round1(this.t),
      r: this.runners.map((r) => [
        r.key,
        round1(r.dist),
        round2(r.speed),
        round1(r.energy),
        round2(r.effort),
        (r.inRange ? 1 : 0) | (r.finished ? 2 : 0) | (r.legDone ? 4 : 0) | (r.inPenalty ? 8 : 0),
        round1(r.rangeLeft),
        r.misses,
        rankByKey.get(r.key) || 0,
        r.finished ? this.displayTime(r) : 0,
        r.leg,
        r.started ? 1 : 0,
        round1(r.rangeTotal),
        round2(r.draft),
        r.draftBy || '',
      ]),
      ev: this.pendingEvents,
      done: this.done,
      wind: windInfo(this.windAt(this.t)),
    };
    snap.energies = Object.fromEntries(this.runners.map((r) => [r.key, {
      long: round1(r.energy), short: round1(r.shortEnergy),
      effortLimit: r.shortEnergy <= 1e-8 || r.shortLimitedUntil >= this.t - 1e-8 ? 50 : 100,
    }]));
    snap.splits = Object.fromEntries(this.runners.map((r) => [r.key, r.splits]));
    snap.shootSpeed = Object.fromEntries(this.runners.map((r) => [r.key, r.shootSpeed]));
    snap.timePenalties = Object.fromEntries(this.runners.map((r) => [r.key, r.timePenalty]));
    // Tirs en cours : plan des 5 cibles (touché/manqué) et horaires des balles,
    // exprimés dans le temps de simulation depuis l'entrée au pas de tir.
    snap.shooting = Object.fromEntries(
      this.runners
        .filter((r) => r.inRange && r.shootSchedule)
        .map((r) => [r.key, {
          stage: r.shootSchedule.stage,
          prone: !!r.shootSchedule.prone,
          hits: r.shootSchedule.hits.slice(),
          targets: r.shootSchedule.targets.slice(),
          reloadsAt: r.shootSchedule.reloadsAt,
          sparesUsed: r.shootSchedule.sparesUsed,
          sparesAllowed: r.shootSchedule.sparesAllowed,
          missesBefore: r.shootSchedule.missesBefore,
          timePenaltyBefore: r.shootSchedule.timePenaltyBefore,
          misses: r.shootSchedule.misses,
          shotsAt: r.shootSchedule.shotsAt.slice(),
          shootDur: r.shootSchedule.shootDur,
          rapidity: r.shootSchedule.rapidity,
          dur: r.rangeTotal,
          startT: round2(r.shootStartT ?? this.t),
        }]),
    );
    snap.gaps = this.computeGaps();
    snap.gapPoints = this.gapPoints;
    snap.checkpoints = Object.fromEntries(this.runners.map((r) => [r.key, r.timingPassages]));
    if (consumeEvents) this.pendingEvents = [];
    return snap;
  }

  results() {
    this.rankSplits();
    this.rankTimingPassages();
    if (this.isRelay) {
      const teams = [];
      for (const [teamId, arr] of this.teamRunners.entries()) {
        const last = arr[arr.length - 1];
        teams.push({
          teamId,
          teamName: last.teamName,
          country: last.country,
          time: round1(last.finishTime ?? this.t),
          misses: arr.reduce((s, x) => s + x.misses, 0),
          spares: arr.reduce((s, x) => s + x.spares, 0),
          members: arr.map((x) => ({
            athleteId: x.athleteId,
            name: x.name,
            leg: x.leg,
            misses: x.misses,
            spares: x.spares,
            time: round1(x.finishTime ?? x.legFinishTime ?? this.t),
            splits: x.splits || [],
            checkpoints: x.timingPassages || [],
          })),
        });
      }
      teams.sort((a, b) => a.time - b.time);
      const winnerTime = teams[0]?.time ?? 0;
      teams.forEach((t, i) => {
        t.rank = i + 1;
        t.gap = round1(Math.max(0, t.time - winnerTime));
        t.gapLabel = formatGap(t.gap);
      });
      return { type: 'relay', teams };
    }
    const timeOf = (r) => (r.finished ? this.displayTime(r) : this.displayTime({ ...r, finishTime: r.finishTime ?? this.t }));
    const arr = [...this.runners].sort((a, b) => timeOf(a) - timeOf(b) || (a.finishTime ?? 1e9) - (b.finishTime ?? 1e9));
    const winnerTime = arr.length ? timeOf(arr[0]) : 0;
    return {
      type: this.race.type,
      individuals: arr.map((r, i) => {
        const time = timeOf(r);
        const gap = round1(Math.max(0, time - winnerTime));
        return {
          rank: i + 1,
          athleteId: r.athleteId,
          name: r.name,
          teamId: r.teamId,
          teamName: r.teamName,
          country: r.country,
          time,
          gap,
          gapLabel: formatGap(gap),
          misses: r.misses,
          timePenalty: r.timePenalty,
          leg: 0,
          startAt: round1(r.startAt || 0),
          splits: r.splits || [],
          checkpoints: r.timingPassages || [],
        };
      }),
    };
  }
}
