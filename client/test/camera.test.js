import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { fitRaceCamera } from '../src/raceCamera.js';

// Portrait étroit, petit mobile, paysage et bureau ; les deux FOV couvrent
// également la transition depuis la caméra rapprochée.
export function assertCameraFits(bounds) {
  for (const [width, height] of [[320, 500], [390, 422], [844, 260], [1440, 800]]) {
    for (const fov of [32, 48]) {
      const aspect = width / height;
      const framing = fitRaceCamera(bounds, aspect, fov);
      const camera = new PerspectiveCamera(fov, aspect, 0.1, 100000);
      camera.position.copy(framing.position);
      camera.lookAt(framing.target);
      camera.updateMatrixWorld();
      for (const x of [bounds.min.x, bounds.max.x]) {
        for (const y of [bounds.min.y, bounds.max.y]) {
          for (const z of [bounds.min.z, bounds.max.z]) {
            const p = new Vector3(x, y, z).project(camera);
            assert(Math.abs(p.x) <= 0.780001 && Math.abs(p.y) <= 0.780001 && Math.abs(p.z) < 1,
              `Installations dans le champ à ${width}×${height}, FOV ${fov} : ${p.toArray()}`);
          }
        }
      }
    }
  }
}

// Pas de tir allongé, boucle avec long accès, et parcours complet décentré.
for (const [min, max] of [
  [[-5, 0, -35], [15, 8, 35]],
  [[220, 0, -450], [310, 12, -230]],
  [[-450, -5, -800], [720, 65, 20]],
]) assertCameraFits(new Box3(new Vector3(...min), new Vector3(...max)));
console.log('✓ Cadrage des installations : mobile portrait, paysage, bureau et transition rapprochée');
