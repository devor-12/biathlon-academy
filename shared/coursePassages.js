// Écarter localement les aller-retour trop proches des anciens relevés, sans
// supprimer de branche ni modifier l'ordre des points. Les vrais croisements
// transversaux restent présents et sont traités par les ponts du rendu.
export function separateParallelPassages(points, lapLength = 3125) {
  const result = points.map((point) => [...point]);
  const count = points.length;
  const lengths = [0];
  for (let i = 0; i < count; i++) lengths.push(lengths[i] + Math.hypot(
    points[(i + 1) % count][0] - points[i][0], points[(i + 1) % count][1] - points[i][1]));
  const metres = lapLength * 0.9 / lengths[count];
  const clearance = 24 / metres;
  const maxMove = 18 / metres;
  for (let iteration = 0; iteration < 48; iteration++) {
    const shifts = points.map(() => [0, 0, 0]);
    for (let i = 1; i < count; i++) {
      const p = result[i], prev = result[(i + count - 1) % count], next = result[(i + 1) % count];
      const tx = next[0] - prev[0], tz = next[1] - prev[1];
      for (let j = 0; j < count; j++) {
        const k = (j + 1) % count;
        const along = Math.abs(lengths[i] - (lengths[j] + lengths[j + 1]) / 2) * metres;
        if (Math.min(along, lapLength * 0.9 - along) < 55) continue;
        const a = result[j], b = result[k], dx = b[0] - a[0], dz = b[1] - a[1];
        if (Math.abs(tx * dx + tz * dz) < 0.85 * Math.hypot(tx, tz) * Math.hypot(dx, dz)) continue;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        let nx = p[0] - a[0] - t * dx, nz = p[1] - a[1] - t * dz;
        const distance = Math.hypot(nx, nz);
        if (distance >= clearance) continue;
        if (distance < 1e-8) { nx = -dz; nz = dx; }
        const norm = Math.hypot(nx, nz) || 1;
        const force = (clearance - distance) * 0.25 / norm;
        for (const [index, weight] of [[i, 1], [j, -(1 - t)], [k, -t]]) {
          shifts[index][0] += nx * force * weight;
          shifts[index][1] += nz * force * weight;
          shifts[index][2]++;
        }
      }
    }
    for (let i = 1; i < count; i++) {
      const shift = shifts[i], divisor = Math.max(1, shift[2]);
      const x = result[i][0] + shift[0] / divisor - points[i][0];
      const z = result[i][1] + shift[1] / divisor - points[i][1];
      const factor = Math.min(1, maxMove / (Math.hypot(x, z) || 1));
      result[i] = [points[i][0] + x * factor, points[i][1] + z * factor];
    }
  }
  return result;
}
