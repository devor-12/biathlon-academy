import assert from 'node:assert/strict';
import { advanceShortEnergy, shortEnergyRate, shortEnergyAccuracyPenalty } from '../engine/energy.js';
import { RaceSim } from '../engine/race.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';
import { generateAthlete, developWeekly, applyStageParticipation } from '../engine/athletes.js';

// Seuil neutre, récupération linéaire et coût qui augmente plus vite que l'effort.
assert.equal(shortEnergyRate(0.7), 0);
assert(Math.abs(shortEnergyRate(0.5) - 2 * shortEnergyRate(0.6)) < 1e-10);
assert(-shortEnergyRate(1) > 4 * -shortEnergyRate(0.85));
assert(advanceShortEnergy(100, 1, 30) === 0, 'un effort maximal vide la réserve en moins de 30 secondes');
assert(advanceShortEnergy(60, 0.6, 10) - 60 > advanceShortEnergy(20, 0.6, 10) - 20);
assert(advanceShortEnergy(0, 0, 30, true) >= 90, 'récupération rapide sur le tapis');
// Une intégration longue ou découpée donne la même récupération à travers le seuil de 50 %.
const split = advanceShortEnergy(advanceShortEnergy(45, 0.5, 15), 0.5, 15);
assert(Math.abs(split - advanceShortEnergy(45, 0.5, 30)) < 1e-9);
assert(shortEnergyAccuracyPenalty(10) > shortEnergyAccuracyPenalty(70));
assert.equal(shortEnergyAccuracyPenalty(100), 0);

