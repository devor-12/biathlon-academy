import { PURE_ATTRS, ATTR_WEIGHTS, TRAITS, COURSE_KINDS, COUNTRY_BY_CODE } from './data.js';
import { clamp, round1, round2 } from './rng.js';

export function ratingOf(attrs) {
  let s = 0;
  for (const k of PURE_ATTRS) s += (attrs[k] || 0) * ATTR_WEIGHTS[k];
  return round1(s);
}

export function hasTrait(a, t) {
  return Array.isArray(a.character) && a.character.includes(t);
}

export function fullName(a) {
  return `${a.firstName} ${a.lastName}`;
}

export function computeValue(a) {
  const r = ratingOf(a.attrs);
  const potAvg = PURE_ATTRS.reduce((s, k) => s + a.potentials[k], 0) / PURE_ATTRS.length;
  const age = a.age;
  const ageF = age <= 19 ? 1.0 : age <= 22 ? 1.12 : age <= 25 ? 1.18 : age <= 29 ? 1.05 : age <= 31 ? 0.7 : age <= 33 ? 0.4 : 0.2;
  const potential = Math.max(0, potAvg - r) * (age <= 23 ? 0.025 : age <= 26 ? 0.012 : 0.002);
  let v = Math.pow(r / 100, 2.4) * 1100000 * ageF * (1 + potential);
  v += (a.seasonPoints || 0) * 2200 + (a.careerPoints || 0) * 300;
  if (a.academy) v *= 0.6;
  v = Math.max(8000, Math.round(v / 1000) * 1000);
  return v;
}

export function computeSalary(value) {
  return Math.max(1200, Math.round((value * 0.016 + 1200) / 100) * 100);
}

const PREF_TYPES = ['sprint', 'pursuit', 'individual', 'mass', 'relay'];
const TRAIT_KEYS = Object.keys(TRAITS);

export function generateAthlete(rng, opts = {}) {
  const country = opts.country || 'FRA';
  const level = opts.level ?? 0.4;
  const age = opts.age ?? (rng.chance(0.15) ? rng.int(18, 20) : rng.int(20, 33));
  const c = COUNTRY_BY_CODE[country];

  const mean = 36 + level * 36 + (age <= 20 ? -5 : 0) + (age >= 32 ? 1 : 0);
  const specialties = rng.shuffle(PURE_ATTRS).slice(0, rng.int(1, 3));
  const attrs = {};
  for (const k of PURE_ATTRS) {
    attrs[k] = clamp(Math.round(mean + rng.gauss() * 6 + (specialties.includes(k) ? 10 : 0)), 22, 95);
  }

  const room = age <= 17 ? 34 : age <= 19 ? 26 : age <= 22 ? 18 : age <= 25 ? 11 : age <= 27 ? 5 : 1;
  const potentials = {};
  for (const k of PURE_ATTRS) {
    potentials[k] = clamp(attrs[k] + Math.max(0, Math.round(room * (0.35 + rng() * 0.65))), attrs[k], 99);
  }

  const goldenAge = rng.int(24, 28);
  const declineAge = Math.min(36, goldenAge + rng.int(2, 5));
  const hidden = {
    goldenAge,
    declineAge,
    preferredType: rng.pick(PREF_TYPES),
    preferredCourse: rng.pick(Object.keys(COURSE_KINDS)),
  };

  const nTraits = rng.chance(0.35) ? 2 : 1;
  const character = rng.shuffle(TRAIT_KEYS).slice(0, nTraits);

  const baseConf = clamp(50 + (level - 0.45) * 25 + rng.gauss() * 6, 20, 85);
  const a = {
    country,
    firstName: rng.pick(c.firstNames),
    lastName: rng.pick(c.lastNames),
    age,
    attrs,
    potentials,
    hidden,
    character,
    form: clamp(50 + rng.gauss() * 8, 20, 85),
    fatigue: clamp(rng() * 8, 0, 100),
    confLong: round1(baseConf),
    confShort: round1(baseConf + rng.gauss() * 6),
    teamConf: round1(clamp(65 + rng.gauss() * 8, 20, 95)),
    seasonPoints: 0,
    careerPoints: 0,
    careerRaces: 0,
    seasonRaces: 0,
    academy: opts.academy ? 1 : 0,
    retired: 0,
  };
  a.value = computeValue(a);
  a.salary = computeSalary(a.value);
  return a;
}

