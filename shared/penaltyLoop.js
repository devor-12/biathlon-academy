// Géométrie horizontale en mètres. La jonction à la sortie du tir est commune ;
// le reste de la boucle et ses accès doivent rester à l'écart de la piste.
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function segmentDistance(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return distance(p, [a[0] + dx * t, a[1] + dz * t]);
}

export function penaltyClearance(points, track, obstacles, exit, clearance = 11.5) {
  let min = Infinity;
  for (const p of points) {
    // Seule la jonction elle-même peut se fondre dans le ruban principal.
    if (distance(p, exit) < 22) continue;
    for (let i = 1; i < track.length; i++) min = Math.min(min, segmentDistance(p, track[i - 1], track[i]) - clearance);
    for (const obstacle of obstacles) min = Math.min(min, distance(p, obstacle.point) - obstacle.radius - 6);
    if (min < 0) return min;
  }
  return min;
}

export function placePenaltyLoop({ exit, tangent, track, obstacles = [], clearance = 11.5 }) {
  const length = Math.hypot(...tangent) || 1;
  const forward = tangent.map((v) => v / length);
  // Privilégier les deux côtés du stade, puis décaler l'accès en diagonale.
  const angles = [90, -90, 60, -60, 120, -120, 45, -45, 135, -135, 30, -30, 150, -150, 15, -15, 165, -165, 0, 180];
  for (const stem of [16, 24, 36, 52, 76, 108, 160, 240, 360]) {
    for (const radius of [20, 16, 12, 10, 8]) {
      for (const degrees of angles) {
        const a = degrees * Math.PI / 180;
        const out = [forward[0] * Math.cos(a) - forward[1] * Math.sin(a), forward[0] * Math.sin(a) + forward[1] * Math.cos(a)];
        const side = [-out[1], out[0]];
        const point = (along, across) => [exit[0] + out[0] * along + side[0] * across, exit[1] + out[1] * along + side[1] * across];
        const points = [exit.slice(), point(8, 3), point(stem, 6)];
        for (let i = 0; i <= 28; i++) {
          const angle = 0.4 + (Math.PI * 2 - 0.8) * i / 28;
          points.push(point(stem + radius * (1 - Math.cos(angle)), radius * Math.sin(angle)));
        }
        points.push(point(stem, -6), point(8, -3));
        // Vérifier aussi les intervalles entre points de contrôle (pas maximal 1 m).
        const samples = [];
        for (let i = 0; i < points.length; i++) {
          const p = points[i], q = points[(i + 1) % points.length];
          const steps = Math.ceil(distance(p, q));
          for (let j = 0; j < steps; j++) samples.push([p[0] + (q[0] - p[0]) * j / steps, p[1] + (q[1] - p[1]) * j / steps]);
        }
        if (penaltyClearance(points.slice(3, -2), track, obstacles, [Infinity, Infinity], clearance) >= 0
          && penaltyClearance(samples, track, obstacles, exit, clearance) >= 0) {
          return { points, center: point(stem + radius, 0), stem, radius };
        }
      }
    }
  }
  throw new Error('Aucun emplacement libre pour la boucle de pénalité à la sortie du tir.');
}
