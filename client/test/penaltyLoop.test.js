import assert from 'node:assert/strict';
import { assertCameraFits } from './camera.test.js';
import { Box3, CatmullRomCurve3, Vector3 } from 'three';
import { placePenaltyLoop, penaltyClearance } from '../../shared/penaltyLoop.js';
import { loopControlPoints } from '../../shared/course.js';
import { VENUE_LAYOUTS } from '../../shared/venues.js';
import { generateCourse } from '../../server/engine/course.js';
import { createRng } from '../../server/engine/rng.js';
for (const venue of Object.keys(VENUE_LAYOUTS)) {
  for (const type of ['sprint', 'pursuit', 'mass', 'relay']) {
    const course = generateCourse(createRng(1), type, VENUE_LAYOUTS[venue].kind, venue);
    const lapLen = course.lapLen;
    const points = loopControlPoints(course).map(([x, z]) => new Vector3(x, 0, z));
    const curve = new CatmullRomCurve3(points, true, 'centripetal');
    curve.arcLengthDivisions = 2400;
    const scale = lapLen * 0.9 / curve.getLength();
    points.forEach((p) => p.multiplyScalar(scale));
    curve.updateArcLengths();
    const range = course.segments.find((s) => s.kind === 'range');
    const offset = -(range.start + range.len / 2) / lapLen;
    const at = (u) => curve.getPointAt(((u + offset) % 1 + 1) % 1);
    const tan = (u) => curve.getTangentAt(((u + offset) % 1 + 1) % 1);
    const midU = (range.start + range.len / 2) / lapLen;
    const pm = at(midU), tm = tan(midU), nm = new Vector3(tm.z, 0, -tm.x);
    if (nm.dot(new Vector3(-pm.x, 0, -pm.z)) < 0) nm.negate();
    const rangeU0 = range.start / lapLen, rangeU1 = (range.start + range.len) / lapLen;
    const entry = at(rangeU0), exit = at(rangeU1), tangent = tan(rangeU1);
    const stationCount = course.segments.filter((s) => s.kind === 'range').length;
    const perRow = Math.min(4, stationCount);
    const obstacles = [];
    for (let idx = 0; idx < stationCount; idx++) {
      const row = Math.floor(idx / perRow), col = idx % perRow;
      const cols = Math.min(perRow, stationCount - row * perRow);
      const mat = pm.clone().addScaledVector(tm, (col - (cols - 1) / 2) * 6.3).addScaledVector(nm, 9 + row * 6.6 - 0.2);
      obstacles.push({ point: [mat.x, mat.z], radius: 5.2 });
      const approach = new CatmullRomCurve3([entry, entry.clone().addScaledVector(tan(rangeU0), 8), mat.clone().addScaledVector(tm, -5), mat], false, 'centripetal');
      const departure = new CatmullRomCurve3([mat, mat.clone().addScaledVector(tm, 5), exit.clone().addScaledVector(tangent, -8), exit], false, 'centripetal');
      for (const path of [approach, departure]) for (let i = 0; i < 20; i++) {
        const p = path.getPointAt(i / 19);
        obstacles.push({ point: [p.x, p.z], radius: 2.8 });
      }
    }
    const samples = Math.ceil(lapLen);
    const track = Array.from({ length: samples + 1 }, (_, i) => { const p = at(i / samples); return [p.x, p.z]; });
    const exit2 = [exit.x, exit.z];
    const start = performance.now();
    const placement = placePenaltyLoop({ exit: exit2, tangent: [tangent.x, tangent.z], track, obstacles });
    const penalty = new CatmullRomCurve3(placement.points.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');
    penalty.arcLengthDivisions = 600;
    const loopSamples = Array.from({ length: 600 }, (_, i) => { const p = penalty.getPointAt(i / 600); return [p.x, p.z]; });
    assert(penalty.getPointAt(0).distanceTo(exit) < 1e-8 && penalty.getPointAt(1).distanceTo(exit) < 1e-8);
    // Vérifier aussi les installations réellement placées sur chaque site.
    const stadiumBounds = new Box3();
    for (const [x, z] of loopSamples) stadiumBounds.expandByPoint(new Vector3(x, 0, z));
    for (const { point: [x, z] } of obstacles) stadiumBounds.expandByPoint(new Vector3(x, 6, z));
    stadiumBounds.expandByScalar(6);
    assertCameraFits(stadiumBounds);
    const clearance = penaltyClearance(loopSamples, track, obstacles, exit2, 9.85);
    const circleSamples = Array.from({ length: 240 }, (_, i) => {
      const p = penalty.getPoint((3 + 28 * i / 239) / placement.points.length);
      return [p.x, p.z];
    });
    assert(penaltyClearance(circleSamples, track, obstacles, [Infinity, Infinity], 9.85) >= 0,
      'le cercle lissé entier reste hors de la piste, même près de la jonction');
    assert(clearance >= 0, `${venue}/${type} : boucle lissée éloignée de la piste et des tapis (${clearance})`);
    console.log(`✓ ${venue}/${type} : accès ${placement.stem} m (${Math.round(performance.now() - start)} ms)`);
  }
}
