import assert from 'node:assert/strict';
import { createWindField, relativeWind, shootingWindPenalty } from '../../shared/wind.js';
import { courseHeadings } from '../../shared/courseHeading.js';
import { RaceSim } from '../engine/race.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS } from '../engine/data.js';

const close = (a, b) => assert(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);
const direction = (vector) => ((Math.atan2(vector[0], -vector[1]) * 180 / Math.PI) + 360) % 360;
const wind = { speed: 5, dir: 30 }, field = createWindField(wind, 'test');
close(field(0).speed, wind.speed); close(field(0).dir, wind.dir);
const weather = Array.from({ length: 2401 }, (_, t) => field(t));
assert(weather.some((w) => w.speed > 5.2) && weather.some((w) => w.speed < 4.8));
assert(weather.some((w) => Math.abs(w.dir - wind.dir) > 30));
assert(weather.every((w) => w.speed >= 0 && w.speed <= 14 && w.dir >= 0 && w.dir < 360));
for (let t = 1; t < weather.length; t++) assert(Math.abs(weather[t].speed - weather[t - 1].speed) < 0.1, 'variations continues');
assert.deepEqual(field(123.4), createWindField(wind, 'test')(123.4));
assert.deepEqual(createWindField({ ...wind, variable: false })(999), wind);
assert.equal(createWindField({ speed: 0, dir: 0 })(500).speed, 0);
close(relativeWind({ speed: 5, dir: 0 }, [0, -1]).head, 5);
close(relativeWind({ speed: 5, dir: 0 }, [0, 1]).head, -5);
close(relativeWind({ speed: 5, dir: 0 }, [1, 0]).cross, 5);
close(relativeWind({ speed: 5, dir: 0 }, [0, -1]).angle, 0);
close(relativeWind({ speed: 5, dir: 90 }, [0, -1]).angle, 90);
close(relativeWind({ speed: 5, dir: 270 }, [0, -1]).angle, -90);
assert.equal(relativeWind({ speed: 5, dir: 90 }, [0, -1]).label, 'Vent de droite');
assert.equal(relativeWind({ speed: 5, dir: 270 }, [0, -1]).label, 'Vent de gauche');
assert.equal(relativeWind({ speed: 0, dir: 90 }, [0, -1]).label, 'Vent calme');

