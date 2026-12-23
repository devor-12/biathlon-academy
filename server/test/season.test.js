import fs from 'node:fs';
import path from 'node:path';

process.env.DATA_DIR = '/tmp/opencode/biathlon-test';
fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });

const { get, all, run } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const { RACE_TYPES, PREVIOUSLY_GENERATED_FEMALE_NAMES } = await import('../engine/data.js');
const { formatTime, RaceSim } = await import('../engine/race.js');

function log(...a) {
  console.log(...a);
}
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION ÉCHOUÉE : ${msg}`);
  log('  ✓', msg);
}

run(`INSERT INTO users (id, name, name_key, token, created_at) VALUES ('u1','Test Manager','test manager','tok',1)`);

let t0 = Date.now();
const game = W.createGame({ name: 'Test Game', ownerId: 'u1', seed: 12345 });
log(`Partie créée en ${Date.now() - t0} ms (code ${game.code})`);
run(`INSERT INTO members (game_id, user_id, team_id, joined_at) VALUES (?, 'u1', NULL, 1)`, game.id);

const teamCount = get(`SELECT COUNT(*) c FROM teams WHERE game_id=?`, game.id).c;
const athleteCount = get(`SELECT COUNT(*) c FROM athletes WHERE game_id=?`, game.id).c;
const raceCount = get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c;
log(`Équipes: ${teamCount}, athlètes: ${athleteCount}, courses: ${raceCount}`);
assert(teamCount === 180, '180 équipes (3 pays × 3 divisions × 20)');
assert(athleteCount > 1000, 'plus de 1000 athlètes générés');
assert(raceCount === 180, '180 courses par saison');

// Monde 100 % masculin : aucun prénom féminin généré (athlètes, academy, agents libres)
const bannedFirstNames = new Set(PREVIOUSLY_GENERATED_FEMALE_NAMES);
const femaleAthletes = all(`SELECT first_name, last_name FROM athletes WHERE game_id=?`, game.id)
  .filter((a) => bannedFirstNames.has(a.first_name));
assert(femaleAthletes.length === 0, 'tous les athlètes générés sont des hommes (aucun prénom féminin)');
for (const c of ['FRA', 'GER', 'NOR']) {
  const pool = (await import('../engine/data.js')).COUNTRY_BY_CODE[c].firstNames;
  assert(pool.every((n) => !bannedFirstNames.has(n)), `vivier de prénoms masculin pour ${c} (${pool.length} prénoms)`);
}
// Migration douce des anciennes parties : un prénom féminin est remplacé
run(`UPDATE athletes SET first_name='Camille' WHERE id=(SELECT id FROM athletes WHERE game_id=? LIMIT 1)`, game.id);
const migrated = W.migrateToMaleOnlyNames();
assert(migrated >= 1 && get(`SELECT COUNT(*) c FROM athletes WHERE game_id=? AND first_name='Camille'`, game.id).c === 0, 'migration des prénoms féminins des anciennes parties');
const migratedName = get(`SELECT first_name FROM athletes WHERE game_id=? LIMIT 1`, game.id).first_name;
assert(!bannedFirstNames.has(migratedName), 'prénom migré puisé dans le vivier masculin du pays');

// Répartition des effectifs
for (const div of [1, 2, 3]) {
  const rows = all(
    `SELECT t.id, COUNT(a.id) c FROM teams t LEFT JOIN athletes a ON a.team_id=t.id AND a.academy=0 WHERE t.game_id=? AND t.division=? GROUP BY t.id`,
    game.id, div,
  );
  const min = Math.min(...rows.map((r) => r.c));
  const max = Math.max(...rows.map((r) => r.c));
  log(`  Division ${div}: effectifs ${min}–${max}`);
}

// Prendre une équipe de D3
const team = W.teamFromRow(get(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=3 ORDER BY slot LIMIT 1`, game.id));
run(`UPDATE members SET team_id=? WHERE game_id=? AND user_id='u1'`, team.id, game.id);
const info = W.rosterInfo(game.id, team);
log(`Équipe choisie : ${team.name} (${info.count} athlètes, ${info.foreign} étrangers)`);
assert(info.ok, 'effectif initial valide');

