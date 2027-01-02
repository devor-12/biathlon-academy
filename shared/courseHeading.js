import { loopControlPoints } from './course.js';

const cache = new WeakMap();
const wrap = (u) => ((u % 1) + 1) % 1;

// Même spline fermée centripète et même table d'abscisse curviligne que la
// scène Three.js. Le serveur n'a pas besoin de charger le moteur graphique.
export function courseHeadings(course) {
  if (cache.has(course)) return cache.get(course);
  const points = loopControlPoints(course);
  const count = points.length;
  const spline = (u) => {
    const position = wrap(u) * count, i = Math.floor(position), w = position - i;
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => points[(i + k + count) % count]);
    const dt = (a, b) => Math.pow((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, 0.25);
    let dt0 = dt(p0, p1), dt1 = dt(p1, p2), dt2 = dt(p2, p3);
    if (dt1 < 1e-4) dt1 = 1;
    if (dt0 < 1e-4) dt0 = dt1;
    if (dt2 < 1e-4) dt2 = dt1;
    return [0, 1].map((axis) => {
      const [x0, x1, x2, x3] = [p0, p1, p2, p3].map((p) => p[axis]);
      const m1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
      const m2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
      return x1 + w * (m1 + w * (-3 * x1 + 3 * x2 - 2 * m1 - m2 + w * (2 * x1 - 2 * x2 + m1 + m2)));
    });
  };
  const samples = 2400, lengths = [0];
  let previous = spline(0);
  for (let i = 1; i <= samples; i++) {
    const p = spline(i / samples);
    lengths.push(lengths[i - 1] + Math.hypot(p[0] - previous[0], p[1] - previous[1]));
    previous = p;
  }
  const parameterAt = (u) => {
    const distance = wrap(u) * lengths[samples];
    let lo = 0, hi = samples;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lengths[mid] < distance) lo = mid + 1; else hi = mid; }
    const index = Math.max(0, lo - 1);
    const t = (index + (distance - lengths[index]) / (lengths[index + 1] - lengths[index] || 1)) / samples;
    return t;
  };
  const tangent = (u) => {
    const t = parameterAt(u);
    const a = spline(t - 0.0001), b = spline(t + 0.0001);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  };
  const lapLen = course.lapLen || course.total / (course.lapCount || 1);
  const range = course.segments.find((s) => s.kind === 'range' && (s.lap || 0) === 0);
  const offset = range ? -(range.start + range.len / 2) / lapLen : 0;
  const table = Array.from({ length: 8192 }, (_, i) => tangent(i / 8192 + offset));
  const tm = tangent(0), pm = spline(0);
  const inward = [tm[1], -tm[0]];
  if (inward[0] * -pm[0] + inward[1] * -pm[1] < 0) { inward[0] *= -1; inward[1] *= -1; }
  const result = {
    rangeDirection: inward,
    pointAt(distance) {
      const p = spline(parameterAt(distance / lapLen + offset));
      const scale = lapLen * 0.9 / lengths[samples];
      return { x: p[0] * scale, z: p[1] * scale };
    },
    tangentAt(distance) {
      const position = wrap(distance / lapLen) * table.length, i = Math.floor(position), f = position - i;
      const a = table[i], b = table[(i + 1) % table.length];
      const x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f;
      const length = Math.hypot(x, z) || 1;
      return [x / length, z / length];
    },
  };
  cache.set(course, result);
  return result;
}
