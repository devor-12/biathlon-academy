// Réduire l'écartement à l'approche d'un virage et se rapprocher de sa corde.
// La courbure locale borne le décalage pour éviter les cassures des voies
// parallèles au centre de la piste dans les épingles les plus serrées.
export function turnLaneOffset(lane, distance, tangentAtDistance) {
  const before = tangentAtDistance(distance - 6), after = tangentAtDistance(distance + 6);
  const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z)));
  const bend = angle(before, after);
  const tightness = Math.min(1, bend / 0.8);
  const localAngle = angle(tangentAtDistance(distance - 0.6), tangentAtDistance(distance + 0.6));
  const radius = localAngle > 1e-6 ? 1.2 / localAngle : Infinity;
  const turn = before.x * after.z - before.z * after.x;
  const inside = -Math.sign(turn) * Math.min(0.9 * tightness, radius * 0.18);
  const limit = Math.min(3.4, radius * 0.22);
  return Math.max(-limit, Math.min(limit, lane * (1 - 0.9 * tightness) + inside));
}
