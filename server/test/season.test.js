import fs from 'node:fs';

process.env.DATA_DIR = '/tmp/opencode/biathlon-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

const { get, all, run } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const {
  RACE_TYPES, PREVIOUSLY_GENERATED_FEMALE_NAMES, CATEGORIES, EVENT_COUNT, SEASON_WEEKS,
  SALARY_MONTHS_EVENTS, TRAINING_FOCUSES, VENUE_INFO, PURE_ATTRS,
} = await import('../engine/data.js');
const { formatTime, RaceSim } = await import('../engine/race.js');
const { teamStatuses } = await import('../engine/athletes.js');

function log(...a) {
  console.log(...a);
}
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION ÉCHOUÉE : ${msg}`);
  log('  ✓', msg);
}

run(`INSERT INTO users (id, name, name_key, token, created_at) VALUES ('u1','Test Manager','test manager','tok',1)`);

const t0 = Date.now();
const game = W.createGame({ name: 'Test Game', ownerId: 'u1', seed: 12345 });
log(`Partie créée en ${Date.now() - t0} ms (code ${game.code})`);
run(`INSERT INTO members (game_id, user_id, team_id, joined_at) VALUES (?, 'u1', NULL, 1)`, game.id);

const teamCount = get(`SELECT COUNT(*) c FROM teams WHERE game_id=?`, game.id).c;
const athleteCount = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=?`, game.id).c;
const raceCount = get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c;
log(`Équipes: ${teamCount}, athlètes: ${athleteCount}, courses: ${raceCount}`);
assert(teamCount === 180, '180 équipes (3 pays × 3 divisions × 20)');
assert(athleteCount > 1000, 'plus de 1000 athlètes générés');
assert(EVENT_COUNT === 30 && SEASON_WEEKS === 15, 'constantes : 30 étapes sur 15 semaines');

// Monde 100 % masculin
const bannedFirstNames = new Set(PREVIOUSLY_GENERATED_FEMALE_NAMES);
const femaleAthletes = all(`SELECT first_name, last_name FROM athletes WHERE game_id=?`, game.id)
  .filter((a) => bannedFirstNames.has(a.first_name));
