import assert from 'node:assert/strict';
import { generateAthlete, generateAcademyAthlete, ratingOf } from '../engine/athletes.js';
import { LEVEL_BY_DIVISION, PURE_ATTRS, SHOOTING_ATTRS, COUNTRIES } from '../engine/data.js';
import { createRng } from '../engine/rng.js';

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)];
for (const country of COUNTRIES) {
  const professionals = (division) => Array.from({ length: 1000 }, (_, i) => {
    const rng = createRng(i + 1);
    return ratingOf(generateAthlete(rng, { country: country.code, division,
      level: LEVEL_BY_DIVISION[division] + .1 - rng.int(0, 19) * .01, age: rng.int(21, 33) }).attrs);
  });
  const division3 = professionals(3), division1 = professionals(1), cohorts = [];
  for (let level = 1; level <= 5; level++) {
    const cohort = Array.from({ length: 1000 }, (_, i) => generateAcademyAthlete(createRng(i + 1), { country: country.code, academyLevel: level }));
    for (const athlete of cohort) {
      assert(athlete.age >= 16 && athlete.age <= 18 && athlete.academy === 1);
      assert(PURE_ATTRS.every((key) => athlete.attrs[key] <= athlete.potentials[key] && athlete.potentials[key] <= 95));
      assert(SHOOTING_ATTRS.every((key) => athlete.attrs[key] >= 45));
    }
    cohorts.push(cohort);
  }
  const current = cohorts[0].map((a) => ratingOf(a.attrs)), potential = cohorts[0].map((a) => ratingOf(a.potentials));
  const bestD3 = percentile(division3, .99), bestD1 = percentile(division1, .99);
  assert(percentile(current, .99) < bestD3 && bestD3 - percentile(current, .99) < 10, `${country.code} : les meilleurs jeunes débutent un peu sous les meilleurs de D3`);
  assert(percentile(potential, .99) > bestD3 && percentile(potential, .99) < bestD3 + 12, `${country.code} : les meilleures pépites peuvent dépasser le sommet de la D3`);
  assert(percentile(cohorts[4].map((a) => ratingOf(a.potentials)), .95) > bestD1, `${country.code} : le niveau 5 offre un potentiel pour le sommet de la D1`);
  for (let i = 1; i < cohorts.length; i++) {
    assert(mean(cohorts[i].map((a) => ratingOf(a.attrs))) > mean(cohorts[i - 1].map((a) => ratingOf(a.attrs))) + 2);
    assert(mean(cohorts[i].map((a) => ratingOf(a.potentials))) > mean(cohorts[i - 1].map((a) => ratingOf(a.potentials))) + 3);
  }
}
const ranked = [...COUNTRIES].sort((a, b) => a.strength.rank - b.strength.rank);
const means = ranked.map((country) => mean(Array.from({ length: 1000 }, (_, i) =>
  ratingOf(generateAthlete(createRng(i + 1), { country: country.code, division: 1, level: .72, age: 26 }).attrs))));
assert(means.every((value, i) => !i || means[i - 1] > value), 'les moyennes nationales suivent la hiérarchie IBU');
for (const level of [1, 5]) {
  const norway = generateAcademyAthlete(createRng(42), { academyLevel: level, country: 'NOR' });
  const slovenia = generateAcademyAthlete(createRng(42), { academyLevel: level, country: 'SLO' });
  assert(ratingOf(norway.attrs) > ratingOf(slovenia.attrs));
  assert(ratingOf(norway.potentials) > ratingOf(slovenia.potentials));
}
console.log('✓ Academy : repères meilleurs D3/D1, qualité croissante, tir ≥45 et hiérarchie des dix nations');
