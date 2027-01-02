import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-stage-registration-');
const { all, get, run, db } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const { DIVISION_RULES } = await import('../engine/data.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('owner','Owner','owner','owner',1)`);
  const game = W.createGame({ ownerId: 'owner', name: 'Inscriptions libres', seed: 364 });
  for (const division of [1, 2, 3]) {
    const quota = DIVISION_RULES[division].starters;
    const mass = get(`SELECT * FROM races WHERE game_id=? AND country='FRA' AND division=? AND type='mass' AND category=1 ORDER BY event_index LIMIT 1`, game.id, division);
    const races = all(`SELECT * FROM races WHERE game_id=? AND country='FRA' AND division=? AND event_index=? ORDER BY race_index`, game.id, division, mass.event_index);
    const teams = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=? ORDER BY slot`, game.id, division);
    const rosters = new Map(teams.map((team) => [team.id, all(`SELECT * FROM athletes WHERE team_id=? AND academy=0 AND retired=0 AND transfer_listed=0`, team.id)]));
    const own = teams[0], roster = rosters.get(own.id);
    assert(roster.length > quota);
    assert.equal(W.registrationLimitFor(W.teamFromRow(own)), null);
    for (const team of teams) W.setStageRegistration(game.id, 1, mass.event_index, team.id, rosters.get(team.id).map((a) => a.id));
    assert.equal(W.getStageRegistration(game.id, 1, mass.event_index, own.id).length, roster.length, 'tout l’effectif inscrit');
    const sprint = races.find((race) => race.type === 'sprint');
    const individual = races.find((race) => race.type === 'individual');
    for (const race of [sprint, individual]) {
      const entrants = RS.buildEntrants(race, JSON.parse(race.course));
      assert.equal(entrants.filter((a) => a.teamId === own.id).length, quota);
      for (const team of teams) assert(entrants.filter((a) => a.teamId === team.id).length <= quota);
    }
    // Une autre sélection de la liste d'étape peut courir le deuxième format.
    const rotated = roster.slice(-quota).map((a) => a.id);
    run(`INSERT INTO lineups (race_id,team_id,athlete_ids,tactic) VALUES (?,?,?,'balanced')`, individual.id, own.id, JSON.stringify(rotated));
    assert.deepEqual(new Set(RS.buildEntrants(individual, JSON.parse(individual.course)).filter((a) => a.teamId === own.id).map((a) => a.athleteId)), new Set(rotated));
    const relay = races.find((race) => race.type === 'relay');
    if (relay) {
      const relayEntrants = RS.buildEntrants(relay, JSON.parse(relay.course));
      for (const team of teams) assert.equal(relayEntrants.filter((a) => a.teamId === team.id).length, 4);
    }
    // Plusieurs compositions successives peuvent donner plus de cinq athlètes
    // classés dans une équipe. Le mass start garde son quota par club.
    for (const [index, race] of races.filter((race) => race.race_index < mass.race_index && race.type !== 'relay').entries()) {
      const results = teams.flatMap((team, teamIndex) => {
        const roster = rosters.get(team.id), starters = index % 2 ? roster.slice(-quota) : roster.slice(0, quota);
        return starters.map((a, i) => ({ athleteId: a.id, teamId: team.id, teamName: team.name,
          rank: teamIndex * quota + i + 1, points: 10000 - teamIndex * 100 - i, time: 1000 + teamIndex * quota + i }));
      });
      run(`UPDATE races SET status='finished',results=? WHERE id=?`, JSON.stringify({ results }), race.id);
    }
    const massEntrants = RS.buildEntrants(mass, JSON.parse(mass.course));
    assert.equal(massEntrants.length, 30, 'trente qualifiés sous réserve des quotas par équipe');
    assert.equal(massEntrants.filter((a) => a.teamId === own.id).length, quota);
    for (const team of teams) assert(massEntrants.filter((a) => a.teamId === team.id).length <= quota);
  }
  console.log('✓ Étapes sans quota, rotations, courses limitées à 5/4/3, relais à quatre et quotas du mass start');
} finally { db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); }
