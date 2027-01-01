import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-competitions-');
const { all, get, run, db } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const C = await import('../engine/competition.js');
const { financialOutlook } = await import('../engine/economy.js');
const { racePrize, racePoints } = await import('../engine/race.js');
const { computeValue, generateAthlete, developWeekly, applyRaceOutcome } = await import('../engine/athletes.js');
const { PURE_ATTRS, RACE_TYPES, COUNTRIES } = await import('../engine/data.js');
const { createRng } = await import('../engine/rng.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('owner','Owner','owner','owner',1)`);
  const game = W.createGame({ ownerId: 'owner', name: 'Économie et Mondiaux', seed: 98 });
  const calendar = W.worldOf(game).calendar;
  assert.equal(calendar.length, 32);
  assert.equal(new Set(calendar.filter(C.isWorldRace).map((e) => e.venue)).size, 8);
  for (const cat of [1, 2, 3]) assert.equal(calendar.filter((e) => !C.isWorldRace(e) && e.category === cat).length, 8);
  for (const event of calendar.filter(C.isWorldRace)) {
    const classic = calendar.find((e) => e.week === event.week && !C.isWorldRace(e));
    assert.equal(classic.category, 3);
    assert(classic.endDate < event.date);
    assert.equal(event.program.length, 5);
  }
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND competition='world'`, game.id).c, 40, 'représentants initiaux et Mondiaux dès la saison 1');
  for (const type of Object.keys(RACE_TYPES)) for (const weight of [1, 2, 3]) for (const rank of [1, 2, 3, 10, 30, 50]) {
    assert.equal(racePrize(type, rank, weight, 1), 2 * racePrize(type, rank, weight, 2));
    assert.equal(racePrize(type, rank, weight, 2), 2 * racePrize(type, rank, weight, 3));
    assert.equal(racePrize(type, rank, weight, 1, 'world'), 3 * racePrize(type, rank, weight, 1));
  }
  const young = generateAthlete(createRng(1), { country: 'FRA', age: 18, level: .4 });
  const enormousPalmares = { ...young, seasonPoints: 1e9, careerPoints: 1e12 };
  assert(computeValue(enormousPalmares) < 1.4 * computeValue(young), 'le palmarès ne gonfle pas la valeur sans limite');
  const high = { ...young, attrs: Object.fromEntries(PURE_ATTRS.map((k) => [k, 85])) };
  assert(computeValue(high) > 2 * computeValue(young));
  // Même profil, même hasard et mêmes résultats : la jeunesse accélère le développement.
  young.attrs = Object.fromEntries(PURE_ATTRS.map((k) => [k, 45]));
  young.potentials = Object.fromEntries(PURE_ATTRS.map((k) => [k, 95]));
  young.hidden.goldenAge = 29; young.hidden.declineAge = 33;
  const trained = (age, result) => {
    const a = structuredClone(young); a.age = age;
    if (result) applyRaceOutcome(a, { rank: result, fieldSize: 40, expectedRank: 20, points: 0, fatigueCost: 0, raced: true });
    developWeekly(a, { rng: createRng(7), infra: {}, raced: !!result });
    assert(!a.hidden.developmentResults, 'le bonus est consommé une seule fois');
    return PURE_ATTRS.reduce((s, k) => s + a.attrs[k] - 45, 0);
  };
  assert(trained(16) > trained(20) && trained(20) > trained(24) && trained(24) > trained(28));
  assert(trained(18, 1) > trained(18, 40), 'une victoire accélère davantage la progression');
  const capped = structuredClone(young); capped.attrs = { ...capped.potentials };
  developWeekly(capped, { rng: createRng(8), infra: { training: 5 }, raced: true });
  assert.deepEqual(capped.attrs, capped.potentials);

  const champions = all(`SELECT * FROM teams WHERE game_id=? AND division=1 AND slot=0`, game.id).map(W.teamFromRow);
  for (const t of champions) run(`UPDATE standings SET points=10000 WHERE team_id=?`, t.id);
  W.endSeason(game.id);
  assert.equal(C.transferWindowOpen(W.getGame(game.id)), true);
  W.startNextSeason(game.id);
  const second = W.getGame(game.id);
  assert.deepEqual(new Set(C.qualifiedTeamIds(second)), new Set(champions.map((t) => t.id)));
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND season=2 AND competition='world'`, game.id).c, 40);
  assert.equal(C.transferWindowOpen(second), false);
  assert.throws(() => W.setAthleteTransferListed(game.id, champions[0], 'any', true), /intersaison/);
  assert.throws(() => W.createTransferOffer(second, champions[0], champions[1], young, 1000), /intersaison/);
  assert.throws(() => W.aiRespondToTransferOffer(second, 'any'), /intersaison/);
  assert.equal(W.ensureAiTransferListings(game.id), 0);

  const worldEvent = W.worldOf(second).calendar.find(C.isWorldRace);
  run(`UPDATE games SET current_event=? WHERE id=?`, worldEvent.index, game.id);
  const worldRaces = all(`SELECT * FROM races WHERE game_id=? AND season=2 AND event_index=? ORDER BY race_index`, game.id, worldEvent.index);
  const outsider = W.teamFromRow(get(`SELECT * FROM teams WHERE game_id=? AND division=2 LIMIT 1`, game.id));
  assert(!C.teamCanEnterEvent(second, worldEvent, outsider));
  const rested = get(`SELECT id FROM athletes WHERE team_id=? AND academy=0 LIMIT 1`, outsider.id);
  run(`UPDATE athletes SET fatigue=80 WHERE id=?`, rested.id);
  const standingsBefore = all(`SELECT * FROM standings WHERE game_id=? ORDER BY team_id`, game.id);
  const runnerPointsBefore = new Map(all(`SELECT id,season_points FROM athletes WHERE game_id=?`, game.id).map((a) => [a.id, a.season_points]));
  const sprint = worldRaces[0];
  const startList = RS.raceStartList(sprint);
  assert(startList.length > 0);
  assert(startList.every((e) => C.qualifiedTeamIds(second).includes(e.teamId)));
  assert(startList.every((e, i) => e.position === i + 1 && e.startAt === i * RACE_TYPES.sprint.startInterval));
  assert(startList.every((e) => !('fatigue' in e) && !('hidden' in e) && !('attrs' in e)));
  assert.deepEqual(RS.raceStartList(sprint), startList, 'tirage déterministe');
  assert.throws(() => RS.raceStartList(worldRaces.find((r) => r.type === 'mass')), /après/);
  const budgetsBefore = new Map(all(`SELECT id,budget FROM teams WHERE game_id=?`, game.id).map((t) => [t.id, t.budget]));
  const out = RS.simulateRaceInstant(sprint.id);
  assert(out.results.every((r) => r.prize === racePrize('sprint', r.rank, sprint.weight, 1, 'world')));
  assert(out.results.every((r) => r.points === racePoints(r.rank, sprint.weight)));
  for (const t of champions) {
    const prize = out.results.filter((r) => r.teamId === t.id).reduce((s, r) => s + r.prize, 0);
    assert(get(`SELECT budget FROM teams WHERE id=?`, t.id).budget >= budgetsBefore.get(t.id) + prize);
  }
  for (const race of worldRaces.slice(1)) {
    if (race.type === 'mass') {
      const list = RS.raceStartList(race);
      assert(list.length <= 30 && list.length > 0);
      assert(list.every((e, i) => e.bib === i + 1 && e.position === i + 1));
    }
    RS.simulateRaceInstant(race.id);
  }
  assert.deepEqual(all(`SELECT * FROM standings WHERE game_id=? ORDER BY team_id`, game.id), standingsBefore, 'Mondiaux séparés du championnat classique');
  assert(all(`SELECT id,season_points FROM athletes WHERE game_id=?`, game.id).every((a) => a.season_points === runnerPointsBefore.get(a.id)));
  const table = C.worldChampionshipStandings(W.getGame(game.id));
  assert.equal(table.teams.length, COUNTRIES.length);
  assert.equal(table.teams[0].played, 5);
  assert(table.teamChampion && table.athleteChampion);
  assert(table.athletes.every((a) => a.played <= 4), 'les relais ne rapportent pas de points individuels');
  assert(get(`SELECT fatigue FROM athletes WHERE id=?`, rested.id).fatigue < 65, 'récupération du créneau sans course');
  W.endSeason(game.id);
  const recorded = JSON.parse(W.getGame(game.id).history).find((h) => h.season === 2).worldChampionship;
  assert.equal(recorded.teamChampion.teamId, table.teamChampion.teamId);
  assert.equal(recorded.athleteChampion.athleteId, table.athleteChampion.athleteId);
  assert.equal(W.migrateSeasonRules(), 0, 'les nouvelles parties sont déjà migrées');

  // Migration : une saison commencée garde ses courses et son calendrier.
  const legacyWorld = W.worldOf(W.getGame(game.id)); delete legacyWorld.economyVersion;
  run(`UPDATE games SET phase='season',world=? WHERE id=?`, JSON.stringify(legacyWorld), game.id);
  const savedRaces = all(`SELECT id,results FROM races WHERE game_id=? ORDER BY id`, game.id);
  const savedMoney = all(`SELECT id,budget,sponsor FROM teams WHERE game_id=? ORDER BY id`, game.id);
  assert.equal(W.migrateSeasonRules(), 1);
  assert.deepEqual(all(`SELECT id,results FROM races WHERE game_id=? ORDER BY id`, game.id), savedRaces);
  assert.deepEqual(all(`SELECT id,budget,sponsor FROM teams WHERE game_id=? ORDER BY id`, game.id), savedMoney);
  assert.deepEqual(W.worldOf(W.getGame(game.id)).calendar, legacyWorld.calendar);
  assert.equal(W.migrateSeasonRules(), 0);

  // Le financement est obligatoire, puis une vente permet de financer un remplacement.
  const moneyGame = W.createGame({ ownerId: 'owner', name: 'Trésorerie', seed: 41 });
  const [poor, rich] = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=1 ORDER BY slot LIMIT 2`, moneyGame.id).map(W.teamFromRow);
  assert(get(`SELECT id FROM sponsors WHERE team_id=? AND signed=1 LIMIT 1`, poor.id));
  const legacyPreseason = W.worldOf(moneyGame); delete legacyPreseason.economyVersion;
  legacyPreseason.calendar = legacyPreseason.calendar.slice(0, 30);
  run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify(legacyPreseason), moneyGame.id);
  const previousRace = get(`SELECT id FROM races WHERE game_id=? LIMIT 1`, moneyGame.id);
  const previousContract = get(`SELECT budget,sponsor FROM teams WHERE id=?`, poor.id);
  assert.equal(W.migrateSeasonRules(), 1);
  assert.equal(W.worldOf(W.getGame(moneyGame.id)).calendar.length, 32);
  assert(!get(`SELECT id FROM races WHERE id=?`, previousRace.id), 'courses encore à venir régénérées en pré-saison');
  assert.deepEqual(get(`SELECT budget,sponsor FROM teams WHERE id=?`, poor.id), previousContract, 'trésorerie et sponsor déjà signé conservés');
  assert.equal(W.migrateSeasonRules(), 0);
  run(`UPDATE teams SET budget=0 WHERE game_id=?`, moneyGame.id);
  run(`UPDATE teams SET budget=-100000 WHERE id=?`, poor.id);
  run(`UPDATE teams SET budget=5000000 WHERE id=?`, rich.id);
  const star = W.athleteFromRow(get(`SELECT * FROM athletes WHERE team_id=? AND country='FRA' AND academy=0 LIMIT 1`, poor.id));
  star.attrs = Object.fromEntries(PURE_ATTRS.map((k) => [k, 95])); star.value = 800000; star.salary = 14000; W.saveAthleteState(star);
  const weaker = Object.fromEntries(PURE_ATTRS.map((k) => [k, 35]));
  run(`UPDATE athletes SET attrs=?,value=60000,salary=2200 WHERE team_id=? AND academy=0`, JSON.stringify(weaker), rich.id);
  const gap = financialOutlook(moneyGame.id, poor).fundingGap;
  assert(gap > 0);
  const previousPoorRoster = all(`SELECT id FROM athletes WHERE team_id=?`, poor.id).map((a) => a.id);
  const trades = W.balanceAiTransferMarket(moneyGame.id);
  assert(trades > 0);
  assert(previousPoorRoster.some((id) => get(`SELECT team_id FROM athletes WHERE id=?`, id).team_id === rich.id), 'le club déficitaire vend un coureur au club disposant des fonds');
  assert(financialOutlook(moneyGame.id, poor).fundingGap < gap);
  assert(get(`SELECT budget FROM teams WHERE id=?`, rich.id).budget < 5000000);
  run(`INSERT INTO members (game_id,user_id,team_id,joined_at) VALUES (?,'owner',?,1)`, moneyGame.id, rich.id);
  run(`UPDATE teams SET budget=-5000000 WHERE id=?`, rich.id);
  assert.throws(() => W.startPreseason(moneyGame.id), /Trésorerie insuffisante/);
  assert.equal(W.getGame(moneyGame.id).phase, 'preseason', 'échec atomique au démarrage');
  console.log('✓ Économie, primes, marché saisonnier, jeunes, listes de départ, qualification et titres mondiaux, repos et migrations');
} finally {
  db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
