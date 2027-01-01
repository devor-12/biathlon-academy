import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-transfers-');
const { db, get, all, run } = await import('../db.js');
const W = await import('../engine/world.js');
const RS = await import('../raceService.js');
const { createRng } = await import('../engine/rng.js');
const { notifyAcceptedCounterOffer } = await import('../transferNotifications.js');
const { generateCourse } = await import('../engine/course.js');
const { DIVISION_RULES, RACE_TYPES } = await import('../engine/data.js');
const { developWeekly, applyStageParticipation, ratingOf } = await import('../engine/athletes.js');

try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('manager','Manager','manager','token',1)`);
  const game = W.createGame({ name: 'Transferts', ownerId: 'manager', seed: 777 });
  const teams = all(`SELECT * FROM teams WHERE game_id=? AND country='FRA' AND division=1 ORDER BY slot`, game.id).map(W.teamFromRow);
  const [seller, buyer, third] = teams;
  run(`INSERT INTO members (game_id,user_id,team_id,joined_at) VALUES (?,'manager',?,1)`, game.id, seller.id);
  run(`UPDATE games SET phase='season' WHERE id=?`, game.id);
  assert.throws(() => W.setAthleteTransferListed(game.id, seller, 'unused', true), /intersaison/);
  run(`UPDATE games SET phase='preseason' WHERE id=?`, game.id);
  const current = W.getGame(game.id);
  const clock = W.gameClockMs(current);
  const athlete = W.athleteFromRow(get(`SELECT * FROM athletes WHERE team_id=? AND academy=0 AND country='FRA' AND transfer_listed=0 ORDER BY value LIMIT 1`, seller.id));
  const race = get(`SELECT * FROM races WHERE game_id=? AND season=1 AND event_index=0 AND country='FRA' AND division=1 ORDER BY race_index LIMIT 1`, game.id);
  W.setStageRegistration(game.id, 1, 0, seller.id, [athlete.id]);
  run(`INSERT INTO lineups (race_id,team_id,athlete_ids,tactic,updated_at) VALUES (?,?,?,'balanced',1)`, race.id, seller.id, JSON.stringify([athlete.id]));
  run(`UPDATE races SET status='live' WHERE id=?`, race.id);
  assert.throws(() => W.setAthleteTransferListed(game.id, seller, athlete.id, true), /course en direct/);
  run(`UPDATE races SET status='pending' WHERE id=?`, race.id);
  W.setAthleteTransferListed(game.id, seller, athlete.id, true);
  assert.deepEqual(W.getStageRegistration(game.id, 1, 0, seller.id), []);
  assert.deepEqual(JSON.parse(get(`SELECT athlete_ids FROM lineups WHERE race_id=? AND team_id=?`, race.id, seller.id).athlete_ids), []);
  // Même une ancienne inscription ne permet pas de faire courir un athlète listé.
  W.setStageRegistration(game.id, 1, 0, seller.id, [athlete.id]);
  assert(!RS.buildEntrants(race, JSON.parse(race.course)).some((e) => e.athleteId === athlete.id));
  assert(!W.autoSelectAthletes([athlete, { ...athlete, id: 'listed', transferListed: true }], race, 5).some((a) => a.id === 'listed'));
  W.setAthleteTransferListed(game.id, seller, athlete.id, false);
  assert.throws(() => W.setAthleteTransferListed(game.id, seller, athlete.id, true), /2 mois/);
  const locked = W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, athlete.id));
  assert.equal(locked.transferLockedUntil, clock + W.TRANSFER_LOCK_MS);
  W.setAthleteTransferListed(game.id, seller, athlete.id, false);
  assert.equal(get(`SELECT transfer_locked_until t FROM athletes WHERE id=?`, athlete.id).t, locked.transferLockedUntil);
  assert.throws(() => W.setAthleteTransferListed(game.id, seller, athlete.id, true, { at: locked.transferLockedUntil - 1 }), /2 mois/);
  W.setAthleteTransferListed(game.id, seller, athlete.id, true, { at: locked.transferLockedUntil });

  // L'IA acheteuse répond à une contre-proposition du vendeur humain.
  run(`UPDATE teams SET budget=100000000 WHERE id=?`, buyer.id);
  const offer = W.createTransferOffer(current, buyer, seller, athlete, athlete.value);
  assert.throws(() => W.respondToTransferOffer(current, third, offer.id, 'accept'), /pouvez pas/);
  assert.throws(() => W.respondToTransferOffer(current, buyer, offer.id, 'accept'), /attente/);
  const answer = W.respondToTransferOffer(current, seller, offer.id, 'counter', athlete.value + 1000, createRng(1));
  assert(answer.accepted || answer.countered || answer.rejected);
  if (answer.accepted) {
    const bought = get(`SELECT * FROM athletes WHERE id=?`, athlete.id);
    assert.equal(bought.team_id, buyer.id);
    assert.equal(bought.transfer_listed, 0);
    assert.equal(bought.transfer_locked_until, clock + W.TRANSFER_LOCK_MS);
    assert.throws(() => W.respondToTransferOffer(current, seller, offer.id, 'accept'), /déjà traitée/);
  }
  // Vendeur IA : une offre basse déclenche une négociation, que l'acheteur peut accepter.
  const aiAthlete = W.athleteFromRow(get(`SELECT * FROM athletes WHERE team_id=? AND academy=0 AND country='FRA' AND transfer_locked_until=0 ORDER BY value LIMIT 1`, third.id));
  W.setAthleteTransferListed(game.id, third, aiAthlete.id, true);
  run(`UPDATE teams SET budget=100000000 WHERE id=?`, seller.id);
  const aiOffer = W.createTransferOffer(current, seller, third, aiAthlete, 1000);
  assert.equal(W.aiRespondToTransferOffer(current, aiOffer.id).countered, true);
  assert.equal(W.respondToTransferOffer(current, seller, aiOffer.id, 'accept').accepted, true);
  assert.equal(get(`SELECT team_id FROM athletes WHERE id=?`, aiAthlete.id).team_id, seller.id);

  const maxOffer = W.createTransferOffer(current, buyer, seller, aiAthlete, 1000);
  run(`UPDATE offers SET counter_count=? WHERE id=?`, W.MAX_OFFER_COUNTERS, maxOffer.id);
  assert.throws(() => W.respondToTransferOffer(current, seller, maxOffer.id, 'counter', 2000), /maximal/);
  assert.equal(W.respondToTransferOffer(current, seller, maxOffer.id, 'reject').rejected, true);
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('buyer','Buyer','buyer','buyer-token',1)`);
  run(`INSERT INTO members (game_id,user_id,team_id,joined_at) VALUES (?,'buyer',?,1)`, game.id, buyer.id);
  const negotiation = W.createTransferOffer(current, buyer, seller, aiAthlete, 10000);
  assert.equal(W.respondToTransferOffer(current, seller, negotiation.id, 'counter', 20000).countered, true);
  assert.equal(get(`SELECT last_proposer FROM offers WHERE id=?`, negotiation.id).last_proposer, 'seller');
  assert.throws(() => W.respondToTransferOffer(current, seller, negotiation.id, 'accept'), /attente/);
  assert.equal(W.respondToTransferOffer(current, buyer, negotiation.id, 'counter', 15000).countered, true);
  assert.equal(get(`SELECT last_proposer FROM offers WHERE id=?`, negotiation.id).last_proposer, 'buyer');
  assert.equal(W.respondToTransferOffer(current, seller, negotiation.id, 'reject').rejected, true);
  const notices = [];
  const notificationIo = { to: (room) => ({ emit: (event, payload) => notices.push({ room, event, payload }) }) };
  assert.equal(notifyAcceptedCounterOffer(game.id, negotiation.id, notificationIo), null, 'aucune popup pour une offre refusée');
  const notice = notifyAcceptedCounterOffer(game.id, aiOffer.id, notificationIo);
  assert.equal(notice.offerId, aiOffer.id);
  assert(notice.message.includes('acceptée'));
  assert.deepEqual(notices.map(({ room, event }) => ({ room, event })), [{ room: 'user:manager', event: 'transfer:accepted' }], 'seul le manager concerné reçoit cet avis, pas le manager acheteur d’une autre négociation');
  assert.equal(notifyAcceptedCounterOffer('other-game', aiOffer.id, notificationIo), null);

  assert(W.ensureAiTransferListings(game.id, createRng(2)) > 0);
  assert.deepEqual([1, 2, 3].map((d) => DIVISION_RULES[d].max), [20, 10, 8]);

  run(`UPDATE teams SET infra=? WHERE id=?`, JSON.stringify({ ...seller.infra, academy: 2 }), seller.id);
  run(`UPDATE games SET phase='season' WHERE id=?`, game.id);
  W.setAcademyPool(game.id, seller.id, 0);
  assert.equal(W.getAcademyPool(game.id, seller.id), 0);
  W.refreshAcademyPools(game.id, () => 0);
  assert(W.getAcademyPool(game.id, seller.id) > 0);
  assert(W.getAcademyPool(game.id, seller.id) <= W.academyPoolCap(2));
  const prospectAt = (level) => {
    const [id] = W.generateProspects(game.id, { ...seller, infra: { ...seller.infra, academy: level } }, createRng(42), 1);
    return W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, id));
  };
  const beginner = prospectAt(1), elite = prospectAt(5);
  assert.equal(beginner.academy, 1);
  assert.equal(beginner.teamId, seller.id);
  assert(ratingOf(beginner.attrs) < ratingOf(beginner.potentials));
  assert(ratingOf(elite.attrs) > ratingOf(beginner.attrs));
  assert(ratingOf(elite.potentials) > ratingOf(beginner.potentials));

  const home = { ...structuredClone(athlete), fatigue: 70, character: [] };
  const away = structuredClone(home);
  const substitute = structuredClone(home);
  developWeekly(home, { rng: createRng(1), infra: seller.infra, raced: false });
  developWeekly(away, { rng: createRng(1), infra: seller.infra, raced: true });
  developWeekly(substitute, { rng: createRng(1), infra: seller.infra, raced: false, traveled: true });
  assert(home.fatigue < away.fatigue);
  assert(home.fatigue < substitute.fatigue);
  const rested = { ...structuredClone(athlete), fatigue: 70, character: [] };
  applyStageParticipation(rested, { brought: false });
  assert(rested.fatigue < 67);

  for (const kind of ['montagne', 'rouleur', 'technicien']) {
    for (const type of Object.keys(RACE_TYPES)) {
      for (let seed = 0; seed < 100; seed++) {
        const course = generateCourse(createRng(seed), type, kind);
        const loop = course.segments.filter((s) => s.lap === 0);
        assert(Math.abs(loop.reduce((sum, s) => sum + s.len * s.grad / 100, 0)) < 1e-6);
        for (const s of loop) {
          if (s.localStart < 150 || s.localStart + s.len > course.total / course.lapCount - 150) assert.equal(s.grad, 0);
        }
      }
    }
  }
  console.log('✓ Transferts, négociations, academy, récupération et profils de course');
} finally {
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
