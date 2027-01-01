import { all } from '../db.js';
import { COUNTRY_BY_CODE } from './data.js';
import { WORLD_VENUES } from '../../shared/worldVenues.js';
export { WORLD_VENUES };
const json = (value, fallback) => { try { return typeof value === 'string' ? JSON.parse(value) : value || fallback; } catch { return fallback; } };
export const isWorldRace = (race) => race.competition === 'world';
export const transferWindowOpen = (game) => ['preseason', 'offseason'].includes(game?.phase);
export function assertTransferWindow(game) {
  if (!transferWindowOpen(game)) throw new Error('Les transferts et les promotions en équipe première sont possibles uniquement à l’intersaison.');
}
export function qualifiedTeamIds(game, season = game.season) {
  const previous = json(game.history, []).find((entry) => entry.season === season - 1);
  const champions = (previous?.champions || []).filter((c) => c.division === 1 && c.teamId);
  const countries = new Set(champions.map((c) => c.country));
  const seeded = (json(game.world, {}).seededWorldChampions || [])
    .filter((c) => c.season === season && c.teamId && !countries.has(c.country));
  return [...new Set([...champions, ...seeded].map((c) => c.teamId))];
}
export function teamCanEnterEvent(game, event, team, season = game.season) {
  return event?.competition !== 'world' || (team.division === 1 && qualifiedTeamIds(game, season).includes(team.id));
}
export function raceBelongsToTeam(game, race, team) {
  return isWorldRace(race) ? team.division === 1 && qualifiedTeamIds(game, race.season).includes(team.id)
    : race.country === team.country && race.division === team.division;
}
export function worldChampionshipStandings(game, season = game.season) {
  const teams = new Map(), athletes = new Map();
  const qualified = qualifiedTeamIds(game, season);
  const athleteInfo = new Map(qualified.length ? all(`SELECT id,age FROM athletes WHERE game_id=? AND academy=0`, game.id).map((a) => [a.id, a]) : []);
  for (const row of all(`SELECT t.id,t.name,t.country,u.name manager FROM teams t LEFT JOIN members m ON m.team_id=t.id AND m.game_id=t.game_id LEFT JOIN users u ON u.id=m.user_id WHERE t.game_id=?`, game.id)) {
    if (qualified.includes(row.id)) teams.set(row.id, { teamId: row.id, name: row.name, country: row.country, manager: row.manager, points: 0, played: 0, wins: 0, podiums: 0 });
  }
  for (const race of all(`SELECT type,results FROM races WHERE game_id=? AND season=? AND competition='world' AND status='finished' ORDER BY event_index,race_index`, game.id, season)) {
    const present = new Set();
    for (const result of json(race.results, {}).results || []) {
      let team = teams.get(result.teamId);
      if (!team) { team = { teamId: result.teamId, name: result.teamName, country: result.country, points: 0, played: 0, wins: 0, podiums: 0 }; teams.set(result.teamId, team); }
      team.points += result.points || 0; team.wins += result.rank === 1 ? 1 : 0; team.podiums += result.rank <= 3 ? 1 : 0;
      if (!present.has(team.teamId)) { team.played++; present.add(team.teamId); }
      if (race.type === 'relay') continue;
      let athlete = athletes.get(result.athleteId);
      if (!athlete) { athlete = { athleteId: result.athleteId, name: result.name, teamId: result.teamId, teamName: result.teamName, country: result.country, age: athleteInfo.get(result.athleteId)?.age, flag: COUNTRY_BY_CODE[result.country]?.flag, points: 0, played: 0, wins: 0, podiums: 0 }; athletes.set(result.athleteId, athlete); }
      athlete.points += result.points || 0; athlete.played++; athlete.wins += result.rank === 1 ? 1 : 0; athlete.podiums += result.rank <= 3 ? 1 : 0;
    }
  }
  const rank = (rows) => [...rows.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || a.name.localeCompare(b.name)).map((row, i) => ({ ...row, rank: i + 1 }));
  const table = rank(teams), scorers = rank(athletes);
  return { teams: table, athletes: scorers, teamChampion: table.find((t) => t.played > 0) || null, athleteChampion: scorers[0] || null };
}
