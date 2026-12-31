import fs from 'node:fs';

process.env.DATA_DIR = '/tmp/opencode/biathlon-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

const { get, all, run } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const {
  RACE_TYPES, PREVIOUSLY_GENERATED_FEMALE_NAMES, CATEGORIES, EVENT_COUNT, SEASON_WEEKS,
  SALARY_MONTHS_EVENTS, TRAINING_FOCUSES, VENUE_INFO, PURE_ATTRS,
  FACILITIES, facilityUpgradeCost, FACILITY_COST_MULTIPLIER,
} = await import('../engine/data.js');
const { formatTime, formatGap, RaceSim } = await import('../engine/race.js');
const { teamStatuses, applyRaceOutcome, weeklyMoraleUpdate, applyStageParticipation, developWeekly } = await import('../engine/athletes.js');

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
let retainedCount = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND retained=1`, game.id, team.id).c;
for (const row of all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND retained=0 ORDER BY value DESC`, game.id, team.id)) {
  if (retainedCount >= rules2.max) break;
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, Math.round(row.value * 0.06), team.id);
  run(`UPDATE athletes SET retained=1 WHERE id=?`, row.id);
  retainedCount++;
}
let rosterNow = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND retained=1`, game.id, team.id);
const freePool = all(`SELECT * FROM athletes WHERE game_id=? AND team_id IS NULL AND academy=0 AND retired=0 ORDER BY value ASC`, game.id);
for (const fa of freePool) {
  if (rosterNow.length >= rules2.min) break;
  const t = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, team.id));
  const foreign = rosterNow.filter((a) => a.country !== t.country).length;
  if (fa.country !== t.country && foreign >= 2) continue;
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, fa.value, team.id);
  run(`UPDATE athletes SET team_id=?, retained=1 WHERE id=?`, team.id, fa.id);
  rosterNow = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 AND retained=1`, game.id, team.id);
}
const cal2Check = W.startNextSeason(game.id);
const g2 = W.getGame(game.id);
log(`Nouvelle saison : ${g2.season}, phase ${g2.phase}`);
assert(g2.phase === 'season' && g2.season === 2, 'saison 2 démarrée');
const race2 = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=2`, game.id).c;
const expectedRaceCount2 = 9 * W.worldOf(g2).calendar.reduce((s, e) => s + e.program.length, 0);
assert(race2 === expectedRaceCount2 && W.worldOf(g2).calendar.length === 30, `calendrier de la saison 2 généré (${race2} courses, 30 étapes)`);
const team2 = W.teamFromRow(get(`SELECT * FROM teams WHERE id=?`, team.id));
const roster2 = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC`, game.id, team.id).map(W.athleteFromRow);
const focused = roster2[0];
const rested = roster2[1];

