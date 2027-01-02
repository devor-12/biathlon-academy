import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Raycaster, DoubleSide, CatmullRomCurve3, Vector3 } from 'three';
import { VENUE_LAYOUTS } from '../../shared/venues.js';
import { separateParallelPassages } from '../../shared/coursePassages.js';
import { loopControlPoints, timingPoints } from '../../shared/course.js';
import { generateCourse } from '../../server/engine/course.js';
import { courseRelief, COURSE_ELEVATION_SCALE } from '../../shared/courseRelief.js';
import { RaceSim } from '../../server/engine/race.js';
import { createRng } from '../../server/engine/rng.js';
import { planCourseBridges, createCourseSnow } from '../src/courseInfrastructure.js';

// Deux longs passages parallèles trop proches sont écartés localement.
const raw = [[0, 0], [100, 0], [200, 0], [200, 2], [100, 2], [0, 2]];
const adjusted = separateParallelPassages(raw, 500);
assert.equal(adjusted.length, raw.length);
assert.deepEqual(adjusted[0], raw[0], 'conserver l’origine du stade');
assert(Math.abs(adjusted[1][1] - adjusted[4][1]) > 5, 'écarter les retours parallèles');
assert.deepEqual(raw[1], [100, 0], 'le relevé source reste intact');

for (const venue of Object.keys(VENUE_LAYOUTS)) {
  for (const type of ['sprint', 'pursuit', 'mass', 'relay', 'individual']) {
    const course = generateCourse(createRng(1), type, VENUE_LAYOUTS[venue].kind, venue), lap = course.lapLen;
    const points = loopControlPoints(course).map(([x, z]) => new Vector3(x, 0, z));
    const curve = new CatmullRomCurve3(points, true, 'centripetal'); curve.arcLengthDivisions = 2400;
    const scale = lap * 0.9 / curve.getLength(); points.forEach((p) => p.multiplyScalar(scale)); curve.updateArcLengths();
    const range = course.segments.find((s) => s.kind === 'range'), offset = -(range.start + range.len / 2) / lap;
    const at = (d) => curve.getPointAt(((d / lap + offset) % 1 + 1) % 1);
    const base = (d) => {
      d = ((d % lap) + lap) % lap;
      const s = course.segments.find((s) => s.lap === 0 && d >= s.start && d < s.start + s.len) || course.segments[0];
      return (s.elev + (d - s.start) * s.grad / 100) * 0.55;
    };
    const count = Math.ceil(lap / 4);
    const samples = Array.from({ length: count + 1 }, (_, i) => { const d = lap * i / count, p = at(d); return { x: p.x, z: p.z, d }; });
    const plan = planCourseBridges(samples, lap, base, 6.5, [[range.start, range.start + range.len]]);
    const relief = courseRelief(course);
    assert.equal(relief, courseRelief(course), 'relief calculé une seule fois par parcours');
    const runner = { dist: 0, segIdx: 0 };
    for (let d = 2; d < lap - 2; d += 7) {
      const native = relief.samples[Math.round(d / lap * count)];
      const expected = at(native.d);
      assert(Math.hypot(native.x - expected.x, native.z - expected.z) < 1e-5, 'tracé natif identique à Three.js');
      assert(Math.abs(relief.heightAt(d) - plan.heightAt(d)) < 1e-5, 'relief serveur identique au relief affiché');
      const segment = course.segments.find((s) => s.lap === 0 && d >= s.start && d < s.start + s.len);
      if (d - segment.start > 1 && segment.start + segment.len - d > 1) {
        const renderedGrade = (plan.heightAt(d + 0.5) - plan.heightAt(d - 0.5)) / COURSE_ELEVATION_SCALE * 100;
        assert(Math.abs(relief.gradeAt(d) - renderedGrade) < 1e-4, `${venue}/${type} : pente cohérente avec l'altitude réelle`);
      }
      runner.dist = d + lap;
      const simulated = RaceSim.prototype.segmentFor.call({ course }, runner);
      assert(simulated.grad <= 25 + 1e-6 && simulated.grad >= -20 - 1e-6, 'pentes physiques bornées, sans masquer le relief');
      assert(Math.abs(simulated.grad - relief.gradeAt(d)) < 1e-8, 'les tours suivants conservent les pentes des rampes');
    }
    assert.equal(points.length, VENUE_LAYOUTS[venue].points.length, 'aucune branche du relevé supprimée');
    for (let i = 0; i < count; i++) for (let j = i + 2; j < count; j++) {
      const a = samples[i], b = samples[j], gap = Math.abs(a.d - b.d);
      if (Math.min(gap, lap - gap) < 55 || Math.abs(a.x - b.x) > 13 || Math.abs(a.z - b.z) > 13) continue;
      const distance = Math.hypot(a.x - b.x, a.z - b.z);
      if (distance >= 13 || Math.abs(plan.heightAt(a.d) - plan.heightAt(b.d)) >= 3) continue;
      const nextA = samples[i + 1], nextB = samples[j + 1];
      const ax = nextA.x - a.x, az = nextA.z - a.z, bx = nextB.x - b.x, bz = nextB.z - b.z;
      if (Math.abs(ax * bx + az * bz) < 0.85 * Math.hypot(ax, az) * Math.hypot(bx, bz)) continue;
      assert(distance >= 12.9, `${venue}/${type} : les rubans parallèles ne se superposent pas`);
    }
    for (const bridge of plan.bridges) {
      assert(plan.heightAt(bridge.upper) - plan.heightAt(bridge.lower) >= 6.49, `${venue}/${type} : passage libre sous le tablier`);
      assert(plan.onBridge(bridge.upper));
      assert(Number.isFinite(bridge.lift), `${venue}/${type} : relief fini`);
      const lower = Math.max(...[-1, 0, 1].map((s) => plan.heightAt(bridge.lower + s * bridge.halfSpan)));
      const upper = Math.min(...[-1, 0, 1].map((s) => plan.heightAt(bridge.upper + s * bridge.halfSpan)));
      assert(upper - lower >= 6.49, 'dégagement conservé sur toute la largeur du passage');
    }
    for (const d of [0, 75, 150, lap - 150, lap - 75, lap, range.start, range.start + range.len / 2]) {
      assert.equal(plan.heightAt(d), base(d), `${venue}/${type} : départ, arrivée et stade préservés`);
    }
    for (const point of timingPoints(course)) {
      const gate = plan.gateDistance(point.local);
      assert(gate != null && !plan.onBridge(gate), `${venue}/${type} : cinq portiques hors des ponts`);
      for (const bridge of plan.bridges) {
        const gap = Math.min(Math.abs(bridge.lower - gate), lap - Math.abs(bridge.lower - gate));
        assert(gap >= bridge.halfSpan + 12, 'pas de portique sous le tablier');
      }
    }
    if (type !== 'sprint') continue;
    const snow = createCourseSnow(samples.map((s) => ({ ...s, y: plan.heightAt(s.d) })));
    assert(snow.top.length && snow.walls.length && snow.top.every(Number.isFinite));
    const geometry = new BufferGeometry(); geometry.setAttribute('position', new Float32BufferAttribute(snow.top, 3));
    const material = new MeshBasicMaterial({ side: DoubleSide }); const mesh = new Mesh(geometry, material); mesh.updateMatrixWorld();
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
    for (let d = 0; d < lap; d += 24) for (const side of [-5.5, 0, 5.5]) {
      const p = at(d), t = curve.getTangentAt(((d / lap + offset) % 1 + 1) % 1);
      ray.ray.origin.set(p.x + t.z * side, 1000, p.z - t.x * side);
      const hit = ray.intersectObject(mesh)[0];
      assert(hit, `${venue} : sol enneigé continu sous la piste`);
      assert(hit.point.y < plan.heightAt(d) + 0.03, `${venue} : le terrain ne bouche pas la piste (${hit.point.y - plan.heightAt(d)}, voie ${side})`);
    }
    // Le centre du bloc est également rempli, pas uniquement les rubans.
    const center = snow.hull.reduce((p, q) => [p[0] + q[0] / snow.hull.length, p[1] + q[1] / snow.hull.length], [0, 0]);
    ray.ray.origin.set(center[0], 1000, center[1]); assert(ray.intersectObject(mesh).length);
    geometry.dispose(); material.dispose();
  }
  console.log(`✓ ${venue} : branches restaurées, ponts dégagés, stade préservé, portiques et massif enneigé plein`);
}