const course = {
  total: 12000, lapLen: 12000, lapCount: 1, kind: 'rouleur', wind: { speed: 0, dir: 0 },
  segments: [{ start: 0, len: 12000, grad: 0, kind: 'flat', lap: 0 }],
};
function make(type = 'mass', grade = 0) {
  return new RaceSim({ race: { type }, course: { ...course, segments: [{ ...course.segments[0], grad: grade }] }, entrants: [{
    key: 'a', athleteId: 'a', teamId: 't', attrs: Object.fromEntries(PURE_ATTRS.map((a) => [a, 50])),
    hidden: {}, character: [], form: 50, fatigue: 0, confShort: 50, morale: 50,
  }], rng: createRng(1) });
}
// Calibration à 80 % d'effort, hors sprint final et sans modificateur d'état.
{
  const sim = make(), r = sim.runners[0];
  for (const [rating, expected] of [[50, 19], [70, 23], [90, 27]]) {
    r.attrs.speed = rating;
    assert(Math.abs(sim.computeSpeed(r, { grad: 0 }, 0.8) * 3.6 - expected) < 1e-10);
    assert(sim.computeSpeed(r, { grad: 0 }, 0.7) * 3.6 < expected, 'un effort réduit diminue la vitesse');
    assert(sim.computeSpeed(r, { grad: 0 }, 1) * 3.6 > expected, 'un effort maximal dépasse la vitesse de référence');
  }
}
// La vitesse distingue beaucoup moins les skieurs dans une forte descente,
// sans modifier son effet sur le plat et sans neutraliser l'effort.
{
  const sim = make(), r = sim.runners[0];
  const at = (speed, grade, effort = 0.7) => {
    r.attrs.speed = speed;
    return sim.computeSpeed(r, { grad: grade }, effort);
  };
  const gap = (grade) => at(95, grade) / at(45, grade) - 1;
  const flatGap = gap(0);
  assert(flatGap > 0.25, 'la note de vitesse reste déterminante sur le plat');
  assert(gap(-1) < flatGap && gap(-5) < gap(-1) && gap(-10) < gap(-5));
  assert(gap(-5) < flatGap / 3, 'écart relatif réduit de plus des deux tiers à −5 %');
  assert(Math.abs(gap(5) - flatGap) < 1e-10, 'pas de changement de pondération en montée');
  assert(at(60, -5) > at(60, 0), 'la descente accélère toujours la glisse');
  for (const speed of [45, 60, 95]) {
    assert(at(speed, -0.5) > at(speed, 0) && at(speed, -1) > at(speed, -0.5), 'même une faible descente accélère la glisse');
  }
  assert(at(60, -5, 1) > at(60, -5, 0.5), 'le curseur d’effort influence encore la vitesse');
}
// La pente réduit progressivement le coût des deux réserves. Les fortes
// descentes rendent de l'énergie à effort modéré, sans dépasser 100 %.
{
  const states = [0, -1, -3, -5].map((grade) => {
    const sim = make('mass', grade), r = sim.runners[0];
    sim.setEffort('a', { min: 75, max: 75 });
    r.energy = 60; r.shortEnergy = 60;
    sim.step(20);
    return r;
  });
  for (let i = 1; i < states.length; i++) {
    assert(states[i].energy > states[i - 1].energy, 'économie longue croissante avec la descente');
    assert(states[i].shortEnergy > states[i - 1].shortEnergy, 'récupération courte croissante avec la descente');
  }
  assert(states[0].energy < 60 && states[0].shortEnergy < 60, 'sur le plat, les règles habituelles restent applicables');
  assert(states[3].energy > 60 && states[3].shortEnergy > 60, 'récupération des deux réserves en forte descente');
  const maximal = make('mass', -5), r = maximal.runners[0];
  maximal.setEffort('a', { min: 100, max: 100 });
  r.energy = 60; r.shortEnergy = 60;
  maximal.step(20);
  assert(r.energy < 60 && r.shortEnergy < 60, 'un effort maximal continue de coûter de l’énergie');
  const capped = make('mass', -5), full = capped.runners[0];
  capped.setEffort('a', { min: 50, max: 50 });
  full.energy = 99.999; full.shortEnergy = 99.999;
  capped.step(20);
  assert.equal(full.energy, 100); assert.equal(full.shortEnergy, 100);
  assert(shortEnergyRate(0.75, 4) < shortEnergyRate(0.75), 'coût renforcé au-delà de 70 % en montée');
  const low = advanceShortEnergy(20, 0.75, 10, false, -5);
  const high = advanceShortEnergy(60, 0.75, 10, false, -5);
  assert(Math.abs((low - 20) * 2 - (high - 60)) < 1e-9, 'la recharge reste plus lente sous 50 %');
}
// Seuil de recharge relevé en descente, recharge accélérée, surcoût exponentiel
// des efforts élevés en montée. Le plafonnement à vide reste intégré au moteur.
{
  assert(shortEnergyRate(0.8, -5) > 0 && shortEnergyRate(0.8, 0) < 0);
  assert(shortEnergyRate(0.85, -5) > 0 && shortEnergyRate(1, -5) < 0);
  assert(shortEnergyRate(0.6, -5) > shortEnergyRate(0.6, -2));
  assert(shortEnergyRate(0.6, -2) > shortEnergyRate(0.6, 0));
  assert.equal(shortEnergyRate(0.7, 5), 0);
  for (const effort of [0.75, 0.85, 1]) {
    assert(shortEnergyRate(effort, 2) < shortEnergyRate(effort, 0));
    assert(shortEnergyRate(effort, 5) < shortEnergyRate(effort, 2));
    assert(-shortEnergyRate(effort, 5) > -shortEnergyRate(effort, 0) * 3);
  }
  const downhill = make('mass', -5), flat = make(), uphill = make('mass', 5);
  for (const sim of [downhill, flat, uphill]) {
    sim.setEffort('a', { min: 80, max: 80 }); sim.runners[0].shortEnergy = 60; sim.step(10);
  }
  assert(downhill.runners[0].shortEnergy > 60 && flat.runners[0].shortEnergy < 60);
  assert(uphill.runners[0].shortEnergy < flat.runners[0].shortEnergy);
  const exhaustion = make('mass', 5), r = exhaustion.runners[0];
  exhaustion.setEffort('a', { min: 100, max: 100 }); r.shortEnergy = 3;
  exhaustion.step(5);
  assert(r.effort <= 0.5 && r.shortEnergy >= 0, 'la montée peut vider la réserve au milieu d’un tick');
  assert(Math.abs(r.skiTime - 5) < 1e-8, 'le temps de course restant est conservé après épuisement');
}
// À réserve courte vide, le minimum manuel prime sur un maximum demandé par l'aspiration.
for (const min of [30, 45, 50, 80]) {
  const sim = make(), r = sim.runners[0];
  sim.setEffort('a', { min, max: 100 });
  r.shortEnergy = 0;
  assert.equal(sim.limitEffort(r, 1, sim.t), Math.min(min / 100, 0.5));
  r.shortEnergy = 1;
  r.effort = 1;
  sim.useShortEnergy(r, 1, sim.t + 1);
  assert.equal(r.shortEnergy, 0);
  assert.equal(r.effort, Math.min(min / 100, 0.5), 'dès l’épuisement en cours de tick');
  r.shortEnergy = 0.1;
  assert.equal(sim.limitEffort(r, 1, sim.t + 0.5), Math.min(min / 100, 0.5), 'le minimum est conservé pendant le plafond de récupération');
}

