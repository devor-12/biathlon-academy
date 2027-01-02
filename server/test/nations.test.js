import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-nations-');
const { db, all, get, run } = await import('../db.js');
const W = await import('../engine/world.js');
const { qualifiedTeamIds } = await import('../engine/competition.js');
const { COUNTRIES, DIVISIONS, TEAMS_PER_DIVISION } = await import('../engine/data.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('owner','Owner','owner','owner',1)`);
  const game = W.createGame({ ownerId: 'owner', name: 'Dix nations', seed: 364 });
  const count = COUNTRIES.length * DIVISIONS.length * TEAMS_PER_DIVISION;
  assert.equal(COUNTRIES.length, 10);
  assert.equal(get(`SELECT COUNT(*) c FROM teams WHERE game_id=?`, game.id).c, count);
  const teams = W.selectionTeams(game);
  const qualified = qualifiedTeamIds(game);
  assert.equal(qualified.length, COUNTRIES.length);
  for (const country of COUNTRIES) {
    for (const division of DIVISIONS) assert.equal(teams.filter((team) => team.country === country.code && team.division === division).length, TEAMS_PER_DIVISION);
    const champion = teams.find((team) => team.country === country.code && team.division === 1 && team.strengthRank === 1);
    assert(champion.worldQualified && qualified.includes(champion.id));
    const roster = W.selectionRoster(game.id, champion.id);
    assert.equal(roster.length, champion.rosterCount);
    assert.equal(roster[0].overall, champion.bestRating);
    const starters = roster.slice(0, 5);
    assert.equal(champion.startingRating, Math.round(starters.reduce((sum, a) => sum + a.overall, 0) / starters.length * 10) / 10);
    assert(roster.every((a, i) => (!i || roster[i - 1].overall >= a.overall) && !('fatigue' in a) && !('potentials' in a) && !('hidden' in a)));
    const elite = teams.filter((team) => team.country === country.code && team.division === 1)
      .flatMap((team) => W.selectionRoster(game.id, team.id));
    assert(elite.filter((a) => a.skiRating > 75).length > elite.length / 2, `${country.code} : majorité de D1 au-dessus de 75 sur les skis`);
    assert(elite.filter((a) => a.shootingRating > 80).length > elite.length / 2, `${country.code} : majorité de D1 au-dessus de 80 au tir`);
    assert(Math.max(...elite.map((a) => a.shootingRating)) >= 90, `${country.code} : meilleurs tireurs à 90–95`);
    assert(Math.max(...elite.map((a) => a.skiRating)) >= 87, `${country.code} : meilleurs skieurs proches de 90`);
  }
  for (const row of all(`SELECT a.attrs,a.potentials FROM athletes a JOIN teams t ON a.team_id=t.id WHERE a.game_id=? AND t.division=1`, game.id)) {
    const attrs = JSON.parse(row.attrs), potentials = JSON.parse(row.potentials);
    assert(Object.keys(attrs).every((key) => attrs[key] <= potentials[key] && potentials[key] <= 95), 'notes et potentiels D1 plafonnés à 95');
  }
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND competition='world'`, game.id).c, 40);
  assert.equal(W.migrateNationRules(), 0);
  const originalTeams = all(`SELECT * FROM teams WHERE game_id=? AND country IN ('FRA','GER','NOR') ORDER BY id`, game.id);
  const originalAthletes = all(`SELECT * FROM athletes WHERE game_id=? AND country IN ('FRA','GER','NOR') AND team_id IN (SELECT id FROM teams WHERE country IN ('FRA','GER','NOR')) ORDER BY id`, game.id);
  // Reconstituer une ancienne sauvegarde à trois pays, déjà en saison.
  run(`DELETE FROM athletes WHERE game_id=? AND team_id IN (SELECT id FROM teams WHERE country NOT IN ('FRA','GER','NOR'))`, game.id);
  for (const table of ['sponsors', 'standings']) run(`DELETE FROM ${table} WHERE game_id=? AND team_id IN (SELECT id FROM teams WHERE country NOT IN ('FRA','GER','NOR'))`, game.id);
  run(`DELETE FROM teams WHERE game_id=? AND country NOT IN ('FRA','GER','NOR')`, game.id);
  run(`DELETE FROM races WHERE game_id=? AND country NOT IN ('FRA','GER','NOR')`, game.id);
  const world = W.worldOf(game); delete world.nationRulesVersion; delete world.seededWorldChampions;
  run(`UPDATE games SET phase='season',current_event=3,world=? WHERE id=?`, JSON.stringify(world), game.id);
  const completed = get(`SELECT id FROM races WHERE game_id=? AND event_index=0 LIMIT 1`, game.id);
  run(`UPDATE races SET status='finished',results='{"results":[]}' WHERE id=?`, completed.id);
  const races = all(`SELECT * FROM races WHERE game_id=? ORDER BY id`, game.id);
  assert.equal(W.migrateNationRules(), 1);
  const migrated = W.getGame(game.id);
  assert.equal(get(`SELECT COUNT(*) c FROM teams WHERE game_id=?`, game.id).c, count);
  assert.equal(qualifiedTeamIds(migrated).length, 10);
  assert.deepEqual(all(`SELECT * FROM teams WHERE game_id=? AND country IN ('FRA','GER','NOR') ORDER BY id`, game.id), originalTeams, 'contrats, budgets et équipes existants préservés');
  assert.deepEqual(all(`SELECT * FROM athletes WHERE game_id=? AND id IN (${originalAthletes.map(() => '?').join(',')}) ORDER BY id`, game.id, ...originalAthletes.map((a) => a.id)), originalAthletes, 'progression et notes existantes préservées');
  for (const race of races) assert.deepEqual(get(`SELECT * FROM races WHERE id=?`, race.id), race, 'courses et résultats existants préservés');
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND country='FIN' AND event_index<3`, game.id).c, 0, 'pas de courses ajoutées dans le passé');
  assert(get(`SELECT id FROM races WHERE game_id=? AND country='FIN' AND event_index>=3`, game.id));
  const totalRaces = get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c;
  assert.equal(W.migrateNationRules(), 0);
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c, totalRaces);
  const other = W.selectionTeams(migrated).find((team) => team.country === 'FRA' && team.division === 1 && !team.worldQualified);
  const withHistory = { ...migrated, history: JSON.stringify([{ season: 0, champions: [{ country: 'FRA', division: 1, teamId: other.id }] }]) };
  const actual = qualifiedTeamIds(withHistory);
  assert(actual.includes(other.id) && actual.length === 10, 'un champion réellement enregistré remplace le représentant initial');
  // Une nation introduite pendant l'intersaison rejoint la prochaine saison.
  const champions = W.selectionTeams(migrated).filter((t) => t.division === 1 && t.strengthRank === 1 && t.country !== 'SLO')
    .map((t) => ({ country: t.country, division: 1, teamId: t.id }));
  run(`DELETE FROM athletes WHERE game_id=? AND team_id IN (SELECT id FROM teams WHERE country='SLO')`, game.id);
  for (const table of ['sponsors', 'standings']) run(`DELETE FROM ${table} WHERE game_id=? AND team_id IN (SELECT id FROM teams WHERE country='SLO')`, game.id);
  run(`DELETE FROM teams WHERE game_id=? AND country='SLO'`, game.id);
  run(`DELETE FROM races WHERE game_id=? AND country='SLO'`, game.id);
  run(`UPDATE games SET phase='offseason',history=? WHERE id=?`, JSON.stringify([{ season: 1, champions }]), game.id);
  const offseasonRaces = get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c;
  assert.equal(W.migrateNationRules(), 1);
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=?`, game.id).c, offseasonRaces, 'aucune course ajoutée à la saison terminée');
  const nextQualified = qualifiedTeamIds(W.getGame(game.id), 2);
  assert.equal(nextQualified.length, 10);
  assert.deepEqual(new Set(W.selectionTeams(W.getGame(game.id)).filter((t) => t.worldQualified).map((t) => t.id)), new Set(nextQualified), 'en intersaison, le choix de club indique les qualifiés de la saison suivante');
  assert.equal(new Set(all(`SELECT country FROM teams WHERE id IN (${nextQualified.map(() => '?').join(',')})`, ...nextQualified).map((t) => t.country)).size, 10);
  assert.equal(W.migrateNationRules(), 0);
  console.log('✓ Dix championnats, effectifs publics, meilleur représentant de chaque pays, Mondiaux dès la saison 1 et migration idempotente');
} finally { db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); }
