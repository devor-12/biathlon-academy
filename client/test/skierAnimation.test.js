import assert from 'node:assert/strict';
import * as THREE from 'three';
import { skierPose, createArticulatedSkier, animateArticulatedSkier } from '../src/skierAnimation.js';

const rig = createArticulatedSkier(new THREE.MeshStandardMaterial({ color: '#2563eb' }));
for (const [pose, grade, speed, technique] of [
  ['ski', 0, 6, 'skate-2'], ['ski', 7, 4, 'skate-1'],
  ['ski', -6, 9, 'downhill'], ['ski', 0, 0, 'idle'],
  ['standing', 0, 0, 'standing'], ['prone', 0, 0, 'prone'],
]) {
  for (let frame = 0; frame < 60; frame++) animateArticulatedSkier(rig, { pose, grade, speed, turn: 0.25, rate: 2.5, flash: true }, 1 / 60);
  assert.equal(rig.group.userData.technique, technique);
  rig.group.updateMatrixWorld(true);
  rig.group.traverse((object) => assert(object.matrixWorld.elements.every(Number.isFinite), `transformée invalide : ${technique}`));
  assert.equal(rig.sides[0].pole.visible, pose === 'ski');
  assert.equal(rig.flash.visible, pose !== 'ski');
  for (const side of rig.sides) assert(side.ski.position.y >= 0.049, 'les skis restent au-dessus de la neige');
}
const prone = skierPose({ pose: 'prone' }), standing = skierPose({ pose: 'standing' });
assert(prone.head[1] < 0.7 && standing.head[1] > 2, 'deux positions de tir distinctes');
const left = skierPose({ phase: Math.PI / 2 }), right = skierPose({ phase: 3 * Math.PI / 2 });
assert(left.sides[1].foot[0] > right.sides[1].foot[0], 'transfert latéral du patinage');
const normal = skierPose({ phase: 0.5 }), climb = skierPose({ phase: 0.5, grade: 5 });
assert.notEqual(normal.sides[0].hand[2], climb.sides[0].hand[2], 'cadence de bâtons différente en 1 et 2 temps');
const tuck = skierPose({ grade: -6 });
assert(tuck.shoulder[1] < normal.shoulder[1], 'position aérodynamique en descente');
assert.notEqual(skierPose({ turn: 0.25 }).shoulder[0], skierPose({ turn: -0.25 }).shoulder[0]);

const phase = rig.phase, positions = rig.group.children.map((o) => o.position.toArray());
animateArticulatedSkier(rig, { pose: 'ski', speed: 8, rate: 40 }, 0);
assert.equal(rig.phase, phase);
assert.deepEqual(rig.group.children.map((o) => o.position.toArray()), positions, 'pause : aucune dérive des articulations');
const poseAtSpeed = (multiplier) => {
  const r = createArticulatedSkier(new THREE.MeshStandardMaterial());
  animateArticulatedSkier(r, { pose: 'ski', speed: 6, rate: multiplier * 2.5 }, 0.1);
  return r.phase;
};
assert.equal(poseAtSpeed(16), poseAtSpeed(1) * 16);
console.log('✓ Skieurs articulés : 1/2 temps, montée, descente, virages, tirs, transitions, pause et accélération');
