import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Loading, Modal, StatusBadge, useMeta } from '../ui';
import { PHASE_LABEL } from '../util';

export default function Lobby({ user, onOpen, onLogout }: { user: any; onOpen: (gameId: string) => void; onLogout: () => void }) {
  const meta = useMeta();
  const [games, setGames] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [createName, setCreateName] = useState(`Ligue de ${user.name}`);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any>(null);
  const timer = useRef<any>(null);

  async function load(silent = false) {
    try {
      const res = await api('/games');
      setGames(res.games);
    } catch (e: any) {
      if (!silent) setError(e.message);
    }
  }

  useEffect(() => {
    load();
    timer.current = setInterval(() => load(true), 8000);
    return () => clearInterval(timer.current);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy('create');
    try {
      const res = await api('/games', { method: 'POST', body: { name: createName } });
      onOpen(res.game.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    setBusy('join');
    try {
      const res = await api('/games/join', { method: 'POST', body: { code: joinCode } });
      onOpen(res.game.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function enter(g: any) {
    setError('');
    setMsg('');
    try {
      if (!g.myTeam) await api('/games/join', { method: 'POST', body: { code: g.code } });
      onOpen(g.id);
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function removeGame(g: any) {
    if (busy) return;
    setError('');
    setMsg('');
    setBusy('del-' + g.id);
    try {
      await api(`/games/${g.id}`, { method: 'DELETE' });
      if (localStorage.getItem('ba_last_game') === g.id) localStorage.removeItem('ba_last_game');
      if (localStorage.getItem('ba_game') === g.id) localStorage.removeItem('ba_game');
      setGames((prev) => (prev ? prev.filter((x) => x.id !== g.id) : prev));
      setDeleteTarget(null);
      setMsg(`🗑 Partie « ${g.name} » supprimée.`);
      load(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="lobby-page">
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">🎿</span>
          <span>Biathlon <b>Academy</b></span>
        </div>
        <div className="topbar-right">
          <span className="user-chip">👤 {user.name}</span>
          <button className="btn btn-ghost" onClick={onLogout}>Déconnexion</button>
        </div>
      </header>

      <main className="lobby-main">
        <section className="lobby-hero">
          <div>
            <h1>Salon des parties</h1>
            <p className="muted">
              Créez une partie et partagez son code à vos amis, ou rejoignez une partie existante. Les clubs non pris par un manager
              sont dirigés par l’IA. Les {meta.divisions.length} divisions de chaque pays comptent 20 clubs.
            </p>
          </div>
          <div className="lobby-actions">
            <button className="btn btn-primary btn-lg" onClick={() => setShowCreate((v) => !v)}>
              ＋ Créer une partie
            </button>
            <form className="join-form" onSubmit={join}>
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="CODE"
                maxLength={6}
                className="code-input"
              />
              <button className="btn btn-secondary" disabled={busy === 'join' || joinCode.length < 4}>
                {busy === 'join' ? '…' : 'Rejoindre'}
              </button>
            </form>
          </div>
        </section>

        {showCreate && (
          <form className="create-panel" onSubmit={create}>
            <div>
              <strong>Nouvelle partie</strong>
              <p className="muted small">
                600 clubs répartis entre 10 pays, 24 étapes de championnat et 8 étapes de Mondiaux pour les clubs qualifiés sont générés.
              </p>
            </div>
            <div className="create-row">
              <input value={createName} onChange={(e) => setCreateName(e.target.value)} maxLength={40} placeholder="Nom de la partie" required />
              <button className="btn btn-primary" disabled={busy === 'create'}>
                {busy === 'create' ? 'Génération du monde…' : 'Créer et ouvrir'}
              </button>
            </div>
          </form>
        )}

        {error && <div className="alert alert-error">{error}</div>}
        {msg && <div className="alert alert-ok">{msg}</div>}

        {!games ? (
          <Loading text="Chargement des parties…" />
        ) : games.length === 0 ? (
          <div className="empty big">
            <span>🏔️</span>
            <p>Aucune partie pour le moment. Créez la première et invitez vos amis !</p>
          </div>
        ) : (
          <div className="game-grid">
            {games.map((g) => (
              <div key={g.id} className={`game-card ${g.myTeam ? 'mine' : ''}`}>
                <div className="game-card-head">
                  <div>
                    <h3>{g.name}</h3>
                    <div className="game-meta">
                      <span className="mono code-pill">{g.code}</span>
                      <StatusBadge status={g.phase} />
                      <span className="muted small">Saison {g.season}</span>
                      {g.isOwner && <span className="muted small">Votre partie</span>}
                    </div>
                  </div>
                  <div className="game-players-count">
                    <strong>{g.playerCount}</strong>
                    <span>manager{g.playerCount > 1 ? 's' : ''} humain{g.playerCount > 1 ? 's' : ''}</span>
                  </div>
                </div>
                <div className="game-card-body">
                  {g.phase === 'season' ? (
                    <div className="small muted">Étape {Math.min(g.currentEvent + 1, g.eventCount)} / {g.eventCount}</div>
                  ) : (
                    <div className="small muted">{PHASE_LABEL[g.phase]}</div>
                  )}
                  <div className="player-list">
                    {g.players.filter((p: any) => p.teamName).map((p: any) => (
                      <div key={p.userId} className="player-row">
                        <span>👤 {p.name}</span>
                        <span className="muted">{p.teamName}</span>
                      </div>
                    ))}
                    {g.players.filter((p: any) => !p.teamName).map((p: any) => (
                      <div key={p.userId} className="player-row">
                        <span>👤 {p.name}</span>
                        <span className="muted">en attente d’équipe</span>
                      </div>
                    ))}
                    {g.playerCount === 0 && <div className="muted small">Toutes les équipes sont dirigées par l’IA pour l’instant.</div>}
                  </div>
                </div>
                <div className="game-card-foot">
                  {g.myTeam?.teamName ? (
                    <span className="my-team-label">Votre club : {g.myTeam.teamName}</span>
                  ) : (
                    <span className="muted small">Aucune équipe choisie</span>
                  )}
                  <div className="game-card-actions">
                    {g.isOwner && (
                      <button
                        className="btn btn-danger btn-sm"
                        disabled={!!busy}
                        title="Supprimer cette partie et toutes ses données"
                        aria-label={`Supprimer la partie ${g.name}`}
                        onClick={() => { setError(''); setDeleteTarget(g); }}
                      >
                        {busy === 'del-' + g.id ? 'Suppression…' : '🗑 Supprimer'}
                      </button>
                    )}
                    <button className="btn btn-primary" disabled={!!busy} onClick={() => enter(g)}>
                      {g.myTeam || g.isOwner ? 'Entrer' : 'Rejoindre'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      {deleteTarget && <Modal title="Supprimer la partie"
        onClose={() => { if (!busy) setDeleteTarget(null); }}
        footer={<div className="row gap-sm">
          <button className="btn btn-secondary" disabled={!!busy} onClick={() => setDeleteTarget(null)}>Annuler</button>
          <button className="btn btn-danger" disabled={!!busy} onClick={() => removeGame(deleteTarget)}>
            {busy === 'del-' + deleteTarget.id ? 'Suppression…' : 'Supprimer définitivement'}
          </button>
        </div>}>
        <p>Supprimer définitivement la partie « <strong>{deleteTarget.name}</strong> » ?</p>
        <p className="muted small">Toutes ses équipes, athlètes, courses et résultats seront effacés pour tous les joueurs.</p>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
      </Modal>}
    </div>
  );
}
