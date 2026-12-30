import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-resume-speed-');
const { db, run, get } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let game;
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('viewer','Viewer','viewer','viewer-token',1)`);
  game = W.createGame({ name: 'Reprise par la vitesse', ownerId: 'viewer', seed: 777 });
  run(`INSERT INTO members (game_id,user_id,team_id,joined_at) VALUES (?,'viewer',NULL,1)`, game.id);
  run(`UPDATE games SET phase='season' WHERE id=?`, game.id);
  const race = get(`SELECT id FROM races WHERE game_id=? AND event_index=0 ORDER BY race_index LIMIT 1`, game.id);
  const events = [];
  RS.setIo({ to: (room) => ({ emit: (event, payload) => events.push({ room, event, payload }) }) });
  RS.startRace({ raceId: race.id, mode: 'live' });
  for (const speed of [1, 8]) {
    const stopped = RS.applyPause({ raceId: race.id, userId: 'viewer', paused: true });
    const frozenTime = RS.getLiveInfo(race.id).snapshot.t;
    assert(!RS.applySpeed({ raceId: race.id, userId: 'viewer', speed: 3 }).ok);
    assert(!RS.applySpeed({ raceId: race.id, userId: 'outsider', speed }).ok);
    assert(RS.getLiveInfo(race.id).paused, 'les commandes refusées conservent la pause');
    await sleep(220);
    assert.equal(RS.getLiveInfo(race.id).snapshot.t, frozenTime);
    const restart = RS.applySpeed({ raceId: race.id, userId: 'viewer', speed });
    assert(restart.ok && !restart.paused && restart.speed === speed);
    assert.equal(restart.pauseVersion, stopped.pauseVersion + 1);
    assert(events.some((e) => e.room === `game:${game.id}` && e.event === 'race:speed'
      && e.payload.speed === speed && e.payload.paused === false && e.payload.pauseVersion === restart.pauseVersion),
    'la reprise et sa version sont diffusées aux spectateurs');
    assert(events.some((e) => e.event === 'race:pause' && e.payload.paused === false && e.payload.pauseVersion === restart.pauseVersion));
    await sleep(260);
    assert(RS.getLiveInfo(race.id).snapshot.t > frozenTime, 'la simulation reprend réellement');
  }
  console.log('✓ Choisir une vitesse reprend la course : vitesse identique ou différente, diffusion et contrôles d’accès');
} finally {
  if (game) RS.discardLiveRaces(game.id);
  RS.setIo(null);
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
