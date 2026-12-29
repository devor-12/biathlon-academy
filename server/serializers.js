import { COUNTRY_BY_CODE, PURE_ATTRS, TRAITS, TEAM_STATUSES } from './engine/data.js';
import { fullName, ratingOf, normalizeTraining } from './engine/athletes.js';
import { round1 } from './engine/rng.js';
import { transferLockRemainingMs, transferLockLabel } from './engine/world.js';

export function serializeAthlete(a, opts = {}) {
  const c = COUNTRY_BY_CODE[a.country];
  const avgPot = PURE_ATTRS.reduce((s, k) => s + (a.potentials?.[k] ?? a.attrs?.[k] ?? 0), 0) / PURE_ATTRS.length;
  const morale = round1(a.morale ?? a.teamConf ?? 50);
  return {
    id: a.id,
    firstName: a.firstName,
    lastName: a.lastName,
    name: fullName(a),
    age: a.age,
    country: a.country,
    flag: c?.flag || '',
    countryName: c?.name || a.country,
    academy: !!a.academy,
    attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, round1(a.attrs?.[k] ?? 0)])),
    potentials: opts.own ? a.potentials : undefined,
    overall: ratingOf(a.attrs),
    potentialOverall: opts.own ? round1(avgPot) : undefined,
    character: a.character,
    traitLabels: a.character.map((t) => ({ key: t, ...(TRAITS[t] || { name: t, desc: '', icon: '' }) })),
    form: round1(a.form),
    fatigue: opts.own ? round1(a.fatigue) : undefined,
    confShort: round1(a.confShort),
    confLong: round1(a.confLong),
    teamConf: morale,
    morale,
    status: opts.status || undefined,
    statusInfo: opts.status ? { key: opts.status, ...(TEAM_STATUSES[opts.status] || {}) } : undefined,
    training: opts.own ? normalizeTraining(a.training, 1) : undefined,
    value: a.value,
    salary: a.salary,
    seasonPoints: round1(a.seasonPoints || 0),
    seasonRaces: a.seasonRaces || 0,
    careerRaces: a.careerRaces || 0,
    careerPoints: round1(a.careerPoints || 0),
    retained: !!a.retained,
    transferListed: !!a.transferListed,
    transferLockedUntil: a.transferLockedUntil || 0,
    transferLocked: opts.clockMs != null ? transferLockRemainingMs(a, opts.clockMs) > 0 : undefined,
    transferLockLabel: opts.clockMs != null ? transferLockLabel(a, opts.clockMs) || null : undefined,
    foreign: opts.teamCountry ? a.country !== opts.teamCountry : undefined,
    hidden: opts.own ? a.hidden : undefined,
    retentionFee: opts.retentionFee,
  };
}

