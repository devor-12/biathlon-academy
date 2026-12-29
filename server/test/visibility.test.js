import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-visibility-');
const { db } = await import('../db.js');
try {
  const { serializeAthlete } = await import('../serializers.js');
  const { raceEntrantMeta } = await import('../raceService.js');
  const { RaceSim } = await import('../engine/race.js');
  const { generateAthlete } = await import('../engine/athletes.js');
  const { generateCourse } = await import('../engine/course.js');
  const { createRng } = await import('../engine/rng.js');
  const athlete = generateAthlete(createRng(1), { country: 'FRA', level: 0.5, age: 25 });
  athlete.fatigue = 73;
  assert.equal(serializeAthlete(athlete, { own: true }).fatigue, 73);
  assert(!('fatigue' in JSON.parse(JSON.stringify(serializeAthlete(athlete, { own: false })))));
  assert(!('fatigue' in JSON.parse(JSON.stringify(serializeAthlete(athlete)))));
  const entrants = ['mine', 'rival'].map((teamId) => ({
    ...athlete, key: teamId, athleteId: teamId, teamId, leg: 0, fatigue: 73,
  }));
  const sim = new RaceSim({ race: { type: 'mass' }, course: generateCourse(createRng(2), 'mass', 'rouleur'), entrants, rng: createRng(3) });
  const ownView = JSON.parse(JSON.stringify(raceEntrantMeta(sim, 'mine')));
  assert.equal(ownView.find((a) => a.teamId === 'mine').fatigue, 73);
  assert(!('fatigue' in ownView.find((a) => a.teamId === 'rival')));
  const spectator = JSON.parse(JSON.stringify(raceEntrantMeta(sim)));
  assert(spectator.every((a) => !('fatigue' in a)));
  assert(sim.runners.every((r) => r.fatigue === 73), 'le masquage ne modifie pas la simulation');
  console.log('✓ Fatigue privée dans les fiches et les métadonnées de course');
} finally {
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
