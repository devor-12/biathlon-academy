import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-visibility-');
const { db, all, run } = await import('../db.js');
try {
  const { serializeAthlete } = await import('../serializers.js');
  const { raceEntrantMeta, raceSnapshotFor, broadcastRaceTick, setIo } = await import('../raceService.js');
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
  sim.runners[0].energy = 43;
  sim.runners[0].shortEnergy = 19;
  sim.runners[1].energy = 81;
  sim.runners[1].shortEnergy = 57;
  const internal = sim.snapshot(false);
  const mine = raceSnapshotFor(sim, internal, 'mine');
  assert.equal(mine.r.find((row) => row[0] === 'mine')[3], 43);
  assert.equal(mine.r.find((row) => row[0] === 'rival')[3], null);
  assert.deepEqual(Object.keys(mine.energies), ['mine']);
  assert.deepEqual(mine.energies.mine, { long: 43, short: 19, effortLimit: 100 });
  const publicView = raceSnapshotFor(sim, internal);
  assert(publicView.r.every((row) => row[3] === null && row.length === 15));
  assert.deepEqual(publicView.energies, {});
  assert.equal(internal.r[1][3], 81, 'le filtrage ne modifie pas le snapshot interne');
  assert.equal(internal.energies.rival.short, 57);

  // Le canal de partie ne transporte aucune énergie. Chaque compte reçoit
  // uniquement celles de son équipe, même après un changement d'affectation.
  const W = await import('../engine/world.js');
  for (const id of ['manager-a', 'manager-b', 'spectator']) {
    run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES (?,?,?,?,1)`, id, id, id, id);
  }
  const game = W.createGame({ name: 'Visibilité', ownerId: 'manager-a', seed: 2 });
  const [teamA, teamB] = all(`SELECT id FROM teams WHERE game_id=? LIMIT 2`, game.id);
  for (const [userId, teamId] of [['manager-a', teamA.id], ['manager-b', teamB.id], ['spectator', null]]) {
    run(`INSERT INTO members (game_id,user_id,team_id,joined_at) VALUES (?,?,?,1)`, game.id, userId, teamId);
  }
  sim.runners[0].teamId = teamA.id; sim.runners[1].teamId = teamB.id;
  sim.race.id = 'visibility-race'; sim.race.game_id = game.id;
  const sent = [];
  setIo({ to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }) });
  broadcastRaceTick(sim, internal, 4);
  const tick = sent.find((e) => e.event === 'race:tick');
  assert.equal(tick.room, `game:${game.id}`);
  assert(tick.payload.r.every((row) => row[3] === null));
  assert.deepEqual(tick.payload.energies, {});
  assert.equal(tick.payload.speed, 4);
  assert.deepEqual(Object.keys(sent.find((e) => e.room === 'user:manager-a').payload.energies), ['mine']);
  assert.deepEqual(Object.keys(sent.find((e) => e.room === 'user:manager-b').payload.energies), ['rival']);
  assert(!sent.some((e) => e.room === 'user:spectator'));
  sent.length = 0;
  run(`UPDATE members SET team_id=? WHERE game_id=? AND user_id='manager-a'`, teamB.id, game.id);
  broadcastRaceTick(sim, internal);
  assert.deepEqual(Object.keys(sent.find((e) => e.room === 'user:manager-a').payload.energies), ['rival']);
  setIo(null);
  console.log('✓ Fatigue et énergies privées : API, spectateurs et diffusion du direct par manager');
} finally {
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