// Vérifier la règle des 2 étrangers max
const foreignViolations = get(
  `SELECT COUNT(*) c FROM (
     SELECT t.id FROM teams t JOIN athletes a ON a.team_id=t.id AND a.academy=0 AND a.retired=0 AND a.country<>t.country
     WHERE t.game_id=? GROUP BY t.id HAVING COUNT(*) > 2
   )`, game.id,
).c;
assert(foreignViolations === 0, 'aucune équipe IA ne dépasse 2 étrangers');

// Sponsors de la pré-saison
const sponsors = all(`SELECT * FROM sponsors WHERE game_id=? AND team_id=? AND season=1`, game.id, team.id);
assert(sponsors.length >= 1, 'des offres de sponsors existent');
const signed = get(`SELECT * FROM teams WHERE id=?`, team.id);
log(`Sponsor signé : ${signed.sponsor ? JSON.parse(signed.sponsor).name : 'aucun'} / budget ${signed.budget}`);

// Démarrage de la saison
W.startPreseason(game.id);
assert(get(`SELECT phase FROM games WHERE id=?`, game.id).phase === 'season', 'saison démarrée');

// Simuler le premier week-end
t0 = Date.now();
const summary = RS.simulateEvent(game.id);
log(`Week-end 1 simulé en ${Date.now() - t0} ms : ${summary.simulated} courses`);
assert(summary.simulated === 18, '18 courses simulées au premier week-end (2 par ligue × 9 ligues)');

const myRace = get(
  `SELECT * FROM races WHERE game_id=? AND season=1 AND event_index=0 AND country=? AND division=? ORDER BY race_index LIMIT 1`,
  game.id, team.country, team.division,
);
assert(myRace.status === 'finished', 'la course de mon équipe est terminée');
const results = JSON.parse(myRace.results);
log(`Résultat ${myRace.type} : ${results.results.length} lignes, vainqueur ${results.results[0]?.name || results.results[0]?.teamName}`);
assert(results.results[0].time > 0, 'temps du vainqueur valide');

const standings = all(`SELECT * FROM standings WHERE game_id=? AND country=? AND division=3 ORDER BY points DESC`, game.id, team.country);
assert(standings.length === 20, '20 équipes au classement');
assert(standings.some((s) => s.points > 0), 'des points ont été distribués');
const myStanding = standings.find((s) => s.team_id === team.id);
log(`Mon classement : ${myStanding.points} pts, ${myStanding.played} courses`);

// Simuler toute la saison
for (let i = 2; i <= 10; i++) {
  const g = W.getGame(game.id);
  if (g.phase !== 'season') break;
  const s = RS.simulateEvent(game.id);
  log(`Week-end ${s.eventIndex + 1} simulé (${s.simulated} courses)`);
}
const afterSeason = W.getGame(game.id);
log(`Phase après saison : ${afterSeason.phase}, saison ${afterSeason.season}`);
assert(afterSeason.phase === 'offseason', 'la saison se termine en intersaison');

// Vérifier montées/descentes
const promoted = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=1`, game.id);
assert(promoted.length === 20, 'la D1 garde 20 équipes après montées/descentes');
const allTeams = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA'`, game.id);
assert(allTeams.length === 60, 'la France garde 60 équipes');

// Conserver un joueur
const myAthletes = all(`SELECT * FROM athletes WHERE game_id=? AND team_id=? AND academy=0 AND retired=0 ORDER BY value DESC`, game.id, team.id);
log(`Fin de saison : ${myAthletes.length} athlètes sous contrat`);
const first = myAthletes[0];
const fee = Math.round(first.value * 0.06);
const budgetBefore = get(`SELECT budget FROM teams WHERE id=?`, team.id).budget;
if (budgetBefore >= fee) {
  run(`UPDATE teams SET budget=budget-? WHERE id=?`, fee, team.id);
  run(`UPDATE athletes SET retained=1 WHERE id=?`, first.id);
  log(`  Conservé ${first.first_name} ${first.last_name} pour ${fee} €`);
}

// Vérifier qu'un effectif incomplet bloque bien le démarrage de la saison
let blocked = false;
try {
  W.startNextSeason(game.id);
} catch (e) {
  blocked = true;
  log('  Démarrage bloqué comme prévu :', e.message.slice(0, 100) + '…');
}
assert(blocked, 'un effectif incomplet empêche de démarrer la saison suivante');

// Construire un effectif valide pour la saison 2 : conserver tout le monde et recruter des agents libres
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
log(`  Effectif reconstruit : ${rosterNow.length} athlètes (min ${rules2.min})`);

