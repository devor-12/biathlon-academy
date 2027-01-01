import assert from 'node:assert/strict';
import { generateAthlete, generateAcademyAthlete, ratingOf } from '../engine/athletes.js';
import { LEVEL_BY_DIVISION, PURE_ATTRS, SHOOTING_ATTRS } from '../engine/data.js';
import { createRng } from '../engine/rng.js';

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const rng = createRng(7);
const division3 = Array.from({ length: 2000 }, () => ratingOf(generateAthlete(rng, {
  level: LEVEL_BY_DIVISION[3], age: rng.int(21, 33),
}).attrs));
const cohorts = [];
for (let level = 1; level <= 5; level++) {
  const cohort = Array.from({ length: 2000 }, (_, i) => generateAcademyAthlete(createRng(i + 1), { academyLevel: level }));
  for (const athlete of cohort) {
    assert(athlete.age >= 16 && athlete.age <= 18 && athlete.academy === 1);
    assert(PURE_ATTRS.every((key) => athlete.attrs[key] <= athlete.potentials[key] && athlete.potentials[key] <= 95));
    assert(SHOOTING_ATTRS.every((key) => athlete.attrs[key] >= 45));
    assert(ratingOf(athlete.potentials) > ratingOf(athlete.attrs) + 10, 'les jeunes restent des athlètes à développer');
  }
  cohorts.push(cohort);
}
const first = cohorts[0].map((athlete) => ratingOf(athlete.attrs));
assert(mean(first) < mean(division3) - 8, 'le niveau 1 est nettement en dessous des professionnels de D3');
assert(Math.max(...first) < Math.min(...division3), 'même les meilleurs nouveaux jeunes du niveau 1 doivent encore se former');
for (let i = 1; i < cohorts.length; i++) {
  assert(mean(cohorts[i].map((a) => ratingOf(a.attrs))) > mean(cohorts[i - 1].map((a) => ratingOf(a.attrs))) + 3);
  assert(mean(cohorts[i].map((a) => ratingOf(a.potentials))) > mean(cohorts[i - 1].map((a) => ratingOf(a.potentials))) + 3);
  for (let j = 0; j < cohorts[i].length; j++) {
    assert(ratingOf(cohorts[i][j].attrs) > ratingOf(cohorts[i - 1][j].attrs), 'à profil comparable, chaque niveau améliore le jeune');
  }
}
console.log('✓ Academy : jeunes de niveau 1 sous la D3, qualité et potentiel croissants aux niveaux 2 à 5, tir ≥45');
