// Métadonnées communes à la simulation et au rendu, y compris les anciens parcours.
export function timingPoints(course) {
  const length = course.total / (course.lapCount || 1);
  return Array.from({ length: 5 }, (_, i) => ({ point: i + 1, local: length * (i + 1) / 6 }));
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
  return { ...course, lapLen, loop: { ...course.loop, length: lapLen }, segments, timingPoints: timingPoints(course) };
}

export function loopControlPoints(course) {
  let seed = 0;
  const signature = `${course.kind}:${course.wind?.dir}:${course.temp}`;
  for (const c of signature) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
  const phase = (seed % 1000) / 1000 * Math.PI * 2;
  const lobes = course.kind === 'technicien' ? 5 : course.kind === 'montagne' ? 4 : 3;
  return Array.from({ length: 24 }, (_, i) => {
    const angle = i * Math.PI * 2 / 24;
    const radius = 1 + 0.27 * Math.sin(lobes * angle + phase) + 0.12 * Math.sin(2 * angle - phase);
    return [Math.sin(angle) * radius, Math.cos(angle) * radius * 1.15];
  });
}
