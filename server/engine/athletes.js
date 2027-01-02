import {
  PURE_ATTRS, ATTR_WEIGHTS, TRAITS, COURSE_KINDS, COUNTRY_BY_CODE, VENUE_NAMES,
  TRAINING_FOCUSES, DEFAULT_TRAINING, TEAM_STATUSES, MAX_ATHLETE_RATING, MIN_SHOOTING_RATING, SHOOTING_ATTRS,
} from './data.js';
import { clamp, round1, round2 } from './rng.js';

export function normalizeAthleteRatings(a) {
  a.attrs ||= {}; a.potentials ||= {};
  for (const key of PURE_ATTRS) {
    const value = Number(a.attrs[key]);
    a.attrs[key] = clamp(Number.isFinite(value) ? value : 50, SHOOTING_ATTRS.includes(key) ? MIN_SHOOTING_RATING : 0, MAX_ATHLETE_RATING);
    const potential = Number(a.potentials[key] ?? a.attrs[key]);
    a.potentials[key] = clamp(Number.isFinite(potential) ? potential : a.attrs[key], a.attrs[key], MAX_ATHLETE_RATING);
  }
  return a;
}

export function ratingOf(attrs) {
  let s = 0;
  for (const k of PURE_ATTRS) s += (attrs?.[k] || 0) * ATTR_WEIGHTS[k];
  return round1(s);
}

export function hasTrait(a, t) {
  return Array.isArray(a?.character) && a.character.includes(t);
}

export function fullName(a) {
  return `${a.firstName} ${a.lastName}`;
}

export function normalizeTraining(plan, fallbackIntensity = 1) {
  const p = plan && typeof plan === 'object' ? plan : {};
  const intensity = [0, 1, 2].includes(Number(p.intensity)) ? Number(p.intensity) : (fallbackIntensity ?? 1);
  const focus = TRAINING_FOCUSES[p.focus] ? p.focus : DEFAULT_TRAINING.focus;
  return { intensity, focus };
}

export function computeValue(a) {
  const r = ratingOf(a.attrs);
  const potAvg = PURE_ATTRS.reduce((s, k) => s + (a.potentials?.[k] ?? a.attrs?.[k] ?? 0), 0) / PURE_ATTRS.length;
  const age = a.age;
  const ageF = age <= 19 ? 1.0 : age <= 22 ? 1.12 : age <= 25 ? 1.18 : age <= 29 ? 1.05 : age <= 31 ? 0.7 : age <= 33 ? 0.4 : 0.2;
  const potential = Math.max(0, potAvg - r) * (age <= 23 ? 0.025 : age <= 26 ? 0.012 : 0.002);
  // Le palmarès augmente la demande sans faire croître la valeur sans limite.
  const performance = 1 + .30 * Math.tanh((a.seasonPoints || 0) / 1800) + .08 * Math.tanh((a.careerPoints || 0) / 9000);
  let v = Math.pow(r / 100, 3.2) * 1600000 * ageF * (1 + Math.min(.5, potential)) * performance;
  if (a.academy) v *= 0.6;
  v = Math.max(8000, Math.round(v / 1000) * 1000);
  return v;
}

export function computeSalary(value) {
  return Math.max(1200, Math.round((value * 0.016 + 1200) / 100) * 100);
}

const PREF_TYPES = ['sprint', 'pursuit', 'individual', 'mass', 'relay'];
const TRAIT_KEYS = Object.keys(TRAITS);
export const PREFERRED_VENUES = VENUE_NAMES;

// Moral de base d'un athlète selon sa personnalité (avant résultats et temps de jeu).
export function moraleBaseline(a) {
  let b = 52;
  if (hasTrait(a, 'positif')) b += 12;
  if (hasTrait(a, 'jovial')) b += 8;
  if (hasTrait(a, 'gagneur')) b += 3;
  if (hasTrait(a, 'professionnel')) b += 2;
  if (hasTrait(a, 'stable')) b += 2;
  if (hasTrait(a, 'leader')) b += 1;
  if (hasTrait(a, 'negatif')) b -= 12;
  if (hasTrait(a, 'morose')) b -= 16;
  return clamp(b, 15, 85);
}

