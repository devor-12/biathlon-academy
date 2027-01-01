import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { fitRaceCamera, fixedRaceCamera } from '../src/raceCamera.js';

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

const areas = {
  range: new Box3(new Vector3(100, 0, 40), new Vector3(130, 8, 60)),
  penalty: new Box3(new Vector3(170, 0, 65), new Vector3(220, 10, 110)),
  overview: new Box3(new Vector3(-500, -5, -400), new Vector3(500, 60, 400)),
};
areas.stadium = areas.range.clone().union(areas.penalty);
for (const shootingDirection of [new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(-1, 0, 2).normalize()]) {
  areas.shootingDirection = shootingDirection;
  for (const aspect of [320 / 500, 390 / 740, 844 / 260, 1440 / 800]) {
    for (const [mode, focus, bounds] of [
      ['stadium', 'all', areas.stadium], ['stadium', 'range', areas.range],
      ['stadium', 'penalty', areas.penalty], ['overview', 'all', areas.overview],
    ]) {
      // Aucun athlète ni position de poursuite ne sont requis pour obtenir ce cadrage.
      const framing = fixedRaceCamera(mode, focus, areas, aspect, 48);
      assert(framing);
      assert(framing.target.equals(bounds.getCenter(new Vector3())));
      const camera = new PerspectiveCamera(48, aspect, 0.1, 100000);
      camera.position.copy(framing.position);
      camera.lookAt(framing.target);
      camera.updateMatrixWorld();
      if (mode === 'stadium') {
        const horizontalLook = camera.getWorldDirection(new Vector3());
        horizontalLook.y = 0;
        assert(horizontalLook.normalize().dot(shootingDirection) > 0.99999, 'regarder dans le sens du tir, derrière les athlètes');
        const elevation = Math.asin(-camera.getWorldDirection(new Vector3()).y) * 180 / Math.PI;
        assert(elevation > 20 && elevation < 22, 'Stade est une vue rasante fixe, indépendante de la poursuite');
      }
      for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
        const p = new Vector3(x, y, z).project(camera);
        assert(Math.abs(p.x) < 0.781 && Math.abs(p.y) < 0.781 && Math.abs(p.z) < 1);
      }
    }
  }
}
assert.equal(fixedRaceCamera('follow', 'all', areas, 1, 48), null);
assert.equal(fixedRaceCamera('close', 'all', areas, 1, 48), null);
console.log('✓ Stade, tirs et pénalités : vues fixes rasantes, sans athlète, en portrait et paysage');