// --- Liste des transferts en cours de saison : persistance, libération de place active, expiration des offres
{
  const aiListed = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND transfer_listed=1`, game.id).c;
  assert(aiListed > 0, `liste des transferts : ${aiListed} athlètes IA listés pour la saison`);
  const listTarget = roster2.find((a) => a.country === team2.country) || roster2[0];
  const infoBefore = W.rosterInfo(game.id, team2);
  W.setAthleteTransferListed(game.id, team2, listTarget.id, true);
  const infoListed = W.rosterInfo(game.id, team2);
  const storedListed = get(`SELECT transfer_listed FROM athletes WHERE id=?`, listTarget.id).transfer_listed;
  assert(storedListed === 1 && infoListed.count === infoBefore.count - 1 && infoListed.total === infoBefore.total && infoListed.listed === 1,
    'athlète listé : persistant et libère une place dans l’effectif actif');
  const otherTeam = get(`SELECT id FROM teams WHERE game_id=? AND id<>? ORDER BY slot LIMIT 1`, game.id, team2.id);
  const offerId = `offer-list-${game.id}`;
  run(
    `INSERT INTO offers (id, game_id, athlete_id, from_team_id, to_team_id, amount, status, season, created_at, kind) VALUES (?,?,?,?,?,?,'pending',?,?,'transfer')`,
    offerId, game.id, listTarget.id, team2.id, otherTeam.id, listTarget.value, 2, Date.now(),
  );
  W.setAthleteTransferListed(game.id, team2, listTarget.id, false);
  const infoUnlisted = W.rosterInfo(game.id, team2);
  const storedUnlisted = get(`SELECT transfer_listed FROM athletes WHERE id=?`, listTarget.id).transfer_listed;
  const offerAfter = get(`SELECT status FROM offers WHERE id=?`, offerId).status;
  assert(storedUnlisted === 0 && infoUnlisted.count === infoBefore.count && offerAfter === 'expired',
    'retrait de la liste : place active restituée et offres en attente expirées');
}

// --- Relais : points d'équipe uniquement (aucun point individuel pour les relayeurs)
{
  const relayRace2 = get(
    `SELECT * FROM races WHERE game_id=? AND season=2 AND type='relay' AND status='pending' AND country<>? ORDER BY event_index, race_index LIMIT 1`,
    game.id, team2.country,
  ) || get(`SELECT * FROM races WHERE game_id=? AND season=2 AND type='relay' AND status='pending' LIMIT 1`, game.id);
  assert(!!relayRace2, 'une course de relais est disponible en saison 2');
  const beforePts = new Map(all(`SELECT id, season_points, career_points FROM athletes WHERE game_id=?`, game.id)
    .map((r) => [r.id, { season: r.season_points, career: r.career_points }]));
  const relayOut = RS.simulateRaceInstant(relayRace2.id);
  assert(relayOut.type === 'relay' && relayOut.results.length > 0, 'relais simulé avec classement par équipes');
  const relayMembers = relayOut.results.flatMap((tm) => tm.members);
  assert(relayMembers.length >= 4 && relayMembers.every((m) => m.points === 0), 'relais : aucun point individuel attribué aux relayeurs');
  const memberIds = [...new Set(relayMembers.map((m) => m.athleteId))];
  const athletesWithPoints = memberIds.filter((id) => {
    const row = get(`SELECT season_points, career_points FROM athletes WHERE id=?`, id);
    const prev = beforePts.get(id);
    return row && prev && (row.season_points !== prev.season || row.career_points !== prev.career);
  });
  assert(athletesWithPoints.length === 0, 'relais : season_points et career_points des relayeurs inchangés');
  const winnerTeam = relayOut.results[0];
  assert(winnerTeam.points > 0, 'relais : des points sont bien attribués à l’équipe');
  const teamRowAfter = get(`SELECT season_points, budget FROM teams WHERE id=?`, winnerTeam.teamId);
  const standAfter = get(`SELECT points FROM standings WHERE game_id=? AND team_id=?`, game.id, winnerTeam.teamId);
  assert(teamRowAfter.season_points > 0 && standAfter.points >= winnerTeam.points, 'relais : les points d’équipe alimentent le club et le classement');
}

// Étape 1 de la saison 2 : focus amené mais laissé au repos, rested resté à la maison
{
  const bringIds = roster2.filter((a) => a.id !== rested.id).map((a) => a.id);
  W.setStageRegistration(game.id, 2, 0, team.id, bringIds);
  const racingIds = roster2.filter((a) => a.id !== focused.id && a.id !== rested.id).map((a) => a.id);
  const eventRaces2 = all(
    `SELECT * FROM races WHERE game_id=? AND season=2 AND event_index=0 AND country=? AND division=? ORDER BY race_index`,
    game.id, team2.country, team2.division,
  );
  const starters = (await import('../engine/data.js')).DIVISION_RULES[team2.division].starters;
  for (const rc of eventRaces2) {
    if (rc.type === 'mass') continue;
    const need = rc.type === 'relay' ? 4 : starters;
    const ids = racingIds.slice(0, Math.min(need, racingIds.length));
    run(
      `INSERT INTO lineups (race_id, team_id, athlete_ids, tactic, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(race_id, team_id) DO UPDATE SET athlete_ids=excluded.athlete_ids, tactic=excluded.tactic, updated_at=excluded.updated_at`,
      rc.id, team.id, JSON.stringify(ids), 'balanced', Date.now(),
    );
  }
  const beforeFocused = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, focused.id));
  const beforeRested = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, rested.id));
  const s2 = RS.simulateEvent(game.id);
  log(`Saison 2, étape 1 : ${s2.simulated} courses simulées, développement hebdo=${s2.weeklyDeveloped}`);
  assert(s2.weeklyDeveloped === false, 'saison 2 : étape 1 de la semaine sans développement hebdomadaire');
  // Les statuts d'équipe sont recalculés après les courses (la valeur des coureurs évolue).
  const rosterAfterStage = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, game.id, team.id).map(W.athleteFromRow);
  const statusMapAfter = teamStatuses(rosterAfterStage);
  const expectedFocused = JSON.parse(JSON.stringify(beforeFocused));
  const expectedRested = JSON.parse(JSON.stringify(beforeRested));
  applyStageParticipation(expectedFocused, { brought: true, status: statusMapAfter.get(focused.id) });
  applyStageParticipation(expectedRested, { brought: false, status: statusMapAfter.get(rested.id) });
  const afterFocused = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, focused.id));
  const afterRested = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, rested.id));
  assert(afterFocused.morale === expectedFocused.morale && afterFocused.fatigue === beforeFocused.fatigue, 'amené sans courir : moral ajusté selon statut et fatigue inchangée');
  assert(afterRested.morale === expectedRested.morale && afterRested.fatigue === expectedRested.fatigue, 'resté à la maison : récupération et moral ajustés selon statut');
  assert(afterRested.fatigue <= beforeRested.fatigue, 'resté à la maison : récupération améliorée');
  const again = RS.applyStageParticipationEffects(game.id, 2, 0);
  const afterFocused2 = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, focused.id));
  assert(again === false && afterFocused2.morale === afterFocused.morale && afterFocused2.fatigue === afterFocused.fatigue, 'effets de participation appliqués une seule fois par étape');
}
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

// Boucles, tirs par tour, départs échelonnés et boucles de pénalité
{
  const { createRng } = await import('../engine/rng.js');
  const { generateCourse } = await import('../engine/course.js');
  const attrs = {
    sprint: 55, endurance: 55, speed: 55, power: 55, aspiration: 55, mental: 55, recovery: 55,
    pronePrecision: 55, standingPrecision: 55, proneSpeed: 55, standingSpeed: 55,
  };
  const mkE = (id, startAt = 0) => ({
    key: `${id}:0`, athleteId: id, teamId: `t${id}`, teamName: `Team ${id}`, bib: Number(id), name: `Skieur ${id}`, country: 'FRA', leg: 0,
    attrs: { ...attrs }, hidden: { goldenAge: 26, declineAge: 32, preferredType: 'sprint', preferredCourse: 'Annecy' },
    character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, morale: 50, autoBias: 0, startAt,
  });
  const expected = {
    sprint: { distance: 10000, laps: 2, startMode: 'interval', penaltyMode: 'loop' },
    pursuit: { distance: 12500, laps: 4, startMode: 'pursuit', penaltyMode: 'loop' },
    individual: { distance: 20000, laps: 4, startMode: 'interval', penaltyMode: 'time' },
    mass: { distance: 15000, laps: 4, startMode: 'mass', penaltyMode: 'loop' },
    relay: { distance: 30000, laps: 8, startMode: 'relay', penaltyMode: 'loop' },
  };
  for (const [t, exp] of Object.entries(expected)) {
    const def = RACE_TYPES[t];
    assert(def.distance === exp.distance && def.startMode === exp.startMode && def.penaltyMode === exp.penaltyMode, `${t} : distance officielle, mode de départ et pénalité`);
    const course = generateCourse(createRng(42), t, 'montagne');
    const ranges = course.segments.filter((sg) => sg.kind === 'range');
    const sum = course.segments.reduce((acc, sg) => acc + sg.len, 0);
    assert(course.lapCount === exp.laps && ranges.length === exp.laps, `${t} : ${exp.laps} boucles avec exactement un pas de tir par boucle`);
    assert(Math.abs(sum - exp.distance) < 0.01 && course.total === exp.distance, `${t} : distance totale officielle ${exp.distance} m`);
    const stagesOk = ranges.every((rg, i) => {
      const st = t === 'relay' ? def.stages[i % def.stages.length] : def.stages[i];
      return rg.lap === i && rg.shoot === st;
    });
    assert(stagesOk, `${t} : un tir par tour conforme au programme (couché/debout)`);
    assert(course.penalty.mode === exp.penaltyMode && (exp.penaltyMode === 'loop' ? course.penalty.loop === 150 : course.penalty.seconds === 60), `${t} : pénalité ${exp.penaltyMode === 'loop' ? 'par boucle de 150 m' : 'de 60 s'}`);
    const desc = def.description.toLowerCase();
    assert(exp.penaltyMode === 'loop' ? desc.includes('boucle de pénalité') : desc.includes('60 s de pénalité'), `${t} : description officielle de la pénalité`);
    const lastRange = [...ranges].sort((a, b) => b.start - a.start)[0];
    const finishGap = course.total - (lastRange.start + lastRange.len);
    assert(finishGap >= 999.99, `${t} : dernier tir à au moins 1 km de l’arrivée (${Math.round(finishGap)} m)`);
    const loopGapErrors = [];
    for (const rg of ranges) {
      const rgIndex = course.segments.indexOf(rg);
      const after = course.segments[rgIndex + 1];
      const loopEnd = (rg.lap + 1) * course.lapLen;
      const gapToLoopEnd = Math.min(course.total, loopEnd) - (rg.start + rg.len);
      if (!after || after.kind !== 'flat' || after.len < 999.99 || gapToLoopEnd < 999.99) {
        loopGapErrors.push(`${t}/${rg.lap}: ${Math.round(gapToLoopEnd)} m`);
      }
    }
    assert(loopGapErrors.length === 0, `${t} : chaque pas de tir est à au moins 1 km de la fin de sa boucle${loopGapErrors.length ? ` (${loopGapErrors.join(', ')})` : ''}`);
  }
  const finishGapErrors = [];
  for (const kind of ['montagne', 'rouleur', 'technicien']) {
    for (const t of Object.keys(expected)) {
      const c = generateCourse(createRng(123), t, kind);
      const ranges = c.segments.filter((sg) => sg.kind === 'range').sort((a, b) => b.start - a.start);
      const gap = c.total - (ranges[0].start + ranges[0].len);
      if (gap < 999.99) finishGapErrors.push(`${t}/${kind}: ${Math.round(gap)} m`);
    }
  }
  assert(finishGapErrors.length === 0, `dernier tir à ≥ 1 km de l’arrivée sur tous les formats et profils de parcours${finishGapErrors.length ? ` (${finishGapErrors.join(', ')})` : ''}`);
  // Boucle fermée : chaque tour revient exactement à l'altitude de son départ
  const loopElevationErrors = [];
  for (const kind of ['montagne', 'rouleur', 'technicien']) {
    for (const t of Object.keys(expected)) {
      for (let seed = 1; seed <= 20; seed++) {
        const c = generateCourse(createRng(seed), t, kind);
        for (let lap = 0; lap < c.lapCount; lap++) {
          const lapSegs = c.segments.filter((sg) => sg.lap === lap).sort((a, b) => a.start - b.start);
          const first = lapSegs[0];
          const last = lapSegs[lapSegs.length - 1];
          const startElev = first?.elev ?? NaN;
          const endElev = (last?.elev ?? NaN) + ((last?.len ?? 0) * (last?.grad ?? 0)) / 100;
          if (Math.abs(startElev) > 1e-6 || Math.abs(endElev) > 1e-6) {
            loopElevationErrors.push(`${t}/${kind}#${seed}/tour${lap + 1}: ${startElev.toFixed(3)}→${endElev.toFixed(3)}`);
          }
        }
      }
    }
  }
  assert(loopElevationErrors.length === 0, `boucles fermées : arrivée à la même altitude que le départ sur tous les formats, profils et tours${loopElevationErrors.length ? ` (${loopElevationErrors.slice(0, 3).join(', ')})` : ''}`);

  // Départ échelonné sprint : temps total propre, classement au temps de course, temps intermédiaires
  const sprintCourse = generateCourse(createRng(7), 'sprint', 'rouleur');
  const sprint = new RaceSim({ race: { id: 'unit-sprint', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0), mkE('2', 20)], rng: createRng(11) });
  sprint.runners[0].attrs.speed = 35;
  sprint.runners[1].attrs.speed = 95;
  const events = [];
  const snapshots = [];
  let guard = 0;
  while (!sprint.done && guard++ < 2000) {
    sprint.step(5);
    const snap = sprint.snapshot();
    events.push(...snap.ev);
    snapshots.push(snap);
  }
  assert(guard < 2000, 'sprint échelonné terminé');
  assert(snapshots.every((sn) => sn.r.every((row) => row.length === 15)), 'snapshot conserve 15 champs par coureur');
  const started2 = events.find((e) => e.type === 'start' && e.k === '2:0');
  const r2 = sprint.runners.find((r) => r.athleteId === '2');
  assert(started2 && started2.t >= 20 && r2.startAt === 20, 'sprint : second skieur s’élance après son temps de départ échelonné');
  assert(events.filter((e) => e.type === 'split').length === 4, 'sprint : un temps intermédiaire par passage au pas de tir');
  const sprintRes = sprint.results();
  assert(sprintRes.individuals[0].athleteId === '2' && sprintRes.individuals[0].startAt === 20, 'sprint : classement au temps total de course (et non à l’heure de passage)');
  const winner = sprintRes.individuals[0];
  const winnerRunner = sprint.runners.find((r) => r.athleteId === '2');
  assert(Math.abs(winner.time - (winnerRunner.finishTime - 20)) < 0.11 && winner.time < sprintRes.individuals[1].time, 'sprint : temps affiché = temps écoulé depuis le départ individuel');
  assert(winner.splits.length === 2 && winner.splits.every((sp) => sp.elapsed > 0 && sp.lapTime > 0) && winner.splits[1].elapsed > winner.splits[0].elapsed, 'sprint : temps intermédiaires par tour cohérents');
  const snapCols = sprint.snapshot();
  assert(snapCols.splits && snapCols.splits['2:0']?.length === 2, 'snapshot expose les temps intermédiaires');

  // Rapidité de tir : lent = précis mais long, rapide = imprécis mais court
  const shootSlow = new RaceSim({ race: { id: 'unit-shoot-slow', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0)], rng: createRng(19) });
  const shootFast = new RaceSim({ race: { id: 'unit-shoot-fast', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0)], rng: createRng(19) });
  shootSlow.rng = () => 0.9;
  shootFast.rng = () => 0.9;
  assert(shootSlow.setShootSpeed('1', 0) && shootFast.setShootSpeed('1', 100), 'rapidité de tir réglable de 0 à 100');
  const slowEv = shootSlow.enterRange(shootSlow.runners[0], shootSlow.stops[0]);
  const fastEv = shootFast.enterRange(shootFast.runners[0], shootFast.stops[0]);
  assert(slowEv.misses < fastEv.misses, `rapidité de tir : ralentir améliore la précision (${slowEv.misses} vs ${fastEv.misses} fautes)`);
  assert(shootSlow.runners[0].rangeTotal > shootFast.runners[0].rangeTotal + 10, 'rapidité de tir : tir rapide nettement plus court que tir lent');
  // Plan de tir réaliste : installation, 4 intervalles entre balles, sortie.
  const shotsAt = slowEv.shotsAt;
  assert(Array.isArray(shotsAt) && shotsAt.length === 5 && shotsAt.every((x, i) => i === 0 || x > shotsAt[i - 1]), 'tir : 5 horaires de balles strictement croissants');
  const shotIntervals = shotsAt.slice(1).map((x, i) => x - shotsAt[i]);
  assert(shotIntervals.every((iv) => iv >= 1.6 && iv <= 7.4), `tir : intervalles entre balles réalistes (${shotIntervals.map((v) => v.toFixed(1)).join(', ')} s)`);
  assert(slowEv.shootDur > shotsAt[4] && slowEv.shootDur >= 10 && slowEv.shootDur <= 55, 'tir : durée de passage cohérente entre installation, tirs et sortie');
  assert(fastEv.shootDur < slowEv.shootDur && fastEv.shotsAt.length === 5, 'tir : passage plus rapide avec une rapidité élevée');
  // Les attributs de vitesse de tir couché/debout accélèrent le passage.
  const shootSkilled = new RaceSim({ race: { id: 'unit-shoot-attr', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0)], rng: createRng(19) });
  const shootSlowAttr = new RaceSim({ race: { id: 'unit-shoot-attr2', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0)], rng: createRng(19) });
  shootSkilled.rng = () => 0.2; shootSlowAttr.rng = () => 0.2;
  shootSkilled.runners[0].attrs.proneSpeed = 95; shootSkilled.runners[0].attrs.standingSpeed = 95;
  shootSlowAttr.runners[0].attrs.proneSpeed = 10; shootSlowAttr.runners[0].attrs.standingSpeed = 10;
  const evSkilled = shootSkilled.enterRange(shootSkilled.runners[0], shootSkilled.stops[0]);
  const evSlowAttr = shootSlowAttr.enterRange(shootSlowAttr.runners[0], shootSlowAttr.stops[0]);
  assert(evSkilled.shootDur < evSlowAttr.shootDur - 4, `tir : vitesse de tir de l’athlète prise en compte (${evSkilled.shootDur} s vs ${evSlowAttr.shootDur} s)`);
  assert(shootSlow.setShootSpeed('1', 999) && shootSlow.runners[0].shootSpeed === 100, 'rapidité de tir bornée à 100');
  assert(shootFast.setShootSpeed('1', 'auto') && shootFast.runners[0].shootSpeed === null
    && shootFast.shootRapidity(shootFast.runners[0]) >= 10 && shootFast.shootRapidity(shootFast.runners[0]) <= 50,
  'rapidité de tir : retour automatique adapté au vent');
  assert(!shootSlow.setShootSpeed('inconnu', 50), 'rapidité de tir refusée pour un athlète inconnu');
  const shootSnap = shootSlow.snapshot(false);
  assert(shootSlow.pendingEvents.length > 0, 'snapshot(false) conserve les événements en attente');
  assert(shootSnap.ev.length === shootSlow.pendingEvents.length && shootSnap.shootSpeed && shootSnap.shootSpeed['1:0'] === 100 && shootSnap.r[0].length === 15, 'snapshot non destructif expose rapidité de tir et événements sans casser les 15 champs');
  const shootingInfo = shootSnap.shooting && shootSnap.shooting['1:0'];
  assert(shootingInfo && shootingInfo.shotsAt.length === 5 && shootingInfo.hits.length === 5 && shootingInfo.shootDur > 0 && Number.isFinite(shootingInfo.startT), 'snapshot exposé : plan de tir en cours (cibles et horaires) hors des 15 champs coureur');
  shootSlow.snapshot();
  assert(shootSlow.pendingEvents.length === 0, 'snapshot() consomme les événements en attente');

  // Pénalité sprint : boucle réelle de 150 m par faute, sans temps ajouté
  const rngMiss = () => 0.99;
  const penSim = new RaceSim({ race: { id: 'unit-pen', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: [mkE('1', 0)], rng: createRng(3) });
  penSim.rng = rngMiss;
  const penRunner = penSim.runners[0];
  penRunner.dist = penSim.stops[0].start;
  penRunner.nextStopIdx = 1;
  const shootEv = penSim.enterRange(penRunner, penSim.stops[0]);
  assert(shootEv.misses === 5 && shootEv.penMode === 'loop' && penRunner.pendingPenalty === 5, 'sprint : fautes converties en boucles de pénalité en attente');
  assert(penRunner.rangeTotal < 60, 'sprint : aucun temps de pénalité fixe ajouté au temps de tir');
  assert(penSim.pendingEvents.some((e) => e.type === 'rangeEnter' && e.stage === penSim.stops[0].shoot && e.lap === 0), 'sprint : événement d’entrée sur le pas de tir émis');
  for (let i = 0; i < 100 && !penRunner.inPenalty; i++) penSim.step(1);
  const penaltyEv = penSim.pendingEvents.find((e) => e.type === 'penalty');
  assert(penaltyEv && penaltyEv.distance === 750 && penaltyEv.loops === 5, 'sprint : 5 fautes = 5 boucles de 150 m à skier');
  assert(penRunner.inPenalty && penRunner.penaltyTotal === 750 && penRunner.rangeLeft > 0, 'sprint : skieur en boucle de pénalité');
  const penSnap = penSim.snapshot();
  assert((penSnap.r[0][5] & 8) === 8 && penSnap.r[0][6] > 0, 'snapshot signale la boucle de pénalité en cours');
  const beforeLeft = penRunner.penaltyLeft;
  penSim.step(10);
  assert(penRunner.penaltyLeft < beforeLeft && penRunner.speed > 0, 'sprint : la boucle de pénalité se skie réellement');
  let penaltyExitEv = null;
  for (let i = 0; i < 80 && !penaltyExitEv; i++) {
    penSim.step(5);
    const penEvents = penSim.snapshot().ev;
    penaltyExitEv = penEvents.find((e) => e.type === 'rangeExit' && e.afterPenalty);
  }
  assert(penaltyExitEv && penaltyExitEv.misses === 5 && penaltyExitEv.stage === 'prone', 'sprint : événement de sortie du pas de tir émis après la boucle de pénalité');

  // Individuel : 60 s ajoutées par faute, pas de boucle de pénalité
  const indivCourse = generateCourse(createRng(9), 'individual', 'rouleur');
  const indivSim = new RaceSim({ race: { id: 'unit-indiv', type: 'individual', weight: 1 }, course: indivCourse, entrants: [mkE('1', 0)], rng: createRng(5) });
  indivSim.rng = rngMiss;
  const indivRunner = indivSim.runners[0];
  indivRunner.dist = indivSim.stops[0].start;
  indivRunner.nextStopIdx = 1;
  const shootIndiv = indivSim.enterRange(indivRunner, indivSim.stops[0]);
  assert(shootIndiv.misses === 5 && shootIndiv.penMode === 'time' && shootIndiv.pen === 60 && indivRunner.pendingPenalty === 0, 'individuel : 60 s de pénalité par faute');
  assert(indivRunner.rangeTotal === shootIndiv.shootDur && indivRunner.rangeTotal < 60,
    'individuel : les fautes ne rallongent pas le temps passé au tapis');
  let timeExitEv = null;
  for (let i = 0; i < 120 && !timeExitEv; i++) {
    indivSim.step(5);
    const indivEvents = indivSim.snapshot().ev;
    timeExitEv = indivEvents.find((e) => e.type === 'rangeExit' && !e.afterPenalty);
  }
  assert(timeExitEv && timeExitEv.misses === 5 && timeExitEv.stage === 'prone' && indivRunner.timePenalty === 300,
    'individuel : sortie du pas de tir sans attente, 300 s ajoutées au chrono');
}

