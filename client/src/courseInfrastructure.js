export { planCourseBridges } from '../../shared/courseBridges.js';

export function snowHull(samples, padding = 18) {
  const points = samples.flatMap(({ x, z }) => [[x - padding, z], [x + padding, z], [x, z - padding], [x, z + padding]])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (points) => {
    const out = [];
    for (const point of points) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], point) <= 0) out.pop();
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half([...points].reverse())];
}

// Un seul sol enneigé, plein et fermé, sous toutes les branches du parcours.
// L'enveloppe inférieure des altitudes évite de boucher la piste basse sous un pont.
export function createCourseSnow(samples, halfWidth = 6.5, cellSize = 8) {
  const hull = snowHull(samples);
  const heightAt = (x, z) => {
    let height = Infinity;
    for (const sample of samples) {
      if (sample.y - 1 >= height) continue;
      const dx = sample.x - x, dz = sample.z - z;
      height = Math.min(height, sample.y - 1 + Math.max(0, Math.sqrt(dx * dx + dz * dz) - halfWidth - 2) * 0.22);
    }
    return height;
  };
  const minX = Math.min(...hull.map((p) => p[0])), maxX = Math.max(...hull.map((p) => p[0]));
  const minZ = Math.min(...hull.map((p) => p[1])), maxZ = Math.max(...hull.map((p) => p[1]));
  const step = Math.max(cellSize, (maxX - minX) / 120, (maxZ - minZ) / 120);
  const top = [], walls = [], base = Math.min(...samples.map((sample) => sample.y)) - 12;
  const clip = (polygon) => {
    for (let i = 0; i < hull.length && polygon.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      const distance = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const out = [];
      for (let j = 0; j < polygon.length; j++) {
        const p = polygon[j], q = polygon[(j + 1) % polygon.length], dp = distance(p), dq = distance(q);
        if (dp >= 0) out.push(p);
        if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
      }
      polygon = out;
    }
    return polygon;
  };
  const cache = new Map();
  const vertex = (p) => {
    const key = `${p[0].toFixed(5)}:${p[1].toFixed(5)}`;
    if (!cache.has(key)) cache.set(key, [p[0], heightAt(...p), p[1]]);
    return cache.get(key);
  };
  for (let x = minX; x < maxX; x += step) for (let z = minZ; z < maxZ; z += step) {
    const polygon = clip([[x, z], [x, z + step], [x + step, z + step], [x + step, z]]);
    for (let i = 1; i < polygon.length - 1; i++) top.push(...vertex(polygon[0]), ...vertex(polygon[i]), ...vertex(polygon[i + 1]));
  }
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let j = 0; j < count; j++) {
      const p = vertex([a[0] + (b[0] - a[0]) * j / count, a[1] + (b[1] - a[1]) * j / count]);
      const q = vertex([a[0] + (b[0] - a[0]) * (j + 1) / count, a[1] + (b[1] - a[1]) * (j + 1) / count]);
      walls.push(...p, ...q, q[0], base, q[2], ...p, q[0], base, q[2], p[0], base, p[2]);
    }
  }
  // Fermer aussi le dessous du massif (la coque ne dépend pas de la caméra).
  for (let i = 1; i < hull.length - 1; i++) {
    for (const point of [hull[0], hull[i], hull[i + 1]]) walls.push(point[0], base, point[1]);
  }
  return { top, walls, heightAt, hull, base };
}
