import { useEffect, useState } from 'react';
import { api } from '../api';
import { Loading, useMeta } from '../ui';
import { overallColor } from '../util';

export default function Standings({ ctx }: { ctx: any }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const myTeam = state.team;
  const [country, setCountry] = useState(myTeam?.country || 'FRA');
  const [division, setDivision] = useState(myTeam?.division || 1);
  const [competition, setCompetition] = useState<'classic' | 'world'>('classic');
  const [view, setView] = useState<'teams' | 'scorers'>('teams');
  const [category, setCategory] = useState('');
  const [data, setData] = useState<any>(null);
  const [scorers, setScorers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api(`/games/${gameId}/standings?country=${country}&division=${division}`),
      api(`/games/${gameId}/scorers?country=${country}&division=${division}${category ? `&category=${category}` : ''}`),
    ])
      .then(([s, sc]) => {
        if (cancelled) return;
        setData(s);
        setScorers(sc.scorers || []);
      })
      .catch((e: any) => notify(e.message, 'error'))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [gameId, country, division, category, state.game.currentEvent, state.game.season, state.game.phase, state.worldChampionship]);

  const world = state.worldChampionship || { teams: [], athletes: [] };
  const rows = competition === 'world' ? world.teams.map((row: any) => ({ ...row, isMine: row.teamId === myTeam?.id })) : data?.standings || [];
  const displayScorers = competition === 'world' ? world.athletes.map((row: any) => ({ ...row, isMine: row.teamId === myTeam?.id })) : scorers;

  return (
    <div className="standings-page">
      <div className="page-head">
        <div>
          <h2>Classements — Saison {state.game.season}</h2>
          <p className="muted">Toutes les ligues sont consultables. 🟢 Top 3 : montée en division supérieure · 🔴 Bottom 3 : descente.</p>
        </div>
        <div className="seg">
          <button className={`seg-btn ${view === 'teams' ? 'active' : ''}`} onClick={() => setView('teams')}>🏆 Classement des clubs</button>
          <button className={`seg-btn ${view === 'scorers' ? 'active' : ''}`} onClick={() => setView('scorers')}>🎯 Meilleurs athlètes</button>
        </div>
      </div>

      <div className="seg mb">
        <button className={`seg-btn ${competition === 'classic' ? 'active' : ''}`} onClick={() => setCompetition('classic')}>Circuit classique</button>
        <button className={`seg-btn ${competition === 'world' ? 'active' : ''}`} onClick={() => setCompetition('world')}>🌍 Championnats du monde</button>
      </div>
      {competition === 'world' && <p className="muted">Les champions nationaux de D1 de la saison précédente se disputent les titres mondial par équipe et individuel. Même barème de points, primes ×3 D1. Premier championnat à partir de la saison 2.</p>}
      {competition === 'classic' && <div className="filters-row">
        <div className="seg">
          {meta.countries.map((c: any) => (
            <button key={c.code} className={`seg-btn ${country === c.code ? 'active' : ''}`} onClick={() => setCountry(c.code)}>
              {c.flag} {c.name}
            </button>
          ))}
        </div>
        <div className="seg">
          {meta.divisions.map((d: any) => (
            <button key={d.division} className={`seg-btn ${division === d.division ? 'active' : ''}`} onClick={() => setDivision(d.division)}>
              {d.label}
            </button>
          ))}
        </div>
      </div>}

      {competition === 'classic' && view === 'scorers' && <div className="seg mb wrap" role="group" aria-label="Catégorie du classement individuel">
        <button className={`seg-btn ${!category ? 'active' : ''}`} onClick={() => setCategory('')}>Général</button>
        {[1, 2, 3].map((cat) => <button key={cat} className={`seg-btn ${category === String(cat) ? 'active' : ''}`} onClick={() => setCategory(String(cat))}>Catégorie {cat}</button>)}
      </div>}

      {competition === 'classic' && loading ? (
        <Loading text="Chargement du classement…" />
      ) : view === 'teams' ? (
        <div className="panel table-wrap">
          <div className="table-caption">
            <strong>{competition === 'world' ? 'Classement mondial des clubs' : data?.label}</strong>
            <span className="muted small">{rows.length} clubs · {rows[0]?.played || 0} course(s) jouée(s) · barème selon la catégorie</span>
          </div>
          <table className="data-table standings-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Club</th>
                <th>Manager</th>
                <th className="num">Courses</th>
                <th className="num">Victoires</th>
                <th className="num">Podiums</th>
                <th className="num">Points</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r: any) => {
                const zone = competition === 'world' ? '' : (division > 1 && r.rank <= 3) ? 'zone-up' : (division < 3 && r.rank > rows.length - 3) ? 'zone-down' : '';
                return (
                  <tr key={r.teamId} className={`${r.isMine ? 'mine' : ''} ${zone}`}>
                    <td>{r.rank}</td>
                    <td><strong>{meta.countries.find((c: any) => c.code === r.country)?.flag} {r.name}</strong>{r.isMine && <span className="tag tag-blue tiny">Vous</span>}</td>
                    <td>{r.manager || <span className="muted">IA</span>}</td>
                    <td className="num">{r.played}</td>
                    <td className="num">{r.wins}</td>
                    <td className="num">{r.podiums}</td>
                    <td className="num"><strong>{r.points}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {competition === 'classic' && <div className="standings-legend">
            {division > 1 && <span><i className="dot dot-up" /> Montée en {meta.divisions.find((d: any) => d.division === division - 1)?.label}</span>}
            {division < 3 && <span><i className="dot dot-down" /> Descente en {meta.divisions.find((d: any) => d.division === division + 1)?.label}</span>}
            {division === 1 && <span><i className="dot dot-gold" /> Titre de champion national</span>}
          </div>}
        </div>
      ) : (
        <div className="panel table-wrap">
          <div className="table-caption">
            <strong>Meilleurs athlètes — {competition === 'world' ? 'Mondiaux' : data?.label}</strong>
            <span className="muted small">{competition === 'classic' && category ? `Catégorie ${category}` : 'Classement général'} · points individuels de la saison</span>
          </div>
          {displayScorers.length === 0 ? (
            <div className="empty">Aucun athlète n’a encore marqué de points dans cette ligue.</div>
          ) : (
            <table className="data-table standings-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Athlète</th>
                  <th>Âge</th>
                  <th>Club</th>
                  <th className="num">Points</th>
                </tr>
              </thead>
              <tbody>
                {displayScorers.map((s: any) => (
                  <tr key={s.athleteId} className={s.isMine ? 'mine' : ''}>
                    <td>{s.rank}</td>
                    <td><strong>{s.flag} {s.name}</strong>{s.isMine && <span className="tag tag-blue tiny">Vous</span>}</td>
                    <td>{s.age}</td>
                    <td>{s.teamName}</td>
                    <td className="num"><strong style={{ color: overallColor(Math.min(100, s.points / 8)) }}>{s.points}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
