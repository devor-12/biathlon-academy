import { timingPoints } from '../../shared/course.js';

// Une table par cellule de chronométrage : ne jamais mélanger deux distances.
export function checkpointStandings(course, checkpoints, entrants) {
  const points = timingPoints(course);
  const lapsPerLeg = Math.max(1, Math.round((course.lapCount || 1) / (course.legs || 1)));
  const groups = Array.from({ length: course.lapCount || 1 }, (_, lapIndex) => points.map((point) => ({
    id: lapIndex * 5 + point.point, lap: lapIndex % lapsPerLeg + 1,
    leg: Math.floor(lapIndex / lapsPerLeg), point: point.point,
    dist: lapIndex * (course.lapLen || course.total / (course.lapCount || 1)) + point.local, rows: [],
  }))).flat();
  const byId = new Map(groups.map((g) => [g.id, g]));
  for (const [key, passages] of Object.entries(checkpoints || {})) {
    if (!entrants[key]) continue;
    for (const passage of passages || []) {
      byId.get(passage.id)?.rows.push({ ...passage, key, meta: entrants[key] });
    }
  }
  for (const group of groups) group.rows.sort((a, b) => a.elapsed - b.elapsed || a.rank - b.rank || a.key.localeCompare(b.key));
  return groups;
}