for (const type of ['mass', 'sprint']) {
  const sim = make(type), r = sim.runners[0];
  sim.setEffort('a', { min: 100, max: 100 });
  r.shortEnergy = 0;
  sim.step(0.5);
  assert(r.effort <= 0.5, `${type} : la consigne manuelle respecte le plafond à vide`);
  assert(r.shortEnergy > 0);
  const energyBefore = r.energy;
  sim.setEffort('a', { min: 50, max: 50 });
  r.shortEnergy = 10;
  sim.step(20);
  assert(r.shortEnergy > 10 && r.energy < energyBefore, 'la courte remonte, la longue continue de baisser');
}
{
  const sim = make(), r = sim.runners[0];
  r.shortEnergy = 0;
  sim.step(0.5);
  assert(r.effort <= 0.5, 'le plafond vaut aussi pour les IA');
}
{
  const sim = make(), r = sim.runners[0];
  sim.setEffort('a', { min: 100, max: 100 });
  r.shortEnergy = 1;
  sim.step(10);
  assert(r.effort <= 0.5 && r.shortEnergy > 0, 'la réserve peut se vider au milieu d’un grand tick sans perdre le temps restant');
  assert(Math.abs(r.skiTime - 10) < 1e-8);
  const snap = sim.snapshot();
  assert.equal(snap.r[0][3], Math.round(r.energy * 10) / 10, 'ancienne colonne conservée pour l’énergie longue');
  assert(snap.energies.a.short > 0 && snap.energies.a.effortLimit === 50);
}
{
  const sim = make(), r = sim.runners[0];
  r.inPenalty = true; r.penaltyLeft = 100; r.penaltyTotal = 100; r.shortEnergy = 0;
  sim.step(0.5);
  assert(r.effort <= 0.5 && r.shortEnergy > 0, 'la pénalité respecte aussi la limite et la récupération');
}
{
  const full = make(), depleted = make();
  full.rng = depleted.rng = () => 0.45;
  full.runners[0].shortEnergy = 100;
  depleted.runners[0].shortEnergy = 0;
  const stop = { start: 0, end: 100, shoot: 'prone', lap: 0 };
  const a = full.enterRange(full.runners[0], stop, 0);
  const b = depleted.enterRange(depleted.runners[0], stop, 0);
  assert(b.misses > a.misses, 'à tirage identique, la réserve courte affecte la précision');
  const r = depleted.runners[0];
  r.energy = 40;
  depleted.step(5);
  assert(r.inRange && r.shortEnergy > 0 && r.energy === 40, 'au tir seule la courte se recharge');
}
// Vérifier les bornes sur une course complète, avec tirs, pénalités et descentes.
{
  const { generateCourse } = await import('../engine/course.js');
  const sim = make('sprint');
  const race = new RaceSim({ race: { type: 'sprint' }, course: generateCourse(createRng(5), 'sprint', 'rouleur'),
    entrants: [{ key: 'a', athleteId: 'a', teamId: 't', attrs: sim.runners[0].rawAttrs, hidden: {}, character: [],
      form: 50, fatigue: 0, confShort: 50, morale: 50 }], rng: createRng(9) });
  race.setEffort('a', { min: 100, max: 100 });
  for (let i = 0; i < 3000 && !race.done; i++) {
    race.step(2);
    const r = race.runners[0];
    assert(r.energy >= 0 && r.energy <= 100 && r.shortEnergy >= 0 && r.shortEnergy <= 100);
  }
  assert(race.done);
}
// Une semaine au club rend nettement plus de fraîcheur qu’un déplacement.
{
  const base = generateAthlete(createRng(4), { age: 26 });
  base.attrs.recovery = 50; base.fatigue = 60; base.character = [];
  const away = structuredClone(base), home = structuredClone(base), raced = structuredClone(base);
  for (const [a, didRace, traveled] of [[away, false, true], [home, false, false], [raced, true, true]]) {
    developWeekly(a, { rng: createRng(8), plan: { intensity: 1, focus: 'equilibre' }, raced: didRace, traveled });
  }
  assert(60 - raced.fatigue >= 14, 'récupération renforcée même avec une course');
  assert(60 - home.fatigue >= 22 && away.fatigue - home.fatigue >= 5.9);
  const before = home.fatigue;
  applyStageParticipation(home, { brought: false, raced: false, status: 'rotation' });
  assert(before - home.fatigue >= 7, 'bonus supplémentaire par étape passée au club');
}
console.log('✓ Énergies longue/courte, effort limité, précision du tir et récupération entre courses');
