import assert from 'node:assert/strict';
import { RaceSim } from '../engine/race.js';
import { generateCourse } from '../engine/course.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';
for (const type of ['sprint', 'individual']) {
  const sim = new RaceSim({ race: { type }, course: generateCourse(createRng(4), type, 'rouleur'),
    entrants: ['a', 'b', 'c'].map((key, index) => ({ key, athleteId: key, teamId: key, leg: 0, name: key, startAt: index * 30,
      attrs: Object.fromEntries(PURE_ATTRS.map((attr) => [attr, 60])), hidden: {}, character: [], form: 60, fatigue: 0, morale: 60, confShort: 50 })), rng: createRng(8) });
  const [a, b, c] = sim.runners;
  assert.deepEqual([...sim.computeRanks().values()], [0, 0, 0], 'aucun rang projeté avant le premier passage');
  const passage = (id, elapsed) => ({ id, point: id, lap: 1, laps: 3, leg: 0, dist: id * 500, elapsed });
  a.timingPassages.push(passage(1, 100));
  assert.equal(sim.computeRanks().get('a'), 1);
  b.timingPassages.push(passage(1, 90));
  assert.equal(sim.computeRanks().get('a'), 2, 'le rang évolue quand un meilleur chrono passe à la même cellule');
  assert.equal(sim.computeRanks().get('b'), 1);
  a.dist = 3000; a.avgSpeed = 100; b.dist = 600; b.avgSpeed = 1;
  assert.equal(sim.computeRanks().get('a'), 2, 'l’avancée sur la piste et la vitesse ne changent pas le rang mesuré');
  a.timingPassages.push(passage(2, 170));
  assert.equal(sim.snapshot(false).r[0][8], 1, 'passer à la place du nouvel intermédiaire');
  assert.equal(sim.computeRanks().get('c'), 0);
  a.finished = b.finished = true; a.finishTime = 500; b.finishTime = 520; a.timePenalty = 60;
  assert.equal(sim.computeRanks().get('b'), 1, 'à l’arrivée, classer les temps finaux corrigés des pénalités');
  assert.equal(sim.computeRanks().get('a'), 2);
  a.startAt = 30; a.finishTime = 530; a.timePenalty = 0; b.startAt = 0; b.finishTime = 500;
  assert.equal(sim.computeRanks().get('b'), 1, 'départager les temps identiques comme dans les résultats finaux');
}
console.log('✓ Sprint et individuel : rang au dernier pointage, sans projection, puis classement final au chrono');
