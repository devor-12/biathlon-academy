import assert from 'node:assert/strict';
import { CatmullRomCurve3, Vector3 } from 'three';
import { turnLaneOffset } from '../../shared/trackLane.js';
import { loopControlPoints } from '../../shared/course.js';
import { VENUE_LAYOUTS } from '../../shared/venues.js';
const straight = () => ({ x: 1, z: 0 });
assert.equal(turnLaneOffset(3.28, 0, straight), 3.28, 'l’écartement est conservé en ligne droite');
for (const radius of [2, 5, 15]) {
  const tangent = (d) => ({ x: Math.cos(d / radius), z: Math.sin(d / radius) });
  const outer = turnLaneOffset(3.28, 0, tangent);
  assert(outer < 1 && Math.abs(outer) < radius * 0.3, 'la voie extérieure se resserre dans un virage');
  const reverse = (d) => ({ x: Math.cos(d / radius), z: -Math.sin(d / radius) });
  assert(Math.abs(turnLaneOffset(-3.28, 0, reverse) + outer) < 1e-8, 'virages à gauche et à droite symétriques');
}
function triangleContains(p, a, b, c) {
  const cross = (x, y, z) => (y.x - x.x) * (z.z - x.z) - (y.z - x.z) * (z.x - x.x);
  const sides = [cross(a, b, p), cross(b, c, p), cross(c, a, p)];
  return sides.every((x) => x >= -1e-7) || sides.every((x) => x <= 1e-7);
}
// Vérifier les trajectoires dans le ruban de piste, notamment aux épingles des plans réels.
for (const venue of Object.keys(VENUE_LAYOUTS)) {
  const lapLen = 3125;
  const points = loopControlPoints({ venue }).map(([x, z]) => new Vector3(x, 0, z));
  const curve = new CatmullRomCurve3(points, true, 'centripetal');
  curve.arcLengthDivisions = 2400;
  const scale = lapLen * 0.9 / curve.getLength();
  points.forEach((p) => p.multiplyScalar(scale));
  curve.updateArcLengths();
  const at = (d) => curve.getPointAt(((d / lapLen) % 1 + 1) % 1);
  const tangent = (d) => curve.getTangentAt(((d / lapLen) % 1 + 1) % 1);
  const normal = (t) => new Vector3(t.z, 0, -t.x);
  const edges = Array.from({ length: lapLen + 1 }, (_, i) => {
    const p = at(i), n = normal(tangent(i));
    return [p.clone().addScaledVector(n, -6.5), p.clone().addScaledVector(n, 6.5)];
  });
  for (let i = 0; i < lapLen; i++) {
    const d = i + 0.37, p = at(d), n = normal(tangent(d));
    for (const lane of [-3.28, 3.28]) {
      const offset = turnLaneOffset(lane, d, tangent);
      // Les skis disposent aussi d’une marge de 50 cm autour du centre du coureur.
      for (const bodySide of [-0.5, 0.5]) {
        const skier = p.clone().addScaledVector(n, offset + bodySide);
        let inside = false;
        for (let j = i - 3; j <= i + 3 && !inside; j++) {
          const k = (j + lapLen) % lapLen;
          const [a, b] = edges[k], [c, e] = edges[k + 1];
          inside = triangleContains(skier, a, b, e) || triangleContains(skier, a, e, c);
        }
        assert(inside, `${venue} : athlète sur la piste à ${d} m (voie ${lane})`);
      }
    }
  }
  console.log(`✓ ${venue} : trajectoires et skis contenus dans la piste, y compris les épingles`);
}
