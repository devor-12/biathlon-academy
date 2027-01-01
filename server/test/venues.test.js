import assert from 'node:assert/strict';
import fs from 'node:fs';
process.env.DATA_DIR = fs.mkdtempSync('/tmp/biathlon-venues-');
const { get, all, run, db } = await import('../db.js');
const W = await import('../engine/world.js');
const { VENUE_NAMES, VENUE_INFO } = await import('../engine/data.js');
const { VENUE_LAYOUTS } = await import('../../shared/venues.js');
try {
  run(`INSERT INTO users (id,name,name_key,token,created_at) VALUES ('venues','Venues','venues','venues',1)`);
  const game = W.createGame({ name: 'Circuits', ownerId: 'venues', seed: 123 });
  const world = W.worldOf(game);
  assert.equal(world.calendar.length, 32);
  assert(VENUE_NAMES.every((v) => VENUE_LAYOUTS[v]));
  for (const venue of ['Östersund', 'Nové Město', 'Kontiolahti']) assert.equal(VENUE_INFO[venue].category, 1, 'les nouveaux championnats conservent le prestige des sites mondiaux');
  assert(world.calendar.every((e) => VENUE_LAYOUTS[e.venue]));
  for (const cat of [1, 2, 3]) assert.equal(world.calendar.filter((e) => e.competition !== 'world' && e.category === cat).length, 8);
  for (const row of all(`SELECT venue,course FROM races WHERE game_id=?`, game.id)) {
    const course = JSON.parse(row.course);
    assert.equal(course.venue, row.venue);
    assert.equal(course.layout.source, VENUE_LAYOUTS[row.venue].source);
  }
  const event = world.calendar[0], savedDates = [...event.dates], savedCategory = event.category;
  event.venue = event.name = 'Val Thorens';
  run(`UPDATE games SET world=? WHERE id=?`, JSON.stringify(world), game.id);
  run(`UPDATE races SET venue='Val Thorens' WHERE game_id=? AND event_index=0`, game.id);
  const athlete = get(`SELECT id,hidden FROM athletes WHERE game_id=? LIMIT 1`, game.id);
  const hidden = { ...JSON.parse(athlete.hidden), preferredCourse: 'Garmisch', preferredVenue: 'Garmisch' };
  run(`UPDATE athletes SET hidden=? WHERE id=?`, JSON.stringify(hidden), athlete.id);
  assert(W.migrateLegacyData() > 0);
  const updated = W.worldOf(W.getGame(game.id)).calendar[0];
  assert.equal(updated.name, 'Le Grand-Bornand');
  assert.equal(updated.venue, updated.name);
  assert.equal(updated.hostCountry, 'FRA');
  assert.equal(updated.category, savedCategory);
  assert.deepEqual(updated.dates, savedDates);
  assert.equal(get(`SELECT COUNT(*) c FROM races WHERE game_id=? AND event_index=0 AND venue<>'Le Grand-Bornand'`, game.id).c, 0);
  assert.equal(W.athleteFromRow(get(`SELECT * FROM athletes WHERE id=?`, athlete.id)).hidden.preferredCourse, 'Ruhpolding');
  assert.equal(W.migrateLegacyData(), 0, 'migration idempotente');
  console.log('✓ Calendrier documenté et migration des sites/préférences des sauvegardes');
} finally {
  db.close();
  fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true });
}
