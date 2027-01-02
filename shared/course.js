import { canonicalVenue, venueLayout } from './venues.js';
import { separateParallelPassages } from './coursePassages.js';

// Métadonnées communes à la simulation et au rendu, y compris les anciens parcours.
export const MIN_FINISH_APPROACH = 300;
export const POST_PENALTY_TIMING_OFFSET = 5;
const adjustedLayouts = new WeakMap();

export function timingPoints(course, lap = 0) {
  const length = course.total / (course.lapCount || 1);
  const ranges = (course.segments || []).filter((s) => s.kind === 'range' && s.len > 0);
  const range = ranges.find((s) => (s.lap ?? Math.floor(s.start / length)) === lap) || ranges[0];
  const rangeLap = range ? range.lap ?? Math.floor(range.start / length) : 0;
  const entry = range ? range.start - rangeLap * length : length * 0.75;
  const exit = range ? entry + range.len : length - MIN_FINISH_APPROACH;
  // Trois cellules réparties avant le stade ; la quatrième inclut le tir et
  // toutes les pénalités. À la cinquième, on franchit la ligne de tour/arrivée.
  return [entry / 4, entry / 2, entry * 3 / 4,
    Math.min(length - 1, exit + POST_PENALTY_TIMING_OFFSET), length]
    .map((local, i) => ({ point: i + 1, local }));
}

export function closeCourse(course) {
  const lapCount = course.lapCount || 1;
  const lapLen = course.total / lapCount;
  const segments = [];
  for (let lap = 0; lap < lapCount; lap++) {
    const base = lap * lapLen;
    const source = course.segments.filter((s) => (s.lap || 0) === lap);
    const parts = [];
    for (const s of source) {
      const end = s.start + s.len;
      const cuts = [s.start, base + 150, base + lapLen - 150, end]
        .filter((d) => d >= s.start && d <= end).sort((a, b) => a - b);
      for (let i = 1; i < cuts.length; i++) {
        if (cuts[i] - cuts[i - 1] < 1e-8) continue;
        const local = cuts[i - 1] - base;
        const flat = local < 150 - 1e-8 || local >= lapLen - 150 - 1e-8 || s.kind === 'range';
        parts.push({ ...s, start: cuts[i - 1], localStart: local, len: cuts[i] - cuts[i - 1], grad: flat ? 0 : s.grad, kind: flat && s.kind !== 'range' ? 'flat' : s.kind });
      }
    }
    const up = parts.reduce((n, s) => n + s.len * Math.max(0, s.grad), 0);
    const down = parts.reduce((n, s) => n + s.len * Math.max(0, -s.grad), 0);
    let elev = 0;
    for (const s of parts) {
      // Réduire le versant excédentaire évite d'accentuer les pentes existantes.
      if (s.grad > 0) s.grad *= up ? Math.min(1, down / up) : 0;
      if (s.grad < 0) s.grad *= down ? Math.min(1, up / down) : 0;
      if (Math.abs(s.grad) < 1e-12) s.grad = 0;
      s.elev = elev;
      elev += s.len * s.grad / 100;
      const previous = segments.at(-1);
      if (previous?.lap === s.lap && previous.kind === 'flat' && s.kind === 'flat'
        && previous.grad === s.grad && Math.abs(previous.start + previous.len - s.start) < 1e-8) {
        previous.len += s.len;
      } else {
        segments.push(s);
      }
    }
  }
  const layout = venueLayout(course);
  return { ...course, venue: canonicalVenue(course.venue), layout: {
    source: layout.source, page: layout.page, variant: layout.variant, schematic: true,
  }, lapLen, loop: { ...course.loop, length: lapLen }, segments, timingPoints: timingPoints(course) };
}

export function loopControlPoints(course) {
  const points = venueLayout(course).points;
  const length = course.lapLen || course.total / (course.lapCount || 1) || 3125;
  if (!adjustedLayouts.has(points)) adjustedLayouts.set(points, new Map());
  const cache = adjustedLayouts.get(points);
  if (cache.has(length)) return cache.get(length).map((point) => [...point]);
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const scale = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  const adjusted = separateParallelPassages(points.map(([x, z]) => [(x - cx) / scale, (z - cz) / scale]), length);
  cache.set(length, adjusted);
  return adjusted.map((point) => [...point]);
}
