import assert from 'node:assert/strict';
import { RaceSim } from '../engine/race.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';

const course = {
  total: 12000, lapLen: 12000, lapCount: 1, kind: 'rouleur', wind: { speed: 0, dir: 0 },
  segments: [{ start: 0, len: 12000, grad: 0, kind: 'flat', lap: 0 }],
};
const entrant = (id) => ({
  key: id, athleteId: id, teamId: id, leg: 0,
  attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, 65])), hidden: {}, character: [],
  form: 50, fatigue: 0, confShort: 50, morale: 50,
});
function pair() {
  const sim = new RaceSim({ race: { type: 'mass' }, course, entrants: ['front', 'back'].map(entrant), rng: createRng(1) });
  sim.t = 200;
  sim.runners[0].dist = 4005;
  sim.runners[1].dist = 4000;
  return sim;
}
const seg = course.segments[0];

// Une minute derrière un skieur à allure modérée : écart tenu et énergie récupérée.
{
  const sim = pair();
  const [front, back] = sim.runners;
  sim.setEffort(front.athleteId, { min: 60, max: 60 });
  back.energy = 45;
  back.shortEnergy = 45;
  for (let i = 0; i < 120; i++) sim.step(0.5);
  assert(back.energy < 45);
  assert(back.shortEnergy > 45);
  assert(front.dist - back.dist > 3 && front.dist - back.dist < 7);
  assert.equal(back.tactic, 'follow');
  assert(back.effort < front.effort);
  const draft = back.draft;
  back.draft = 0;
  assert(sim.skiEnergyDrain(back, seg) > 0, 'pas de récupération gratuite en solitaire');
  back.draft = draft;
  back.effort = 1;
  assert(sim.skiEnergyDrain(back, seg) > 0, 'un effort maximal consomme même dans les skis');
}

// Un coureur disposant de réserves attaque, dépense son énergie et se rapproche.
{
  const sim = pair();
  const [front, back] = sim.runners;
  sim.setEffort(front.athleteId, { min: 60, max: 60 });
  back.energy = 95;
  sim.step(0.5);
  assert.equal(back.tactic, 'attack');
  const until = back.tacticUntil;
  const cooldown = back.nextAttackAt;
  for (let i = 0; i < 30; i++) sim.step(0.5);
  assert(back.dist > front.dist, 'attaque et dépassement du skieur devant');
  assert(back.energy < 95);
  assert.equal(back.tactic, 'attack', 'attaque maintenue sur plusieurs ticks');
  sim.t = until + 0.1;
  sim.autoEffort(back, seg);
  assert.notEqual(back.tactic, 'attack');
  assert.equal(back.nextAttackAt, cooldown);
  assert(cooldown > sim.t);
}

// Le coureur de tête accélère aussi lorsqu'un rival est dans ses skis.
{
  const sim = pair();
  const [front, back] = sim.runners;
  front.energy = 95;
  back.energy = 25;
  for (let i = 0; i < 30; i++) sim.step(0.5);
  assert.equal(front.tactic, 'attack');
  assert(front.dist - back.dist > 8);
  assert.notEqual(back.tactic, 'attack', 'un coureur sans réserves ne lance pas une attaque');
}

// Une petite cassure est comblée ; un adversaire trop loin n'entraîne pas une poursuite coûteuse.
{
  const sim = pair();
  const [front, back] = sim.runners;
  back.energy = 55;
  front.dist = back.dist + 45;
  sim.setEffort(front.athleteId, { min: 65, max: 65 });
  sim.step(0.5);
  assert.equal(back.tactic, 'bridge');
  front.dist = back.dist + 200;
  sim.step(0.5);
  assert.equal(back.tactic, 'pace');
}

// Les consignes manuelles restent prioritaires, y compris face à une occasion d'attaque.
{
  const sim = pair();
  const [, back] = sim.runners;
  back.energy = 100;
  sim.setEffort(back.athleteId, { min: 40, max: 50 });
  for (let i = 0; i < 10; i++) sim.step(0.5);
  assert(back.effort >= 0.4 && back.effort <= 0.5);
  assert.equal(back.tactic, 'manual');
}

// La décision dépend de sa propre réserve et de l'allure visible, sans lire les réserves du rival.
{
  const sim = pair();
  const [front, back] = sim.runners;
  back.ahead = front; back.aheadGap = 5; back.draft = 1; back.energy = 45;
  front.prevSpeed = 5.5;
  const before = sim.autoEffort(back, seg);
  front.energy = 1; front.fatigue = 99;
  assert.equal(sim.autoEffort(back, seg), before);
}
console.log('✓ Suivi, récupération en aspiration, attaques, décrochage, cooldown et commandes manuelles');
