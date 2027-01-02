import { useEffect, useState } from 'react';
import { api } from '../api';
import { Loading, useMeta } from '../ui';
import { ATTR_KEYS, ATTR_SHORT_LABELS, attrColor, euroShort } from '../util';

export default function TeamSelect({ ctx, onClaimed }: { ctx: any; onClaimed: () => void }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const [data, setData] = useState<any>(null);
  const [country, setCountry] = useState('ALL');
  const [division, setDivision] = useState(1);
  const [worldOnly, setWorldOnly] = useState(true);
  const [rosters, setRosters] = useState<Record<string, any[]>>({});
  const [rosterBusy, setRosterBusy] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');

  async function load() {
    try {
      const d = await api(`/games/${gameId}/teams`);
      setData(d);
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  useEffect(() => {
    load();
  }, [gameId]);

  async function claim(team: any) {
    if (!confirm(`Prendre les rênes de ${team.name} (${team.countryName}, Division ${team.division}) ?`)) return;
    setBusy(team.id);
    try {
      await api(`/games/${gameId}/claim`, { method: 'POST', body: { teamId: team.id } });
      notify(`Bienvenue à ${team.name} !`);
      onClaimed();
      ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
      load();
    } finally {
      setBusy('');
    }
  }

  async function assignAi() {
    try {
      const r = await api(`/games/${gameId}/ai`, { method: 'POST', body: {} });
      notify(`${r.aiTeams} équipes libres sont pilotées par l’IA.`);
      load();
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }

  async function loadRoster(teamId: string) {
    if (rosters[teamId] || rosterBusy[teamId]) return;
    setRosterBusy((prev) => ({ ...prev, [teamId]: true }));
    try {
      const result = await api(`/games/${gameId}/teams/${teamId}/roster`);
      setRosters((prev) => ({ ...prev, [teamId]: result.athletes }));
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setRosterBusy((prev) => ({ ...prev, [teamId]: false }));
    }
  }

  if (!data) return <Loading text="Chargement des clubs…" />;
  const teams = data.teams.filter((t: any) => (country === 'ALL' || t.country === country) && t.division === division
    && (!worldOnly || t.worldQualified) && (!q || t.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a: any, b: any) => b.startingRating - a.startingRating || b.bestRating - a.bestRating || a.name.localeCompare(b.name));
  const recommended = data.teams.find((team: any) => team.id === data.recommendedTeamId);
  const canClaim = data.canClaim && !state.team;

  return (
    <main className="team-select">
      <div className="team-select-head">
        <div>
          <h2>Choisissez votre club</h2>
          <p className="muted">
            {data.canClaim
              ? 'Vous pouvez rejoindre n’importe quel club libre. Les autres clubs sont dirigés par l’IA.'
              : 'La saison a déjà commencé : il n’est plus possible de rejoindre un club dans cette partie.'}
          </p>
        </div>
        {state.game.isOwner && (
          <button className="btn btn-secondary" onClick={assignAi}>🤖 Confier les clubs libres à l’IA</button>
        )}
      </div>

      {recommended && <div className="team-select-recommendation">
        <div><strong>🌍 Meilleur club libre qualifié aux Mondiaux</strong>
          <p>{recommended.flag} {recommended.name} · Titulaires : <b>{recommended.startingRating}/95</b></p></div>
        <button className="btn btn-secondary" onClick={() => { setWorldOnly(true); setCountry('ALL'); setDivision(1); setQ(''); }}>Voir les clubs qualifiés</button>
      </div>}

      <div className="team-select-filters">
        <select aria-label="Pays du championnat" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="ALL">Tous les pays</option>
          {meta.countries.map((c: any) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.name}
            </option>
          ))}
        </select>
        <div className="seg">
          {meta.divisions.map((d: any) => (
            <button key={d.division} className={`seg-btn ${division === d.division ? 'active' : ''}`} onClick={() => { setDivision(d.division); if (d.division !== 1) setWorldOnly(false); }}>
              D{d.division} · {d.min}–{d.max} athlètes · {d.starters} titulaires
            </button>
          ))}
        </div>
        <label className="team-select-world-filter"><input type="checkbox" checked={worldOnly} onChange={(e) => { setWorldOnly(e.target.checked); if (e.target.checked) setDivision(1); }} /> Qualifiés aux Mondiaux</label>
        <input placeholder="Rechercher un club…" value={q} onChange={(e) => setQ(e.target.value)} className="search-input" />
      </div>

      <div className="team-pick-grid">
        {teams.map((t: any) => (
          <div key={t.id} className={`team-pick ${t.claimed ? 'claimed' : ''}`}>
            <div className="team-pick-top">
              <div>
                <strong>{t.name}</strong>
                <div className="muted small">{t.flag} {t.countryName} · Division {t.division}</div>
              </div>
              {t.claimed && <span className="tag tag-slate">{t.isMine ? 'Vous' : t.claimedBy}</span>}
            </div>
            <div className="team-pick-tags">
              {t.worldQualified && <span className="tag tag-green">🌍 Mondiaux</span>}
              {t.id === data.recommendedTeamId && <span className="tag tag-blue">Recommandée</span>}
              <span className="muted small">Niveau : {t.strengthRank === 1 ? '1er' : `${t.strengthRank}e`} de {t.countryName} en D{t.division}</span>
            </div>
            <div className="team-pick-stats">
              <div><span>Niveau des titulaires</span><strong>{t.startingRating}/95</strong></div>
              <div><span>Meilleur biathlète</span><strong>{t.bestRating}/95</strong></div>
              <div><span>Effectif</span><strong>{t.rosterCount}</strong></div>
              <div><span>Budget</span><strong>{euroShort(t.budget)}</strong></div>
              <div><span>Réputation</span><strong>{t.reputation}</strong></div>
              <div><span>Valeur effectif</span><strong>{euroShort(t.squadValue)}</strong></div>
            </div>
            <div className="team-pick-athletes">
              {(t.topAthletes || []).map((athlete: any) => <div key={athlete.id}><span>{athlete.name}</span><strong>{athlete.overall}/95</strong></div>)}
            </div>
            <details className="team-pick-roster" onToggle={(e) => { if (e.currentTarget.open) loadRoster(t.id); }}>
              <summary>Voir les {t.rosterCount} biathlètes et leurs caractéristiques</summary>
              {rosterBusy[t.id] ? <p className="muted small">Chargement…</p> : rosters[t.id] ? <table className="roster-attrs-table">
                <thead>
                  <tr>
                    <th>Biathlète</th>
                    <th>Âge</th>
                    {ATTR_KEYS.map((k) => (
                      <th key={k} title={meta.attrLabels?.[k] || k}>{ATTR_SHORT_LABELS[k] || meta.attrLabels?.[k] || k}</th>
                    ))}
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {rosters[t.id].map((athlete: any) => (
                    <tr key={athlete.id}>
                      <td className="roster-name-cell">{athlete.flag} {athlete.name}</td>
                      <td>{athlete.age}</td>
                      {ATTR_KEYS.map((k) => {
                        const value = athlete.attrs?.[k];
                        return (
                          <td key={k} title={`${meta.attrLabels?.[k] || k} : ${value !== undefined ? Math.round(value * 10) / 10 : '—'}`} style={{ color: value !== undefined ? attrColor(value) : undefined, fontWeight: 600 }}>
                            {value !== undefined ? Math.round(value * 10) / 10 : '—'}
                          </td>
                        );
                      })}
                      <td><strong>{athlete.overall}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table> : <button className="btn btn-secondary btn-sm" onClick={() => loadRoster(t.id)}>Réessayer</button>}
            </details>
            <button className="btn btn-primary btn-block" disabled={!canClaim || t.claimed || busy === t.id} onClick={() => claim(t)}>
              {t.claimed ? 'Déjà dirigé' : busy === t.id ? '…' : !canClaim ? 'Indisponible' : 'Prendre les rênes'}
            </button>
          </div>
        ))}
        {teams.length === 0 && <div className="empty">Aucun club ne correspond à cette recherche.</div>}
      </div>
    </main>
  );
}
