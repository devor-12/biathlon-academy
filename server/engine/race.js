import { RACE_TYPES } from './data.js';
import { clamp, round1, round2 } from './rng.js';
import { effectiveAttrs, isPreferredVenue } from './athletes.js';
import { windInfo } from './course.js';

const has = (r, t) => r.character.includes(t);

// Aspiration : on reste dans les skis d'un skieur devant (0 à 25 m).
const DRAFT_MAX_GAP = 25;
const DRAFT_FULL_GAP = 5;
// En course de peloton, on essaie de rester dans les skis du skieur devant jusqu'à 100 m.
const PACK_FOLLOW_RANGE = 100;
const PACK_TARGET_GAP = 5;

export function formatTime(sec) {
  if (sec == null || !isFinite(sec)) return '—';
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const POINTS = [90, 75, 60, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

export function racePoints(rank, weight) {
  if (rank < 1 || rank > POINTS.length) return 0;
  return Math.round(POINTS[rank - 1] * weight * 10) / 10;
}

export function racePrize(type, rank, weight = 1) {
  const def = RACE_TYPES[type];
  if (!def || rank < 1 || rank > POINTS.length) return 0;
  const share = POINTS[rank - 1] / 90;
  const catFactor = 0.55 + 0.15 * (Number(weight) || 1);
  return Math.round((def.prizeBase * share * catFactor) / 10) * 10;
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
    this.wind = windInfo(course.wind);
    this.t = 0;
    this.done = false;
    this.pendingEvents = [];
    this.stops = course.segments
      .filter((s) => s.kind === 'range')
      .map((s) => ({ start: s.start, end: s.start + s.len, shoot: s.shoot, lap: s.lap }));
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
      dist: legStart,
      energy: 100,
      speed: 0,
      effort: base,
      manual: false,
      manualEffort: 0.7,
      manualMin: 0.6,
      manualMax: 0.9,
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
      stage: null,
      inRange: false,
      inPenalty: false,
      penaltyLeft: 0,
      penaltyTotal: 0,
      pendingPenalty: 0,
      rangeLeft: 0,
      rangeTotal: 0,
      splits: [],
      started: leg === 0 && startAt <= 0,
      startAt: leg === 0 ? startAt : Infinity,
      legDone: false,
      finished: false,
      finishTime: null,
      draft: 0,
      draftBy: null,
      ahead: null,
      aheadGap: null,
      prevSpeed: 0,
      segIdx: 0,
    };
  }

  // Temps de parcours total : depuis le départ individuel pour sprint/individuel,
  // depuis le coup de pistolet pour les départs en masse/poursuite/relais.
  elapsedOf(r) {
    return this.intervalStart ? Math.max(0, (r.finishTime ?? this.t) - (r.startAt || 0)) : (r.finishTime ?? this.t);
  }

  displayTime(r) {
    return round1(this.elapsedOf(r));
  }

  penaltySpeed(r) {
    const a = r.attrs;
    let v = (4.8 + (a.speed || 50) * 0.03) * (0.74 + 0.26 * ((a.sprint || 50) / 100));
    if (r.energy < 25) v *= 0.84 + 0.16 * (r.energy / 25);
    v *= 1 - Math.min(0.1, (r.fatigue || 0) / 900);
    return Math.max(3.4, v);
  }

  segmentFor(r) {
    const segs = this.course.segments;
    let idx = r.segIdx;
    if (idx < 0 || idx >= segs.length || r.dist < segs[idx].start) idx = 0;
    while (idx < segs.length - 1 && r.dist >= segs[idx].start + segs[idx].len) idx++;
    r.segIdx = idx;
    return segs[idx];
  }

  autoEffort(r, seg) {
    const frac = clamp((r.legEnd - r.dist) / this.legLen, 0, 1);
    let e = r.autoBase + r.noise;
    if (r.energy < 28 && frac > 0.15) e -= 0.14;
    else if (r.energy < 48 && frac > 0.4) e -= 0.07;
    if (frac < 0.1) e += 0.28;
    else if (frac < 0.22) e += 0.12;
    else if (frac < 0.4) e += 0.04;
    if (seg.grad > 3) e += (r.attrs.power - 55) * 0.002;
    if (r.misses >= 2 && r.mental < 55) e -= 0.05;
    if (has(r, 'gagneur') && frac < 0.1) e += 0.08;
    // En automatique, le skieur se cale dans l'aspiration quand il est juste derrière.
    if (r.draft > 0.05 && frac > 0.12) e -= 0.05 * r.draft;
    return clamp(e, 0.35, 1.0);
  }

  // Effort manuel en course de peloton : entre min et max, on cherche à rester
  // dans les skis du skieur devant (gap cible ≈ 5 m) ; sans skieur devant, effort min.
  manualPackEffort(r, seg) {
    const lo = clamp(r.manualMin ?? 0.6, 0.3, 1.0);
    const hi = clamp(r.manualMax ?? 0.9, lo, 1.0);
    if (hi <= lo + 1e-6) return lo;
    if (!r.ahead || r.aheadGap == null || r.aheadGap > PACK_FOLLOW_RANGE) return lo;
    const aheadSpeed = Math.max(2.5, r.ahead.prevSpeed || r.ahead.speed || 4.8);
    let targetSpeed = aheadSpeed;
    if (r.aheadGap > PACK_TARGET_GAP) {
      targetSpeed = aheadSpeed + Math.min(1.35, (r.aheadGap - PACK_TARGET_GAP) / 12);
    } else if (r.aheadGap < PACK_TARGET_GAP - 0.5) {
      targetSpeed = aheadSpeed - 0.35;
    }
    const vLo = this.computeSpeed(r, seg, lo);
    const vHi = this.computeSpeed(r, seg, hi);
    if (targetSpeed <= vLo) return lo;
    if (targetSpeed >= vHi) return hi;
    if (vHi <= vLo + 1e-6) return hi;
    return clamp(lo + ((targetSpeed - vLo) / (vHi - vLo)) * (hi - lo), lo, hi);
  }

  computeSpeed(r, seg, eff = r.effort) {
    const a = r.attrs;
    const i = eff;
    let v = 4.3 + a.speed * 0.035;
    v *= 0.55 + 0.55 * i;
    const grad = seg.grad;
    if (grad > 0) v /= 1 + (grad * 0.085 * (1 - a.power / 170));
    else if (grad < 0) v *= Math.min(1.45, 1 + -grad * 0.045);
    const remain = r.legEnd - r.dist;
    if (remain < 900) {
      v *= 1 + (a.sprint / 100) * 0.1 * (1 - remain / 900) * (has(r, 'gagneur') ? 1.35 : 1);
    }
    const asp = a.aspiration / 100;
    if (this.wind.head > 0) {
      // L'aspiration protège partiellement du vent de face.
      const shelter = r.draft * (0.35 + 0.45 * asp);
      v *= 1 - 0.012 * this.wind.head * (1 - shelter);
    } else {
      v *= 1 - 0.012 * this.wind.head;
    }
    // Léger gain de vitesse dû à l'aspiration.
    if (r.draft > 0) v *= 1 + 0.02 * r.draft * asp;
    if (r.energy < 20) v *= 0.62 + 0.38 * (r.energy / 20);
    v *= 1 - Math.min(0.12, r.fatigue / 800);
    v *= 1 + (r.confShort - 50) / 2500;
    v *= 1 + (r.form - 50) / 3000;
    v *= 1 + ((r.morale ?? 50) - 50) / 6000;
    v *= 1 + r.noise * 0.6;
    return Math.max(1.0, v);
  }

  enterRange(r, stop) {
    const isProne = stop.shoot === 'prone';
    const rangeStageIndex = stop.lap != null ? stop.lap : r.leg * this.lapsPerLeg;
    const prec = isProne ? r.attrs.pronePrecision : r.attrs.standingPrecision;
    const spd = isProne ? r.attrs.proneSpeed : r.attrs.standingSpeed;
    const w = this.wind;
    const windPenalty =
      w.cross * (isProne ? 0.014 : 0.024) * clamp(1.25 - prec / 180, 0.35, 1.2) + Math.max(0, w.head) * (isProne ? 0.004 : 0.007);
    const fatPenalty = r.fatigue / 600 + (r.energy < 25 ? 0.05 : 0);
    const confBonus = (r.confShort - 50) / 450;
    const mentalBonus = (r.mental - 50) / 650;
    const base = isProne ? 0.94 : 0.87;
    const p = clamp(base + (prec - 50) / 210 + confBonus + mentalBonus - windPenalty - fatPenalty, 0.12, 0.985);
    const shots = [];
    let misses = 0;
    for (let s = 0; s < 5; s++) {
      const hit = this.rng() < p;
      shots.push(hit ? 1 : 0);
      if (!hit) misses++;
    }
    let shootTime = (isProne ? 20 : 24) - (spd - 50) * 0.07 + r.fatigue * 0.035 + (this.rng() - 0.5) * 3;
    shootTime = clamp(shootTime, 11, 42);
    const loopPenalty = this.penaltyMode === 'loop';
    const penValue = loopPenalty ? this.penaltyLoop : this.penaltySeconds;
    r.rangeTotal = round1(loopPenalty ? shootTime : shootTime + misses * this.penaltySeconds);
    r.rangeLeft = r.rangeTotal;
    r.misses += misses;
    r.stage = stop.shoot;
    r.inRange = true;
    r.inPenalty = false;
    r.pendingPenalty = loopPenalty ? misses : 0;
    r.speed = 0;
    // Temps intermédiaire à l'entrée du pas de tir (fin de la boucle).
    const elapsed = round1(this.intervalStart ? Math.max(0, this.t - (r.startAt || 0)) : this.t);
    const prev = r.splits.length ? r.splits[r.splits.length - 1].elapsed : 0;
    const splitLap = (stop.lap % this.lapsPerLeg) + 1;
    const split = { lap: splitLap, laps: this.lapsPerLeg, stage: stop.shoot, elapsed, lapTime: round1(elapsed - prev) };
    r.splits.push(split);
    this.pendingEvents.push({ k: r.key, type: 'split', ...split, t: round1(this.t) });
    return {
      k: r.key, type: 'shoot', stage: stop.shoot, hits: shots, misses,
      pen: penValue, penMode: this.penaltyMode, dur: r.rangeTotal, t: round1(this.t),
      lap: rangeStageIndex, lapIndex: rangeStageIndex, leg: r.leg,
    };
  }

  finishLeg(r, events) {
    r.speed = 0;
    if (this.isRelay && r.leg < this.legCount - 1) {
      r.legDone = true;
      r.legFinishTime = round1(this.t);
      const next = this.teamRunners.get(r.teamId).find((x) => x.leg === r.leg + 1);
      if (next) {
        next.startAt = this.t;
        next.dist = next.legStart;
        next.started = true;
      }
      events.push({
        k: r.key,
        type: 'handoff',
        t: round1(this.t),
        fromKey: r.key,
        toKey: next?.key || null,
        fromName: r.name,
        toName: next?.name || null,
        teamId: r.teamId,
        teamName: r.teamName,
        leg: r.leg,
        nextLeg: next ? next.leg : null,
        legTime: round1(this.t),
      });
    } else {
      r.finished = true;
      r.finishTime = round1(this.t);
      r.dist = r.legEnd;
      events.push({ k: r.key, type: 'finish', t: round1(this.t), time: this.displayTime(r) });
    }
  }

  step(dt) {
    if (this.done) return;
    this.t = round2(this.t + dt);
    const events = this.pendingEvents;

    for (const r of this.runners) {
      if (!r.started && !r.finished && !r.legDone && this.t >= r.startAt) {
        r.started = true;
        r.dist = r.legStart;
        events.push({ k: r.key, type: 'start', t: round1(this.t), startAt: round1(r.startAt || 0) });
      }
    }

    // Aspiration : le skieur juste derrière profite de celui qui est devant.
    const moving = [];
    for (const r of this.runners) {
      r.draft = 0;
      r.draftBy = null;
      r.ahead = null;
      r.aheadGap = null;
      if (r.started && !r.finished && !r.legDone && !r.inRange && !r.inPenalty) moving.push(r);
    }
    moving.sort((a, b) => b.dist - a.dist);
    for (let i = 1; i < moving.length; i++) {
      const r = moving[i];
      const ahead = moving[i - 1];
      const gap = ahead.dist - r.dist;
      r.ahead = ahead;
      r.aheadGap = gap;
      if (gap > 0.3 && gap <= DRAFT_MAX_GAP) {
        r.draft = gap <= DRAFT_FULL_GAP ? 1 : clamp((DRAFT_MAX_GAP - gap) / (DRAFT_MAX_GAP - DRAFT_FULL_GAP), 0, 1);
        r.draftBy = ahead.key;
      }
    }

    for (const r of this.runners) r.prevSpeed = r.speed;
    for (const r of this.runners) {
      if (r.finished || r.legDone || !r.started) continue;
      if (r.inRange) {
        r.energy = clamp(r.energy + dt * 0.035, 0, 100);
        r.rangeLeft = Math.max(0, r.rangeLeft - dt);
        if (r.rangeLeft <= 0) {
          r.inRange = false;
          r.stage = null;
          const misses = r.pendingPenalty || 0;
          r.pendingPenalty = 0;
          if (misses > 0 && this.penaltyMode === 'loop') {
            // Une boucle de pénalité de 150 m par cible manquée (parcours réel, pas de temps ajouté).
            r.inPenalty = true;
            r.penaltyTotal = misses * this.penaltyLoop;
            r.penaltyLeft = r.penaltyTotal;
            r.rangeLeft = r.penaltyTotal;
            r.rangeTotal = r.penaltyTotal;
            r.speed = 0;
            events.push({
              k: r.key, type: 'penalty', misses, loops: misses, distance: r.penaltyTotal,
              loop: this.penaltyLoop, t: round1(this.t), leg: r.leg,
            });
          }
        }
        continue;
      }
      if (r.inPenalty) {
        const vPen = this.penaltySpeed(r);
        const aPen = r.attrs;
        r.speed = vPen;
        r.effort = 1;
        let drainPen = (0.012 + 0.022 * Math.pow((aPen.speed || 50) / 100, 1.2)) * (1.35 - (aPen.endurance || 50) / 160);
        drainPen *= 1 + r.fatigue / 400;
        r.energy = clamp(r.energy - drainPen * dt, 0, 100);
        r.penaltyLeft -= vPen * dt;
        r.rangeLeft = Math.max(0, r.penaltyLeft);
        if (r.penaltyLeft <= 0) {
          r.inPenalty = false;
          r.penaltyLeft = 0;
          r.rangeLeft = 0;
          r.rangeTotal = 0;
          r.speed = 0;
          events.push({ k: r.key, type: 'penaltyEnd', t: round1(this.t), leg: r.leg });
        }
        continue;
      }
      const noiseFactor = r.stable ? 0.65 : 1;
      r.noise = clamp(
        (r.noise * 0.985 + (this.rng() - 0.5) * 0.006) * noiseFactor + (r.inconsistent ? (this.rng() - 0.5) * 0.022 : 0),
        -0.08,
        0.08,
      );
      const seg = this.segmentFor(r);
      r.effort = r.manual
        ? (this.pack ? this.manualPackEffort(r, seg) : clamp(r.manualEffort, 0.3, 1.0))
        : this.autoEffort(r, seg);
      const v = this.computeSpeed(r, seg);
      r.speed = v;

      // Dépense d'énergie (l'aspiration réduit la dépense derrière un skieur)
      const a = r.attrs;
      const i = r.effort;
      let drain = (0.006 + 0.04 * Math.pow(i, 1.9)) * (1.35 - a.endurance / 160) * (1 + Math.max(seg.grad, 0) * 0.06);
      if (i > 0.9) drain *= 1 + (i - 0.9) * 3;
      const draftSave = r.draft * (0.08 + 0.24 * (a.aspiration / 100));
      drain *= 1 - draftSave;
      drain *= 1 + r.fatigue / 400;
      r.energy = clamp(r.energy - drain * dt, 0, 100);

      let nd = r.dist + v * dt;
      const stop = r.stops[r.nextStopIdx];
      if (stop && nd >= stop.start) {
        r.dist = stop.start;
        r.nextStopIdx++;
        events.push(this.enterRange(r, stop));
      } else if (nd >= r.legEnd) {
        r.dist = r.legEnd;
        this.finishLeg(r, events);
      } else {
        r.dist = nd;
      }
    }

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
        r.finishTime = round1(this.t + extra);
        r.inRange = false;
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
      for (const r of rs) r.manual = false;
      return true;
    }
    if (rawMin !== undefined || rawMax !== undefined) {
      const nMin = Number(rawMin ?? rawMax);
      const nMax = Number(rawMax ?? rawMin);
      if (!Number.isFinite(nMin) || !Number.isFinite(nMax)) return false;
      const lo = clamp(nMin / 100, 0.3, 1.0);
      const hi = clamp(Math.max(nMax / 100, lo), lo, 1.0);
      for (const r of rs) {
        r.manual = true;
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
      r.manual = true;
      r.manualEffort = v;
      if (this.pack) {
        r.manualMin = v;
        r.manualMax = v;
      }
    }
    return true;
  }

  computeRanks() {
    const rankByKey = new Map();
    if (this.isRelay) {
      const teams = [];
      for (const [teamId, arr] of this.teamRunners.entries()) {
        const last = arr[arr.length - 1];
        if (last.finished) {
          teams.push({ teamId, time: last.finishTime, done: true, last });
        } else {
          // Estimation du temps d'arrivée de l'équipe : temps déjà écoulé + tronçons restants
          // des relayeurs en cours/à venir (en tenant compte d'un tir ou d'une boucle de pénalité en cours).
          let projected = this.t;
          for (const x of arr) {
            if (x.finished || x.legDone) continue;
            if (x.inRange) {
              projected += Math.max(0, x.rangeLeft);
              const remAfterRange = Math.max(0, x.legEnd - x.dist);
              projected += remAfterRange / Math.max(3.4, x.speed || 4.8);
            } else if (x.inPenalty) {
              if (x.penaltyLeft > 0) projected += x.penaltyLeft / Math.max(3.4, this.penaltySpeed(x));
              const remAfterPenalty = Math.max(0, x.legEnd - x.dist);
              projected += remAfterPenalty / 4.8;
            } else {
              const from = x.started ? x.dist : x.legStart;
              const rem = Math.max(0, x.legEnd - from);
              const spd = Math.max(3.2, x.speed || 4.8);
              projected += rem / spd;
            }
          }
          teams.push({ teamId, time: projected, done: false, last });
        }
      }
      teams.sort((a, b) => a.time - b.time || a.teamId.localeCompare(b.teamId));
      teams.forEach((tm, idx) => {
        for (const x of this.teamRunners.get(tm.teamId)) rankByKey.set(x.key, idx + 1);
      });
    } else {
      const arr = [...this.runners].sort((a, b) => this.projection(a) - this.projection(b));
      arr.forEach((r, idx) => rankByKey.set(r.key, idx + 1));
    }
    return rankByKey;
  }

  projection(r) {
    if (r.finished) return this.displayTime(r);
    if (this.intervalStart) {
      // Classement en temps de course : un coureur pas encore parti est estimé sur son temps
      // total prévu (indépendant de l'heure de départ), un coureur parti sur son temps écoulé
      // depuis son propre départ + le temps restant estimé.
      if (!r.started) return this.total / 4.8;
      const rem = Math.max(0, r.legEnd - r.dist);
      let extra = rem / Math.max(3.2, r.speed || 4.8);
      if (r.inPenalty && r.penaltyLeft > 0) extra += r.penaltyLeft / Math.max(3.4, this.penaltySpeed(r));
      if (r.inRange) extra += r.rangeLeft;
      return Math.max(0, this.t - (r.startAt || 0)) + extra;
    }
    if (!r.started) return Math.max(0, r.startAt || 0) + this.total / 4.8;
    const rem = Math.max(0, r.legEnd - r.dist);
    let extra = r.inRange ? r.rangeLeft : 0;
    if (r.inPenalty && r.penaltyLeft > 0) extra += r.penaltyLeft / Math.max(3.4, this.penaltySpeed(r));
    return this.t + extra + rem / Math.max(3.2, r.speed || 4.8);
  }

  snapshot() {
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
    };
    snap.splits = Object.fromEntries(this.runners.map((r) => [r.key, r.splits]));
    this.pendingEvents = [];
    return snap;
  }

  results() {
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
          members: arr.map((x) => ({
            athleteId: x.athleteId,
            name: x.name,
            leg: x.leg,
            misses: x.misses,
            time: round1(x.finishTime ?? x.legFinishTime ?? this.t),
            splits: x.splits || [],
          })),
        });
      }
      teams.sort((a, b) => a.time - b.time);
      teams.forEach((t, i) => (t.rank = i + 1));
      return { type: 'relay', teams };
    }
    const timeOf = (r) => (r.finished ? this.displayTime(r) : this.displayTime({ ...r, finishTime: r.finishTime ?? this.t }));
    const arr = [...this.runners].sort((a, b) => timeOf(a) - timeOf(b) || (a.finishTime ?? 1e9) - (b.finishTime ?? 1e9));
    return {
      type: this.race.type,
      individuals: arr.map((r, i) => ({
        rank: i + 1,
        athleteId: r.athleteId,
        name: r.name,
        teamId: r.teamId,
        teamName: r.teamName,
        country: r.country,
        time: timeOf(r),
        misses: r.misses,
        leg: 0,
        startAt: round1(r.startAt || 0),
        splits: r.splits || [],
      })),
    };
  }
}
