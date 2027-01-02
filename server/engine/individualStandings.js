import { all, get } from '../db.js';
import { COUNTRY_BY_CODE, DIVISION_RULES, RACE_TYPES } from './data.js';

function seasonResults(gameId, season, league = null) {
  const rows = all(`SELECT id,season,event_index,race_index,type,category,venue,race_date,country,division,competition,results
    FROM races WHERE game_id=? AND season=? AND status='finished'
    ${league ? 'AND country=? AND division=?' : ''} ORDER BY event_index,race_index,id`,
  gameId, season, ...(league ? [league.country, league.division] : []));
  return rows.map((race) => {
    let finishers = [];
    try { finishers = JSON.parse(race.results)?.results || []; } catch { /* Ancien résultat illisible. */ }
    return { ...race, finishers: Array.isArray(finishers) ? finishers : [] };
  });
}

function athleteMetadata(gameId) {
  return new Map(all(`SELECT id,age FROM athletes WHERE game_id=?`, gameId).map((a) => [a.id, a]));
}

function rankIndividuals(races, metadata) {
  const athletes = new Map();
  for (const race of races) {
    if (race.type === 'relay') continue;
    for (const result of race.finishers) {
      if (!result.athleteId || !(result.rank > 0)) continue;
      let athlete = athletes.get(result.athleteId);
      if (!athlete) {
        athlete = { athleteId: result.athleteId, name: result.name || 'Athlète', country: result.country,
          flag: COUNTRY_BY_CODE[result.country]?.flag || '', age: metadata.get(result.athleteId)?.age,
          teamId: result.teamId, teamName: result.teamName, points: 0, played: 0, wins: 0, podiums: 0 };
        athletes.set(result.athleteId, athlete);
      }
      athlete.points += Number(result.points) || 0;
      athlete.played++;
      athlete.wins += result.rank === 1 ? 1 : 0;
      athlete.podiums += result.rank <= 3 ? 1 : 0;
      athlete.teamId = result.teamId; athlete.teamName = result.teamName;
    }
  }
  return [...athletes.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums
    || a.name.localeCompare(b.name) || a.athleteId.localeCompare(b.athleteId))
    .map((athlete, index) => ({ ...athlete, points: Math.round(athlete.points * 10) / 10, rank: index + 1 }));
}

export function individualStandings(gameId, { season, country, division, type = null, competition = 'classic' }) {
  const races = seasonResults(gameId, season, competition === 'world' ? null : { country, division })
    .filter((r) => (competition === 'world' ? r.competition === 'world' : r.competition !== 'world')
      && (type == null || r.type === type));
  return rankIndividuals(races, athleteMetadata(gameId));
}

function athleteFinishes(races, athleteId) {
  const results = [];
  for (const race of races) {
    const result = race.finishers.find((r) => race.type === 'relay'
      ? r.members?.some((m) => m.athleteId === athleteId) : r.athleteId === athleteId);
    if (!result || !(result.rank > 0)) continue;
    results.push({ raceId: race.id, season: race.season, eventIndex: race.event_index, raceIndex: race.race_index,
      type: race.type, category: race.category, competition: race.competition || 'classic',
      venue: race.venue, date: race.race_date, rank: result.rank, relay: race.type === 'relay',
      league: { country: race.country, division: race.division } });
  }
  return results;
}

export function athleteCompetitionResults(game, athleteId, resultsSeason = game.season) {
  const currentRaces = seasonResults(game.id, game.season);
  const currentFinishes = athleteFinishes(currentRaces, athleteId);
  const latestClassic = currentFinishes.filter((r) => r.competition !== 'world').at(-1);
  // Les résultats gardent leur ligue d'origine après les transferts et montées/descentes.
  const currentTeam = get(`SELECT t.country,t.division FROM teams t JOIN athletes a ON a.team_id=t.id WHERE a.game_id=? AND a.id=?`, game.id, athleteId);
  const league = latestClassic?.league || currentTeam || null;
  const metadata = athleteMetadata(game.id);
  const classic = league ? currentRaces.filter((r) => r.competition !== 'world' && r.country === league.country && r.division === league.division) : [];
  const ownRank = (races) => rankIndividuals(races, metadata).find((a) => a.athleteId === athleteId)?.rank ?? null;
  return {
    athleteId, season: resultsSeason,
    seasons: [...new Set([game.season, ...all(`SELECT DISTINCT season FROM races WHERE game_id=? AND status='finished' ORDER BY season DESC`, game.id).map((r) => r.season)])].sort((a, b) => b - a),
    currentStandings: {
      season: game.season,
      league: league ? { ...league, label: `${DIVISION_RULES[league.division]?.label || ''} · ${COUNTRY_BY_CODE[league.country]?.name || league.country}` } : null,
      overall: ownRank(classic),
      types: Object.fromEntries(Object.keys(RACE_TYPES).filter((type) => type !== 'relay')
        .map((type) => [type, ownRank(classic.filter((r) => r.type === type))])),
      world: ownRank(currentRaces.filter((r) => r.competition === 'world')),
    },
    results: (resultsSeason === game.season ? currentFinishes : athleteFinishes(seasonResults(game.id, resultsSeason), athleteId)).reverse(),
  };
}
