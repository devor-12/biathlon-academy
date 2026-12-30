import { closeCourse } from '../../shared/course.js';
import { RACE_TYPES, COURSE_KINDS } from './data.js';
import { clamp, round1, round2 } from './rng.js';

// Profils de base des portions courues autour de l'anneau : [type, fraction, pente min, pente max]
// Pentes adoucies : les fortes rampes sont moins longues et moins raides pour
// garder une lecture confortable du relief en 3D, sans changer les distances,
// le nombre de boucles ni l'emplacement des pas de tir.
const TERRAIN_PATTERNS = {
  montagne: [
    ['climb', 0.26, 3, 5],
    ['flat', 0.16, 0.4, 1.2],
    ['climb', 0.2, 1.8, 3.4],
    ['descent', 0.2, -5.2, -3],
    ['flat', 0.18, 0, 0.8],
  ],
  rouleur: [
    ['flat', 0.3, 0, 1.2],
    ['climb', 0.18, 2, 3.6],
    ['descent', 0.18, -4.2, -2.4],
    ['flat', 0.22, 0, 1.2],
    ['climb', 0.12, 1.5, 2.8],
  ],
  technicien: [
    ['descent', 0.2, -5.5, -3.6],
    ['flat', 0.22, 0, 0.8],
    ['climb', 0.22, 2.5, 4.2],
    ['descent', 0.16, -4.5, -2.8],
    ['flat', 0.2, 0, 0.8],
  ],
};

// Zones neutres imposées en début et fin de boucle : pas de montée/descente.
const START_FLAT_MIN = 150;
const FINISH_FLAT_MIN = 150;

// Plafonds de pente (en %) par profil, respectés y compris après fermeture
// altimétrique de la boucle.
const SLOPE_LIMITS = {
  montagne: { climb: 5.4, descent: -5.6 },
  rouleur: { climb: 3.9, descent: -4.5 },
  technicien: { climb: 4.6, descent: -5.9 },
};

const SNOW_TYPES = ['Neige dure', 'Neige damée', 'Poudreuse', 'Neige transformée'];
const RANGE_MIN = 90;
const RANGE_MAX = 150;
// Dernier pas de tir au moins 1 km avant l'arrivée : chaque boucle se termine
// par une portion de piste d'au moins 1 000 m après le pas de tir.
const FINISH_APPROACH_MIN = 1000;

