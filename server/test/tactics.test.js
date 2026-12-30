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

// Épuisement au milieu d'une accélération pour rester dans les skis :
// récupérer au minimum manuel, même si le coureur devant exige le maximum.
{
  const sim = pair();
  const [front, back] = sim.runners;
  sim.setEffort(front.athleteId, { min: 100, max: 100 });
  sim.setEffort(back.athleteId, { min: 30, max: 100 });
  front.speed = front.prevSpeed = 10;
  back.shortEnergy = 0.001;
  sim.step(0.5);
  assert.equal(back.effort, 0.3);
  assert(back.shortEnergy > 0);
}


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

// Des coureurs frais se relaient, puis le précédent meneur se remet dans les skis.
{
  const sim = pair();
  const [front, back] = sim.runners;
  front.energy = back.energy = 95;
  sim.step(0.5);
  assert.equal(front.tactic, 'pull');
  assert.equal(back.tactic, 'follow', 'pas d’attaque immédiate dans un groupe coopératif');
  let tookRelay = false, yielded = false, recoveredInDraft = false, swappedBack = false;
  for (let i = 0; i < 300; i++) {
    sim.step(0.5);
    tookRelay ||= back.tactic === 'takeRelay';
    yielded ||= front.tactic === 'yieldRelay';
    recoveredInDraft ||= back.dist > front.dist && front.draft > 0 && front.tactic === 'follow';
    swappedBack ||= recoveredInDraft && front.tactic === 'takeRelay';
    assert(front.tactic !== 'attack' && back.tactic !== 'attack', 'un groupe qui se relaie évite les attaques de non-collaboration');
    if (swappedBack) break;
  }
  assert(tookRelay && yielded && recoveredInDraft && swappedBack, 'relais et retour dans les skis dans les deux sens');
}

// Pas de volontaire : attendre quelques centaines de mètres avant d’attaquer.
function unwillingPair() {
  const sim = pair();
  sim.runners[0].energy = 95;
  sim.runners[1].energy = 25;
  return sim;
}
{
  const sim = unwillingPair();
  const [front] = sim.runners;
  const start = front.dist;
  sim.step(0.5);
  assert.equal(front.tactic, 'pull');
  for (let i = 0; i < 250 && front.tactic !== 'attack'; i++) {
    if (front.dist - start < 300) assert.notEqual(front.tactic, 'attack');
    sim.step(0.5);
  }
  assert.equal(front.tactic, 'attack');
  assert(front.dist - start >= 300);
  assert(front.effort >= 0.9 && front.effort <= 1);
  assert.equal(front.attackReason, 'uncooperative');
  front.shortEnergy = 41;
  sim.step(5);
  assert.notEqual(front.tactic, 'attack', 'abandon à 40 % même lors d’un grand pas de simulation');
  assert(front.effort <= 0.6 && front.shortEnergy >= 40);
  assert(front.nextAttackAt > sim.t, 'délai de récupération avant une autre attaque');
}

// Une attaque réussie n’épuise pas inutilement le coureur après la cassure.
{
  const sim = unwillingPair();
  const [front, back] = sim.runners;
  sim.step(0.5);
  front.pullStartDist = front.dist - 310;
  sim.step(0.5);
  assert.equal(front.tactic, 'attack');
  back.dist = front.dist - 45;
  sim.step(0.5);
  assert.notEqual(front.tactic, 'attack');
  assert.equal(front.attackReason, null);
}

// Les athlètes contrôlés par un joueur ne se portent pas volontaires automatiquement.
{
  const sim = unwillingPair();
  const [front, back] = sim.runners;
  back.playerControlled = true;
  back.energy = 95;
  sim.step(0.5);
  front.pullStartDist = front.dist - 310;
  sim.step(0.5);
  assert.notEqual(back.tactic, 'takeRelay');
  assert.equal(front.tactic, 'attack');
}

// Les groupes se séparent au-delà de l’aspiration, sans conserver l’attente d’un ancien relais.
{
  const sim = unwillingPair();
  const [front, back] = sim.runners;
  sim.step(0.5);
  front.pullStartDist = front.dist - 250;
  back.dist = front.dist - 200;
  sim.step(0.5);
  assert.equal(front.pullStartDist, null);
  back.dist = front.dist - 5;
  sim.step(0.5);
  assert.notEqual(front.tactic, 'attack');
  assert(front.dist - front.pullStartDist < 10);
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

// Le minimum s’applique hors aspiration, même si un skieur est visible devant.
for (const gap of [0, 0.3, 25, 25.1, 45, 80, 100]) {
  const sim = pair();
  const [front, back] = sim.runners;
  front.dist = back.dist + gap;
  sim.setEffort(front.athleteId, 90);
  sim.setEffort(back.athleteId, { min: 45, max: 95 });
  sim.step(0.5);
  assert.equal(back.effort, 0.45, `hors aspiration à ${gap} m : le maximum ne provoque aucune poursuite`);
}
{
  const sim = pair();
  const [front, back] = sim.runners;
  sim.setEffort(front.athleteId, 90);
  sim.setEffort(back.athleteId, { min: 45, max: 95 });
  sim.step(0.5);
  assert(back.draft > 0 && back.effort > 0.45 && back.effort <= 0.95, 'la plage min/max est utilisée dans les skis');
  front.dist = back.dist + 40;
  sim.step(0.5);
  assert.equal(back.effort, 0.45, 'retour immédiat au minimum à la sortie de l’aspiration');
}
// Même contrat pour une plage reçue en course à départs échelonnés ; un curseur unique reste fixe.
{
  const sim = new RaceSim({ race: { type: 'sprint' }, course, entrants: [entrant('a')], rng: createRng(1) });
  sim.setEffort('a', { min: 45, max: 95 });
  sim.step(0.5);
  assert.equal(sim.runners[0].effort, 0.45);
  sim.setEffort('a', 80);
  sim.step(0.5);
  assert.equal(sim.runners[0].effort, 0.8);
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
console.log('✓ Effort minimum hors aspiration, relais coopératifs, attaques sans collaboration et abandon à 40 %');