assert(femaleAthletes.length === 0, 'tous les athlètes générés sont des hommes (aucun prénom féminin)');
for (const c of ['FRA', 'GER', 'NOR']) {
  const pool = (await import('../engine/data.js')).COUNTRY_BY_CODE[c].firstNames;
  assert(pool.every((n) => !bannedFirstNames.has(n)), `vivier de prénoms masculin pour ${c} (${pool.length} prénoms)`);
}
run(`UPDATE athletes SET first_name='Camille' WHERE id=(SELECT id FROM athletes WHERE game_id=? LIMIT 1)`, game.id);
const migrated = W.migrateToMaleOnlyNames();
assert(migrated >= 1 && get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND first_name='Camille'`, game.id).c === 0, 'migration des prénoms féminins des anciennes parties');
const migratedName = get(`SELECT first_name FROM athletes WHERE game_id=? LIMIT 1`, game.id).first_name;
assert(!bannedFirstNames.has(migratedName), 'prénom migré puisé dans le vivier masculin du pays');

// Caractéristique Récupération, sites préférés et plans d'entraînement présents
const sampleRow = get(`SELECT * FROM athletes WHERE game_id=? LIMIT 1`, game.id);
const sample = W.athleteFromRow(sampleRow);
assert(typeof sample.attrs.recovery === 'number' && typeof sample.potentials.recovery === 'number', 'caractéristique Récupération présente (attribut + potentiel)');
const hiddenKeys = all(`SELECT hidden FROM athletes WHERE game_id=?`, game.id).map((r) => JSON.parse(r.hidden));
assert(hiddenKeys.every((h) => VENUE_INFO[h.preferredCourse] && h.preferredVenue === h.preferredCourse), 'sites préférés : lieux de course réels (pas de profils de terrain)');
assert(sample.training && [0, 1, 2].includes(sample.training.intensity) && TRAINING_FOCUSES[sample.training.focus], 'plan d’entraînement individuel par défaut présent');
// Migration douce d'un athlète legacy (sans récupération, avec ancien parcours)
const legacyId = sample.id;
run(`UPDATE athletes SET attrs=?, potentials=?, hidden=?, character=?, morale=NULL, training=NULL WHERE id=?`,
  JSON.stringify({ ...sample.attrs, recovery: undefined }), JSON.stringify({ ...sample.potentials, recovery: undefined }),
  JSON.stringify({ goldenAge: 27, declineAge: 33, preferredType: 'sprint', preferredCourse: 'montagne' }),
  JSON.stringify(['clutch', 'leader']), legacyId);
const legacyMigrated = W.migrateLegacyData();
const legacyAfter = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, legacyId));
assert(legacyMigrated >= 1 && legacyAfter.attrs.recovery != null && VENUE_INFO[legacyAfter.hidden.preferredCourse], 'migration douce : récupération, traits et site préféré converti en lieu');
assert(legacyAfter.character.includes('gagneur') && legacyAfter.character.includes('leader'), 'migration des anciens traits (clutch → gagneur)');

// Calendrier : 30 étapes, 3 catégories, semaines sans mélange de catégorie, dates dans la semaine
const calendar = W.worldOf(W.getGame(game.id)).calendar;
assert(calendar.length === 30, '30 étapes générées');
const catCount = { 1: 0, 2: 0, 3: 0 };
let calendarErrors = 0;
for (const ev of calendar) {
  catCount[ev.category]++;
  const def = CATEGORIES[ev.category];
  const inds = ev.program.filter((t) => t !== 'relay');
  if (inds.length !== def.individualRaces) calendarErrors++;
  if (!def.relayOptional && ev.program.includes('relay')) calendarErrors++;
  if (inds[inds.length - 1] !== 'mass') calendarErrors++;
  if (ev.program.includes('pursuit')) {
    const pi = ev.program.indexOf('pursuit');
    if (!ev.program.slice(0, pi).includes('sprint')) calendarErrors++;
  }
  const first = new Date(`${ev.dates[0]}T00:00:00Z`);
  const last = new Date(`${ev.dates[ev.dates.length - 1]}T00:00:00Z`);
  const monday = new Date(first);
  const dow = (first.getUTCDay() + 6) % 7;
  monday.setUTCDate(first.getUTCDate() - dow);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  if (first < monday || last > sunday) calendarErrors++;
  if (ev.program.length !== ev.dates.length) calendarErrors++;
}
assert(calendarErrors === 0, 'programmes et dates valides (mass start en dernier, poursuite après sprint, cat. 1 = 4 courses, cat. 2 = 3, cat. 3 = 2 sans relais, aucune étape à cheval sur deux semaines)');
assert(calendar.some((e) => e.category !== 3 && e.program.includes('relay')) && calendar.some((e) => e.category !== 3 && !e.program.includes('relay')), 'relais optionnel selon les étapes de cat. 1/2');
// Note : le relais est optionnel (une étape sur deux) ; on vérifie juste qu'il n'apparaît jamais en catégorie 3.
assert(catCount[1] === 10 && catCount[2] === 10 && catCount[3] === 10, '10 étapes par catégorie (30 au total)');
for (let w = 0; w < SEASON_WEEKS; w++) {
  const evs = calendar.filter((e) => e.week === w);
  if (evs.length !== 2 || evs[0].category === evs[1].category) calendarErrors++;
}
assert(calendarErrors === 0, '2 étapes de catégories différentes par semaine sur 15 semaines');
// Chevauchement minimal des jours de course : deux étapes de 5 et 2 jours ne se chevauchent pas
const w0 = calendar.filter((e) => e.week === 0);
const daysW0 = w0.flatMap((e) => e.dates);
assert(new Set(daysW0).size === daysW0.length, 'semaine 1 : aucun jour de course en double quand les étapes tiennent dans la semaine');

// Prendre une équipe de D3 (ou D1) et vérifier les effectifs par division
for (const div of [1, 2, 3]) {
  const rows = all(
    `SELECT t.id, COUNT(a.id) c FROM teams t LEFT JOIN athletes a ON a.team_id=t.id AND a.academy=0 WHERE t.game_id=? AND t.division=? GROUP BY t.id`,
    game.id, div,
  );
  const min = Math.min(...rows.map((r) => r.c));
  const max = Math.max(...rows.map((r) => r.c));
  log(`  Division ${div}: effectifs ${min}–${max}`);
}
const team = W.teamFromRow(get(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=1 ORDER BY slot LIMIT 1`, game.id));
run(`UPDATE members SET team_id=? WHERE game_id=? AND user_id='u1'`, team.id, game.id);
const info = W.rosterInfo(game.id, team);
log(`Équipe choisie : ${team.name} (${info.count} athlètes, ${info.foreign} étrangers)`);
assert(info.ok, 'effectif initial valide');

