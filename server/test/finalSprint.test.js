import assert from 'node:assert/strict';
import { RaceSim } from '../engine/race.js';
import { generateCourse } from '../engine/course.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';

function make(type = 'sprint') {
  const course = generateCourse(createRng(1), type, 'rouleur');
  const entrants = Array.from({ length: type === 'relay' ? 4 : 1 }, (_, leg) => ({
    key: `a:${leg}`, athleteId: `a${leg}`, teamId: 't', leg,
    attrs: Object.fromEntries(PURE_ATTRS.map((attr) => [attr, 60])),
    hidden: {}, character: [], form: 50, fatigue: 0, confShort: 50, morale: 50,
  }));
  return new RaceSim({ race: { type }, course, entrants, rng: createRng(2) });
}
const flat = { grad: 0 };
function advantage(sim, runner, effort) {
  runner.attrs.sprint = 20;
  const slow = sim.computeSpeed(runner, flat, effort);
  runner.attrs.sprint = 90;
  return sim.computeSpeed(runner, flat, effort) / slow - 1;
}
for (const type of ['sprint', 'pursuit', 'individual', 'mass', 'relay']) {
  const sim = make(type), r = sim.runners.at(-1);
  r.nextStopIdx = r.stops.length;
  r.dist = sim.total - 201;
  assert.equal(advantage(sim, r, 1), 0, `${type} : pas de bonus avant les 200 derniers mètres`);
  r.dist = sim.total - 200;
  assert.equal(advantage(sim, r, 1), 0, 'entrée progressive sans saut de vitesse');
  r.dist = sim.total - 150;
  const early = advantage(sim, r, 1);
  assert(early > 0, `${type} : le sprint distingue les athlètes après le dernier tir`);
  r.dist = sim.total - 50;
  const full = advantage(sim, r, 1), half = advantage(sim, r, .5);
  assert(full > early && full > half && half > 0, 'bonus progressif et dépendant de l’effort effectif');
  r.nextStopIdx--;
  assert.equal(advantage(sim, r, 1), 0, 'aucun bonus tant qu’un tir reste à effectuer');
  r.nextStopIdx++;
  for (const flag of ['inRange', 'inPenalty']) {
    r[flag] = true;
    assert.equal(advantage(sim, r, 1), 0, `pas de sprint pendant ${flag}`);
    r[flag] = false;
  }
  r.rangeExitDist = r.dist + 10;
  assert.equal(advantage(sim, r, 1), 0, 'attendre la sortie du pas de tir');
  r.rangeExitDist = null;
  r.shortEnergy = 0;
  sim.setEffort(r.athleteId, { min: 40, max: 100 });
  const effective = sim.limitEffort(r, sim.manualPackEffort(r, flat), sim.t);
  assert(effective <= .5, 'le sprint ne contourne pas le plafond d’effort sans énergie courte');
  assert(advantage(sim, r, effective) < full);
  if (type === 'relay') {
    const first = sim.runners[0]; first.dist = first.legEnd - 50; first.nextStopIdx = first.stops.length;
    assert.equal(advantage(sim, first, 1), 0, 'pas de bonus final à la transmission du relais');
  }
}
console.log('✓ Sprint final : 200 m après le dernier tir, effort, énergie et dernier relayeur');
