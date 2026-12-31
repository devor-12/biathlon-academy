import assert from 'node:assert/strict';
import { RaceSim } from '../engine/race.js';
import { generateCourse } from '../engine/course.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';

function make(type = 'relay', spareHits = []) {
  const course = generateCourse(createRng(7), type, 'rouleur');
  course.wind = { speed: 0, dir: 0, variable: false };
  const sim = new RaceSim({ race: { type }, course, entrants: Array.from({ length: type === 'relay' ? 4 : 1 }, (_, leg) => ({
    leg, key: leg ? `a${leg}` : 'a', athleteId: 'a', teamId: 't', name: 'Test', attrs: Object.fromEntries(PURE_ATTRS.map((a) => [a, 50])),
    hidden: {}, character: [], form: 50, fatigue: 0, confShort: 50, morale: 50, playerControlled: true,
  })), rng: createRng(1) });
  // 5 premiers tirages pour les balles, puis bruit des horaires (3+4), puis pioches.
  const rolls = [0.99, 0.1, 0.99, 0.1, 0.99, ...Array(7).fill(0.5), ...spareHits.map((hit) => hit ? 0.1 : 0.99)];
  sim.rng = () => rolls.shift() ?? 0.5;
  const r = sim.runners[0];
  const stop = sim.stops[0];
  r.dist = stop.start; r.nextStopIdx = 1;
  return { sim, r, stop };
}
{
  const { sim, r, stop } = make('relay', [1, 1, 1]);
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.hits.length, 8);
  assert.equal(event.sparesUsed, 3);
  assert.equal(event.sparesAllowed, 3);
  assert.equal(sim.snapshot(false).shooting[r.key].sparesAllowed, 3);
  assert.deepEqual(event.targets, [0, 1, 2, 3, 4, 0, 2, 4]);
  assert.equal(event.misses, 0);
  assert.equal(r.pendingPenalty, 0);
  assert(event.reloadsAt.every((reload, i) => reload.end - reload.start >= 3.5
    && event.shotsAt[5 + i] > reload.end && reload.start >= event.shotsAt[4 + i] - 0.01));
  assert.equal(r.misses, 0);
  sim.step(r.shootTime + 1);
  assert.equal(r.spares, 3);
  assert(!r.inPenalty && !sim.pendingEvents.some((e) => e.type === 'penalty'));
}
{
  const { sim, r, stop } = make('relay', [1, 0, 0]);
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.misses, 2);
  assert.deepEqual(event.targets.slice(5), [0, 2, 2], 'on continue à viser une cible encore debout');
  assert.equal(sim.snapshot(false).r[0][7], 0, 'aucune faute future dans le compteur global');
  sim.step(r.shootTime - 0.1);
  assert.equal(r.misses, 0);
  sim.step(0.2);
  assert.equal(r.misses, 2);
  sim.step(30);
  const penalty = sim.pendingEvents.find((e) => e.type === 'penalty');
  assert(penalty && penalty.distance === 300 && penalty.loops === 2);
}
{
  const { sim, r, stop } = make('relay', [1, 1, 1]);
  sim.rng = () => 0.1;
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.hits.length, 5);
  assert.equal(event.sparesUsed, 0);
  assert.equal(event.reloadsAt.length, 0);
}
{
  const { sim, r, stop } = make('relay');
  const rolls = [0.99, 0.1, 0.1, 0.1, 0.1, ...Array(7).fill(0.5), 0.1];
  sim.rng = () => rolls.shift() ?? 0.1;
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.sparesUsed, 1, 'arrêter les pioches dès que les cinq cibles sont tombées');
  assert.equal(event.hits.length, 6);
  assert.equal(event.misses, 0);
}
{
  const { sim, r, stop } = make('individual');
  sim.rng = () => 0.99;
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.misses, 5);
  assert.equal(r.rangeTotal, r.shootTime);
  assert(r.rangeTotal < 60);
  assert.equal(r.timePenalty, 0);
  sim.step(r.shootTime - 0.1);
  assert.equal(r.misses, 0);
  sim.step(0.2);
  assert.equal(r.misses, 5);
  assert.equal(r.timePenalty, 300);
  const before = r.dist;
  sim.step(5);
  assert(r.dist > before && !r.inRange && !r.inPenalty, 'repart immédiatement après le tir');
  const rawTime = sim.t - r.startAt;
  assert(Math.abs(sim.displayTime(r) - rawTime - 300) < 0.11);
  assert.equal(sim.snapshot(false).timePenalties.a, 300);
  r.nextTimingIndex = 0;
  const point = sim.timingStops[0];
  sim.recordTimingPassages(r, point.dist - 1, point.dist + 1, 100, 2);
  assert.equal(r.timingPassages.at(-1).elapsed, 401, 'pointages avec pénalité incluse');
  r.finished = true; r.finishTime = 500;
  assert.equal(sim.results().individuals[0].time, 800);
  assert.equal(sim.results().individuals[0].timePenalty, 300);
  sim.runners.push({ ...r, key: 'b', athleteId: 'b', index: 1, finishTime: 700, timePenalty: 0, splits: [], timingPassages: [] });
  assert.equal(sim.computeRanks().get('b'), 1, 'classement sur le temps corrigé, pas l’ordre d’arrivée physique');
  const results = sim.results().individuals;
  assert.equal(results[0].athleteId, 'b');
  assert.equal(results[1].gap, 100);
}
{
  const { sim, r, stop } = make('sprint');
  sim.rng = () => 0.99;
  const event = sim.enterRange(r, stop, 0);
  assert.equal(event.hits.length, 5);
  assert.equal(event.sparesUsed, 0);
  sim.step(r.shootTime + 30);
  assert.equal(r.timePenalty, 0);
  assert(sim.pendingEvents.some((e) => e.type === 'penalty' && e.distance === 750));
}
console.log('✓ Relais : pioches et rechargements ; fautes après le tir ; Individuel : pénalités au chrono sans arrêt');