// Sensibilité émotionnelle aux bons/mauvais résultats.
export function traitMoodScale(a) {
  let s = 1;
  if (hasTrait(a, 'gagneur')) s *= 1.35;
  if (hasTrait(a, 'negatif')) s *= 1.5;
  if (hasTrait(a, 'positif')) s *= 0.75;
  if (hasTrait(a, 'professionnel')) s *= 0.75;
  if (hasTrait(a, 'stable')) s *= 0.55;
  if (hasTrait(a, 'morose')) s *= 0.75;
  return s;
}

// Statut d'un athlète dans l'effectif (meneur, cadre, rotation, espoir) selon son rang.
export function statusForRank(rank, total) {
  if (total <= 1) return 'meneur';
  const p = (rank + 1) / total;
  if (rank === 0 || p <= 0.25) return 'meneur';
  if (p <= 0.55) return 'cadre';
  if (p <= 0.8) return 'rotation';
  return 'espoir';
}

// Associe à chaque athlète (professionnel) son statut dans l'équipe.
export function teamStatuses(athletes) {
  const seniors = (athletes || [])
    .filter((a) => !a.academy && !a.retired)
    .slice()
    .sort((x, y) => (y.value || 0) - (x.value || 0) || ratingOf(y.attrs) - ratingOf(x.attrs));
  const map = new Map();
  seniors.forEach((a, i) => map.set(a.id, statusForRank(i, seniors.length)));
  return map;
}

function lastNameKey(country, name) {
  return `${country}:${name}`;
}

// Évite de répéter le même nom de famille dans une équipe et répartit les
// noms les moins utilisés de la partie. Sans contexte (génération isolée),
// conserve un tirage uniforme déterministe.
function pickLastName(rng, country, c, opts) {
  const names = c.lastNames;
  const excluded = opts.excludedLastNames;
  let pool = excluded?.size ? names.filter((n) => !excluded.has(n)) : names;
  if (!pool.length) pool = names;
  const usage = opts.nameUsage;
  if (!usage || names.length < 6) return rng.pick(pool);
  let minUse = Infinity;
  const keys = pool.map((n) => lastNameKey(country, n));
  for (const key of keys) minUse = Math.min(minUse, usage.get(key) || 0);
  const leastUsed = pool.filter((_, i) => (usage.get(keys[i]) || 0) === minUse);
  const chosen = rng.pick(leastUsed);
  const key = lastNameKey(country, chosen);
  usage.set(key, (usage.get(key) || 0) + 1);
  return chosen;
}