const course = {
  total: 12000, lapLen: 6000, lapCount: 2, venue: 'Oberhof', kind: 'rouleur',
  wind: { speed: 0, dir: 0, variable: false },
  segments: [{ start: 0, len: 12000, grad: 0, kind: 'flat', lap: 0 }],
};
function make(weather = course.wind, playerControlled = false) {
  return new RaceSim({ race: { type: 'mass' }, course: { ...course, wind: weather }, entrants: [{
    key: 'a', athleteId: 'a', teamId: 't', attrs: Object.fromEntries(PURE_ATTRS.map((a) => [a, 50])),
    hidden: {}, character: [], form: 50, fatigue: 0, confShort: 50, morale: 50, playerControlled,
  }], rng: createRng(1) });
}
// Le même vent devient de face ou de dos en suivant les virages du circuit.
{
  const sim = make(), r = sim.runners[0], axis = sim.headings.tangentAt(0);
  const opposite = Array.from({ length: 600 }, (_, i) => i * 10).find((d) => {
    const tangent = sim.headings.tangentAt(d);
    return axis[0] * tangent[0] + axis[1] * tangent[1] < -0.98;
  });
  assert(opposite != null);
  r.legEnd = 120000; r.noise = 0;
  sim.wind = { speed: 6, dir: direction(axis) };
  const headSpeed = sim.computeSpeed(r, { grad: 0 });
  r.draft = 1;
  assert(sim.computeSpeed(r, { grad: 0 }) > headSpeed, 'les skis du concurrent protègent du vent de face');
  r.draft = 0;
  r.dist = opposite;
  const tailSpeed = sim.computeSpeed(r, { grad: 0 });
  assert(tailSpeed > headSpeed * 1.1);
  close(sim.headings.tangentAt(300)[0], sim.headings.tangentAt(6300)[0]);
}
const rangeAxis = courseHeadings(course).rangeDirection;
// L'intérêt des skis varie avec le vent, à effort et attributs identiques.
{
  const sim = make(), r = sim.runners[0], axis = sim.headings.tangentAt(0);
  r.effort = 0.8; r.noise = 0;
  const gains = [[0, 0], [6, direction(axis)], [6, direction(axis) + 180], [6, direction(axis) + 90]].map(([speed, dir]) => {
    sim.wind = { speed, dir }; r.draft = 0;
    const soloSpeed = sim.computeSpeed(r, { grad: 0 }), soloDrain = sim.skiEnergyDrain(r, { grad: 0 });
    r.draft = 1;
    return { speed: sim.computeSpeed(r, { grad: 0 }) / soloSpeed - 1,
      saving: 1 - sim.skiEnergyDrain(r, { grad: 0 }) / soloDrain };
  });
  const [calm, head, tail, cross] = gains;
  assert(head.speed > calm.speed && calm.speed > tail.speed && calm.speed > cross.speed);
  assert(head.saving > calm.saving && calm.saving > tail.saving && calm.saving > cross.saving);
  assert(gains.every((g) => g.saving > 0 && g.saving < 1));
}
const crosswind = { speed: 9, dir: direction([rangeAxis[1], -rangeAxis[0]]), variable: false };
const stop = { start: 0, end: 100, shoot: 'standing', lap: 0 };
{
  const calm = make(), windy = make(crosswind);
  assert(windy.shootRapidity(windy.runners[0], 'standing') < calm.shootRapidity(calm.runners[0], 'standing'));
  assert.equal(windy.shootRapidity(windy.runners[0], 'standing'), windy.shootRapidity(windy.runners[0], 'prone'), 'même perte de précision liée à la force du vent dans les deux positions');
  calm.rng = windy.rng = () => 0.4;
  const fast = calm.enterRange(calm.runners[0], stop), slow = windy.enterRange(windy.runners[0], stop);
  assert(slow.shootDur > fast.shootDur, 'les IA ralentissent leur tir par vent gênant');
  windy.setShootSpeed('a', 100);
  assert.equal(windy.shootRapidity(windy.runners[0], 'standing'), 100, 'la consigne manuelle reste prioritaire');
  const human = make(crosswind, true);
  assert.equal(human.shootRapidity(human.runners[0], 'standing'), 50);
}
{
  const calm = make(undefined, true), windy = make(crosswind, true);
  calm.rng = windy.rng = () => 0.4;
  const a = calm.enterRange(calm.runners[0], stop), b = windy.enterRange(windy.runners[0], stop);
  assert(b.misses > a.misses, 'le vent dégrade la précision à cadence égale');
  close(shootingWindPenalty(crosswind), .27);
  const changing = make(undefined, true);
  changing.rng = () => 0.4;
  changing.windAt = (t) => t < 15 ? { speed: 0, dir: 0 } : crosswind;
  const shots = changing.enterRange(changing.runners[0], stop);
  assert.equal(shots.hits[0], 1);
  assert(shots.hits.slice(1).some((hit) => hit === 0), 'la météo est évaluée à chaque balle');
}
{
  const a = make(wind), b = make(wind);
  const original = structuredClone(a.course.wind);
  for (let i = 0; i < 20; i++) a.step(0.5);
  b.step(10);
  assert.deepEqual(a.snapshot(false).wind, b.snapshot(false).wind, 'météo indépendante du découpage de simulation');
  assert.deepEqual(a.course.wind, original, 'les conditions initiales enregistrées restent intactes');
  assert.deepEqual(a.snapshot(false).wind, a.snapshot(false).wind, 'lecture sans avancer le temps');
}
console.log('✓ Vent fixe au circuit, direction et force variables, précision à chaque balle et cadence IA adaptée');