// Une course est un circuit fermé (une boucle de base) répété `lapCount` fois.
// Chaque tour de boucle comporte exactement un pas de tir. La distance totale est
// la distance officielle du format (10 km sprint, 12,5 km poursuite, 20 km individuel,
// 15 km mass start, 4 × 7,5 km relais).
export function generateCourse(rng, type, kind, venue = null) {
  const def = RACE_TYPES[type];
  const isRelay = type === 'relay';
  const lapCount = isRelay ? def.legs * def.lapsPerLeg : def.laps;
  const lapLen = def.distance / lapCount;
  const stages = [];
  for (let i = 0; i < lapCount; i++) {
    stages.push(isRelay ? def.stages[i % def.stages.length] : def.stages[i]);
  }
  const pattern = TERRAIN_PATTERNS[kind] || TERRAIN_PATTERNS.rouleur;
  const slopeLimits = SLOPE_LIMITS[kind] || SLOPE_LIMITS.rouleur;

  // Profil de la boucle de base : portions de terrain, un pas de tir par tour,
  // puis une portion de piste d'au moins 1 km après le pas de tir (approche de l'arrivée).
  const rangeLen = Math.min(RANGE_MAX, Math.max(RANGE_MIN, Math.round(lapLen * 0.035)));
  const terrainLen = lapLen - rangeLen;
  const finishLen = Math.min(Math.max(FINISH_APPROACH_MIN, FINISH_FLAT_MIN), terrainLen - START_FLAT_MIN);
  const preRangeLen = terrainLen - finishLen;
  const template = [];
  let used = 0;
  let local = 0;
  // Les 150 premiers mètres de chaque boucle sont strictement plats (0 %).
  const startFlat = Math.min(START_FLAT_MIN, Math.max(0, preRangeLen - 200));
  if (startFlat > 0) {
    template.push({ len: startFlat, grad: 0, kind: 'flat', shoot: null, localStart: local, lo: 0, hi: 0, adjustable: false });
    local += startFlat;
  }
  const middleLen = preRangeLen - startFlat;
  for (let i = 0; i < pattern.length; i++) {
    const [segKind, frac, gMin, gMax] = pattern[i];
    let len = i === pattern.length - 1 ? middleLen - used : Math.round(middleLen * frac);
    len = Math.max(0, Math.min(middleLen - used, len));
    const variation = 1 + (rng() - 0.5) * 0.12;
    let grad = rng.range(gMin, gMax) * (Math.abs(gMin + gMax) < 0.1 ? 1 : variation);
    grad = round1(grad);
    used += len;
    // Bornes de pente utilisées pour refermer la boucle à la même altitude
    // que son départ, tout en conservant le caractère du profil (montée,
    // descente ou plat) et des pentes lisibles.
    const isClimb = segKind === 'climb';
    const isDescent = segKind === 'descent';
    const lo = isClimb ? Math.max(0.4, gMin * 0.35) : isDescent ? Math.max(slopeLimits.descent, gMin * 1.3) : 0;
    const hi = isClimb ? Math.min(slopeLimits.climb, gMax * 1.2) : isDescent ? -0.5 : Math.min(1.5, Math.max(0.8, gMax * 1.3));
    template.push({ len, grad, kind: segKind, shoot: null, localStart: local, lo, hi, adjustable: true });
    local += len;
  }
  template.push({
    len: rangeLen,
    grad: 0.2,
    kind: 'range',
    shoot: null,
    localStart: local,
    lo: 0.2,
    hi: 0.2,
    adjustable: false,
  });
  local += rangeLen;
  // Approche de l'arrivée : portion plate (grad 0) d'au moins 1 km après le pas de tir,
  // donc en particulier strictement plate sur les 150 derniers mètres.
  template.push({
    len: finishLen,
    grad: 0,
    kind: 'flat',
    shoot: null,
    localStart: local,
    lo: 0,
    hi: 0,
    adjustable: false,
  });

  // Boucle fermée : le dénivelé cumulé sur un tour doit être nul pour que
  // l'arrivée soit exactement à l'altitude du départ. On ajuste uniquement les
  // segments marqués ajustables (départ 150 m, pas de tir et arrivée ≥ 1 km restent fixes).
  const adjustables = template.filter((sg) => sg.adjustable && sg.len > 0);
  const closeLoop = (targetNeed = null) => {
    const need = targetNeed != null
      ? targetNeed
      : -template.reduce((acc, sg) => acc + sg.len * sg.grad, 0); // en longueur × pente
    if (Math.abs(need) < 1e-12) return;
    if (need > 0) {
      const cap = adjustables.reduce((acc, sg) => acc + sg.len * Math.max(0, sg.hi - sg.grad), 0);
      if (cap > 0) {
        const t = Math.min(1, need / cap);
        for (const sg of adjustables) sg.grad += Math.max(0, sg.hi - sg.grad) * t;
      }
    } else {
      const cap = adjustables.reduce((acc, sg) => acc + sg.len * Math.max(0, sg.grad - sg.lo), 0);
      if (cap > 0) {
        const t = Math.min(1, -need / cap);
        for (const sg of adjustables) sg.grad -= Math.max(0, sg.grad - sg.lo) * t;
      }
    }
  };
  closeLoop();
  // Arrondi lisible des pentes puis correction exacte du reliquat d'arrondi
  // (réparti sans nouvel arrondi pour une fermeture altimétrique exacte à 1e-12 m près).
  for (const sg of template) sg.grad = round2(sg.grad);
  const residual = -template.reduce((acc, sg) => acc + sg.len * sg.grad, 0);
  closeLoop(residual);

  let elev = 0;
  for (const sg of template) {
    sg.elev = elev;
    elev += (sg.len * sg.grad) / 100;
  }
  // Supprime un éventuel -0 côté JS pour un affichage propre.
  for (const sg of template) if (Object.is(sg.elev, -0)) sg.elev = 0;

  // Répète la boucle de base pour obtenir le parcours complet de la course.
  const segments = [];
  for (let lap = 0; lap < lapCount; lap++) {
    const base = lap * lapLen;
    for (const tpl of template) {
      segments.push({
        len: tpl.len,
        grad: tpl.grad,
        kind: tpl.kind,
        start: base + tpl.localStart,
        localStart: tpl.localStart,
        lap,
        elev: tpl.elev,
        shoot: tpl.kind === 'range' ? stages[lap] : null,
      });
    }
  }

  const windDir = Math.floor(rng() * 360);
  const windSpeed = round1(0.8 + rng() * 5.8);
  const course = {
    type,
    kind,
    venue,
    total: def.distance,
    lapLen: Math.round(lapLen),
    lapCount,
    loop: { length: Math.round(lapLen), count: lapCount, rangesPerLap: 1 },
    legs: isRelay ? def.legs : 1,
    legLen: isRelay ? def.legDistance : def.distance,
    startMode: def.startMode,
    startInterval: def.startInterval || 0,
    penalty: {
      mode: def.penaltyMode,
      loop: def.penaltyMode === 'loop' ? def.penaltyLoop : 0,
      seconds: def.penaltyMode === 'time' ? def.penaltySeconds : 0,
    },
    wind: { speed: windSpeed, dir: windDir },
    temp: round1(rng.range(-9, 3)),
    snow: rng.pick(SNOW_TYPES),
    segments,
  };
  return closeCourse(course);
}

