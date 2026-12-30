import assert from 'node:assert/strict';
import { raceProgress } from '../src/raceProgress.js';
const relay = { type: 'relay', total: 24000, legLen: 6000, legs: 4, lapCount: 8 };
for (let leg = 0; leg < 4; leg++) {
  const at = (distance, flags = 0) => raceProgress(relay, { meta: { leg }, dist: leg * 6000 + distance, started: true, flags });
  assert.equal(at(0).lap, 1);
  assert.equal(at(3000).lap, 2);
  assert.equal(at(6000).lap, 2);
  assert.equal(at(5900).laps, 2);
  assert.equal(at(5900).remaining, 100);
  assert.equal(at(5900).distance, 5900);
  assert.equal(at(5000).finalKilometre, false);
  assert.equal(at(5001).finalKilometre, true);
  assert.equal(at(5900, 4).finalKilometre, false);
}
const sprint = { type: 'sprint', total: 10000, lapCount: 3 };
assert.equal(raceProgress(sprint, { dist: 9500, started: true }).finalKilometre, true);
assert.equal(raceProgress(sprint, { dist: 10000, started: true, flags: 2 }).finalKilometre, false);
assert.equal(raceProgress(sprint, { dist: 9500, started: false }).finalKilometre, false);
console.log('✓ Tours et dernier kilomètre de chaque relayeur et des courses individuelles');