// Efficacité en course : +2 dans toutes les caractéristiques pures si le type de course
// préféré correspond, +2 dans la caractéristique liée si le parcours préféré correspond.
export function effectiveAttrs(athlete, raceType, courseKind) {
  const out = { ...athlete.attrs };
  const hidden = athlete.hidden || {};
  if (hidden.preferredType === raceType) {
    for (const k of PURE_ATTRS) out[k] = Math.min(99, out[k] + 2);
  }
  if (hidden.preferredCourse && hidden.preferredCourse === courseKind) {
    const bonusAttr = COURSE_KINDS[courseKind]?.bonusAttr;
    if (bonusAttr) out[bonusAttr] = Math.min(99, out[bonusAttr] + 2);
  }
  return out;
}

export function preferredTypeBonus(athlete, raceType) {
  return !!(athlete.hidden && athlete.hidden.preferredType === raceType);
}

// Note d'un athlète pour une course donnée (utilisée par l'IA et le tri des alignements)
export function raceScore(a, raceType, courseKind, opts = {}) {
  const e = effectiveAttrs(a, raceType, courseKind);
  let s;
  if (raceType === 'relay') {
    s = e.speed * 0.2 + e.endurance * 0.15 + e.power * 0.1 + e.sprint * 0.1 + e.pronePrecision * 0.1 + e.standingPrecision * 0.15 +
      e.proneSpeed * 0.05 + e.standingSpeed * 0.1 + e.mental * 0.05;
  } else {
    s =
      e.speed * 0.16 + e.endurance * 0.18 + e.power * 0.12 + e.sprint * 0.1 + e.aspiration * 0.06 + e.mental * 0.08 +
      e.pronePrecision * 0.08 + e.standingPrecision * 0.1 + e.proneSpeed * 0.05 + e.standingSpeed * 0.07;
  }
  const fat = opts.ignoreState ? 0 : a.fatigue;
  const form = opts.ignoreState ? 50 : a.form;
  const conf = opts.ignoreState ? 50 : a.confShort;
  return s + (form - 50) * 0.12 + (conf - 50) * 0.08 - (fat - 20) * 0.18 - (opts.ignoreState ? 0 : a.seasonRaces * 0.25);
}

const SHOOTING_ATTRS = ['pronePrecision', 'standingPrecision', 'proneSpeed', 'standingSpeed'];
const PHYSICAL_ATTRS = ['sprint', 'speed', 'power'];