export function generateAthlete(rng, opts = {}) {
  const country = opts.country || 'FRA';
  const level = (opts.level ?? 0.4) + (COUNTRY_BY_CODE[country]?.strength?.offset || 0);
  const age = opts.age ?? (rng.chance(0.15) ? rng.int(18, 20) : rng.int(20, 33));
  const c = COUNTRY_BY_CODE[country];

  const mean = 36 + level * 36 + (age <= 20 ? -5 : 0) + (age >= 32 ? 1 : 0);
  // Les professionnels de D1 évoluent sur une échelle élite : environ 80
  // sur les skis et 85 au tir, avec des spécialistes proches du plafond.
  // Ce profil ne s'applique ni à l'académie ni aux autres divisions.
  const elite = opts.division === 1 && !opts.academy;
  const talent = elite ? rng.gauss() * 3 : 0;
  const specialties = rng.shuffle(PURE_ATTRS).slice(0, rng.int(1, 3));
  const attrs = {};
  for (const k of PURE_ATTRS) {
    const minimum = SHOOTING_ATTRS.includes(k) ? MIN_SHOOTING_RATING : 22;
    const eliteBonus = elite ? (SHOOTING_ATTRS.includes(k) ? 22 : 16) + talent : 0;
    attrs[k] = clamp(Math.round(mean + eliteBonus + rng.gauss() * 6 + (specialties.includes(k) ? 10 : 0)), minimum, MAX_ATHLETE_RATING);
  }

  // Resserrer seulement le haut de la distribution, sans affaiblir le gros
  // des effectifs. Dépasser 88 reste réservé aux rares profils initialement
  // au-dessus de 91 ; la moyenne à la génération ne dépasse jamais 90.
  const overall = PURE_ATTRS.reduce((sum, key) => sum + attrs[key] * ATTR_WEIGHTS[key], 0);
  if (overall > 86) {
    const target = Math.min(90, 86 + (overall - 86) * 0.4);
    const minimum = (key) => SHOOTING_ATTRS.includes(key) ? MIN_SHOOTING_RATING : 22;
    const floor = PURE_ATTRS.reduce((sum, key) => sum + minimum(key) * ATTR_WEIGHTS[key], 0);
    const scale = (target - floor) / (overall - floor);
    for (const key of PURE_ATTRS) {
      attrs[key] = Math.floor((minimum(key) + (attrs[key] - minimum(key)) * scale) * 10) / 10;
    }
  }

  const room = age <= 17 ? 34 : age <= 19 ? 26 : age <= 22 ? 18 : age <= 25 ? 11 : age <= 27 ? 5 : 1;
  const potentials = {};
  for (const k of PURE_ATTRS) {
    potentials[k] = clamp(attrs[k] + Math.max(0, Math.round(room * (0.35 + rng() * 0.65))), attrs[k], MAX_ATHLETE_RATING);
  }

  const goldenAge = rng.int(24, 28);
  const declineAge = Math.min(36, goldenAge + rng.int(2, 5));
  const preferredVenue = rng.pick(VENUE_NAMES);
  const hidden = {
    goldenAge,
    declineAge,
    preferredType: rng.pick(PREF_TYPES),
    preferredCourse: preferredVenue,
    preferredVenue,
  };

  const nTraits = rng.chance(0.4) ? 2 : 1;
  const character = rng.shuffle(TRAIT_KEYS).slice(0, nTraits);

  const baseConf = clamp(50 + (level - 0.45) * 25 + rng.gauss() * 6, 20, 85);
  const baseMorale = clamp(moraleBaseline({ character }) + rng.gauss() * 6, 20, 85);
  const firstName = rng.pick(c.firstNames);
  const lastName = pickLastName(rng, country, c, opts);
  const a = {
    country,
    firstName,
    lastName,
    age,
    attrs,
    potentials,
    hidden,
    character,
    form: clamp(50 + rng.gauss() * 8, 20, 85),
    fatigue: clamp(rng() * 8, 0, 100),
    confLong: round1(baseConf),
    confShort: round1(baseConf + rng.gauss() * 6),
    morale: round1(baseMorale),
    teamConf: round1(baseMorale),
    training: { ...DEFAULT_TRAINING },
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

export function generateAcademyAthlete(rng, { country = 'FRA', academyLevel = 1 } = {}) {
  const level = clamp(Math.floor(academyLevel), 1, 5);
  // Au niveau 1, les meilleurs débutants restent sous le sommet de la D3.
  // Chaque amélioration relève le niveau actuel et, par conséquent, le potentiel.
  const athlete = generateAthlete(rng, {
    country, academy: true, age: rng.int(16, 18),
    level: 0.24 + (level - 1) * 0.12 + rng() * 0.12,
  });
  const nationalBonus = (COUNTRY_BY_CODE[country]?.strength?.offset || 0) * 36;
  const ceiling = 54 + (level - 1) * 3 + nationalBonus;
  const minimum = (key) => SHOOTING_ATTRS.includes(key) ? MIN_SHOOTING_RATING : 22;
  const current = PURE_ATTRS.reduce((sum, key) => sum + athlete.attrs[key] * ATTR_WEIGHTS[key], 0);
  if (current > ceiling) {
    const floor = PURE_ATTRS.reduce((sum, key) => sum + minimum(key) * ATTR_WEIGHTS[key], 0);
    const scale = (ceiling - floor) / (current - floor);
    for (const key of PURE_ATTRS) {
      // Garder les spécialités, les notes de tir ≥45 et la marge de progression.
      athlete.attrs[key] = Math.floor((minimum(key) + (athlete.attrs[key] - minimum(key)) * scale) * 10) / 10;
    }
  }
  // Les meilleurs talents du niveau 1 dépassent légèrement le sommet de la D3 ;
  // ceux du niveau 5 peuvent atteindre les meilleurs professionnels de D1.
  const talent = rng();
  const elitePotential = 5 * ((level - 1) / 4) ** 2;
  const targetPotential = clamp(54 + (level - 1) * 4.5 + talent * (10 + (level - 1) * 1.5) + nationalBonus + elitePotential,
    ratingOf(athlete.attrs), MAX_ATHLETE_RATING);
  const currentRating = PURE_ATTRS.reduce((sum, key) => sum + athlete.attrs[key] * ATTR_WEIGHTS[key], 0);
  const potentialRating = PURE_ATTRS.reduce((sum, key) => sum + athlete.potentials[key] * ATTR_WEIGHTS[key], 0);
  for (const key of PURE_ATTRS) {
    const current = athlete.attrs[key], potential = athlete.potentials[key];
    athlete.potentials[key] = round1(targetPotential <= potentialRating
      ? current + (potential - current) * (targetPotential - currentRating) / Math.max(0.001, potentialRating - currentRating)
      : potential + (MAX_ATHLETE_RATING - potential) * (targetPotential - potentialRating) / Math.max(0.001, MAX_ATHLETE_RATING - potentialRating));
  }
  normalizeAthleteRatings(athlete);
  athlete.value = computeValue(athlete);
  athlete.salary = computeSalary(athlete.value);
  return athlete;
}

// Efficacité en course : +2 dans toutes les caractéristiques pures si le format préféré correspond,
// +2 dans la caractéristique associée au terrain si le site (parcours préféré) correspond.
export function effectiveAttrs(athlete, raceType, courseKind, venue) {
  const out = { ...athlete.attrs };
  for (const k of PURE_ATTRS) out[k] = clamp(out[k] ?? 50, 0, MAX_ATHLETE_RATING);
  const hidden = athlete.hidden || {};
  if (hidden.preferredType === raceType) {
    for (const k of PURE_ATTRS) out[k] = Math.min(MAX_ATHLETE_RATING, out[k] + 2);
  }
  const preferredVenue = hidden.preferredCourse || hidden.preferredVenue;
  if (preferredVenue && venue && preferredVenue === venue) {
    const bonusAttr = COURSE_KINDS[courseKind]?.bonusAttr;
    if (bonusAttr && out[bonusAttr] != null) out[bonusAttr] = Math.min(MAX_ATHLETE_RATING, out[bonusAttr] + 2);
  }
  return out;
}

export function preferredTypeBonus(athlete, raceType) {
  return !!(athlete.hidden && athlete.hidden.preferredType === raceType);
}

export function isPreferredVenue(athlete, venue) {
  if (!athlete || !venue) return false;
  const hidden = athlete.hidden || {};
  const pref = hidden.preferredCourse || hidden.preferredVenue;
  return !!pref && pref === venue;
}

// Note d'un athlète pour une course donnée (utilisée par l'IA et le tri des alignements)
export function raceScore(a, raceType, courseKind, opts = {}) {
  const venue = opts.venue || opts.venueName || null;
  const e = effectiveAttrs(a, raceType, courseKind, venue);
  let s;
  if (raceType === 'relay') {
    s =
      e.speed * 0.19 + e.endurance * 0.14 + e.power * 0.09 + e.sprint * 0.09 + e.aspiration * 0.02 +
      e.mental * 0.05 + (e.recovery ?? 50) * 0.06 + e.pronePrecision * 0.09 + e.standingPrecision * 0.14 +
      e.proneSpeed * 0.05 + e.standingSpeed * 0.08;
  } else {
    s =
      e.speed * 0.15 + e.endurance * 0.17 + e.power * 0.11 + e.sprint * 0.09 + e.aspiration * 0.05 +
      e.mental * 0.08 + (e.recovery ?? 50) * 0.06 + e.pronePrecision * 0.08 + e.standingPrecision * 0.09 +
      e.proneSpeed * 0.05 + e.standingSpeed * 0.07;
  }
  if (opts.ignoreState) return s;
  const fat = a.fatigue || 0;
  const form = a.form ?? 50;
  const conf = a.confShort ?? 50;
  const morale = a.morale ?? a.teamConf ?? 50;
  const recovery = e.recovery ?? 50;
  return (
    s + (form - 50) * 0.12 + (conf - 50) * 0.08 + (morale - 50) * 0.05 -
    Math.max(0, fat - 20) * Math.max(0.08, 0.2 - recovery * 0.0012) - (a.seasonRaces || 0) * 0.25
  );
}

const PHYSICAL_ATTRS = ['sprint', 'speed', 'power'];

// Mise à jour hebdomadaire du moral : retour vers la base de personnalité, effet du temps de jeu
// par rapport au statut dans l'équipe (meneur/cadre/rotation/espoir) et bonus d'équipe éventuel.
// Les variations sont volontairement lentes (quelques dixièmes à quelques points par semaine).
export function weeklyMoraleUpdate(a, opts = {}) {
  const { raced = false, status = null, teamMaxRaces = 0, offseason = false, teamBoost = 0 } = opts;
  if (a.morale == null) a.morale = a.teamConf ?? 50;
  const baseline = moraleBaseline(a);
  const drift = (a.academy ? 0.025 : 0.05) * (hasTrait(a, 'stable') ? 0.8 : 1);
  let m = a.morale + (baseline - a.morale) * drift + (teamBoost || 0);
  if (raced) {
    m += hasTrait(a, 'positif') ? 0.8 : 0.3;
    if (hasTrait(a, 'jovial')) m += 0.25;
  }
  if (!a.academy && !offseason && status && teamMaxRaces > 0) {
    const share = TEAM_STATUSES[status]?.share ?? 0.5;
    const expected = teamMaxRaces * share;
    const deficit = expected - (a.seasonRaces || 0);
    if (deficit > 0.75) {
      let sensitivity = 1;
      if (hasTrait(a, 'gagneur')) sensitivity *= 1.35;
      if (hasTrait(a, 'negatif')) sensitivity *= 1.35;
      if (hasTrait(a, 'leader')) sensitivity *= 1.1;
      if (hasTrait(a, 'professionnel')) sensitivity *= 0.7;
      if (hasTrait(a, 'stable')) sensitivity *= 0.75;
      if (hasTrait(a, 'morose')) sensitivity *= 0.6;
      const drop = clamp(deficit * 0.8 * sensitivity, 0, 6);
      m -= drop;
    }
  }
  if (!raced && !a.academy && !offseason && status === 'meneur') m -= hasTrait(a, 'gagneur') ? 0.85 : 0.35;
  a.morale = clamp(round1(m), 5, 100);
  a.teamConf = a.morale;
  return a.morale;
}

// Retour d'une étape sans courir :
// - amené mais laissé au repos (non aligné) : déception plus forte pour un cadre/meneur que pour un second rôle ;
// - laissé à la maison : récupération renforcée, moral qui dépend du statut.
const STAGE_BROUGHT_MORALE = { meneur: -1.3, cadre: -1.0, rotation: -0.55, espoir: -0.3 };
const STAGE_HOME_MORALE = { meneur: -0.45, cadre: -0.15, rotation: 0.25, espoir: 0.5 };

export function applyStageParticipation(a, { brought = false, status = null } = {}) {
  if (!a || a.academy || a.retired) return a;
  if (a.morale == null) a.morale = a.teamConf ?? 50;
  const st = status || 'rotation';
  const scale = traitMoodScale(a) * (hasTrait(a, 'stable') ? 0.85 : 1);
  let mood;
  if (brought) {
    mood = (STAGE_BROUGHT_MORALE[st] ?? -0.5) * scale;
  } else {
    mood = (STAGE_HOME_MORALE[st] ?? 0) * scale;
    // Rester à domicile permet une récupération nettement plus forte qu'en déplacement.
    const recoveryBonus = clamp(6.5 + (a.attrs?.recovery ?? 50) / 50, 7, 9);
    const traitFactor = hasTrait(a, 'travailleur') ? 0.75 : 1;
    a.fatigue = clamp(round1((a.fatigue ?? 0) - recoveryBonus * traitFactor), 0, 100);
  }
  a.morale = clamp(round1(a.morale + mood), 5, 100);
  a.teamConf = a.morale;
  return a;
}

// Développement hebdomadaire (après chaque semaine de course) et à l'intersaison.
// Le plan d'entraînement individuel (intensité + axe) pilote la progression et la récupération.
export function developWeekly(a, opts) {
  normalizeAthleteRatings(a);
  const { rng, infra = {}, raced = true, traveled = raced } = opts;
  const plan = normalizeTraining(opts.plan || { intensity: opts.intensity ?? 1, focus: opts.focus || 'equilibre' });
  const focus = TRAINING_FOCUSES[plan.focus] || TRAINING_FOCUSES.equilibre;
  const hidden = a.hidden;
  const age = a.age;
  let phase;
  if (age < hidden.goldenAge) phase = clamp(4 - (age - 16) * .32, .85, 4);
  else if (age <= hidden.declineAge) phase = 0.32;
  else phase = 0;

  const intensityFactor = [0.7, 1.0, 1.35][plan.intensity] ?? 1;
  const trainingLevel = infra.training ?? 1;
  const shootingLevel = infra.shooting ?? 1;
  const gymLevel = infra.gym ?? 1;
  const recoveryLevel = infra.recovery ?? 1;

  // Les bons résultats de la semaine accélèrent l'apprentissage, surtout jeune.
  // Une moyenne évite de récompenser artificiellement le nombre de courses.
  const recent = hidden.developmentResults;
  const success = recent?.races > 0 ? clamp(recent.quality / recent.races, 0, 1) : 0;
  const experienceFactor = 1 + .6 * clamp((30 - age) / 14, 0, 1) * success;
  delete hidden.developmentResults;
  const baseFactor =
    phase * experienceFactor * intensityFactor * (focus.progression ?? 1) * (1 + 0.12 * (trainingLevel - 1)) *
    (hasTrait(a, 'travailleur') ? 1.2 : 1) * (hasTrait(a, 'professionnel') ? 1.08 : 1) *
    (a.academy ? 1.3 : 1);

  const focusAttrs = new Set(focus.attrs || PURE_ATTRS);
  for (const k of PURE_ATTRS) {
    if (baseFactor > 0 && a.attrs[k] < a.potentials[k]) {
      let mult = 1;
      if (focus.key === 'equilibre') mult = 1;
      else if (focus.key === 'recuperation') mult = k === 'recovery' ? 1.9 : 0.25;
      else mult = focusAttrs.has(k) ? 1.4 : 0.65;
      let f = baseFactor * mult;
      if (SHOOTING_ATTRS.includes(k)) f *= 1 + 0.2 * (shootingLevel - 1);
      if (PHYSICAL_ATTRS.includes(k)) f *= 1 + 0.2 * (gymLevel - 1);
      if (k === 'recovery') f *= 1 + 0.1 * (recoveryLevel - 1);
      const gain = 0.15 * f * (0.25 + rng() * 1.5);
      a.attrs[k] = round1(Math.min(a.potentials[k], a.attrs[k] + gain));
    }
    if (age > hidden.declineAge && rng.chance(0.35)) {
      const loss = 0.06 + rng() * 0.2 + (age - hidden.declineAge) * 0.03;
      a.attrs[k] = round1(Math.max(20, a.attrs[k] - loss));
    }
  }

  // Récupération / fatigue (caractéristique Récupération + infrastructure + plan individuel).
  // La récupération est plus rapide qu'auparavant, avec un bonus net les semaines sans course
  // (athlètes restés à domicile ou laissés au repos).
  const recoveryAttr = a.attrs.recovery ?? 50;
  let recovery = 15 + 3.5 * (recoveryLevel - 1) + (recoveryAttr - 50) * 0.16;
  if (plan.intensity === 2) recovery -= 2;
  else if (plan.intensity === 0) recovery += 4;
  recovery += (focus.recoveryBonus || 0) * 0.65;
  if (hasTrait(a, 'travailleur')) recovery -= 1.5;
  if (hasTrait(a, 'jovial')) recovery += 1.5;
  if (hasTrait(a, 'stable')) recovery += 0.75;
  if (!raced) recovery += 2;
  // Un remplaçant en déplacement récupère moins qu'un athlète resté au club.
  if (!traveled) recovery += 6;
  a.fatigue = clamp(round1(a.fatigue - recovery), 0, 100);

  if (a.morale == null) a.morale = a.teamConf ?? 50;
  // Forme : converge vers 50, influencée par la confiance courte et le moral
  a.form = clamp(
    round1(a.form + (50 + (a.confShort - 50) * 0.25 + (a.morale - 55) * 0.1 - a.form) * 0.14 + rng.gauss() * 3),
    5, 100,
  );
  // Confiance longue : suit la confiance courte, lentement
  a.confLong = clamp(round1(a.confLong + (a.confShort - a.confLong) * 0.05), 5, 100);
  // La confiance courte revient vers la confiance longue, lentement
  a.confShort = clamp(round1(a.confShort + (a.confLong - a.confShort) * 0.08), 5, 100);
  a.teamConf = a.morale;

  normalizeAthleteRatings(a);
  a.value = computeValue(a);
  return a;
}

export function ageOffseason(a, rng) {
  a.age += 1;
  // Les jeunes de l'academy progressent aussi pendant l'intersaison (2 semaines)
  for (let i = 0; i < 2; i++) {
    weeklyMoraleUpdate(a, { raced: false, offseason: true });
    developWeekly(a, {
      rng, plan: { intensity: 1, focus: 'equilibre' },
      infra: { training: 1, shooting: 1, gym: 1, recovery: 2 }, raced: false,
    });
  }
  a.fatigue = clamp(round1(a.fatigue - 20 - ((a.attrs.recovery ?? 50) - 50) * 0.12), 0, 100);
  a.seasonRaces = 0;
  a.seasonPoints = 0;
  a.value = computeValue(a);
  a.salary = computeSalary(a.value);
  return a;
}

// Mise à jour après une course (confiance, moral, fatigue, forme, points)
export function applyRaceOutcome(a, { rank, fieldSize, expectedRank, points, fatigueCost, raced, rng, venue, category }) {
  const mental = a.attrs.mental;
  if (a.morale == null) a.morale = a.teamConf ?? 50;
  // Écart entre résultat et attente
  const surprise = expectedRank - rank; // positif = meilleure perf que prévu
  const sensitivity = traitMoodScale(a);
  const stability = (1.25 - mental / 200) * (hasTrait(a, 'stable') ? 0.85 : 1); // mental élevé = variations plus faibles
  // Impact modéré des résultats sur la confiance : quelques points au maximum par course.
  let delta = clamp(surprise * 1.05 * sensitivity * stability, -9, 9);
  if (a.academy) delta = 0;
  if (!raced) delta = 0;
  a.confShort = clamp(round1(a.confShort + delta + (raced ? 0.3 : 0)), 5, 100);
  a.confLong = clamp(round1(a.confLong + (a.confShort - a.confLong) * (raced ? 0.10 : 0.04)), 5, 100);

  if (raced) {
    // Moral : dépend des résultats, de la personnalité et du fait de courir sur son site préféré.
    // Variations bornées à quelques points pour éviter les montagnes russes d'un week-end à l'autre.
    let moodDelta = clamp(surprise * 0.45, -4, 4) * sensitivity;
    if (isPreferredVenue(a, venue)) {
      let bonus = 2.2 + (hasTrait(a, 'positif') ? 0.4 : 0) + (hasTrait(a, 'jovial') ? 0.4 : 0);
      if (hasTrait(a, 'gagneur')) bonus += 0.5;
      if (hasTrait(a, 'negatif')) bonus *= 0.75;
      moodDelta += bonus;
    }
    if (rank <= 3) moodDelta += hasTrait(a, 'gagneur') ? 2.2 : 0.8;
    if (fieldSize > 0 && rank > fieldSize * 0.7) {
      moodDelta -= hasTrait(a, 'negatif') ? 2 : 0.8;
    }
    if (category && category < 3 && rank <= 3 && hasTrait(a, 'gagneur')) moodDelta += 0.7;
    a.morale = clamp(round1(a.morale + moodDelta), 5, 100);

    const recoveryAttr = a.attrs.recovery ?? 50;
    const fatigueMult = clamp(1.12 - recoveryAttr / 250, 0.72, 1.15);
    a.fatigue = clamp(
      round1(a.fatigue + fatigueCost * fatigueMult + (hasTrait(a, 'travailleur') ? 1 : 0)),
      0, 100,
    );
    let formDelta = rank <= 3 ? 4 : rank <= 10 ? 1.5 : (fieldSize > 0 && rank > fieldSize * 0.7 ? -2 : 0);
    if (hasTrait(a, 'professionnel')) formDelta += 1;
    if (hasTrait(a, 'gagneur') && rank <= 3) formDelta += 1;
    if (hasTrait(a, 'negatif') && fieldSize > 0 && rank > fieldSize * 0.7) formDelta -= 1;
    if (hasTrait(a, 'jovial') && rank <= 10) formDelta += 0.5;
    a.form = clamp(round1(a.form + formDelta), 5, 100);
    a.seasonRaces = (a.seasonRaces || 0) + 1;
    a.careerRaces = (a.careerRaces || 0) + 1;
    const recent = a.hidden.developmentResults || { races: 0, quality: 0 };
    const percentile = fieldSize > 1 ? clamp((fieldSize - rank) / (fieldSize - 1), 0, 1) : 0;
    const surpriseBonus = fieldSize > 1 ? clamp((expectedRank - rank) / (fieldSize - 1), 0, 1) : 0;
    a.hidden.developmentResults = { races: recent.races + 1, quality: recent.quality + clamp((percentile - .5) * 2 + surpriseBonus, 0, 1) };
    a.seasonPoints = round1((a.seasonPoints || 0) + points);
    a.careerPoints = round1((a.careerPoints || 0) + points);
  }
  a.teamConf = a.morale;
  a.value = computeValue(a);
  return a;
}
