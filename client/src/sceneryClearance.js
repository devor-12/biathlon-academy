// L'emprise inclut la couronne de l'arbre, pas seulement son tronc. Vérifier
// toutes les portions du tracé évite les collisions à l'intérieur des épingles.
export function sceneryPositionIsClear(x, z, radius, paths, areas = []) {
  for (const { points, halfWidth } of paths) {
    const clearanceSq = (halfWidth + radius + 1) ** 2;
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1], [bx, bz] = points[i];
      const dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      if ((x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2 <= clearanceSq) return false;
    }
  }
  return areas.every((area) => Math.hypot(x - area.x, z - area.z) > area.radius + radius + 1);
}
