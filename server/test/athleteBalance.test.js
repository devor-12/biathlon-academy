import assert from 'node:assert/strict';
import { generateAthlete, ratingOf } from '../engine/athletes.js';
import { COUNTRIES, PURE_ATTRS, SHOOTING_ATTRS, LEVEL_BY_DIVISION } from '../engine/data.js';
import { createRng } from '../engine/rng.js';

for (const seed of [1, 42, 364, 12345]) {
  const rng = createRng(seed), cohort = [];
  for (const country of COUNTRIES) for (let slot = 0; slot < 20; slot++) {
    const level = LEVEL_BY_DIVISION[1] + (rng() - 0.5) * 0.04 + 0.1 - slot * 0.01;
    for (let i = 0; i < 12; i++) cohort.push(generateAthlete(rng, {
      country: country.code, division: 1, level: level + (rng() - 0.5) * 0.08,
      age: rng.chance(0.3) ? rng.int(18, 21) : rng.int(21, 33),
    }));
  }
  const ratings = cohort.map((a) => ratingOf(a.attrs));
  const elite = ratings.filter((rating) => rating > 88);
  assert(ratings.every((rating) => rating <= 90), 'moyenne maximale de 90 à la génération');
  assert(elite.length > 0 && elite.length < cohort.length * 0.01, 'seuls quelques profils exceptionnels dépassent 88');
  const average = (a, keys) => keys.reduce((sum, key) => sum + a.attrs[key], 0) / keys.length;
  assert(cohort.filter((a) => average(a, ['speed', 'sprint', 'endurance', 'power']) > 75).length > cohort.length / 2);
  assert(cohort.filter((a) => average(a, SHOOTING_ATTRS) > 80).length > cohort.length / 2);
  assert(cohort.some((a) => SHOOTING_ATTRS.some((key) => a.attrs[key] === 95)), 'les spécialités peuvent encore atteindre 95');
  for (const a of cohort) {
    assert(PURE_ATTRS.every((key) => a.attrs[key] <= a.potentials[key] && a.potentials[key] <= 95));
    assert(SHOOTING_ATTRS.every((key) => a.attrs[key] >= 45));
  }
}
// Même un niveau de génération exceptionnel ne contourne pas le plafond moyen.
for (const country of COUNTRIES) {
  const athlete = generateAthlete(createRng(7), { country: country.code, division: 1, level: 10, age: 26 });
  assert(ratingOf(athlete.attrs) <= 90);
}
console.log('✓ Génération : moyenne ≤90, moins de 1 % au-dessus de 88, D1 et spécialités préservées sur quatre cohortes');