const foreignViolations = get(
  `SELECT COUNT(*) c FROM (
     SELECT t.id FROM teams t JOIN athletes a ON a.team_id=t.id AND a.academy=0 AND a.retired=0 AND a.country<>t.country
     WHERE t.game_id=? GROUP BY t.id HAVING COUNT(*) > 2
   )`, game.id,
).c;
assert(foreignViolations === 0, 'aucune équipe IA ne dépasse 2 étrangers');

// Sponsors & démarrage
W.startPreseason(game.id);
assert(get(`SELECT phase FROM games WHERE id=?`, game.id).phase === 'season', 'saison démarrée');

const roster = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id).map(W.athleteFromRow);
const statusMap = teamStatuses(roster);
assert(roster.every((a) => ['meneur', 'cadre', 'rotation', 'espoir'].includes(statusMap.get(a.id))), 'chaque athlète a un statut d’équipe (meneur/cadre/rotation/espoir)');
assert(roster.some((a) => a.morale != null && a.morale > 0), 'moral initial calculé selon la personnalité');

// Inscriptions : IA auto-inscrites, équipe humaine non inscrite par défaut
W.ensureStageRegistrations(game.id, 1, 0);
const aiRegCount = get(`SELECT COUNT(*) c FROM stage_registrations WHERE game_id=? AND season=1 AND event_index=0 AND team_id<>?`, game.id, team.id).c;
assert(aiRegCount >= 170, `inscriptions IA générées pour l’étape 1 (${aiRegCount} clubs)`);
assert(W.getStageRegistration(game.id, 1, 0, team.id) == null, 'équipe humaine non inscrite par défaut (choix libre)');

// Une équipe non inscrite n’a aucun engagé
const ev2 = calendar[2];
// Inscrire l'équipe humaine à toutes les étapes grâce à son effectif
W.setStageRegistration(game.id, 1, 0, team.id, roster.map((a) => a.id));
assert(W.getStageRegistration(game.id, 1, 0, team.id).length === roster.length, 'inscription d’équipe enregistrée');
// Vérification des prérequis poursuite / mass start
const stage0Races = all(`SELECT * FROM races WHERE game_id=? AND season=1 AND event_index=0 AND country='FRA' AND division=1 ORDER BY race_index`, game.id);
const pursuitRace0 = stage0Races.find((r) => r.type === 'pursuit');
if (pursuitRace0) {
  let blockedPursuit = false;
  try { RS.assertRacePrerequisites(pursuitRace0); } catch { blockedPursuit = true; }
  assert(blockedPursuit, 'poursuite refusée avant le sprint de l’étape');
}
const massRace0 = stage0Races.find((r) => r.type === 'mass');
if (massRace0) {
  let blockedMass = false;
  try { RS.assertRacePrerequisites(massRace0); } catch { blockedMass = true; }
  assert(blockedMass, 'mass start refusé avant la fin des courses individuelles de l’étape');
}

