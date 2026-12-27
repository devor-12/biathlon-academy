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
export function generateCourse(rng, type, kind) {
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
  const finishLen = Math.min(FINISH_APPROACH_MIN, terrainLen);
  const preRangeLen = terrainLen - finishLen;
  const template = [];
  let used = 0;
  let local = 0;
  for (let i = 0; i < pattern.length; i++) {
    const [segKind, frac, gMin, gMax] = pattern[i];
    let len = i === pattern.length - 1 ? preRangeLen - used : Math.round(preRangeLen * frac);
    len = Math.max(0, Math.min(preRangeLen - used, len));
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
    const hi = isClimb ? Math.min(slopeLimits.climb, gMax * 1.2) : isDescent ? -0.5 : Math.max(0.8, gMax * 1.3);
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
  const finishGrad = round1(rng.range(0, 1.2));
  template.push({
    len: finishLen,
    grad: finishGrad,
    kind: 'flat',
    shoot: null,
    localStart: local,
    lo: 0,
    hi: 1.5,
    adjustable: true,
  });

  // Boucle fermée : le dénivelé cumulé sur un tour doit être nul pour que
  // l'arrivée (et le début du tour suivant) soit exactement à l'altitude du départ.
  const elevationDelta = template.reduce((acc, sg) => acc + (sg.len * sg.grad) / 100, 0);
  const need = -elevationDelta * 100; // en longueur × pente
  if (need > 0) {
    const cap = template.reduce((acc, sg) => acc + (sg.adjustable ? sg.len * Math.max(0, sg.hi - sg.grad) : 0), 0);
    if (cap > 0) {
      const t = Math.min(1, need / cap);
      for (const sg of template) if (sg.adjustable) sg.grad += Math.max(0, sg.hi - sg.grad) * t;
    }
  } else if (need < 0) {
    const cap = template.reduce((acc, sg) => acc + (sg.adjustable ? sg.len * Math.max(0, sg.grad - sg.lo) : 0), 0);
    if (cap > 0) {
      const t = Math.min(1, -need / cap);
      for (const sg of template) if (sg.adjustable) sg.grad -= Math.max(0, sg.grad - sg.lo) * t;
    }
  }
  // Arrondi des pentes puis ajustement exact de la dernière portion (approche
  // de l'arrivée) pour annuler le reliquat d'arrondi.
  for (const sg of template) sg.grad = round2(sg.grad);
  const lastSeg = template[template.length - 1];
  const beforeLast = template.slice(0, -1).reduce((acc, sg) => acc + sg.len * sg.grad, 0);
  lastSeg.grad = -beforeLast / lastSeg.len;

  let elev = 0;
  for (const sg of template) {
    sg.elev = elev;
    elev += (sg.len * sg.grad) / 100;
  }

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
  return course;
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
