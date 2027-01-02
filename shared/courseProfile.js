// Pentes physiques (avant la réduction verticale du décor).
export const PREFERRED_COURSE_GRADE = 15;
export const MAX_COURSE_GRADE = 25;
export const MIN_COURSE_GRADE = -20;
export const COURSE_ELEVATION_SCALE = 0.55;
export const BRIDGE_CLEARANCE = 6.5;

// Profil linéaire par morceaux : les contraintes portent sur les altitudes,
// pas seulement sur la valeur affichée de la pente. Les abords d'un pont sont
// allongés et, si nécessaire, le passage bas est creusé pour former un tunnel.
export function boundedCourseProfile(lapLength, baseHeight, bridges, reserved, { maxGrade = MAX_COURSE_GRADE, minGrade = MIN_COURSE_GRADE } = {}) {
  const wrap = (d) => ((d % lapLength) + lapLength) % lapLength;
  const knots = [0, lapLength];
  for (let d = 2; d < lapLength; d += 2) knots.push(d);
  for (const [a, b] of reserved) knots.push(a, b);
  for (const bridge of bridges) for (const center of [bridge.upper, bridge.lower]) {
    knots.push(wrap(center), wrap(center - bridge.halfSpan), wrap(center + bridge.halfSpan));
  }
  knots.sort((a, b) => a - b);
  const distances = knots.filter((d, i) => d >= 0 && d <= lapLength && (!i || d - knots[i - 1] > 1e-7));
  const anchor = distances.length, count = anchor + 1 + bridges.length;
  const edges = Array.from({ length: count }, () => []);
  const heights = new Float64Array(count).fill(-Infinity);
  heights[anchor] = 0;
  const add = (a, b, delta) => edges[a].push([b, delta]);
  const inRange = (d) => reserved.some(([a, b]) => d >= a - 1e-7 && d <= b + 1e-7);
  for (let i = 0; i < anchor; i++) {
    heights[i] = baseHeight(distances[i]);
    if (inRange(distances[i])) {
      add(anchor, i, heights[i]);
      add(i, anchor, -heights[i]);
    }
    if (i) {
      const length = distances[i] - distances[i - 1];
      add(i - 1, i, minGrade / 100 * COURSE_ELEVATION_SCALE * length);
      add(i, i - 1, -maxGrade / 100 * COURSE_ELEVATION_SCALE * length);
    }
  }
  // Boucle fermée, même altitude au départ et à l'arrivée.
  add(0, anchor - 1, 0); add(anchor - 1, 0, 0);
  const gap = (a, b) => Math.min(Math.abs(a - b), lapLength - Math.abs(a - b));
  bridges.forEach((bridge, index) => {
    const hub = anchor + 1 + index;
    for (let i = 0; i < anchor; i++) {
      if (gap(distances[i], bridge.lower) <= bridge.halfSpan + 1e-7) add(i, hub, BRIDGE_CLEARANCE);
      if (gap(distances[i], bridge.upper) <= bridge.halfSpan + 1e-7) add(hub, i, 0);
    }
  });

  // Propagation des contraintes de différence. L'ancre commune permet de
  // relever un pont OU d'abaisser son passage inférieur, sans déplacer le stade.
  const queue = Array.from({ length: count }, (_, i) => i);
  const pending = new Uint8Array(count).fill(1), depth = new Uint32Array(count);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const a = queue[cursor]; pending[a] = 0;
    for (const [b, delta] of edges[a]) {
      const required = heights[a] + delta;
      if (heights[b] >= required - 1e-9) continue;
      heights[b] = required; depth[b] = depth[a] + 1;
      if (depth[b] >= count) return null; // Ce sens de franchissement est impossible.
      if (!pending[b]) { pending[b] = 1; queue.push(b); }
    }
  }
  const offset = heights[anchor];
  for (let i = 0; i < anchor; i++) heights[i] -= offset;
  const heightAt = (d) => {
    const local = wrap(d);
    if (inRange(local)) return baseHeight(d);
    let lo = 0, hi = anchor - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (distances[mid] <= local) lo = mid; else hi = mid;
    }
    const t = (local - distances[lo]) / (distances[hi] - distances[lo]);
    return heights[lo] + (heights[hi] - heights[lo]) * t;
  };
  return { heightAt, distances };
}
