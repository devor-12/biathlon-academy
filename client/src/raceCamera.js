import { Vector3 } from 'three';

// Ajuster aux deux dimensions du viewport, y compris en portrait. Chaque coin
// doit rester dans le champ, avec une marge pour les balises et les commandes.
export function fitRaceCamera(bounds, aspect, fov, direction = new Vector3(16, 23, 35), margin = 0.78) {
  const target = bounds.getCenter(new Vector3());
  const backward = direction.clone().normalize();
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), backward).normalize();
  const up = new Vector3().crossVectors(backward, right);
  const tanV = Math.tan(fov * Math.PI / 360) * margin;
  const tanH = tanV * Math.max(0.01, aspect);
  let distance = 1;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const offset = new Vector3(x, y, z).sub(target);
        const depth = offset.dot(backward);
        distance = Math.max(distance, depth + Math.abs(offset.dot(right)) / tanH, depth + Math.abs(offset.dot(up)) / tanV);
      }
    }
  }
  return { target, position: target.clone().addScaledVector(backward, distance), distance };
}

// Les vues fixes ne dépendent jamais de la présence d'un athlète à suivre.
export function fixedRaceCamera(mode, focus, areas, aspect, fov) {
  const bounds = mode === 'overview' ? areas.overview
    : mode === 'stadium' ? (focus === 'range' ? areas.range : focus === 'penalty' ? areas.penalty : areas.stadium)
    : null;
  if (!bounds || bounds.isEmpty()) return null;
  const direction = new Vector3(16, 23, 35);
  if (mode === 'stadium') {
    // La caméra regarde les cibles depuis le dos des tireurs, quel que soit
    // l'axe du stade sur le circuit, en conservant une vue rasante.
    direction.copy(areas.shootingDirection || new Vector3(0, 0, -1));
    direction.y = 0;
    direction.normalize().multiplyScalar(-1);
    direction.y = 0.38;
  }
  return fitRaceCamera(bounds, aspect, fov, direction);
}