// Moral : variations ralenties, participation aux étapes et classement cohérent
{
  const { createRng: makeWeeklyRng } = await import('../engine/rng.js');
  const baseAttrs = {
    sprint: 55, endurance: 55, speed: 55, power: 55, aspiration: 55, mental: 55, recovery: 50,
    pronePrecision: 55, standingPrecision: 55, proneSpeed: 55, standingSpeed: 55,
  };
  const mkMoral = (over = {}) => ({
    id: 'moral-test', athleteId: 'moral-test', teamId: 't', country: 'FRA', age: 26,
    attrs: { ...baseAttrs }, potentials: { ...baseAttrs }, hidden: {}, character: [],
    form: 50, fatigue: 40, confShort: 50, confLong: 50, teamConf: 50, morale: 50,
    seasonPoints: 0, careerPoints: 0, seasonRaces: 0, careerRaces: 0, academy: false, retired: false,
    ...over,
  });
  const racedA = mkMoral({ morale: 50 });
  applyRaceOutcome(racedA, { rank: 1, fieldSize: 20, expectedRank: 20, points: 100, fatigueCost: 10, raced: true, venue: 'Annecy', category: 3 });
  assert(racedA.morale - 50 <= 5 && racedA.morale - 50 >= 4, `victoire inattendue : moral modéré (+${(racedA.morale - 50).toFixed(1)} pts)`);
  // Confiance et fatigue : impact modéré des résultats et évolution progressive
  const moderate = mkMoral({ morale: 50, fatigue: 0, confShort: 50, confLong: 50 });
  applyRaceOutcome(moderate, { rank: 1, fieldSize: 20, expectedRank: 20, points: 100, fatigueCost: 6, raced: true, venue: 'Annecy', category: 3 });
  assert(moderate.confShort - 50 > 0 && moderate.confShort - 50 <= 10, `confiance courte : gain plafonné après une victoire inattendue (+${(moderate.confShort - 50).toFixed(1)} pts)`);
  assert(moderate.confLong - 50 < 2, `confiance longue : ne suit la confiance courte que lentement (+${(moderate.confLong - 50).toFixed(1)} pts)`);
  assert(moderate.fatigue > 0 && moderate.fatigue <= 6, `fatigue : coût de course modéré (+${moderate.fatigue.toFixed(1)} pts)`);
  const badRace = mkMoral({ morale: 50, fatigue: 0, confShort: 50, confLong: 50 });
  applyRaceOutcome(badRace, { rank: 20, fieldSize: 20, expectedRank: 1, points: 0, fatigueCost: 6, raced: true, venue: 'Annecy', category: 3 });
  assert(50 - badRace.confShort <= 10, `confiance courte : perte plafonnée après une contre-performance (-${(50 - badRace.confShort).toFixed(1)} pts)`);
  const weeklyFatigue = mkMoral({ fatigue: 60 });
  developWeekly(weeklyFatigue, {
    rng: makeWeeklyRng(77), plan: { intensity: 1, focus: 'equilibre' }, infra: { training: 2, shooting: 1, gym: 1, recovery: 1 }, raced: true,
  });
  assert(60 - weeklyFatigue.fatigue <= 16 && 60 - weeklyFatigue.fatigue >= 14, `récupération hebdomadaire renforcée (-${(60 - weeklyFatigue.fatigue).toFixed(1)} pts)`);
  const weeklyA = mkMoral({ morale: 20, fatigue: 0 });
  weeklyMoraleUpdate(weeklyA, { raced: false, status: null, teamMaxRaces: 0 });
  assert(weeklyA.morale - 20 <= 2.1, `retour vers la base hebdomadaire ralenti (+${(weeklyA.morale - 20).toFixed(1)} pts)`);
  const weeklyDeficit = mkMoral({ morale: 50, fatigue: 0 });
  weeklyMoraleUpdate(weeklyDeficit, { raced: false, status: 'meneur', teamMaxRaces: 100 });
  assert(weeklyDeficit.morale >= 42.5 && weeklyDeficit.morale <= 44.5, `manque de temps de jeu : baisse hebdomadaire bornée (${weeklyDeficit.morale} pts)`);

  const broughtCadre = mkMoral({ morale: 60, fatigue: 40 });
  const broughtEspoir = mkMoral({ morale: 60, fatigue: 40 });
  applyStageParticipation(broughtCadre, { brought: true, status: 'cadre' });
  applyStageParticipation(broughtEspoir, { brought: true, status: 'espoir' });
  assert(broughtCadre.morale < 60 && broughtCadre.fatigue === 40, 'amené sans courir : moral en baisse, pas de récupération bonus');
  assert(broughtCadre.morale < broughtEspoir.morale, 'amené sans courir : baisse plus forte pour un cadre que pour un espoir');
  const homeMeneur = mkMoral({ morale: 60, fatigue: 40 });
  const homeEspoir = mkMoral({ morale: 60, fatigue: 40 });
  applyStageParticipation(homeMeneur, { brought: false, status: 'meneur' });
  applyStageParticipation(homeEspoir, { brought: false, status: 'espoir' });
  assert(homeMeneur.fatigue < 39 && homeEspoir.fatigue < 39, 'resté à la maison : récupération améliorée');
  assert(homeEspoir.morale > homeMeneur.morale && homeEspoir.morale > 60, 'resté à la maison : moral dépend du statut (espoir valorisé, meneur déçu)');
  const academyAth = mkMoral({ academy: true, morale: 50, fatigue: 40 });
  applyStageParticipation(academyAth, { brought: false, status: 'espoir' });
  assert(academyAth.morale === 50 && academyAth.fatigue === 40, 'academy non affectée par la participation des pros');

  const { createRng } = await import('../engine/rng.js');
  const { generateCourse } = await import('../engine/course.js');
  const sprCourse = generateCourse(createRng(17), 'sprint', 'rouleur');
  const mkE = (id, startAt = 0) => ({
    key: `${id}:0`, athleteId: id, teamId: `t${id}`, teamName: `Team ${id}`, bib: Number(id), name: `Skieur ${id}`, country: 'FRA', leg: 0,
    attrs: { ...baseAttrs }, hidden: { goldenAge: 26, declineAge: 32, preferredType: 'sprint', preferredCourse: 'Annecy' },
    character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, morale: 50, autoBias: 0, startAt,
  });
  const projSim = new RaceSim({ race: { id: 'unit-proj', type: 'sprint', weight: 1 }, course: sprCourse, entrants: [mkE('1', 0), mkE('2', 30)], rng: createRng(5) });
  const notStarted = projSim.runners.find((r) => r.athleteId === '2');
  projSim.t = 0; const pEarly = projSim.projection(notStarted);
  projSim.t = 12; const pMid = projSim.projection(notStarted);
  assert(Math.abs(pEarly - pMid) < 1e-6, 'classement live : projection d’un coureur pas encore parti stable (ne recule pas)');

  const relayCourse = generateCourse(createRng(23), 'relay', 'rouleur');
  const mkRelayEntrants = () => {
    const list = [];
    let bib = 1;
    for (const tid of ['A', 'B']) {
      for (let leg = 0; leg < 4; leg++) {
        list.push({
          key: `${tid}${leg}:${leg}`, athleteId: `${tid}${leg}`, teamId: tid, teamName: `Team ${tid}`, bib: bib++, name: `${tid} Relayeur ${leg + 1}`, country: 'FRA', leg,
          attrs: { ...baseAttrs }, hidden: { goldenAge: 26, declineAge: 32, preferredType: 'relay', preferredCourse: 'Annecy' },
          character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, morale: 50, autoBias: 0, startAt: 0,
        });
      }
    }
    return list;
  };
  const relayRankSim = new RaceSim({ race: { id: 'unit-relay-rank', type: 'relay', weight: 1 }, course: relayCourse, entrants: mkRelayEntrants(), rng: createRng(29) });
  for (let i = 0; i < 120; i++) relayRankSim.step(5);
  const teamRanks = relayRankSim.computeRanks();
  assert(
    teamRanks.get('A0:0') === teamRanks.get('A1:1') && teamRanks.get('A0:0') === teamRanks.get('A2:2') && teamRanks.get('A0:0') === teamRanks.get('A3:3'),
    'relais : tous les relayeurs d’une équipe partagent le rang affiché',
  );
  // Le classement live en relais doit suivre l’avancement réel (pas l’ordre de création des équipes).
  const relayLiveSim = new RaceSim({ race: { id: 'unit-relay-live-rank', type: 'relay', weight: 1 }, course: relayCourse, entrants: mkRelayEntrants(), rng: createRng(30) });
  for (let i = 0; i < 12; i++) relayLiveSim.step(5);
  const rA0 = relayLiveSim.runners.find((r) => r.key === 'A0:0');
  const rB0 = relayLiveSim.runners.find((r) => r.key === 'B0:0');
  rA0.dist = 500;
  rB0.dist = 900;
  const liveRelayRanks = relayLiveSim.computeRanks();
  assert(
    liveRelayRanks.get('B0:0') === 1 && liveRelayRanks.get('A0:0') === 2 && liveRelayRanks.get('B3:3') === 1,
    'relais : le rang live suit l’avancement réel de l’équipe (les relayeurs pas encore partis ne comptent pas)',
  );
  // Passage de relais : l’équipe qui a terminé sa jambe et dont le relayeur suivant est parti reste classée sur son avancement.
  rA0.legDone = true;
  const rA1 = relayLiveSim.runners.find((r) => r.key === 'A1:1');
  rA1.started = true;
  rA1.dist = rA1.legStart + 250;
  const postHandoffRanks = relayLiveSim.computeRanks();
  assert(postHandoffRanks.get('A1:1') === 1 && postHandoffRanks.get('B0:0') === 2, 'relais : classement cohérent après passage de relais');
  for (const r of relayLiveSim.runners) { r.dist = r.legStart; r.started = r.leg === 0; r.legDone = false; }
  const relaySim = new RaceSim({ race: { id: 'unit-relay', type: 'relay', weight: 1 }, course: relayCourse, entrants: mkRelayEntrants(), rng: createRng(31) });
  assert(Math.abs(relaySim.raceLengthFactor - 3) < 1e-9 && Math.abs(relaySim.relayEffortBonus - 0.08) < 1e-9 && Math.abs(relaySim.relayEnergyFactor - 1.3) < 1e-9,
    'relais : effort et dépense d’énergie adaptés à la longueur totale (30 km)');
  assert(Math.abs(RS.fatigueCostFor({ type: 'relay' }, relayCourse) - 7.5) < 0.05 && RS.fatigueCostFor({ type: 'sprint' }, sprCourse) === 6,
    'relais : fatigue de course adaptée (7,5) et coûts de course modérés');
  {
    const relayDrainA = new RaceSim({ race: { id: 'unit-relay-drain-a', type: 'relay', weight: 1 }, course: relayCourse, entrants: mkRelayEntrants(), rng: createRng(37) });
    const relayDrainB = new RaceSim({ race: { id: 'unit-relay-drain-b', type: 'relay', weight: 1 }, course: relayCourse, entrants: mkRelayEntrants(), rng: createRng(37) });
    relayDrainB.relayEnergyFactor = 1;
    for (let i = 0; i < 20; i++) { relayDrainA.step(5); relayDrainB.step(5); }
    const sumEnergy = (sim) => sim.runners.reduce((acc, r) => acc + r.energy, 0);
    assert(sumEnergy(relayDrainA) < sumEnergy(relayDrainB), 'relais : dépense d’énergie supérieure par rapport à un facteur neutre');
    const effortRunner = relayDrainB.runners[0];
    effortRunner.dist = effortRunner.legStart + relayDrainB.legLen * 0.5;
    effortRunner.energy = 100; effortRunner.shortEnergy = 100; effortRunner.noise = 0; effortRunner.draft = 0; effortRunner.misses = 0;
    relayDrainB.relayEffortBonus = 0.08;
    const effortWithBonus = relayDrainB.autoEffort(effortRunner, { grad: 0 });
    relayDrainB.relayEffortBonus = 0;
    const effortWithoutBonus = relayDrainB.autoEffort(effortRunner, { grad: 0 });
    assert(Math.abs((effortWithBonus - effortWithoutBonus) - 0.08) < 1e-9, 'relais : effort automatique de base majoré (+8 %)');
  }
  const relayEvents = [];
  let guardR = 0;
  while (!relaySim.done && guardR++ < 8000) {
    relaySim.step(5);
    if (relaySim.pendingEvents.length) {
      relayEvents.push(...relaySim.pendingEvents);
      relaySim.pendingEvents = [];
    }
  }
  assert(guardR < 8000 && relayEvents.filter((e) => e.type === 'handoff').length === 6, 'relais : 6 passages de relais (3 par équipe)');
  const handoffEv = relayEvents.find((e) => e.type === 'handoff' && e.teamId === 'A' && e.leg === 0);
  assert(
    handoffEv && handoffEv.fromName && handoffEv.toName && handoffEv.teamName === 'Team A' && handoffEv.nextLeg === 1 && handoffEv.toKey === 'A1:1',
    'relais : événement handoff enrichi (équipe, relayeurs, jambe suivante)',
  );
}