W.startNextSeason(game.id);
const g2 = W.getGame(game.id);
log(`Nouvelle saison : ${g2.season}, phase ${g2.phase}`);
assert(g2.phase === 'season' && g2.season === 2, 'saison 2 démarrée');
const race2 = get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=2`, game.id);
assert(race2.c === 180, 'calendrier de la saison 2 généré');
const s2 = RS.simulateEvent(game.id);
log(`Saison 2, week-end 1 : ${s2.simulated} courses simulées`);
const ages = all(`SELECT MIN(age) mn, MAX(age) mx FROM athletes WHERE game_id=? AND retired=0`, game.id)[0];
log(`  Âges après vieillissement : ${ages.mn}–${ages.mx} ans`);

// Test d'une course en direct (simulation accélérée sans timers)
const liveRace = get(
  `SELECT * FROM races WHERE game_id=? AND season=? AND status='pending' LIMIT 1`,
  game.id, W.getGame(game.id).season,
);
if (liveRace) {
  const out = RS.startRace({ raceId: liveRace.id, mode: 'instant' });
  log(`Course test instantanée : ${out.result?.results?.length || 0} résultats`);
}

// Moteur de course : aspiration côté poursuivant, économie d'énergie et peloton min/max
{
  const course = {
    kind: 'rouleur', temp: 0, snow: 'Neige damée', wind: { dir: 0, speed: 0 },
    segments: [{ start: 0, len: 12000, grad: 0, kind: 'flat', shoot: null, lap: 0 }],
    total: 12000,
  };
  const mk = (id, name, aspiration = 60) => ({
    key: `${id}:0`, athleteId: id, teamId: `t${id}`, teamName: `Team ${id}`, bib: Number(id), name, country: 'FRA', leg: 0,
    attrs: {
      sprint: 55, endurance: 55, speed: 55, power: 55, aspiration, mental: 55,
      pronePrecision: 55, standingPrecision: 55, proneSpeed: 55, standingSpeed: 55,
    },
    hidden: { goldenAge: 26, declineAge: 32, preferredType: 'mass', preferredCourse: 'rouleur' },
    character: [], form: 50, fatigue: 0, confShort: 50, confLong: 50, teamConf: 50, autoBias: 0, startAt: 0,
  });
  const { createRng } = await import('../engine/rng.js');
  const race = { id: 'unit-draft', type: 'mass', weight: 1 };
  const sim = new RaceSim({ race, course, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: createRng(42) });
  sim.runners[0].attrs.speed = 66;
  sim.runners[1].attrs.speed = 50;
  sim.step(5);
  sim.step(5);
  const front = sim.runners.find((r) => r.athleteId === '1');
  const back = sim.runners.find((r) => r.athleteId === '2');
  assert(front.draft === 0 && back.draft > 0.2 && back.draftBy === '1:0', 'aspiration : seul le skieur derrière profite de celui devant');
  assert(back.ahead === front && back.aheadGap > 0.3 && back.aheadGap < 25, 'aspiration : skieur devant et écart détectés');
  // Économie d'énergie : à effort égal, le poursuivant dépense moins que le meneur
  const course2 = { ...course, wind: { dir: 0, speed: 0 } };
  const sim2 = new RaceSim({ race, course: course2, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: createRng(42) });
  sim2.runners[0].attrs.speed = 66;
  sim2.runners[1].attrs.speed = 50;
  sim2.runners[0].manual = true; sim2.runners[0].manualEffort = 0.7;
  sim2.runners[1].manual = true; sim2.runners[1].manualEffort = 0.7;
  sim2.step(5);
  sim2.step(5);
  const front2 = sim2.runners.find((r) => r.athleteId === '1');
  const back2 = sim2.runners.find((r) => r.athleteId === '2');
  assert(back2.draft > 0.2 && back2.energy > front2.energy, 'aspiration : dépense d’énergie réduite derrière un skieur');
  // Peloton : plage min/max, jamais en dehors, et effort minimum sans skieur devant
  const sim3 = new RaceSim({ race, course: course2, entrants: [mk('1', 'Devant'), mk('2', 'Derrière')], rng: (await import('../engine/rng.js')).createRng(42) });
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

// Test API-like state payload
log('Tests terminés avec succès.');
