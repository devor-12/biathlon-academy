import { useEffect, useState } from 'react';
import { api } from './api';
import { useMeta } from './ui';

const place = (rank: number | null) => rank == null ? '—' : rank === 1 ? '1er' : `${rank}e`;

export default function AthleteResults({ gameId, athlete }: { gameId: string; athlete: any }) {
  const meta = useMeta();
  const [season, setSeason] = useState('');
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null); setError('');
    api(`/games/${gameId}/athletes/${athlete.id}/results${season ? `?season=${season}` : ''}`)
      .then((result) => { if (active) setData(result); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [gameId, athlete, season]);

  return <section className="athlete-results" aria-label="Résultats et classements de l’athlète">
    <h4 className="section-title">Classements actuels{data ? ` · Saison ${data.currentStandings.season}` : ''}</h4>
    {error ? <p className="neg small" role="alert">{error}</p> : !data ? <p className="muted small" role="status">Chargement des résultats…</p> : <>
      {data.currentStandings.league && <p className="muted small">{data.currentStandings.league.label}</p>}
      <div className="ad-quick">
        <div><span>Général</span><strong>{place(data.currentStandings.overall)}</strong></div>
        {meta.raceTypes.filter((type: any) => type.key !== 'relay').map((type: any) => <div key={type.key}><span>{type.name}</span><strong>{place(data.currentStandings.types?.[type.key] ?? null)}</strong></div>)}
        {data.currentStandings.world != null && <div><span>Mondiaux</span><strong>{place(data.currentStandings.world)}</strong></div>}
      </div>
      <div className="row gap wrap mt">
        <h4 className="section-title">Résultats de courses</h4>
        <select className="select" aria-label="Saison des résultats de courses" value={season || String(data.season)} onChange={(e) => setSeason(e.target.value)}>
          {data.seasons.map((year: number) => <option key={year} value={year}>Saison {year}</option>)}
        </select>
      </div>
      {data.results.length === 0 ? <p className="muted small">Aucune course disputée cette saison.</p> : <div className="table-wrap athlete-results-table">
        <table className="data-table">
          <thead><tr><th>Course</th><th className="num">Place finale</th></tr></thead>
          <tbody>{data.results.map((result: any) => <tr key={result.raceId}>
            <td><strong>{meta.raceTypes.find((r: any) => r.key === result.type)?.name || result.type}{result.relay ? ' · équipe' : ''}</strong>
              <div className="muted small">{result.venue} · {result.competition === 'world' ? 'Mondiaux' : `Cat. ${result.category}`}{result.date ? ` · ${new Date(`${result.date}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}</div>
            </td><td className="num"><strong>{place(result.rank)}</strong></td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
  </section>;
}
