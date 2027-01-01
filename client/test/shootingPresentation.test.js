import assert from 'node:assert/strict';
import { normalizeShotPlan, shootProgress, visibleShootingTotal, shootingAnimationDuration } from '../src/shootingPresentation.js';

assert.equal(shootingAnimationDuration(207, 1), 82800, 'un tir lent ne termine pas prématurément son animation après une minute');
for (const speed of [1, 2, 4, 8, 16]) assert.equal(shootingAnimationDuration(207, speed), 82800 / speed);
assert.equal(shootingAnimationDuration(10.5, 16), 1600, 'les cinq balles restent lisibles à grande vitesse');

const plan = normalizeShotPlan([0, 1, 0, 1, 0, 1, 0, 1], [1, 2, 3, 4, 5, 12, 19, 26], 28, [0, 1, 2, 3, 4, 0, 2, 2]);
const session = { ...plan, sparesAllowed: 3, fireAt: plan.shotsAt, completedAt: 28, missesBefore: 2,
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

assert.deepEqual(shootProgress(session, 0).spareStates, ['available', 'available', 'available']);
assert.deepEqual(shootProgress(session, 8).spareStates, ['loading', 'available', 'available']);
assert.deepEqual(shootProgress(session, 11).spareStates, ['loaded', 'available', 'available']);
assert.deepEqual(shootProgress(session, 13).spareStates, ['fired', 'loading', 'available']);
assert.deepEqual(shootProgress(session, 28).spareStates, ['fired', 'fired', 'fired']);
const perfect = { hits: [1, 1, 1, 1, 1], fireAt: [1, 2, 3, 4, 5], completedAt: 6, sparesAllowed: 3 };
assert.deepEqual(shootProgress(perfect, 6).spareStates, ['available', 'available', 'available'], 'conserver les trois pioches inutilisées');
assert.deepEqual(shootProgress({ ...perfect, sparesAllowed: 0 }, 6).spareStates, [], 'aucune pioche hors relais');
const singleSpare = { ...perfect, hits: [0, 1, 1, 1, 1, 1], fireAt: [1, 2, 3, 4, 5, 12], completedAt: 13 };
assert.deepEqual(shootProgress(singleSpare, 13).spareStates, ['fired', 'available', 'available']);
assert.equal(shootProgress(singleSpare, 13).missesCount, 0, 'la cible corrigée ne donne aucune pénalité');
console.log('✓ Trois cartouches : disponibles, chargement, chargées, tirées et inutilisées');
