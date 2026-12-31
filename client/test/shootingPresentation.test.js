import assert from 'node:assert/strict';
import { normalizeShotPlan, shootProgress, visibleShootingTotal } from '../src/shootingPresentation.js';

const plan = normalizeShotPlan([0, 1, 0, 1, 0, 1, 0, 1], [1, 2, 3, 4, 5, 12, 19, 26], 28, [0, 1, 2, 3, 4, 0, 2, 2]);
const session = { ...plan, fireAt: plan.shotsAt, completedAt: 28, missesBefore: 2,
  timePenaltyBefore: 60, reloadWindows: [{ start: 5, end: 10 }, { start: 12, end: 17 }, { start: 19, end: 24 }] };
assert.equal(plan.misses, 1);
assert.equal(shootProgress(session, 0).targetStates.length, 5, 'cinq cibles même avec huit balles');
const initial = shootProgress(session, 5);
assert.equal(initial.hitsCount, 2);
assert.equal(initial.done, false);
assert.equal(initial.missesCount, 0);
assert.equal(shootProgress(session, 8).reloading, true);
assert.equal(shootProgress(session, 13).targetStates[0], 'hit', 'la pioche corrige la cible initialement ratée');
assert.equal(shootProgress(session, 20).targetStates[2], 'miss');
assert.equal(shootProgress(session, 27).targetStates[2], 'hit');
assert.equal(shootProgress(session, 27).done, false, 'attendre la fin du passage, pas seulement la dernière balle');
assert.equal(shootProgress(session, 28).missesCount, 1);
assert.equal(shootProgress(session, 28).sparesUsed, 3);
assert.equal(visibleShootingTotal(3, session, 'missesBefore', 27), 2);
assert.equal(visibleShootingTotal(3, session, 'missesBefore', 28), 3);
assert.equal(visibleShootingTotal(120, session, 'timePenaltyBefore', 27), 60);
assert.equal(visibleShootingTotal(120, session, 'timePenaltyBefore', 28), 120);
assert.equal(visibleShootingTotal(1, session, 'missesBefore', 20), 1, 'ne pas inventer des fautes sur un tick plus ancien');
console.log('✓ Cinq cibles, huit balles, recharge, pioches et bilan masqué jusqu’à la fin du tir');
