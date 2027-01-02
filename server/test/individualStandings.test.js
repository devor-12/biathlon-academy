import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-individual-');
const { all, get, run, db } = await import('../db.js');
const W = await import('../engine/world.js');
const { individualStandings, athleteCompetitionResults } = await import('../engine/individualStandings.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('owner','Owner','owner','owner',1)`);
  const game = W.createGame({ ownerId: 'owner', name: 'Classements individuels', seed: 94 });
  const teams = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=1 ORDER BY slot`, game.id);
  const a = get(`SELECT id FROM athletes WHERE team_id=? AND academy=0 LIMIT 1`, teams[0].id);
  const b = get(`SELECT id FROM athletes WHERE team_id=? AND academy=0 LIMIT 1`, teams[1].id);
  const result = (athlete, team, rank, points) => ({ athleteId: athlete.id, name: athlete.id === a.id ? 'Athlète A' : 'Athlète B',
    country: 'NOR', teamId: team.id, teamName: team.name, rank, points });
  const addRace = (id, category, results, options = {}) => {
    const { type = 'sprint', competition = 'classic', country = 'FRA', division = 1, season = 1, status = 'finished', eventIndex = category } = options;
    run(`INSERT INTO races (id,game_id,season,event_index,race_index,type,category,venue,race_date,country,division,competition,course,status,results)
      VALUES (?,?,?,?,0,?,?,'Oberhof','2027-01-01',?,?,?,'{}',?,?)`,
    id, game.id, season, eventIndex, type, category, country, division, competition, status, JSON.stringify({ results }));
  };
  addRace('cat1', 1, [result(a, teams[0], 1, 270), result(b, teams[1], 2, 225)]);
  addRace('cat2', 2, [result(b, teams[1], 1, 180), result(a, teams[0], 2, 150)], { type: 'individual' });
  addRace('cat3', 3, [result(b, teams[1], 3, 60), result(a, teams[0], 4, 50)], { type: 'pursuit' });
  addRace('relay', 1, [{ rank: 1, points: 9999, teamId: teams[0].id, members: [{ athleteId: a.id, rank: 99 }] }], { type: 'relay' });
  addRace('world', 1, [result(a, teams[0], 1, 9999)], { competition: 'world', country: 'WORLD' });
  addRace('pending', 1, [result(a, teams[0], 1, 999999)], { status: 'pending' });
  addRace('live', 1, [result(a, teams[0], 1, 999999)], { status: 'live' });
  addRace('other-league', 1, [result(a, teams[0], 1, 999999)], { country: 'GER', eventIndex: 0 });
  const query = { season: 1, country: 'FRA', division: 1 };
  let overall = individualStandings(game.id, query);
  assert.deepEqual(overall.map((r) => [r.athleteId, r.rank, r.points]), [[a.id, 1, 470], [b.id, 2, 465]]);
  assert.equal(overall[0].country, 'NOR', 'la nationalité ne détermine pas la ligue');
  assert.deepEqual(individualStandings(game.id, { ...query, type: 'sprint' }).map((r) => r.athleteId), [a.id, b.id]);
  assert.deepEqual(individualStandings(game.id, { ...query, type: 'individual' }).map((r) => r.athleteId), [b.id, a.id]);
  assert.deepEqual(individualStandings(game.id, { ...query, type: 'pursuit' }).map((r) => r.athleteId), [b.id, a.id]);
  assert.deepEqual(individualStandings(game.id, { ...query, type: 'mass' }), []);
  assert.deepEqual(individualStandings(game.id, { ...query, competition: 'world', type: 'sprint' }).map((r) => r.athleteId), [a.id]);
  assert.deepEqual(individualStandings(game.id, { ...query, competition: 'world', type: 'individual' }), []);
  // Deux catégories différentes alimentent le même classement de sprint.
  addRace('second-sprint', 3, [result(b, teams[1], 1, 90)], { season: 4 });
  addRace('first-sprint', 1, [result(a, teams[0], 1, 270)], { season: 4 });
  addRace('other-format', 1, [result(b, teams[1], 1, 9999)], { season: 4, type: 'individual' });
  assert.deepEqual(individualStandings(game.id, { ...query, season: 4, type: 'sprint' }).map((r) => [r.athleteId, r.points]), [[a.id, 270], [b.id, 90]]);
  let profile = athleteCompetitionResults(game, a.id);
  assert.deepEqual(profile.currentStandings.types, { sprint: 1, pursuit: 2, individual: 2, mass: null });
  assert.equal(profile.currentStandings.overall, 1);
  assert.equal(profile.currentStandings.world, 1);
  assert.equal(profile.results.length, 6, 'résultats terminés uniquement, relais et Mondiaux compris');
  assert.equal(profile.results.find((r) => r.raceId === 'relay').rank, 1, 'place de l’équipe pour le relayeur');
  assert(profile.results.every((r) => !('time' in r) && !('misses' in r) && !('fatigue' in r)));
  const nobody = get(`SELECT id FROM athletes WHERE team_id=? AND academy=0 AND id<>? LIMIT 1`, teams[0].id, a.id);
  const empty = athleteCompetitionResults(game, nobody.id);
  assert.equal(empty.currentStandings.overall, null);
  assert.deepEqual(empty.results, []);
  // Les points en cache sont remis à zéro à l'intersaison : les résultats restent la référence.
  run(`UPDATE athletes SET season_points=0 WHERE game_id=?`, game.id);
  run(`UPDATE teams SET division=2 WHERE id=?`, teams[0].id);
  run(`UPDATE athletes SET team_id=NULL,retired=1 WHERE id=?`, a.id);
  profile = athleteCompetitionResults({ ...game, phase: 'offseason' }, a.id);
  assert.equal(profile.currentStandings.overall, 1);
  assert.equal(profile.currentStandings.league.division, 1);
  assert.equal(individualStandings(game.id, query)[0].athleteId, a.id);
  // Le classement complet permet aussi de trouver les athlètes au-delà du top 25.
  const field = all(`SELECT a.id FROM athletes a JOIN teams t ON t.id=a.team_id WHERE a.game_id=? AND t.country='FRA' AND t.division=1 AND a.academy=0 LIMIT 31`, game.id);
  addRace('many', 2, field.map((athlete, index) => ({ ...result(athlete, teams[1], index + 1, 31 - index), name: `Coureur ${index}` })), { season: 2 });
  overall = individualStandings(game.id, { ...query, season: 2 });
  assert.equal(overall.length, 31);
  assert.equal(overall.at(-1).rank, 31);
  profile = athleteCompetitionResults({ ...game, season: 2 }, field.at(-1).id, 1);
  assert.equal(profile.currentStandings.overall, 31);
  assert.equal(profile.currentStandings.season, 2, 'les classements restent actuels quand on consulte une saison passée');
  assert(profile.results.every((r) => r.season === 1));
  assert.deepEqual(profile.seasons, [4, 2, 1]);
  addRace('tie', 1, [{ ...result(a, teams[0], 1, 90), name: 'Zéphyr' }, { ...result(b, teams[1], 2, 90), name: 'Antoine' }], { season: 3 });
  assert.deepEqual(individualStandings(game.id, { ...query, season: 3 }).map((r) => r.athleteId), [a.id, b.id], 'les victoires départagent avant le nom');
  console.log('✓ Classements individuels général/formats de course, fiches, relais, Mondiaux, saisons et historique après transfert');
} finally {
  db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
