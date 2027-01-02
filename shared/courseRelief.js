import { courseHeadings } from './courseHeading.js';
import { planCourseBridges } from './courseBridges.js';

export const COURSE_ELEVATION_SCALE = 0.55;
const cache = new WeakMap();

// Le relief utilisé par la simulation est exactement celui des rampes affichées.
// Il est calculé à la lecture : les parties existantes en bénéficient également.
export function courseRelief(course) {
  if (cache.has(course)) return cache.get(course);
  const lap = course.lapLen || course.total / (course.lapCount || 1);
  const segments = course.segments.filter((s) => (s.lap || 0) === 0).sort((a, b) => a.start - b.start);
  const localAt = (d) => ((d % lap) + lap) % lap;
  const segmentAt = (d) => {
    const local = localAt(d);
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (local < segments[mid].start + segments[mid].len) hi = mid;
      else lo = mid + 1;
    }
    return segments[lo];
  };
  const baseHeight = (d) => {
    let local = localAt(d);
    if (d > 0 && local < 1e-7) local = lap;
    const s = local === lap ? segments[segments.length - 1] : segmentAt(local);
    return ((s.elev || 0) + Math.max(0, Math.min(s.len, local - s.start)) * s.grad / 100) * COURSE_ELEVATION_SCALE;
  };
  const range = segments.find((s) => s.kind === 'range');
  const headings = courseHeadings(course), count = Math.ceil(lap / 4);
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const d = lap * i / count;
    return { ...headings.pointAt(d), d };
  });
  const infrastructure = planCourseBridges(course.venue ? samples : [], lap, baseHeight, 6.5,
    range ? [[range.start, range.start + range.len]] : []);
  const gradeAt = (d) => {
    const local = localAt(d), s = segmentAt(local);
    // Les zones de départ, d'arrivée et de tir restent plates.
    if (!infrastructure.bridges.length || s.kind === 'range' || local <= 150 || local >= lap - 150) return s.grad;
    const lift = (x) => infrastructure.heightAt(x) - baseHeight(x);
    return s.grad + (lift(local + 0.5) - lift(local - 0.5)) / COURSE_ELEVATION_SCALE * 100;
  };
  const result = { ...infrastructure, samples, gradeAt,
    segmentAt(d, segment = segmentAt(d)) {
      const grad = gradeAt(d);
      if (Math.abs(grad - segment.grad) < 1e-8) return segment;
      return { ...segment, grad, kind: segment.kind === 'range' ? 'range' : grad > 0.5 ? 'climb' : grad < -0.5 ? 'descent' : 'flat' };
    },
  };
  cache.set(course, result);
  return result;
}
