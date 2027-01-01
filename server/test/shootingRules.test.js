import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shootingAccuracy, shootingDurationFactor, shootingTiming } from '../engine/shooting.js';
import { generateAthlete, developWeekly, effectiveAttrs, ratingOf } from '../engine/athletes.js';
import { PURE_ATTRS, SHOOTING_ATTRS } from '../engine/data.js';
import { RaceSim } from '../engine/race.js';
import { generateCourse } from '../engine/course.js';
import { createRng } from '../engine/rng.js';

const close = (actual, expected) => assert(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
close(shootingAccuracy(95, 0, 5), .95);
close(shootingAccuracy(95, 3, 5), .86);
close(shootingAccuracy(95, 0, 6), .92);
close(shootingAccuracy(95, 0, 4), .97);
close(shootingAccuracy(95, 2, 10), .74);
assert.equal(shootingAccuracy(95, 0, 1), 1);
assert.equal(shootingAccuracy(35, 14, 10), 0);
assert(shootingAccuracy(95, 0, 5, 0) < .95, 'l’énergie courte conserve son effet');
const factors = [3, 2.5, 2, 1.5, 1, .9, .8, .7, .6, .5];
for (let cursor = 1; cursor <= 10; cursor++) {
  close(shootingDurationFactor(cursor), factors[cursor - 1]);
  for (const speed of [20, 35, 50, 95]) {
    const timing = shootingTiming(speed, cursor), factor = factors[cursor - 1];
    close(timing.setup, (8 + (100 - speed) * .1) * factor);
    close(timing.exit, (5 + (100 - speed) * .1) * factor);
    close(timing.interval, (1 + (100 - speed) * .15) * factor);
  }
}
assert.deepEqual(shootingTiming(95, 5), { setup: 8.5, exit: 5.5, interval: 1.75 });
const rng = createRng(7);
for (let i = 0; i < 1000; i++) {
  const athlete = generateAthlete(rng, { age: 16 + i % 23, level: i % 3 === 0 ? 2 : 0 });
  assert(SHOOTING_ATTRS.every((key) => athlete.attrs[key] >= 45 && athlete.potentials[key] >= 45));
  assert(PURE_ATTRS.every((key) => athlete.attrs[key] <= 95 && athlete.potentials[key] <= 95 && athlete.potentials[key] >= athlete.attrs[key]));
  assert(ratingOf(athlete.attrs) <= 95);
  const effective = effectiveAttrs({ ...athlete, hidden: { preferredType: 'sprint', preferredCourse: 'Oberhof' } }, 'sprint', 'montagne', 'Oberhof');
  assert(PURE_ATTRS.every((key) => effective[key] <= 95));
  athlete.age = 17;
  for (const key of PURE_ATTRS) { athlete.attrs[key] = 94.9; athlete.potentials[key] = 110; }
  developWeekly(athlete, { rng, infra: { training: 5, shooting: 5, gym: 5 }, raced: true });
  assert(PURE_ATTRS.every((key) => athlete.attrs[key] <= 95 && athlete.potentials[key] <= 95));
}
{
  const athlete = generateAthlete(rng, { age: 38 });
  athlete.hidden.declineAge = 30;
  for (const key of SHOOTING_ATTRS) { athlete.attrs[key] = 45; athlete.potentials[key] = 45; }
  for (let week = 0; week < 20; week++) developWeekly(athlete, { rng });
  assert(SHOOTING_ATTRS.every((key) => athlete.attrs[key] >= 45 && athlete.potentials[key] >= 45), 'le déclin ne descend jamais sous 45 au tir');
}
function make(stage = 'prone') {
  const course = generateCourse(createRng(3), 'sprint', 'rouleur');
  course.wind = { speed: 0, dir: 0, variable: false };
  const sim = new RaceSim({ race: { type: 'sprint' }, course, entrants: [{
    key: 'a', athleteId: 'a', teamId: 't', name: 'Test', attrs: Object.fromEntries(PURE_ATTRS.map((key) => [key, 95])),
    hidden: {}, character: [], fatigue: 90, form: 100, confShort: 100, morale: 100, playerControlled: true,
  }], rng: createRng(4) });
  return { sim, runner: sim.runners[0], stop: { ...sim.stops[0], shoot: stage } };
}
for (const stage of ['prone', 'standing']) for (const [cursor, duration] of [[1, 63], [5, 21], [10, 10.5]]) {
  const { sim, runner, stop } = make(stage);
  sim.setShootSpeed('a', cursor * 10);
  sim.rng = () => .9;
  const event = sim.enterRange(runner, stop, 0);
  close(event.shootDur, duration);
  const timing = shootingTiming(95, cursor);
  close(event.shotsAt[0], timing.setup);
  for (let shot = 1; shot < 5; shot++) assert(Math.abs(event.shotsAt[shot] - event.shotsAt[shot - 1] - timing.interval) <= .011);
  assert.equal(event.misses, cursor === 10 ? 5 : 0);
}
{
  const { sim, runner, stop } = make();
  // 95 % est une vraie probabilité, sans bonus caché de confiance ou de moral.
  sim.rng = () => .94999;
  assert.equal(sim.enterRange(runner, stop).misses, 0);
  sim.rng = () => .95;
  assert.equal(sim.enterRange(runner, stop).misses, 5);
  sim.setShootSpeed('a', 10); runner.attrs.proneSpeed = 35;
  const long = sim.enterRange(runner, stop);
  assert.equal(long.shootDur, 207, 'aucun ancien plafond à 55 secondes');
}
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-rating-caps-');
const { get, run, db } = await import('../db.js');
const W = await import('../engine/world.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('owner','Owner','owner','owner',1)`);
  const game = W.createGame({ ownerId: 'owner', name: 'Plafond 95', seed: 56 });
  const row = get(`SELECT * FROM athletes WHERE game_id=? LIMIT 1`, game.id);
  const attrs = JSON.parse(row.attrs), potentials = JSON.parse(row.potentials);
  for (const key of PURE_ATTRS) { attrs[key] = 99; potentials[key] = 100; }
  run(`UPDATE athletes SET attrs=?,potentials=? WHERE id=?`, JSON.stringify(attrs), JSON.stringify(potentials), row.id);
  assert.equal(W.migrateAthleteRatings(), 1);
  const migrated = get(`SELECT attrs,potentials FROM athletes WHERE id=?`, row.id);
  assert(Object.values(JSON.parse(migrated.attrs)).every((value) => value === 95));
  assert(Object.values(JSON.parse(migrated.potentials)).every((value) => value === 95));
  assert.equal(W.migrateAthleteRatings(), 0);
  assert.equal(W.migrateShootingRatings(), 0, 'les nouvelles parties utilisent déjà la nouvelle échelle');
  const legacyWorld = JSON.parse(get(`SELECT world FROM games WHERE id=?`, game.id).world);
  delete legacyWorld.shootingRatingsVersion;
  run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify(legacyWorld), game.id);
  const oldAttrs = { ...attrs, endurance: 66, pronePrecision: 35, standingPrecision: 65, proneSpeed: 22, standingSpeed: 58.5 };
  const oldPotentials = { ...potentials, endurance: 80, pronePrecision: 65, standingPrecision: 95, proneSpeed: 58.5, standingSpeed: 95 };
  run(`UPDATE athletes SET attrs=?,potentials=? WHERE id=?`, JSON.stringify(oldAttrs), JSON.stringify(oldPotentials), row.id);
  assert(W.migrateShootingRatings() > 0);
  const lifted = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, row.id));
  for (const [key, current, potential] of [['pronePrecision', 45, 70], ['standingPrecision', 70, 95], ['proneSpeed', 45, 70], ['standingSpeed', 70, 95]]) {
    assert.equal(lifted.attrs[key], current);
    assert.equal(lifted.potentials[key], potential);
  }
  assert.equal(lifted.attrs.endurance, 66, 'les notes physiques restent inchangées');
  assert.equal(lifted.potentials.endurance, 80);
  assert.equal(lifted.salary, row.salary, 'le contrat signé reste inchangé');
  assert.equal(W.migrateShootingRatings(), 0, 'aucune seconde hausse au redémarrage');
  run(`UPDATE athletes SET attrs=?,potentials=? WHERE id=?`, JSON.stringify({ ...oldAttrs, proneSpeed: 0 }), JSON.stringify({ ...oldPotentials, pronePrecision: 1 }), row.id);
  W.migrateAthleteRatings();
  const clamped = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, row.id));
  assert.equal(clamped.attrs.proneSpeed, 45);
  assert.equal(clamped.potentials.pronePrecision, 45);
} finally {
  db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
console.log('✓ Tir : probabilités, vent, curseur, temps, notes/potentiels 45–95, déclin et migration proportionnelle unique');