// Simuler l'étape 1
const first = RS.simulateEvent(game.id);
const expectedPerLigue = calendar[0].program.length;
assert(first.simulated === expectedPerLigue * 9 && first.simulated >= 18, `étape 1 simulée : ${first.simulated} courses (${expectedPerLigue} par ligue)`);
const mySprint = stage0Races.find((r) => r.type === 'sprint');
if (mySprint) {
  const finished = get(`SELECT * FROM races WHERE id=?`, mySprint.id);
  assert(finished.status === 'finished', 'course de mon équipe terminée');
  const results = JSON.parse(finished.results);
  assert(results.results.length > 0 && results.results[0].time > 0, `résultat valide (${results.results.length} classés, vainqueur ${results.results[0]?.name || results.results[0]?.teamName})`);
}
const massFinished = all(`SELECT results FROM races WHERE game_id=? AND season=1 AND event_index=0 AND type='mass' AND status='finished'`, game.id);
assert(massFinished.length === 9, '9 mass starts simulés (un par ligue)');
assert(massFinished.every((r) => JSON.parse(r.results).results.length <= 30), 'mass start limité aux 30 meilleurs de l’étape');
const pursuitFinished = all(`SELECT results FROM races WHERE game_id=? AND season=1 AND event_index=0 AND type='pursuit' AND status='finished'`, game.id);
assert(pursuitFinished.every((r) => {
  const rows = JSON.parse(r.results).results;
  return rows.every((x) => typeof x.startAt === 'number');
}), 'poursuites : écarts de départ calculés depuis les temps du sprint');

const standings = all(`SELECT * FROM standings WHERE game_id=? AND country=? AND division=1 ORDER BY points DESC`, game.id, team.country);
assert(standings.length === 20 && standings.some((s) => s.points > 0), '20 équipes au classement et points distribués');
assert(first.weeklyDeveloped === false, 'pas de développement hebdomadaire à la première étape de la semaine');

// Étape 2 (même semaine) : la dernière étape déclenche le développement hebdomadaire + moral
const regBefore = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id).map(W.athleteFromRow);
const second = RS.simulateEvent(game.id);
assert(second.weeklyDeveloped === true, 'développement hebdomadaire déclenché à la dernière étape de la semaine');
assert(get(`SELECT current_event FROM games WHERE id=?`, game.id).current_event === 2, 'passage à l’étape 3');
const regAfter = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id).map(W.athleteFromRow);
assert(regAfter.some((a, i) => a.fatigue !== regBefore[i].fatigue || a.form !== regBefore[i].form), 'fatigue/forme mises à jour après la semaine');

// Simuler le reste de la saison en inscrivant l'équipe à chaque étape et en vérifiant les salaires
const newsBefore = get(`SELECT COUNT(*) c FROM news WHERE game_id=? AND team_id=? AND message LIKE '%Salaires%'`, game.id, team.id).c;
const budgetSnapshots = [];
for (let ev = 2; ev < 30; ev++) {
  if (get(`SELECT phase FROM games WHERE id=?`, game.id).phase !== 'season') break;
  W.setStageRegistration(game.id, 1, ev, team.id, roster.map((a) => a.id));
  if (ev === 9 || ev === 19 || ev === 29) {
    budgetSnapshots.push({ ev, budget: get(`SELECT budget FROM teams WHERE id=?`, team.id).budget });
  }
  const s = RS.simulateEvent(game.id);
  if (ev === 9 || ev === 19 || ev === 29) {
    const after = get(`SELECT budget FROM teams WHERE id=?`, team.id).budget;
    const prev = budgetSnapshots[budgetSnapshots.length - 1];
    // Les primes de course peuvent compenser, mais on vérifie les news de salaire
    prev.after = after;
  }
  log(`Étape ${ev + 1} simulée : ${s.simulated} courses${s.seasonEnded ? ' (fin de saison)' : ''}`);
}
const afterSeason = W.getGame(game.id);
assert(afterSeason.phase === 'offseason', 'la saison se termine en intersaison');
const salaryNews = get(`SELECT COUNT(*) c FROM news WHERE game_id=? AND team_id=? AND message LIKE '%Salaires%'`, game.id, team.id).c;
assert(salaryNews - newsBefore === 3, 'salaires versés aux 3 échéances (étapes 10, 20 et 30)');
const seasonRacesCount = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=1`, game.id).c;
assert(seasonRacesCount === 9 * calendar.reduce((s, e) => s + e.program.length, 0), 'toutes les courses de la saison générées et simulées');
const allFinished = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=1 AND status='finished'`, game.id).c;
assert(allFinished === seasonRacesCount, 'toutes les courses de la saison sont terminées');

