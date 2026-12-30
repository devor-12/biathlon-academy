import assert from 'node:assert/strict';
import { CatmullRomCurve3, Vector3 } from 'three';
import { courseHeadings } from '../../shared/courseHeading.js';
import { loopControlPoints } from '../../shared/course.js';
import { VENUE_LAYOUTS } from '../../shared/venues.js';

for (const venue of Object.keys(VENUE_LAYOUTS)) {
  const course = { venue, total: 10000, lapLen: 5000, lapCount: 2, segments: [{ kind: 'range', start: 1200, len: 100, lap: 0 }] };
  const curve = new CatmullRomCurve3(loopControlPoints(course).map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal');
  curve.arcLengthDivisions = 2400;
  const headings = courseHeadings(course), offset = -1250 / 5000;
  let minimum = 1;
  for (let i = 0; i < 1000; i++) {
    const d = 5000 * i / 1000;
    const expected = curve.getTangentAt(((d / 5000 + offset) % 1 + 1) % 1);
    const actual = headings.tangentAt(d);
    minimum = Math.min(minimum, expected.x * actual[0] + expected.z * actual[1]);
  }
  assert(minimum > 0.999, `${venue} : direction du vent cohérente avec la piste 3D (${minimum})`);
  const p = curve.getPointAt(0), t = curve.getTangentAt(0), normal = new Vector3(t.z, 0, -t.x);
  if (normal.dot(new Vector3(-p.x, 0, -p.z)) < 0) normal.negate();
  assert(normal.x * headings.rangeDirection[0] + normal.z * headings.rangeDirection[1] > 0.999);
}
console.log('✓ Orientations serveur alignées avec les virages et les cibles 3D des sept sites');
