import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generateCourse, normalizeCourse, repairCourseFacilities } from '../engine/course.js';
import { RACE_TYPES, PURE_ATTRS } from '../engine/data.js';
import { createRng } from '../engine/rng.js';
import { RaceSim } from '../engine/race.js';

// Reproduction du tout premier générateur : les fractions de terrain totalisent
// 100 %, et le « reste » réservé au tir est donc nul ou négatif après arrondi.
function legacyCourse(type, fractions = [0.28, 0.22, 0.2, 0.18, 0.12]) {
  const def = RACE_TYPES[type];
  const lapCount = type === 'relay' ? def.legs * def.lapsPerLeg : def.laps;
  const lapLen = def.distance / lapCount;
  const segments = [];
  let start = 0;
  for (let lap = 0; lap < lapCount; lap++) {
    let used = 0;
    for (const [index, fraction] of fractions.entries()) {
      const len = Math.round(lapLen * fraction);
      const grad = index % 2 ? -3 : 4;
      segments.push({ start, len, lap, grad, elev: 0, kind: grad > 0 ? 'climb' : 'descent', shoot: null });
      start += len;
      used += len;
    }
    const len = Math.round(lapLen - used);
    segments.push({ start, len, lap, grad: 0.4, elev: 0, kind: 'range', shoot: def.stages[type === 'relay' ? lap % def.stages.length : lap] });
    start += len;
  }
  return { type, kind: 'rouleur', total: def.distance, lapCount, lapLen, segments, wind: { speed: 2, dir: 30 }, temp: -4, snow: 'Neige dure' };
}
function assertFacilities(course, type) {
  const def = RACE_TYPES[type];
  assert.equal(course.penalty.mode, def.penaltyMode);
  assert.equal(course.penalty.loop, def.penaltyMode === 'loop' ? 150 : 0);
  const ranges = course.segments.filter((s) => s.kind === 'range');
  assert.equal(ranges.length, course.lapCount);
  assert(ranges.every((s) => s.len > 0 && s.grad === 0));
  assert(ranges.every((s) => (s.lap + 1) * course.total / course.lapCount - s.start - s.len >= 300 - 1e-6));
  for (let lap = 0; lap < course.lapCount; lap++) {
    const parts = course.segments.filter((s) => s.lap === lap);
    const base = lap * course.total / course.lapCount;
    let cursor = base;
    for (const s of parts) {
      assert(s.len > 0);
      assert(Math.abs(s.start - cursor) < 1e-6, 'ni trou ni chevauchement');
      cursor += s.len;
    }
    assert(Math.abs(cursor - (lap + 1) * course.total / course.lapCount) < 1e-6);
  }
}
for (const type of Object.keys(RACE_TYPES)) {
  for (const fractions of [[0.28, 0.22, 0.2, 0.18, 0.12], [0.26, 0.18, 0.24, 0.2, 0.12]]) {
    const old = legacyCourse(type, fractions), original = structuredClone(old);
    assert(old.segments.filter((s) => s.kind === 'range').every((s) => s.len <= 0));
    const repaired = normalizeCourse(old);
    assertFacilities(repaired, type);
    for (let lap = 0; lap < repaired.lapCount; lap++) {
      const parts = repaired.segments.filter((s) => s.lap === lap);
      assert(Math.abs(parts.reduce((sum, s) => sum + s.len * s.grad / 100, 0)) < 1e-6);
    }
    assert.equal(repaired.total, old.total);
    assert.equal(repaired.lapCount, old.lapCount);
    assert.deepEqual(repaired.wind, old.wind);
    assert.equal(repaired.temp, old.temp);
    assert.equal(repaired.snow, old.snow);
    assert.deepEqual(old, original, 'la lecture ne modifie pas les données sources');
    assert.deepEqual(repaired.segments.filter((s) => s.kind === 'range').map((s) => s.shoot), old.segments.filter((s) => s.kind === 'range').map((s) => s.shoot));
    assert.equal(repairCourseFacilities(repaired), repaired, 'réparation idempotente');
    // Cas où les segments nuls ont déjà disparu lors d'une ancienne lecture.
    const erased = { ...old, segments: old.segments.filter((s) => s.kind !== 'range') };
    delete erased.type;
    assertFacilities(normalizeCourse(erased, type), type);
    const current = generateCourse(createRng(1), type, 'rouleur');
    assert.equal(repairCourseFacilities(current), current, 'un parcours récent reste intact');
  }
}
// Vérifier que les postes réparés servent effectivement à la simulation.
const course = normalizeCourse(legacyCourse('sprint'));
const sim = new RaceSim({ race: { type: 'sprint' }, course, entrants: [{
  key: 'a', athleteId: 'a', teamId: 't', attrs: Object.fromEntries(PURE_ATTRS.map((a) => [a, 50])),
  hidden: {}, character: [], form: 50, fatigue: 0, confShort: 50, morale: 50,
}], rng: () => 0.999 });
let shots = 0, penalties = 0;
for (let i = 0; i < 5000 && !sim.done; i++) {
  sim.step(2);
  for (const event of sim.snapshot().ev) {
    if (event.type === 'shoot') shots++;
    if (event.type === 'penalty') penalties++;
  }
}
assert(sim.done);
assert.equal(shots, 2);
assert.equal(penalties, 2);
console.log('✓ Anciens parcours : tirs de longueur nulle/négative ou effacés, pénalités, conservation des distances et simulation réelle');

// Migration persistante : réparer les courses à venir/en direct, préserver l'historique.
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-legacy-courses-');
const { db, run, all, get } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
let game;
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('legacy','Legacy','legacy','legacy-token',1)`);
  game = W.createGame({ name: 'Anciens circuits', ownerId: 'legacy', seed: 777 });
  const races = all(`SELECT id FROM races WHERE game_id=? AND type='sprint' ORDER BY event_index LIMIT 3`, game.id);
  const original = JSON.stringify(legacyCourse('sprint'));
  for (const [i, row] of races.entries()) {
    run(`UPDATE races SET course=?, status=?, results=? WHERE id=?`, original, ['pending','live','finished'][i], i === 2 ? '{"sentinel":true}' : null, row.id);
  }
  run(`UPDATE games SET phase='season' WHERE id=?`, game.id);
  // Même avant migration, une reprise du direct reçoit déjà un parcours réparé.
  const started = RS.startRace({ raceId: races[0].id, mode: 'live' });
  assertFacilities(started.course, 'sprint');
  assertFacilities(RS.getLiveInfo(races[0].id).course, 'sprint');
  RS.discardLiveRaces(game.id);
  assert(W.migrateLegacyData() > 0);
  for (const row of races.slice(0, 2)) assertFacilities(JSON.parse(get(`SELECT course FROM races WHERE id=?`, row.id).course), 'sprint');
  const finished = get(`SELECT course,results FROM races WHERE id=?`, races[2].id);
  assert.equal(finished.course, original);
  assert.equal(finished.results, '{"sentinel":true}');
  assert.equal(W.migrateLegacyData(), 0);
  console.log('✓ Réparation à la lecture et au démarrage, migration idempotente, courses terminées et résultats préservés');
} finally {
  if (game) RS.discardLiveRaces(game.id);
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
