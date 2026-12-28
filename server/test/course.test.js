import assert from 'node:assert/strict';
import { closeCourse, timingPoints, loopControlPoints } from '../../shared/course.js';
import { generateCourse } from '../engine/course.js';
import { RaceSim } from '../engine/race.js';
import { createRng } from '../engine/rng.js';
import { PURE_ATTRS, RACE_TYPES } from '../engine/data.js';

const entrant = (id, leg = 0, startAt = 0) => ({
  key: `${id}:${leg}`, athleteId: `${id}-${leg}`, teamId: id, name: id, leg, startAt,
  attrs: Object.fromEntries(PURE_ATTRS.map((a) => [a, 65])), hidden: {}, character: [],
  form: 60, fatigue: 0, confShort: 50, confLong: 50, morale: 50,
});

// Les parcours existants sont réparés sans modifier distances ni postes de tir.
const old = {
  total: 2400, lapLen: 2400, lapCount: 1,
  segments: [
    { start: 0, len: 800, grad: 4, elev: 0, kind: 'climb', lap: 0 },
    { start: 800, len: 600, grad: -2, elev: 32, kind: 'descent', lap: 0 },
    { start: 1400, len: 100, grad: 0.2, elev: 20, kind: 'range', shoot: 'prone', lap: 0 },
    { start: 1500, len: 900, grad: -1, elev: 20.2, kind: 'descent', lap: 0 },
  ],
};
const repaired = closeCourse(old);
assert.equal(repaired.segments.reduce((n, s) => n + s.len, 0), old.total);
assert.equal(repaired.segments.find((s) => s.kind === 'range').start, 1400);
assert.equal(old.segments[0].grad, 4);
for (const course of [repaired, closeCourse(repaired)]) {
  const end = course.segments.at(-1);
  assert(Math.abs(end.elev + end.len * end.grad / 100) < 1e-8);
  for (const [i, s] of course.segments.entries()) {
    if (i) {
      const prev = course.segments[i - 1];
      assert(Math.abs(s.elev - prev.elev - prev.len * prev.grad / 100) < 1e-8);
    }
    if (s.start < 150 || s.start + s.len > course.total - 150) assert.equal(s.grad, 0);
  }
}
assert.equal(timingPoints(repaired).length, 5);
assert.deepEqual(loopControlPoints(repaired), loopControlPoints(repaired));
assert.notDeepEqual(loopControlPoints({ ...repaired, kind: 'montagne' }), loopControlPoints({ ...repaired, kind: 'technicien' }));

// Le franchissement est interpolé, et l'écart ne dépend ni de la vitesse ni de la caméra.
const course = generateCourse(createRng(1), 'sprint', 'rouleur');
const sim = new RaceSim({ race: { type: 'sprint' }, course, entrants: [entrant('a'), entrant('b', 0, 20)], rng: createRng(2) });
assert.deepEqual(sim.computeGaps(), { 'a:0': null, 'b:0': null });
const first = sim.timingStops[0].dist;
sim.recordTimingPassages(sim.runners[0], 0, first, 0, 100);
sim.recordTimingPassages(sim.runners[1], 0, first, 20, 120);
assert.equal(sim.runners[1].timingPassages[0].elapsed, 120);
assert.deepEqual(sim.computeGaps(), { 'a:0': 0, 'b:0': 20 });
for (const r of sim.runners) { r.dist += 200; r.speed = 15; }
sim.t += 20;
assert.deepEqual(sim.computeGaps(), { 'a:0': 0, 'b:0': 20 });
sim.recordTimingPassages(sim.runners[0], first, first, 100, 0);
assert.equal(sim.runners[0].timingPassages.length, 1);
const second = sim.timingStops[1].dist;
sim.recordTimingPassages(sim.runners[0], first, second, 100, 100);
sim.recordTimingPassages(sim.runners[1], first, second, 140, 50);
assert.deepEqual(sim.computeGaps(), { 'a:0': 30, 'b:0': 0 });

for (const type of Object.keys(RACE_TYPES)) {
  const c = generateCourse(createRng(3), type, 'technicien');
  for (const [i, segment] of c.segments.entries()) {
    if (segment.kind === 'range') {
      assert.equal(c.segments[i + 1].kind, 'flat');
      assert(c.segments[i + 1].len >= 999.99, 'approche finale plate continue de 1 km');
    }
  }
  const entrants = type === 'relay'
    ? ['a', 'b'].flatMap((id) => Array.from({ length: 4 }, (_, leg) => entrant(id, leg)))
    : [entrant('a'), entrant('b', 0, type === 'sprint' || type === 'individual' ? 20 : 10)];
  const race = new RaceSim({ race: { type }, course: c, entrants, rng: createRng(4) });
  const events = [];
  for (let guard = 0; !race.done && guard < 4000; guard++) {
    race.step(7);
    events.push(...race.snapshot().ev.filter((e) => e.type === 'checkpoint'));
  }
  assert(race.done, `${type} se termine`);
  for (const r of race.runners) {
    assert.equal(r.timingPassages.length, 5 * race.lapsPerLeg, `${type} : cinq temps par boucle`);
    assert.equal(new Set(r.timingPassages.map((p) => p.id)).size, r.timingPassages.length);
    assert(r.timingPassages.every((p, i, arr) => p.rank >= 1 && p.gap >= 0 && (!i || p.elapsed > arr[i - 1].elapsed)));
  }
  assert(events.every((e) => e.rank >= 1 && e.gap >= 0));
  const gaps = race.computeGaps();
  if (type !== 'relay') {
    const best = Math.min(...race.runners.map((r) => race.displayTime(r)));
    for (const r of race.runners) assert(Math.abs(gaps[r.key] - (race.displayTime(r) - best)) < 0.11);
  } else {
    for (const runners of race.teamRunners.values()) assert(runners.every((r) => gaps[r.key] === gaps[runners[0].key]));
  }
}
console.log('✓ Raccord altimétrique, anciens profils, cinq pointages, écarts mesurés et tous les formats');
