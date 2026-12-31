import assert from 'node:assert/strict';
import { checkpointStandings } from '../src/checkpointStandings.js';
const entrants = { a: { name: 'Alice', teamId: 't' }, b: { name: 'Bob', teamId: 'u' } };
const course = { type: 'sprint', total: 9000, lapLen: 3000, lapCount: 3, segments: [
  { kind: 'range', start: 2000, len: 100, lap: 0 },
  { kind: 'range', start: 5200, len: 100, lap: 1 },
  { kind: 'range', start: 8000, len: 100, lap: 2 },
] };
const groups = checkpointStandings(course, {
  a: [{ id: 1, elapsed: 100, rank: 2, gap: 5 }, { id: 2, elapsed: 180, rank: 1, gap: 0 }],
  b: [{ id: 1, elapsed: 95, rank: 1, gap: 0 }], unknown: [{ id: 1, elapsed: 1 }],
}, entrants);
assert.equal(groups.length, 15);
assert.deepEqual(groups[0].rows.map((r) => r.key), ['b', 'a']);
assert.deepEqual(groups[1].rows.map((r) => r.key), ['a'], 'pas de mélange des points de passage');
assert.equal(groups[2].rows.length, 0, 'un intermédiaire sans passage reste consultable');
assert.equal(groups[3].dist, 2105, 'quatrième cellule après la sortie des pénalités');
assert.equal(groups[4].dist, 3000, 'cinquième cellule sur la ligne');
assert.equal(groups[5].dist, 3550, 'positions calculées pour le tour concerné');
assert.equal(groups[8].dist, 5305);
const relay = checkpointStandings({ type: 'relay', total: 24000, lapCount: 8, legs: 4, segments: [{ kind: 'range', start: 2000, len: 100, lap: 0 }] }, {}, entrants);
assert.equal(relay.length, 40);
assert.equal(relay[10].leg, 1);
assert.equal(relay[10].lap, 1);
assert.equal(relay[10].dist, 6500);
console.log('✓ Classements distincts aux cinq cellules de chaque boucle et de chaque relais');