// Montées/descentes
const allTeams = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA'`, game.id);
assert(allTeams.length === 60 && allTeams.filter((t) => t.division === 1).length === 20, 'la France garde 60 équipes et 20 en D1 après montées/descentes');

// Conservation
const myAthletes = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC`, game.id, team.id);
log(`Fin de saison : ${myAthletes.length} athlètes sous contrat`);
const firstAth = myAthletes[0];
const fee = Math.round(firstAth.value * 0.06);
const budgetBefore = get(`SELECT budget FROM teams WHERE id=?`, team.id).budget;
if (budgetBefore >= fee) {
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, fee, team.id);
  run(`UPDATE athletes SET retained=1 WHERE id=?`, firstAth.id);
  log(`  Conservé ${firstAth.first_name} ${firstAth.last_name} pour ${fee} €`);
}
let blocked = false;
try { W.startNextSeason(game.id); } catch (e) { blocked = true; log('  Démarrage bloqué comme prévu :', e.message.slice(0, 110) + '…'); }
assert(blocked, 'un effectif incomplet empêche de démarrer la saison suivante');

// Reconstruire un effectif valide et démarrer saison 2
const teamAfter = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, team.id));
const rules2 = (await import('../engine/data.js')).DIVISION_RULES[teamAfter.division];
for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND retained=0`, game.id, team.id)) {
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, Math.round(row.value * 0.06), team.id);
  run(`UPDATE athletes SET retained=1 WHERE id=?`, row.id);
}
let rosterNow = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id);
const freePool = all(`SELECT * FROM athletes WHERE game_id=? AND team_id IS NULL AND academy=0 AND retired=0 ORDER BY value ASC`, game.id);
for (const fa of freePool) {
  if (rosterNow.length >= rules2.min) break;
  const t = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, team.id));
  const foreign = rosterNow.filter((a) => a.country !== t.country).length;
  if (fa.country !== t.country && foreign >= 2) continue;
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, fa.value, team.id);
  run(`UPDATE athletes SET team_id=?, retained=1 WHERE id=?`, team.id, fa.id);
  rosterNow = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id);
}
const cal2Check = W.startNextSeason(game.id);
const g2 = W.getGame(game.id);
log(`Nouvelle saison : ${g2.season}, phase ${g2.phase}`);
assert(g2.phase === 'season' && g2.season === 2, 'saison 2 démarrée');
const race2 = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=2`, game.id).c;
const expectedRaceCount2 = 9 * W.worldOf(g2).calendar.reduce((s, e) => s + e.program.length, 0);
assert(race2 === expectedRaceCount2 && W.worldOf(g2).calendar.length === 30, `calendrier de la saison 2 généré (${race2} courses, 30 étapes)`);
W.setStageRegistration(game.id, 2, 0, team.id, rosterNow.map((a) => a.id));
const s2 = RS.simulateEvent(game.id);
log(`Saison 2, étape 1 : ${s2.simulated} courses simulées`);
const ages = all(`SELECT MIN(age) mn, MAX(age) mx FROM athletes WHERE game_id=? AND retired=0`, game.id)[0];
log(`  Âges après vieillissement : ${ages.mn}–${ages.mx} ans`);

// Test d'une course en direct (simulation instantanée)
const pendingRace = get(`SELECT * FROM races WHERE game_id=? AND season=2 AND status='pending' LIMIT 1`, game.id);
if (pendingRace) {
  const out = RS.startRace({ raceId: pendingRace.id, mode: 'instant' });
  log(`Course test instantanée : ${out.result?.results?.length || 0} résultats`);
}

// Moteur de course : aspiration, peloton min/max
{
  const course = {
    kind: 'rouleur', temp: 0, snow: 'Neige damée', wind: { dir: 0, speed: 0 },
    segments: [{ start: 0, len: 12000, grad: 0, kind: 'flat', shoot: null, lap: 0 }],
    total: 12000,
  };
  const attrs = {
    sprint: 55, endurance: 55, speed: 55, power: 55, aspiration: 60, mental: 55, recovery: 55,
    pronePrecision: 55, standingPrecision: 55, proneSpeed: 55, standingSpeed: 55,
  };
  const mk = (id, name) => ({
    key: `${id}:0`, athleteId: id, teamId: `t${id}`, teamName: `Team ${id}`, bib: Number(id), name, country: 'FRA', leg: 0,
    attrs: { ...attrs }, hidden: { goldenAge: 26, declineAge: 32, preferredType: 'mass', preferredCourse: 'Annecy' },
    character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, morale: 50, autoBias: 0, startAt: 0,
  });
  const { createRng } = await import('../engine/rng.js');
  const race = { id: 'unit-draft', type: 'mass', weight: 1 };
  const sim = new RaceSim({ race, course, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: createRng(42) });
  sim.runners[0].attrs.speed = 66;
  sim.runners[1].attrs.speed = 50;
  sim.step(5); sim.step(5);
  const front = sim.runners.find((r) => r.athleteId === '1');
  const back = sim.runners.find((r) => r.athleteId === '2');
  assert(front.draft === 0 && back.draft > 0.2 && back.draftBy === '1:0', 'aspiration : seul le skieur derrière profite de celui devant');
  assert(back.ahead === front && back.aheadGap > 0.3 && back.aheadGap < 25, 'aspiration : skieur devant et écart détectés');
  const sim2 = new RaceSim({ race, course, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: createRng(42) });
  sim2.runners[0].attrs.speed = 66; sim2.runners[1].attrs.speed = 50;
  sim2.runners[0].manual = true; sim2.runners[0].manualEffort = 0.7;
  sim2.runners[1].manual = true; sim2.runners[1].manualEffort = 0.7;
  sim2.step(5); sim2.step(5);
  const front2 = sim2.runners.find((r) => r.athleteId === '1');
  const back2 = sim2.runners.find((r) => r.athleteId === '2');
  assert(back2.draft > 0.2 && back2.energy > front2.energy, 'aspiration : dépense d’énergie réduite derrière un skieur');
  const sim3 = new RaceSim({ race, course, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: createRng(42) });
  assert(sim3.setEffort('2', { min: 40, max: 75 }) && sim3.setEffort('2', { min: 20, max: 150 }), 'consigne min/max acceptée et bornée');
  assert(sim3.runners[1].manualMin === 0.3 && sim3.runners[1].manualMax === 1, 'bornes min/max clampées à 30-100 %');
  assert(sim3.setEffort('2', { min: 80, max: 50 }), 'plage inversée redressée');
  assert(sim3.runners[1].manualMin === 0.8 && sim3.runners[1].manualMax === 0.8, 'min ≤ max garanti');
  sim3.setEffort('2', { min: 40, max: 80 });
  sim3.step(5);
  assert(sim3.runners[1].effort >= 0.4 - 1e-9 && sim3.runners[1].effort <= 0.8 + 1e-9, 'effort de peloton maintenu dans la plage min/max');
  sim3.setEffort('2', { min: 40, max: 80 });
  sim3.runners[1].ahead = null; sim3.runners[1].aheadGap = null;
  const seg = sim3.segmentFor(sim3.runners[1]);
  assert(sim3.manualPackEffort(sim3.runners[1], seg) === 0.4, 'peloton : effort minimum quand aucun skieur devant');
  assert(sim3.setEffort('2', null) && !sim3.runners[1].manual, 'retour au mode automatique');
}

// Vérifications complémentaires
{
  assert(RACE_TYPES.mass.pack && RACE_TYPES.pursuit.pack && RACE_TYPES.relay.pack, 'poursuite, mass start et relais = courses de peloton');
  assert(formatTime(3725) === '62:05', 'formatTime gère les longues durées');
  assert(Object.keys(CATEGORIES).length === 3, '3 catégories d’étapes');
  assert(SALARY_MONTHS_EVENTS.join(',') === '9,19,29', 'salaires versés après les étapes 10, 20 et 30');
  assert(PURE_ATTRS.includes('recovery'), 'Récupération dans les caractéristiques pures');
}

log('Tests terminés avec succès.');