// Les premières sauvegardes réservaient tout le tour au terrain, puis ajoutaient
// un segment de tir de longueur 0 (ou -1 m après arrondi). Réserver une vraie
// zone dans le terrain existant, sans changer distance, météo ni nombre de tours.
export function repairCourseFacilities(course, type = course.type) {
  const def = RACE_TYPES[type];
  if (!def) return course;
  let changed = false;
  const repaired = { ...course };
  for (const [key, value] of Object.entries({
    type, total: def.distance,
    lapCount: type === 'relay' ? def.legs * def.lapsPerLeg : def.laps,
  })) {
    if (repaired[key] == null) { repaired[key] = value; changed = true; }
  }
  const lapLen = repaired.total / repaired.lapCount;
  if (repaired.lapLen == null) { repaired.lapLen = lapLen; changed = true; }
  const penalty = { mode: def.penaltyMode, loop: def.penaltyMode === 'loop' ? def.penaltyLoop : 0, seconds: def.penaltyMode === 'time' ? def.penaltySeconds : 0 };
  if (Object.entries(penalty).some(([key, value]) => repaired.penalty?.[key] !== value)) {
    repaired.penalty = { ...repaired.penalty, ...penalty };
    changed = true;
  }
  const original = course.segments || [];
  const segments = [];
  let rangesChanged = false;
  for (let lap = 0; lap < repaired.lapCount; lap++) {
    const base = lap * lapLen, end = base + lapLen;
    const source = original.filter((s) => (s.lap ?? Math.floor(s.start / lapLen)) === lap);
    if (source.some((s) => s.kind === 'range' && s.len > 0 && s.start >= base - 1e-6 && s.start + s.len <= end + 1e-6)) {
      segments.push(...source);
      continue;
    }
    rangesChanged = true;
    const marker = source.find((s) => s.kind === 'range');
    const rangeLen = Math.min(150, Math.max(90, Math.round(lapLen * 0.035)));
    const rangeEnd = clamp(marker?.start ?? end - 150, base + 150 + rangeLen, end - 150);
    const rangeStart = rangeEnd - rangeLen;
    const terrain = source.filter((s) => s.kind !== 'range' && s.len > 0);
    const cuts = new Set([base, rangeStart, rangeEnd, end]);
    for (const s of terrain) {
      for (const distance of [s.start, s.start + s.len]) {
        if (distance > base && distance < end && (distance < rangeStart || distance > rangeEnd)) cuts.add(distance);
      }
    }
    const ordered = [...cuts].sort((a, b) => a - b);
    for (let i = 1; i < ordered.length; i++) {
      const start = ordered[i - 1], finish = ordered[i], middle = (start + finish) / 2;
      if (middle > rangeStart && middle < rangeEnd) {
        const stage = type === 'relay' ? def.stages[lap % def.stages.length] : def.stages[lap];
        segments.push({ ...marker, start, len: finish - start, localStart: start - base, lap, kind: 'range', grad: 0, shoot: marker?.shoot ?? stage });
      } else {
        const sourceSegment = terrain.find((s) => middle >= s.start && middle < s.start + s.len);
        segments.push({ ...sourceSegment, start, len: finish - start, localStart: start - base, lap, kind: sourceSegment?.kind || 'flat', grad: sourceSegment?.grad || 0, shoot: null });
      }
    }
  }
  if (rangesChanged) { repaired.segments = segments; changed = true; }
  return changed ? repaired : course;
}

export function normalizeCourse(course, type = course.type) {
  return closeCourse(repairCourseFacilities(course, type));
}

export function windInfo(wind) {
  const rad = (wind.dir * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  let label;
  if (Math.abs(c) >= 0.7) label = c > 0 ? 'Vent de face' : 'Vent de dos';
  else if (Math.abs(s) >= 0.7) label = 'Vent latéral';
  else label = c > 0 ? 'Vent de face-latéral' : 'Vent de dos-latéral';
  return {
    label,
    head: round2(wind.speed * c),
    cross: round2(wind.speed * Math.abs(s)),
    speed: wind.speed,
    dir: wind.dir,
  };
}

export function segmentAt(course, dist) {
  const segs = course.segments;
  // Recherche binaire
  let lo = 0;
  let hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const s = segs[mid];
    if (dist < s.start + s.len) hi = mid;
    else lo = mid + 1;
  }
  return segs[lo];
}