// Parcours : pentes adoucies, approche d'arrivée, classements et temps intermédiaires
{
  const { createRng, round1 } = await import('../engine/rng.js');
  const { generateCourse } = await import('../engine/course.js');
  const slopeLimits = {
    montagne: { climb: 5.4, descent: -5.6 },
    rouleur: { climb: 3.9, descent: -4.5 },
    technicien: { climb: 4.6, descent: -5.9 },
  };
  const slopeErrors = [];
  for (const [kind, lim] of Object.entries(slopeLimits)) {
    for (const type of Object.keys(RACE_TYPES)) {
      for (let seed = 1; seed <= 4; seed++) {
        const c = generateCourse(createRng(seed * 97 + type.length * 13), type, kind);
        for (const sg of c.segments) {
          if (sg.kind === 'climb' && sg.grad > lim.climb + 1e-9) slopeErrors.push(`${kind}/${type}#${seed} montée ${sg.grad}%`);
          if (sg.kind === 'descent' && sg.grad < lim.descent - 1e-9) slopeErrors.push(`${kind}/${type}#${seed} descente ${sg.grad}%`);
          if (Math.abs(sg.grad) > 5.95) slopeErrors.push(`${kind}/${type}#${seed} pente ${sg.grad}%`);
        }
        const lastSeg = c.segments[c.segments.length - 1];
        if (lastSeg.kind !== 'flat' || lastSeg.len < 999.99) slopeErrors.push(`${kind}/${type}#${seed} approche finale ${lastSeg.kind}/${Math.round(lastSeg.len)} m`);
        const ranges = c.segments.filter((sg) => sg.kind === 'range').sort((a, b) => b.start - a.start);
        const finishGap = c.total - (ranges[0].start + ranges[0].len);
        if (finishGap < 999.99) slopeErrors.push(`${kind}/${type}#${seed} dernier tir à ${Math.round(finishGap)} m de l’arrivée`);
        if (!c.segments.some((sg) => sg.kind === 'climb') || !c.segments.some((sg) => sg.kind === 'descent')) {
          slopeErrors.push(`${kind}/${type}#${seed} relief incomplet`);
        }
      }
    }
  }
  assert(slopeErrors.length === 0, `pentes adoucies et approche d’arrivée respectées sur tous les parcours${slopeErrors.length ? ` (${slopeErrors.slice(0, 3).join(' ; ')})` : ''}`);

  // Ordre de départ aléatoire déterministe pour les départs échelonnés
  const makeSlots = (n) => Array.from({ length: n }, (_, i) => ({ key: `s${i}`, startAt: 0 }));
  const drawA = makeSlots(36);
  RS.assignIntervalStarts(drawA, 'race-draw-alpha', 10);
  const slotsA = drawA.map((e) => Math.round(e.startAt / 10));
  assert(new Set(slotsA).size === 36 && Math.max(...slotsA) === 35 && Math.min(...slotsA) === 0 && Math.max(...drawA.map((e) => e.startAt)) === 350, 'départ échelonné : créneaux 0..35 s uniques et complets');
  assert(slotsA.some((s, i) => s !== i), 'départ échelonné : ordre aléatoire (pas l’ordre d’inscription)');
  const drawB = makeSlots(36);
  RS.assignIntervalStarts(drawB, 'race-draw-alpha', 10);
  assert(drawB.every((e, i) => e.startAt === drawA[i].startAt), 'départ échelonné : tirage reproductible pour la même course');
  const drawC = makeSlots(36);
  RS.assignIntervalStarts(drawC, 'race-draw-beta', 10);
  assert(drawC.some((e, i) => e.startAt !== drawA[i].startAt), 'départ échelonné : tirage différent pour une autre course');
  const individualEntrants = makeSlots(20).map((e) => ({ ...e, startAt: 0 }));
  RS.assignIntervalStarts(individualEntrants, 'race-draw-ind', 15);
  const indSlots = individualEntrants.map((e) => Math.round(e.startAt / 15));
  assert(new Set(indSlots).size === 20 && Math.max(...indSlots) === 19 && Math.max(...individualEntrants.map((e) => e.startAt)) === 285 && indSlots.some((s, i) => s !== i), 'individuel : départs échelonnés de 15 s dans un ordre aléatoire');

  const baseAttrs = {
    sprint: 55, endurance: 55, speed: 55, power: 55, aspiration: 55, mental: 55, recovery: 55,
    pronePrecision: 55, standingPrecision: 55, proneSpeed: 55, standingSpeed: 55,
  };
  const mkRunner = (id, teamId, leg, speed, startAt = 0) => ({
    key: `${id}:${leg}`, athleteId: id, teamId, teamName: `Team ${teamId}`, bib: Number(id), name: `Skieur ${id}`, country: 'FRA', leg,
    attrs: { ...baseAttrs, speed }, hidden: { goldenAge: 26, declineAge: 32, preferredType: 'sprint', preferredCourse: 'Annecy' },
    character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, morale: 50, autoBias: 0, startAt,
  });

  // Sprint / individuel : rang live = temps projeté, résultat final = temps total de course
  const sprintCourse = generateCourse(createRng(101), 'sprint', 'rouleur');
  const sprintEntrants = [
    mkRunner('1', 't1', 0, 42, 0),
    mkRunner('2', 't2', 0, 56, 20),
    mkRunner('3', 't3', 0, 68, 10),
    mkRunner('4', 't4', 0, 82, 30),
  ];
  const liveSprint = new RaceSim({ race: { id: 'unit-live-sprint', type: 'sprint', weight: 1 }, course: sprintCourse, entrants: sprintEntrants, rng: createRng(102) });
  let liveSprintMid = null;
  let liveSprintMidProjections = null;
  const sprintSplitEvents = [];
  let guardS = 0;
  while (!liveSprint.done && guardS++ < 3000) {
    liveSprint.step(5);
    const snap = liveSprint.snapshot();
    sprintSplitEvents.push(...snap.ev.filter((e) => e.type === 'split'));
    if (!liveSprintMid && snap.t >= 120) {
      liveSprintMid = snap;
      liveSprintMidProjections = new Map(liveSprint.runners.map((r) => [r.key, liveSprint.projection(r)]));
    }
  }
  assert(guardS < 3000, 'sprint synthétique terminé');
  assert(liveSprintMid != null, 'instantané intermédiaire du sprint capturé');
  // Les projections doivent provenir du même instant que le classement capturé.
  const projByKey = liveSprintMidProjections;
  const midOrdered = [...liveSprintMid.r].sort((a, b) => a[8] - b[8]);
  const projectionInversions = midOrdered.filter((row, i) => i > 0 && projByKey.get(row[0]) < projByKey.get(midOrdered[i - 1][0]) - 1e-6);
  assert(projectionInversions.length === 0, 'sprint live : le rang affiché suit le temps de course projeté (pas la position sur la piste)');
  const finalSnapSprint = liveSprint.snapshot();
  const finalResSprint = liveSprint.results();
  const sprintRankByKey = new Map(finalSnapSprint.r.map((row) => [row[0], row[8]]));
  assert(finalResSprint.individuals.every((r, i) => sprintRankByKey.get(`${r.athleteId}:0`) === i + 1), 'sprint : classement final et rangs du dernier snapshot identiques');
  assert(finalResSprint.individuals.every((r, i) => i === 0 || finalResSprint.individuals[i - 1].time <= r.time), 'sprint : résultats triés par temps de course croissant');
  assert(finalResSprint.individuals.every((r) => Math.abs(r.gap - (r.time - finalResSprint.individuals[0].time)) < 0.101 && r.gapLabel === formatGap(r.gap)), 'sprint : écarts et libellés d’écart cohérents (précision 0,1 s)');
  assert(finalResSprint.individuals.some((r) => Math.abs(r.time / 5 - Math.round(r.time / 5)) > 0.01), 'sprint : temps d’arrivée continus (pas des paliers de 5 s)');
  for (const grp of Object.values(liveSprint.rankSplits())) {
    const best = grp[0].sp.elapsed;
    const bad = grp.find((x, i) => x.sp.rank !== i + 1 || Math.abs(x.sp.gap - round1(Math.max(0, x.sp.elapsed - best))) > 0.001);
    assert(!bad, 'temps intermédiaires : rang et écart calculés par tour sur les passages connus');
  }
  assert(sprintSplitEvents.length > 0 && sprintSplitEvents.every((e) => Number.isInteger(e.rank) && e.rank >= 1 && typeof e.gap === 'number' && e.gap >= 0), 'événements de split diffusés avec rang et écart');
  const winnerSplits = finalResSprint.individuals[0].splits;
  assert(winnerSplits.length === 2 && winnerSplits.every((sp, i) => sp.rank === 1 || i > 0 || sp.rank >= 1), 'résultats : temps intermédiaires conservés avec leur rang');

  // Mass start : rang live = avancement réel (arrivés puis distance), résultat final = temps
  const massCourse = generateCourse(createRng(111), 'mass', 'rouleur');
  const massEntrants = [
    mkRunner('m1', 't1', 0, 50),
    mkRunner('m2', 't2', 0, 72),
    mkRunner('m3', 't3', 0, 61),
    mkRunner('m4', 't4', 0, 44),
  ];
  const liveMass = new RaceSim({ race: { id: 'unit-live-mass', type: 'mass', weight: 1 }, course: massCourse, entrants: massEntrants, rng: createRng(112) });
  let massMid = null;
  let guardM = 0;
  while (!liveMass.done && guardM++ < 3000) {
    liveMass.step(5);
    const snap = liveMass.snapshot();
    if (!massMid && snap.t >= 150) massMid = snap;
  }
  assert(guardM < 3000 && massMid != null, 'mass start synthétique terminé avec instantané intermédiaire');
  // Comparaison sur l'état figé du snapshot (et non sur les runners après la fin de course).
  const massRows = [...massMid.r].sort((a, b) => a[8] - b[8]);
  const massOrderErrors = massRows.filter((row, i) => {
    if (i === 0) return false;
    const prev = massRows[i - 1];
    const aFin = !!(prev[5] & 2), bFin = !!(row[5] & 2);
    const aStart = !!prev[11], bStart = !!row[11];
    if (aFin && bFin) return prev[9] > row[9] + 1e-6;
    if (aFin !== bFin) return !aFin;
    if (aStart !== bStart) return !aStart;
    return (prev[1] ?? 0) + 0.11 < (row[1] ?? 0);
  });
  assert(massOrderErrors.length === 0, 'mass start live : rang affiché = arrivés puis avancement réel sur la piste');
  const finalSnapMass = liveMass.snapshot();
  const finalResMass = liveMass.results();
  const massRankByKey = new Map(finalSnapMass.r.map((row) => [row[0], row[8]]));
  assert(finalResMass.individuals.every((r, i) => massRankByKey.get(`${r.athleteId}:0`) === i + 1), 'mass start : classement final et rangs du dernier snapshot identiques');
  assert(finalResMass.individuals.some((r) => Math.abs(r.time / 5 - Math.round(r.time / 5)) > 0.01), 'mass start : temps d’arrivée continus (pas des paliers de 5 s)');

  // Relais : rangs d'équipe partagés par les relayeurs, résultats finaux et écarts cohérents
  const relayCourse = generateCourse(createRng(121), 'relay', 'rouleur');
  const mkRelayTeam = (teamId, speed) => [0, 1, 2, 3].map((leg) => mkRunner(`${teamId}${leg}`, teamId, leg, speed));
  const liveRelay = new RaceSim({
    race: { id: 'unit-live-relay', type: 'relay', weight: 1 }, course: relayCourse,
    entrants: [...mkRelayTeam('A', 78), ...mkRelayTeam('B', 58), ...mkRelayTeam('C', 66)], rng: createRng(122),
  });
  let guardL = 0;
  while (!liveRelay.done && guardL++ < 9000) liveRelay.step(5);
  assert(guardL < 9000, 'relais synthétique terminé');
  const finalSnapRelay = liveRelay.snapshot();
  const finalResRelay = liveRelay.results();
  const relayRankByKey = new Map(finalSnapRelay.r.map((row) => [row[0], row[8]]));
  const relayRankMatches = finalResRelay.teams.every((tm, i) => [0, 1, 2, 3].every((leg) => relayRankByKey.get(`${tm.teamId}${leg}:${leg}`) === i + 1));
  assert(finalResRelay.type === 'relay' && relayRankMatches, 'relais : chaque équipe partage son rang et le dernier snapshot correspond au résultat final');
  assert(finalResRelay.teams[0].gap === 0 && finalResRelay.teams[0].gapLabel === '—', 'relais : le vainqueur n’a pas d’écart affiché');
  assert(finalResRelay.teams.every((tm, i) => i === 0 || (tm.time >= finalResRelay.teams[i - 1].time && tm.gap > 0 && Math.abs(tm.gap - (tm.time - finalResRelay.teams[0].time)) < 0.11 && tm.gapLabel === formatGap(tm.gap))), 'relais : écarts finaux et libellés calculés depuis le temps du vainqueur');
}

