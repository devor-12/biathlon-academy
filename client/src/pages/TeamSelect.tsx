import { useEffect, useState } from 'react';
import { api } from '../api';
import { Loading, useMeta } from '../ui';
import { euroShort } from '../util';

export default function TeamSelect({ ctx, onClaimed }: { ctx: any; onClaimed: () => void }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const [data, setData] = useState<any>(null);
  const [country, setCountry] = useState('FRA');
  const [division, setDivision] = useState(3);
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

  if (!data) return <Loading text="Chargement des clubs…" />;
  const teams = data.teams.filter((t: any) => t.country === country && t.division === division && (!q || t.name.toLowerCase().includes(q.toLowerCase())));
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

      <div className="team-select-filters">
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
              D{d.division} · {d.min}–{d.max} athlètes · {d.starters} titulaires
            </button>
          ))}
        </div>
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
            <div className="team-pick-stats">
              <div><span>Effectif</span><strong>{t.rosterCount}</strong></div>
              <div><span>Budget</span><strong>{euroShort(t.budget)}</strong></div>
              <div><span>Réputation</span><strong>{t.reputation}</strong></div>
              <div><span>Valeur effectif</span><strong>{euroShort(t.squadValue)}</strong></div>
            </div>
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
