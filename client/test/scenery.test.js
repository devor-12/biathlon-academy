import assert from 'node:assert/strict';
import { sceneryPositionIsClear } from '../src/sceneryClearance.js';
const paths = [
  { points: [[0, 0], [100, 0], [100, 20], [0, 20]], halfWidth: 6.5 },
  { points: [[40, 0], [40, -20], [60, -20]], halfWidth: 2.8 },
  { points: [[60, -20], [80, -40], [60, -60], [40, -40], [60, -20]], halfWidth: 3.35 },
];
assert(!sceneryPositionIsClear(50, 8, 1.5, paths), 'couronne sur la piste malgré le tronc extérieur');
assert(!sceneryPositionIsClear(50, 12, 1.5, paths), 'arbre débordant sur la portion voisine dans une épingle');
assert(!sceneryPositionIsClear(41, -15, 1.5, paths), 'accès au pas de tir dégagé');
assert(!sceneryPositionIsClear(70, -30, 1.5, paths), 'boucle de pénalité dégagée');
assert(!sceneryPositionIsClear(-20, -20, 1.5, paths, [{ x: -20, z: -20, radius: 5 }]), 'tapis dégagés');
assert(sceneryPositionIsClear(-20, 50, 1.5, paths), 'les arbres éloignés restent autorisés');
console.log('✓ Arbres et couronnes hors des pistes, des accès, des tapis et de la boucle de pénalité');
