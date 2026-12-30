import assert from 'node:assert/strict';
import { advancePenaltyAnimation, syncPenaltyAnimation, advanceRaceAccess } from '../src/penaltyAnimation.js';
import { createRacePresentationClock } from '../src/racePresentationClock.js';
const rate = 2.5;
const close = (actual, expected) => assert(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);
for (const multiplier of [1, 2, 4, 8, 16]) {
  const visual = { total: 150, done: 0, pace: 6, lastAt: null };
  advancePenaltyAnimation(visual, 0, multiplier, rate);
  advancePenaltyAnimation(visual, 100, multiplier, rate);
  close(visual.done, 6 * rate * multiplier * 0.1);
}

const visual = { total: 450, done: 0, pace: 6, lastAt: null };
advancePenaltyAnimation(visual, 0, 1, rate);
advancePenaltyAnimation(visual, 1000, 1, rate);
close(visual.done, 15);
advancePenaltyAnimation(visual, 1000, 8, rate);
close(visual.done, 15); // changer le multiplicateur ne déplace pas l'athlète
advancePenaltyAnimation(visual, 2000, 8, rate);
close(visual.done, 135);
advancePenaltyAnimation(visual, 3000, 1, rate);
close(visual.done, 150); // retour à ×1 immédiatement, sans recalcul de tout le trajet
visual.pace = 4;
advancePenaltyAnimation(visual, 4000, 1, rate);
close(visual.done, 160); // suivre aussi l'allure réelle de cet athlète

// Une boucle peut être parcourue en moins d'une seconde à ×16.
const fast = { total: 150, done: 0, pace: 6, lastAt: null };
advancePenaltyAnimation(fast, 0, 16, rate);
close(advancePenaltyAnimation(fast, 625, 16, rate), 1);
close(fast.done, 150);
advancePenaltyAnimation(fast, 10000, 16, rate);
close(fast.done, 150);

let wallTime = 0;
const clock = createRacePresentationClock(() => wallTime);
const paused = { total: 300, done: 75, lastAt: null };
advancePenaltyAnimation(paused, clock.now(), 4, rate);
close(paused.done, 75); // reprise du direct au milieu des pénalités
wallTime = 500;
advancePenaltyAnimation(paused, clock.now(), 4, rate);
close(paused.done, 99);
clock.setPaused(true);
wallTime += 10000;
advancePenaltyAnimation(paused, clock.now(), 16, rate);
close(paused.done, 99);
clock.setPaused(false);
advancePenaltyAnimation(paused, clock.now(), 16, rate);
close(paused.done, 99);
wallTime += 100;
advancePenaltyAnimation(paused, clock.now(), 16, rate);
close(paused.done, 118.2);
console.log('✓ Pénalités : multiplicateurs ×1 à ×16, changements en cours de boucle, allure réelle et pause');

// Une animation locale en retard se recale sur les mètres restants réels.
const late = { total: 300, done: 10, lastAt: 0 };
syncPenaltyAnimation(late, { inPenalty: true, remaining: 100, total: 300, pace: 6, t: 100 });
close(late.done, 200);
advancePenaltyAnimation(late, 100, 16, rate);
close(late.done, 200);
syncPenaltyAnimation(late, { inPenalty: true, remaining: 100, total: 300, pace: 6, t: 100 });
close(late.done, 200); // un tick déjà vu ne fait pas reculer l'athlète
syncPenaltyAnimation(late, { inPenalty: true, remaining: 50, total: 300, pace: 6, t: 108 });
close(late.done, 200); // le prochain tick est interpolé, sans téléportation
advancePenaltyAnimation(late, 600, 16, rate);
close(late.done, 250);
syncPenaltyAnimation(late, { inPenalty: false, remaining: 20, total: 20, pace: 0, t: 110 });
close(late.total, 300); // ne pas confondre un tir en secondes avec des mètres de pénalité

// L'accès à la boucle doit lui aussi accélérer au changement de vitesse.
const access = { duration: 6000, elapsed: 0, lastAt: 0 };
close(advanceRaceAccess(access, 1000, 1), 1 / 6);
close(advanceRaceAccess(access, 1000, 16), 1 / 6);
close(advanceRaceAccess(access, 1250, 16), 5 / 6);
close(advanceRaceAccess(access, 1500, 1), 5.25 / 6);
close(advanceRaceAccess(access, 1600, 16), 1);
console.log('✓ Accès aux pénalités accéléré et recalage sur la progression réelle du serveur');

// Rejouer les ticks autoritaires à chaque multiplicateur, comme RaceScene :
// sans nouvelles données, ne pas inventer des tours supplémentaires.
for (const multiplier of [1, 2, 4, 8, 16]) {
  const state = { total: 750, done: 0, lastAt: null };
  const pace = 6;
  for (let frame = 0; frame <= 60; frame++) {
    const now = frame * 1000 / 60;
    if (frame % 12 === 0) {
      const t = frame / 60 * rate * multiplier;
      syncPenaltyAnimation(state, { inPenalty: true, remaining: 750 - pace * t, total: 750, pace, t }, now);
    }
    advancePenaltyAnimation(state, now, multiplier, rate);
  }
  assert(state.done > pace * rate * multiplier * 0.79);
  assert(state.done <= pace * rate * multiplier);
  advancePenaltyAnimation(state, 2000, multiplier, rate);
  close(state.done, pace * rate * multiplier);
}
// Un ralentissement doit agir immédiatement, sans attendre qu'une prédiction
// à ×16 soit rattrapée par le serveur.
const slowdown = { total: 750, done: 0, lastAt: 0 };
syncPenaltyAnimation(slowdown, { inPenalty: true, remaining: 650, total: 750, pace: 6, t: 10 }, 0);
advancePenaltyAnimation(slowdown, 1000, 16, rate);
close(slowdown.done, 100);
syncPenaltyAnimation(slowdown, { inPenalty: true, remaining: 647, total: 750, pace: 6, t: 10.5 }, 1000);
advancePenaltyAnimation(slowdown, 1100, 2, rate);
close(slowdown.done, 103);
console.log('✓ Progression autoritaire à ×1–×16, ralentissement immédiat et arrêt lors d’une coupure réseau');
