import { boundedCourseProfile, PREFERRED_COURSE_GRADE, MAX_COURSE_GRADE, MIN_COURSE_GRADE } from './courseProfile.js';

const circularGap = (a, b, length) => {
  const gap = Math.abs(a - b) % length;
  return Math.min(gap, length - gap);
};

// Repérer les croisements de la spline réellement affichée, plutôt que ceux
// des seules cordes entre les points du relevé.
export function planCourseBridges(samples, lapLength, baseHeight, halfWidth = 6.5, reserved = []) {
  const bridges = [];
  const protectedRanges = [[0, 150], [lapLength - 150, lapLength], ...reserved];
  const protectedDistance = (d) => Math.min(...protectedRanges.map(([start, end]) =>
    d >= start && d <= end ? 0 : Math.min(circularGap(d, start, lapLength), circularGap(d, end, lapLength))));
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1], ax = b.x - a.x, az = b.z - a.z;
    for (let j = i + 2; j < samples.length - 1; j++) {
      const c = samples[j], e = samples[j + 1];
      if (circularGap(a.d, c.d, lapLength) < 55) continue;
      if (Math.max(a.x, b.x) < Math.min(c.x, e.x) || Math.min(a.x, b.x) > Math.max(c.x, e.x)
        || Math.max(a.z, b.z) < Math.min(c.z, e.z) || Math.min(a.z, b.z) > Math.max(c.z, e.z)) continue;
      const bx = e.x - c.x, bz = e.z - c.z, determinant = ax * bz - az * bx;
      if (Math.abs(determinant) < 1e-8) continue;
      const t = ((c.x - a.x) * bz - (c.z - a.z) * bx) / determinant;
      const u = ((c.x - a.x) * az - (c.z - a.z) * ax) / determinant;
      if (t < 0 || t >= 1 || u < 0 || u >= 1) continue;
      const first = a.d + (b.d - a.d) * t, second = c.d + (e.d - c.d) * u;
      let upper = baseHeight(first) >= baseHeight(second) ? first : second;
      let lower = upper === first ? second : first;
      if (protectedDistance(upper) < 70 && protectedDistance(lower) > protectedDistance(upper)) [upper, lower] = [lower, upper];
      if (bridges.some((bridge) => circularGap(bridge.upper, upper, lapLength) < 12
        && circularGap(bridge.lower, lower, lapLength) < 12)) continue;
      const sine = Math.abs(determinant) / (Math.hypot(ax, az) * Math.hypot(bx, bz));
      // Distance logique : la spline représente 90 % de la longueur de course.
      const halfSpan = ((halfWidth + 3) / Math.max(0.06, sine) + 5) / 0.9;
      bridges.push({ upper, lower, halfSpan, lift: 0 });
    }
  }
  // Privilégier les approches douces, y compris en inversant le pont et son
  // passage inférieur. Les plafonds absolus ne servent qu'en dernier recours.
  let profile = samples.length ? null : { heightAt: baseHeight };
  for (const [maxGrade, minGrade] of [
    [PREFERRED_COURSE_GRADE, -PREFERRED_COURSE_GRADE],
    [18, -18],
    [20, MIN_COURSE_GRADE],
    [MAX_COURSE_GRADE, MIN_COURSE_GRADE],
  ]) {
    if (profile) break;
    for (let mask = 0; mask < 2 ** bridges.length && !profile; mask++) {
      const candidate = bridges.map((b, i) => mask & (2 ** i) ? { ...b, upper: b.lower, lower: b.upper } : { ...b });
      profile = boundedCourseProfile(lapLength, baseHeight, candidate, protectedRanges, { maxGrade, minGrade });
      if (profile) bridges.splice(0, bridges.length, ...candidate);
    }
  }
  if (!profile) throw new Error('Croisement incompatible avec les limites de pente du parcours');
  const heightAt = profile.heightAt;
  for (const bridge of bridges) bridge.lift = Math.max(0, heightAt(bridge.upper) - baseHeight(bridge.upper));
  const onBridge = (d) => bridges.some((bridge) => circularGap(bridge.upper, d, lapLength) < bridge.halfSpan + 3);
  const obstructed = (d) => bridges.some((bridge) => [bridge.upper, bridge.lower]
    .some((center) => circularGap(center, d, lapLength) < bridge.halfSpan + 12));
  const gateDistance = (d) => {
    if (!obstructed(d)) return d;
    for (let shift = 2; shift <= 200; shift += 2) for (const side of [1, -1]) {
      const candidate = d + side * shift;
      if (candidate > 10 && candidate < lapLength - 10 && !obstructed(candidate)) return candidate;
    }
    return null; // Un portique n'est jamais planté dans un passage couvert.
  };
  return { bridges, heightAt, onBridge, gateDistance };
}