// Développement hebdomadaire (après chaque week-end de course) et à l'intersaison.
export function developWeekly(a, opts) {
  const { rng, intensity = 1, infra = {}, raced = true } = opts;
  const hidden = a.hidden;
  const age = a.age;
  let phase;
  if (age < hidden.goldenAge) phase = age <= 19 ? 1.4 : age <= 23 ? 1.1 : 0.85;
  else if (age <= hidden.declineAge) phase = 0.32;
  else phase = 0;

  const intensityFactor = [0.7, 1.0, 1.35][intensity] ?? 1;
  const trainingLevel = infra.training ?? 1;
  const shootingLevel = infra.shooting ?? 1;
  const gymLevel = infra.gym ?? 1;
  const recoveryLevel = infra.recovery ?? 1;

  const baseFactor =
    phase * intensityFactor * (1 + 0.12 * (trainingLevel - 1)) * (hasTrait(a, 'workaholic') ? 1.2 : 1) * (a.academy ? 1.3 : 1);

  for (const k of PURE_ATTRS) {
    if (baseFactor > 0 && a.attrs[k] < a.potentials[k]) {
      let f = baseFactor;
      if (SHOOTING_ATTRS.includes(k)) f *= 1 + 0.2 * (shootingLevel - 1);
      if (PHYSICAL_ATTRS.includes(k)) f *= 1 + 0.2 * (gymLevel - 1);
      const gain = 0.15 * f * (0.25 + rng() * 1.5);
      a.attrs[k] = round1(Math.min(a.potentials[k], a.attrs[k] + gain));
    }
    if (age > hidden.declineAge && rng.chance(0.35)) {
      const loss = 0.06 + rng() * 0.2 + (age - hidden.declineAge) * 0.03;
      a.attrs[k] = round1(Math.max(20, a.attrs[k] - loss));
    }
  }

  // Récupération / fatigue
  let recovery = 9 + 4 * (recoveryLevel - 1);
  if (intensity === 2) recovery -= 4;
  if (hasTrait(a, 'workaholic')) recovery -= 2;
  a.fatigue = clamp(round1(a.fatigue - recovery + (raced ? 0 : 2)), 0, 100);

  // Forme : converget vers 50, influencée par la confiance
  a.form = clamp(round1(a.form + (50 + (a.confShort - 50) * 0.25 + (a.teamConf - 55) * 0.1 - a.form) * 0.14 + rng.gauss() * 3), 5, 100);
  // Confiance longue : suit la confiance courte
  a.confLong = clamp(round1(a.confLong + (a.confShort - a.confLong) * 0.08), 5, 100);
  // La confiance courte revient vers la confiance longue
  a.confShort = clamp(round1(a.confShort + (a.confLong - a.confShort) * 0.12), 5, 100);
  if (a.academy) {
    // Les jeunes de l'academy ne jouent pas : confiance stable
    a.teamConf = clamp(round1(a.teamConf + (65 - a.teamConf) * 0.1), 5, 100);
  }

  a.value = computeValue(a);
  return a;
}

export function ageOffseason(a, rng) {
  a.age += 1;
  // Les jeunes de l'academy progressent aussi pendant l'intersaison (2 semaines)
  for (let i = 0; i < 2; i++) developWeekly(a, { rng, intensity: 1, infra: { training: 1, shooting: 1, gym: 1, recovery: 2 }, raced: false });
  a.fatigue = clamp(round1(a.fatigue - 15), 0, 100);
  a.seasonRaces = 0;
  a.seasonPoints = 0;
  a.value = computeValue(a);
  a.salary = computeSalary(a.value);
  return a;
}

// Mise à jour après une course (confiance courte, fatigue, forme, points)
export function applyRaceOutcome(a, { rank, fieldSize, expectedRank, points, fatigueCost, raced, rng }) {
  const fragile = hasTrait(a, 'fragile');
  const mental = a.attrs.mental;
  // Écart entre résultat et attente
  const surprise = expectedRank - rank; // positif = meilleure perf que prévu
  const scale = fragile ? 2.0 : 1.0;
  const stability = 1.25 - mental / 200; // mental élevé = variations plus faibles
  let delta = clamp(surprise * 2.2 * scale * stability, -22, 22);
  if (a.academy) delta = 0;
  if (!raced) delta = 0;
  a.confShort = clamp(round1(a.confShort + delta + (raced ? 1 : 0)), 5, 100);
  a.confLong = clamp(round1(a.confLong + (a.confShort - a.confLong) * (raced ? 0.18 : 0.05)), 5, 100);
  if (raced) {
    a.fatigue = clamp(round1(a.fatigue + fatigueCost + (hasTrait(a, 'workaholic') ? 2 : 0)), 0, 100);
    a.form = clamp(round1(a.form + (rank <= 3 ? 4 : rank <= 10 ? 1.5 : rank > fieldSize * 0.7 ? -2 : 0) + (hasTrait(a, 'professional') ? 1 : 0)), 5, 100);
    a.seasonRaces = (a.seasonRaces || 0) + 1;
    a.careerRaces = (a.careerRaces || 0) + 1;
    a.seasonPoints = round1((a.seasonPoints || 0) + points);
    a.careerPoints = round1((a.careerPoints || 0) + points);
    a.teamConf = clamp(round1(a.teamConf + 2.5), 5, 100);
  }
  a.value = computeValue(a);
  return a;
}
