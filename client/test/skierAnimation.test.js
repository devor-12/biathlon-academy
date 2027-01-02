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
const phaseAfter = ({ multiplier = 1, effort = 0.7, frames = 60, pose = 'ski', speed = 6 } = {}) => {
  const r = createArticulatedSkier(new THREE.MeshStandardMaterial());
  for (let frame = 0; frame < frames; frame++) {
    animateArticulatedSkier(r, { pose, speed, effort, rate: multiplier }, 1 / frames);
  }
  return r.phase;
};
const normalPhase = phaseAfter();
const stepsPerSecond = normalPhase / Math.PI;
assert(stepsPerSecond > 1 && stepsPerSecond < 2.5, 'à ×1, cadence naturelle des deux appuis par cycle');
for (const multiplier of [2, 4, 8, 16]) {
  assert(Math.abs(phaseAfter({ multiplier }) - normalPhase * multiplier) < 1e-10, 'les gestes suivent le multiplicateur choisi');
}
assert(Math.abs(phaseAfter({ frames: 30 }) - phaseAfter({ frames: 120 })) < 1e-10, 'cadence indépendante du nombre d’images par seconde');
assert(phaseAfter({ effort: 1 }) > phaseAfter({ effort: 0.3 }) * 1.4, 'une attaque augmente nettement la cadence, même à vitesse égale');
for (const phase of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
  const easy = skierPose({ phase, effort: 0.3 });
  const attack = skierPose({ phase, effort: 1 });
  assert(Math.abs(attack.sides[0].foot[2]) >= Math.abs(easy.sides[0].foot[2]), 'appuis plus amples à fort effort');
  assert(Math.abs(attack.sides[0].hand[2] - 0.23) >= Math.abs(easy.sides[0].hand[2] - 0.23), 'poussée des bras plus ample à fort effort');
  assert(attack.shoulder[2] > easy.shoulder[2], 'buste plus engagé pendant une accélération');
}
assert.equal(phaseAfter({ pose: 'standing' }), 0, 'pas de patinage au tir');
assert.equal(phaseAfter({ speed: 0 }), 0, 'pas de patinage à l’arrêt');
assert.deepEqual(skierPose({ grade: -6, effort: 0.3 }), skierPose({ grade: -6, effort: 1 }), 'la descente conserve la position de glisse');
console.log('✓ Skieurs articulés : cadence naturelle, pas adaptés à l’effort, 1/2 temps, pentes, virages, tirs, pause et accélération');

const length = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
for (const grade of [0, 5, 15, 40, 100]) for (let i = 0; i < 80; i++) {
  const p = skierPose({ grade, phase: i * Math.PI / 20, effort: 1, turn: 0.3 });
  assert(Math.abs(length(p.hip, p.shoulder) - 0.8) < 1e-10, 'buste de longueur constante, même dans une forte montée');
  for (const side of p.sides) {
    assert(Math.abs(length(side.shoulder, side.elbow) - 0.45) < 1e-10);
    assert(Math.abs(length(side.elbow, side.hand) - 0.45) < 1e-10, 'les bras se plient sans s’étirer');
    assert(Math.abs(length(side.hand, side.poleTip) - 1.5) < 1e-10, 'bâtons de longueur constante');
    assert(side.poleTip[1] >= 0.069, 'les pointes ne traversent pas la neige');
  }
  animateArticulatedSkier(rig, { pose: 'ski', grade, speed: 5, effort: 1, rate: 1 }, 1 / 60);
  assert(Math.abs(rig.torso.scale.y - 0.8) < 1e-10, 'le lissage du mouvement conserve aussi la longueur du buste');
}
for (const grade of [0, 7]) {
  const frontPhase = grade ? Math.PI / 4 : Math.PI / 2;
  const planted = skierPose({ grade, phase: frontPhase, effort: 1 }).sides[0];
  const pushed = skierPose({ grade, phase: frontPhase * 3, effort: 1 }).sides[0];
  assert(planted.poleTip[2] > planted.hand[2] && planted.poleTip[2] > 1, 'planté des bâtons devant les chaussures');
  assert(pushed.poleTip[2] < pushed.hand[2] && pushed.hand[2] < 0, 'poussée terminée derrière le corps');
  assert(planted.poleTip[1] < 0.08 && pushed.poleTip[1] < 0.08, 'pointes au contact de la neige pendant la poussée');
}
console.log('✓ Buste et bras sans étirement, planté devant, poussée arrière et amplitude adaptée à l’effort');