// ---------------------------------------------------------------------------
// Vitesse de diffusion, avancement automatique et historique d'évolution
// ---------------------------------------------------------------------------
{
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const advGame = W.createGame({ name: 'Auto Advance Test', ownerId: 'u1', seed: 777 });
  const advTeam = W.teamFromRow(get(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=2 ORDER BY slot LIMIT 1`, advGame.id));
  run(`INSERT INTO members (game_id, user_id, team_id, joined_at) VALUES (?, 'u1', ?, 1)`, advGame.id, advTeam.id);
  const advRoster = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0`, advGame.id, advTeam.id).map(W.athleteFromRow);
  W.startPreseason(advGame.id);
  W.setStageRegistration(advGame.id, 1, 0, advTeam.id, advRoster.map((a) => a.id));

  // Historique : point de départ complet, puis points après courses et évolution multiple
  const startHist = all(`SELECT * FROM training_history WHERE game_id=? AND reason='season-start'`, advGame.id);
  assert(startHist.length >= advRoster.length, `historique d’évolution : ${startHist.length} point(s) de départ enregistré(s)`);
  const h0 = startHist[0];
  const h0Attrs = JSON.parse(h0.attrs || '{}');
  assert(
    h0 && PURE_ATTRS.every((k) => typeof h0Attrs[k] === 'number') && typeof h0.overall === 'number'
      && h0.form != null && h0.fatigue != null && h0.morale != null && h0.value > 0 && h0.salary > 0 && /Début de saison 1/.test(h0.label || ''),
    'historique : un point contient note, attributs purs, forme, fatigue, moral, valeur, salaire et libellé',
  );

  // Vitesse ×1/×2/×4 : contrôle serveur, événement socket et pas de simulation multipliés
  const ioEvents = [];
  const fakeIo = { to: (room) => ({ emit: (ev, payload) => ioEvents.push({ room, ev, payload }) }) };
  RS.setIo(fakeIo);
  const speedRace = get(
    `SELECT * FROM races WHERE game_id=? AND season=1 AND event_index=0 AND country=? AND division=? AND type IN ('sprint','individual') ORDER BY race_index LIMIT 1`,
    advGame.id, advTeam.country, advTeam.division,
  );
  assert(!!speedRace, 'une course à départ échelonné disponible pour le test de vitesse');
  const readyEntrants = RS.buildEntrants(speedRace, JSON.parse(speedRace.course));
  const managedTeams = W.humanTeamIds(advGame.id);
  assert(readyEntrants.some((e) => e.playerControlled) && readyEntrants.some((e) => !e.playerControlled)
    && readyEntrants.every((e) => e.playerControlled === managedTeams.has(e.teamId)), 'tactiques de relais : équipes humaines distinguées des équipes IA');
  const liveStart = RS.startRace({ raceId: speedRace.id, mode: 'live' });
  assert(liveStart.live === true && liveStart.speed === 1, 'course live : démarrage en ×1');
  const liveInfo0 = RS.getLiveInfo(speedRace.id, advTeam.id);
  assert(liveInfo0 && liveInfo0.speed === 1 && liveInfo0.snapshot.r.every((row) => row.length === 15), 'course live : liveInfo expose la vitesse et le snapshot à 15 champs');
  const liveStarts = liveInfo0.entrants.map((e) => e.startAt);
  const intervalDef = RACE_TYPES[speedRace.type];
  if (intervalDef.startMode === 'interval') {
    assert(new Set(liveStarts).size === liveStarts.length && liveStarts.some((s, i) => s !== i * intervalDef.startInterval), 'course live : ordre de départ échelonné randomisé');
  }
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'u1', speed: 3 }).ok === false, 'vitesse ×3 refusée');
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'inconnu', speed: 2 }).ok === false, 'vitesse refusée pour un non-membre');
  const t0Live = RS.getLiveInfo(speedRace.id).snapshot.t;
  await sleep(260);
  const t1Live = RS.getLiveInfo(speedRace.id).snapshot.t;
  assert(t1Live > t0Live && t1Live - t0Live >= 0.5 && t1Live - t0Live <= 1.0, `vitesse ×1 : un pas de course subdivisé de 0,5 s par tick de 200 ms (${t0Live} → ${t1Live})`);
  const set4 = RS.applySpeed({ raceId: speedRace.id, userId: 'u1', multiplier: 4 });
  assert(set4.ok === true && set4.speed === 4, 'passage en ×4 accepté');
  assert(ioEvents.some((e) => e.ev === 'race:speed' && e.payload.raceId === speedRace.id && e.payload.speed === 4), 'événement race:speed diffusé lors du changement de vitesse');
  assert(RS.getLiveInfo(speedRace.id).speed === 4, 'liveInfo reflète la vitesse ×4');
  await sleep(260);
  const t2Live = RS.getLiveInfo(speedRace.id).snapshot.t;
  const d24 = t2Live - t1Live;
  assert(d24 >= 2 && d24 <= 4 && Math.abs(d24 * 2 - Math.round(d24 * 2)) < 1e-6, `vitesse ×4 : pas de 0,5 s multipliés par 4 par tick (${t1Live} → ${t2Live})`);
  assert(ioEvents.some((e) => e.ev === 'race:tick' && e.payload.raceId === speedRace.id && e.payload.speed === 4), 'les ticks live diffusent la vitesse ×4');
  assert(!RS.applyPause({ raceId: speedRace.id, userId: 'inconnu', paused: true }).ok, 'pause refusée pour un non-membre');
  assert(!RS.applyPause({ raceId: speedRace.id, userId: 'u1', paused: 'true' }).ok, 'état de pause invalide refusé');
  const pause = RS.applyPause({ raceId: speedRace.id, userId: 'u1', paused: true });
  assert(pause.ok && pause.paused && pause.speed === 4 && pause.pauseVersion === 1, 'pause acceptée sans modifier la vitesse');
  const frozen = RS.getLiveInfo(speedRace.id, advTeam.id);
  assert(frozen.paused && RS.startRace({ raceId: speedRace.id, mode: 'live' }).paused, 'pause conservée lors d’une reprise du direct');
  assert(ioEvents.some((e) => e.ev === 'race:pause' && e.payload.paused && e.payload.pauseVersion === 1), 'pause diffusée à tous les spectateurs');
  assert(RS.applyPause({ raceId: speedRace.id, userId: 'u1', paused: true }).pauseVersion === 1, 'commande de pause idempotente');
  await sleep(520);
  const still = RS.getLiveInfo(speedRace.id, advTeam.id);
  assert(still.snapshot.t === frozen.snapshot.t && JSON.stringify(still.snapshot.r) === JSON.stringify(frozen.snapshot.r)
    && JSON.stringify(still.snapshot.energies) === JSON.stringify(frozen.snapshot.energies), 'pause : temps, positions, tirs et énergies figés');
  const resume = RS.applyPause({ raceId: speedRace.id, userId: 'u1', paused: false });
  assert(resume.ok && !resume.paused && resume.speed === 4 && resume.pauseVersion === 2, 'reprise à la même vitesse, version de pause incrémentée');
  await sleep(260);
  const resumed = RS.getLiveInfo(speedRace.id);
  assert(resumed.snapshot.t > still.snapshot.t && resumed.snapshot.t - still.snapshot.t <= 4, 'reprise sans rattraper le temps de pause');
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'u1', speed: 8 }).ok === true, 'passage en ×8 accepté');
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'u1', speed: 16 }).ok === true, 'passage en ×16 accepté');
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'u1', speed: 32 }).ok === false, 'vitesse ×32 refusée');
  assert(ioEvents.some((e) => e.ev === 'race:speed' && e.payload.raceId === speedRace.id && e.payload.speed === 16), 'événement race:speed diffusé en ×16');
  assert(RS.applySpeed({ raceId: speedRace.id, userId: 'u1', speed: 2 }).speed === 2, 'retour en ×2 accepté');
  RS.discardLiveRaces(advGame.id);
  assert(RS.isRaceLive(speedRace.id) === false, 'courses live de test arrêtées proprement');
  run(`UPDATE races SET status='pending' WHERE id=?`, speedRace.id);

  // Avancement automatique dès la dernière course des ligues humaines
  const humanRaces = all(
    `SELECT * FROM races WHERE game_id=? AND season=1 AND event_index=0 AND country=? AND division=? ORDER BY race_index`,
    advGame.id, advTeam.country, advTeam.division,
  );
  const totalEventRaces = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=1 AND event_index=0`, advGame.id).c;
  for (let i = 0; i < humanRaces.length - 1; i++) {
    const out = RS.startRace({ raceId: humanRaces[i].id, mode: 'instant' });
    assert(!out.advancement && get(`SELECT current_event FROM games WHERE id=?`, advGame.id).current_event === 0, `avancement automatique : étape toujours en cours après la course ${i + 1}/${humanRaces.length}`);
  }
  const lastRace = humanRaces[humanRaces.length - 1];
  ioEvents.length = 0;
  const lastOut = RS.startRace({ raceId: lastRace.id, mode: 'instant' });
  const adv = lastOut.advancement;
  assert(adv && adv.autoAdvanced === true && adv.eventIndex === 0 && adv.seasonEnded === false, 'dernière course de l’étape : passage automatique à l’étape suivante');
  assert(adv.simulated === totalEventRaces - humanRaces.length, `avancement automatique : ${adv.simulated} courses des autres ligues simulées (${totalEventRaces - humanRaces.length} attendues)`);
  assert(get(`SELECT current_event FROM games WHERE id=?`, advGame.id).current_event === 1, 'partie positionnée sur l’étape 2 sans clic supplémentaire');
  assert(
    ioEvents.some((e) => e.ev === 'game:update' && e.payload.reason === 'event-auto-advanced' && e.payload.advancement?.eventIndex === 0),
    'événement game:update event-auto-advanced diffusé avec le résumé d’avancement',
  );
  let redoErr = null;
  try { RS.simulateEvent(advGame.id, { eventIndex: 0 }); } catch (e) { redoErr = e; }
  assert(redoErr && /déjà été avancée/.test(redoErr.message), 'avancement automatique idempotent : l’étape 1 ne peut pas être rejouée');
  assert(RS.maybeAutoAdvance(advGame.id, lastRace.id) === null && get(`SELECT current_event FROM games WHERE id=?`, advGame.id).current_event === 1, 'déclencheur obsolète ignoré et étape non avancée deux fois');

  const raceHist = all(`SELECT * FROM training_history WHERE game_id=? AND reason='race'`, advGame.id);
  assert(raceHist.length > 0 && raceHist.every((h) => h.label && h.overall != null), `historique : ${raceHist.length} point(s) enregistré(s) après les courses`);
  const multiHist = get(`SELECT athlete_id, COUNT(*) c FROM training_history WHERE game_id=? GROUP BY athlete_id HAVING c >= 2 LIMIT 1`, advGame.id);
  assert(!!multiHist && multiHist.c >= 2, 'historique : plusieurs points par athlète disponibles pour le graphique d’évolution');
  assert(W.deleteGameData(advGame.id) === true, 'partie de test d’avancement supprimée');
  assert(get(`SELECT COUNT(*) c FROM training_history WHERE game_id=?`, advGame.id).c === 0, 'historique supprimé avec la partie');
  RS.setIo(null);
}

// Vérifications complémentaires
{
  assert(RACE_TYPES.mass.pack && RACE_TYPES.pursuit.pack && RACE_TYPES.relay.pack, 'poursuite, mass start et relais = courses de peloton');
  assert(formatTime(3725) === '01:02:05.0' && formatTime(3725.4) === '01:02:05.4' && formatTime(65.07) === '00:01:05.1', 'formatTime gère les longues durées au 1/10 de seconde (hh:mm:ss.d)');
  assert(formatGap(0) === '—' && formatGap(0.04) === '+0.1 s' && formatGap(0.4) === '+0.4 s' && formatGap(1.4) === '+1.4 s' && formatGap(12.6) === '+12.6 s' && formatGap(65) === '+1:05.0' && formatGap(3725) === '+1:02:05.0', 'formatGap : écarts au 1/10 de seconde (minimum +0,1 s) puis mm:ss.d/hh:mm:ss.d');
  assert(Object.keys(CATEGORIES).length === 3, '3 catégories d’étapes');
  assert(SALARY_MONTHS_EVENTS.join(',') === '9,19,29', 'salaires versés après les étapes 10, 20 et 30');
  assert(PURE_ATTRS.includes('recovery'), 'Récupération dans les caractéristiques pures');
  const baseTraining = FACILITIES.training.baseCost;
  assert(
    FACILITY_COST_MULTIPLIER === 2 && facilityUpgradeCost('training', 0) === baseTraining && facilityUpgradeCost('training', 1) === baseTraining * 2
      && facilityUpgradeCost('training', 2) === baseTraining * 4 && facilityUpgradeCost('training', 4) === baseTraining * 16
      && facilityUpgradeCost('academy', 0) === 150000 && facilityUpgradeCost('academy', 4) === 2400000,
    'infrastructures : coût exponentiel (×2 par niveau, academy 150 000 € au niveau 1)',
  );
}

// Suppression d'une partie : cascade complète sur toutes les tables liées
{
  const gid = game.id;
  const before = {
    teams: get(`SELECT COUNT(*) c FROM teams WHERE game_id=?`, gid).c,
    athletes: get(`SELECT COUNT(*) c FROM athletes WHERE game_id=?`, gid).c,
    races: get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, gid).c,
  };
  assert(before.teams === 180 && before.athletes > 1000 && before.races > 0, 'partie complète avant suppression');
  const deleted = W.deleteGameData(gid);
  const tables = {
    games: `SELECT COUNT(*) c FROM games WHERE id=?`,
    members: `SELECT COUNT(*) c FROM members WHERE game_id=?`,
    teams: `SELECT COUNT(*) c FROM teams WHERE game_id=?`,
    athletes: `SELECT COUNT(*) c FROM athletes WHERE game_id=?`,
    standings: `SELECT COUNT(*) c FROM standings WHERE game_id=?`,
    races: `SELECT COUNT(*) c FROM races WHERE game_id=?`,
    stage_registrations: `SELECT COUNT(*) c FROM stage_registrations WHERE game_id=?`,
    stage_processing: `SELECT COUNT(*) c FROM stage_processing WHERE game_id=?`,
    sponsors: `SELECT COUNT(*) c FROM sponsors WHERE game_id=?`,
    offers: `SELECT COUNT(*) c FROM offers WHERE game_id=?`,
    news: `SELECT COUNT(*) c FROM news WHERE game_id=?`,
    training_history: `SELECT COUNT(*) c FROM training_history WHERE game_id=?`,
  };
  const leftovers = Object.entries(tables).filter(([, sql]) => get(sql, gid).c !== 0).map(([t]) => t);
  const orphanLineups = get(`SELECT COUNT(*) c FROM lineups WHERE race_id NOT IN (SELECT id FROM races)`).c;
  assert(deleted && leftovers.length === 0 && orphanLineups === 0,
    `suppression de partie : cascade complète${leftovers.length ? ` (restes : ${leftovers.join(', ')})` : ''}`);
  assert(W.deleteGameData(gid) === false, 'suppression d’une partie inexistante sans effet');
}

log('Tests terminés avec succès.');
