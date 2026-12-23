import { RACE_TYPES, COURSE_KINDS } from './data.js';
import { clamp, round1, round2 } from './rng.js';

// Profils de base des boucles : [type, fraction, pente min, pente max]
const TERRAIN_PATTERNS = {
  montagne: [
    ['climb', 0.34, 5, 9],
    ['flat', 0.12, 0.5, 1.5],
    ['climb', 0.22, 3, 6],
    ['descent', 0.22, -9, -5],
    ['flat', 0.1, 0, 1],
  ],
  rouleur: [
    ['flat', 0.28, 0, 1.5],
    ['climb', 0.22, 2.5, 5],
    ['descent', 0.2, -6, -3],
    ['flat', 0.18, 0, 1.5],
    ['climb', 0.12, 2, 4],
  ],
  technicien: [
    ['descent', 0.26, -11, -7],
    ['flat', 0.18, 0, 1],
    ['climb', 0.24, 4, 7],
    ['descent', 0.2, -9, -6],
    ['flat', 0.12, 0, 1],
  ],
};

const SNOW_TYPES = ['Neige dure', 'Neige damée', 'Poudreuse', 'Neige transformée'];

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

  const segments = [];
  let start = 0;
  let elev = 0;
  for (let lap = 0; lap < lapCount; lap++) {
    let terrainUsed = 0;
    for (const [segKind, frac, gMin, gMax] of pattern) {
      const len = Math.round(lapLen * frac);
      const variation = 1 + (rng() - 0.5) * 0.22;
      let grad = rng.range(gMin, gMax) * (Math.abs(gMin + gMax) < 0.1 ? 1 : variation);
      grad = round1(grad);
      terrainUsed += len;
      const seg = { len, grad, kind: segKind, shoot: null, lap, start, elev: round1(elev) };
      elev += (len * grad) / 100;
      segments.push(seg);
      start += len;
    }
    // Sas de tir en fin de boucle (plus court que la boucle pour compléter exactement)
    const rangeLen = Math.round(lapLen - terrainUsed);
    const stage = stages[lap];
    segments.push({
      len: rangeLen,
      grad: 0.4,
      kind: 'range',
      shoot: stage,
      lap,
      start,
      elev: round1(elev),
    });
    elev += (rangeLen * 0.4) / 100;
    start += rangeLen;
  }

  const windDir = Math.floor(rng() * 360);
  const windSpeed = round1(0.8 + rng() * 5.8);
  const course = {
    type,
    kind,
    total: def.distance,
    lapLen: Math.round(lapLen),
    lapCount,
    legs: isRelay ? def.legs : 1,
    legLen: isRelay ? def.legDistance : def.distance,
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
