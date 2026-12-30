import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getToken } from '../api';
import { getSocket } from '../socket';
import { Loading, Modal, useMeta } from '../ui';
import { euroShort, PHASE_LABEL } from '../util';
import Dashboard from './Dashboard';
import Roster from './Roster';
import CalendarTab from './Calendar';
import Standings from './Standings';
import Market from './Market';
import Facilities from './Facilities';
import Training from './Training';
import RegistrationModal from './RegistrationModal';
import Contracts from './Contracts';
import History from './History';
import LiveRace from './LiveRace';
import TeamSelect from './TeamSelect';
import LineupModal from './LineupModal';
import ResultModal from './ResultModal';

function autoAdvanceNotice(sum: any): string {
  return sum.seasonEnded
    ? `✅ Étape ${(sum.eventIndex ?? 0) + 1} (${sum.eventName || ''}) terminée : ${sum.simulated} course(s) simulée(s). La saison est terminée, place à l’intersaison !`
    : `✅ Étape ${(sum.eventIndex ?? 0) + 1} (${sum.eventName || ''}) terminée : ${sum.simulated} course(s) simulée(s). Passage automatique à l’étape ${(sum.eventIndex ?? 0) + 2}.`;
}

export default function GamePage({ gameId, user, onLeave, onLogout }: { gameId: string; user: any; onLeave: () => void; onLogout: () => void }) {
  const meta = useMeta();
  const [state, setState] = useState<any>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('dashboard');
  const [liveRaceId, setLiveRaceId] = useState<string | null>(null);
  const [liveBanner, setLiveBanner] = useState<string | null>(null);
  const [lineupRace, setLineupRace] = useState<any>(null);
  const [registrationEvent, setRegistrationEvent] = useState<any>(null);
  const [resultRace, setResultRace] = useState<any>(null);
  const [toast, setToast] = useState<{ text: string; kind: 'ok' | 'error'; id: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [transferNotices, setTransferNotices] = useState<any[]>([]);
  const seenTransfers = useRef(new Set<string>());
  const notifyTransferAccepted = useCallback((notice: any) => {
    if (notice?.gameId !== gameId || !notice.offerId || seenTransfers.current.has(notice.offerId)) return;
    seenTransfers.current.add(notice.offerId);
    setTransferNotices((current) => [...current, notice]);
  }, [gameId]);

  const toastTimer = useRef<any>(null);
  const refreshTimer = useRef<any>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const hasTeam = !!state?.team;

  // Hauteur réelle de la barre de menu (en-tête + onglets, toujours visible en haut)
  // exposée en variable CSS pour que les blocs collants des pages restent dessous.
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const apply = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--game-header-h', `${h}px`);
    };
    apply();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null;
    ro?.observe(el);
    window.addEventListener('resize', apply);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', apply);
      document.documentElement.style.removeProperty('--game-header-h');
    };
  }, [hasTeam]);

  const notify = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    setToast({ text, kind, id: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), kind === 'error' ? 6500 : 4200);
  }, []);

  const refresh = useCallback(async (silent = true) => {
    try {
      const s = await api(`/games/${gameId}/state`);
      setState(s);
      setError('');
      return s;
    } catch (e: any) {
      if (!silent) setError(e.message);
      else notify(e.message, 'error');
      return null;
    }
  }, [gameId, notify]);

  const scheduleRefresh = useCallback(() => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => refresh(true), 120);
  }, [refresh]);

  useEffect(() => {
    refresh(false);
    const s = getSocket(getToken());
    const joinRoom = () => s.emit('game:join', { gameId });
    joinRoom();
    // Après une reconnexion (mobile en arrière-plan, réseau qui change…), rejoindre la room
    // de la partie : sinon les ticks de course live ne sont plus reçus et l'écran reste figé.
    const onConnect = () => {
      joinRoom();
      scheduleRefresh();
    };
    const onUpdate = (msg: any) => {
      if (msg?.reason === 'event-auto-advanced' && msg.advancement) {
        notify(autoAdvanceNotice(msg.advancement));
      }
      scheduleRefresh();
    };
    const onStarted = (msg: any) => {
      if (msg.gameId !== gameId) return;
      setLiveBanner(msg.raceId);
      scheduleRefresh();
    };
    const onFinished = (msg: any) => {
      if (msg.gameId !== gameId) return;
      setLiveBanner((cur) => (cur === msg.raceId ? null : cur));
      scheduleRefresh();
    };
    const onDeleted = (msg: any) => {
      if (msg?.gameId !== gameId) return;
      if (localStorage.getItem('ba_last_game') === gameId) localStorage.removeItem('ba_last_game');
      onLeave();
    };
    s.on('connect', onConnect);
    s.on('game:update', onUpdate);
    s.on('transfer:accepted', notifyTransferAccepted);
    s.on('race:started', onStarted);
    s.on('race:finished', onFinished);
    s.on('game:deleted', onDeleted);
    return () => {
      s.off('connect', onConnect);
      s.off('game:update', onUpdate);
      s.off('transfer:accepted', notifyTransferAccepted);
      s.off('race:started', onStarted);
      s.off('race:finished', onFinished);
      s.off('game:deleted', onDeleted);
      clearTimeout(refreshTimer.current);
      clearTimeout(toastTimer.current);
    };
  }, [gameId, refresh, scheduleRefresh, onLeave, notifyTransferAccepted]);

  // Si une course live se termine, la bannière disparaît
  useEffect(() => {
    if (!state) return;
    if (liveBanner && liveRaceId === liveBanner) setLiveBanner(null);
  }, [liveRaceId]);

  const openLive = useCallback(async (raceId: string) => {
    try {
      await api(`/races/${raceId}/start`, { method: 'POST', body: { mode: 'live' } });
      setLiveRaceId(raceId);
      setLineupRace(null);
      setResultRace(null);
    } catch (e: any) {
      notify(e.message, 'error');
      refresh(true);
    }
  }, [notify, refresh]);

  const closeLiveAndSeeResult = useCallback(async (raceId: string) => {
    setLiveRaceId(null);
    setLiveBanner((cur) => (cur === raceId ? null : cur));
    const s = await refresh(true);
    const found = (s?.events || []).flatMap((e: any) => e.races || []).find((r: any) => r.id === raceId);
    if (found && found.status === 'finished') setResultRace(found);
  }, [refresh]);

  const simulateRace = useCallback(async (raceId: string) => {
    try {
      const res = await api(`/races/${raceId}/start`, { method: 'POST', body: { mode: 'instant' } });
      if (res?.advancement) notify(autoAdvanceNotice(res.advancement));
      else notify('Course simulée ! Consultez le résultat.');
      await refresh(true);
    } catch (e: any) {
      notify(e.message, 'error');
    }
  }, [notify, refresh]);

  const advance = useCallback(async (action: 'simulateEvent' | 'startSeason') => {
    setBusy(action);
    try {
      const res = await api(`/games/${gameId}/advance`, { method: 'POST', body: { action } });
      const s = await refresh(true);
      if (action === 'startSeason') {
        const season = res?.season || s?.game?.season;
        notify(`🏁 La saison ${season} démarre !`);
      } else {
        const sum = res.summary;
        notify(
          sum.seasonEnded
            ? `Étape ${sum.eventIndex + 1} (${sum.eventName}) simulée : ${sum.simulated} courses. La saison est terminée, place à l’intersaison !`
            : `Étape ${sum.eventIndex + 1} (${sum.eventName}) simulée : ${sum.simulated} courses.`,
        );
      }
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }, [gameId, notify, refresh]);

  const ctx: any = {
    gameId, user, meta, state, refresh: () => refresh(true), notify, notifyTransferAccepted, openLive, simulateRace, advance, busy,
    openLineup: setLineupRace, openRegistration: setRegistrationEvent, openResult: setResultRace, setTab, liveRaceId,
    openLiveBanner: () => liveBanner && setLiveRaceId(liveBanner),
  };

  if (!state) {
    if (error) {
      return (
        <div className="center-screen">
          <div className="fatal">
            <p>{error}</p>
            <button className="btn btn-primary" onClick={onLeave}>Retour au salon</button>
          </div>
        </div>
      );
    }
    return <Loading text="Chargement de la partie…" />;
  }

  const { game, team, events, offers } = state;
  const currentEvent = events.find((e: any) => e.isCurrent);
  const pendingIncoming = offers?.incoming?.length || 0;
  const nextSponsorUnsigned = (state.sponsors || []).some((s: any) => s.signed === 0);
  const undecided = (state.roster || []).filter((a: any) => !a.academy && !a.retained).length;

  const tabs: { key: string; label: string; badge?: number | string }[] = team
    ? [
        { key: 'dashboard', label: '🏠 Accueil' },
        { key: 'roster', label: '👥 Effectif' },
        { key: 'training', label: '🏋️ Entraînement' },
        { key: 'calendar', label: '📅 Calendrier' },
        { key: 'standings', label: '🏆 Classements' },
        { key: 'market', label: '🔁 Transferts', badge: pendingIncoming || undefined },
        { key: 'contracts', label: '🤝 Sponsors & contrats', badge: (state.game.phase === 'offseason' && (undecided > 0 || nextSponsorUnsigned)) ? '!' : undefined },
        { key: 'facilities', label: '🏗️ Infrastructures & Academy' },
        { key: 'history', label: '📜 Palmarès' },
      ]
    : [];

  return (
    <div className="game-page">
      <header className="game-header" ref={headerRef}>
        <div className="game-header-row">
          <div className="gh-left">
            <button className="brand brand-btn" onClick={onLeave} title="Retour au salon des parties">
              <span className="brand-icon">🎿</span>
              <span className="brand-text">Biathlon <b>Academy</b></span>
            </button>
            <div className="gh-game">
              <strong>{game.name}</strong>
              <span className="code-pill mono" title="Code à partager">{game.code}</span>
            </div>
          </div>
          <div className="gh-right">
            {team && (
              <>
                <div className="gh-stat">
                  <span>Budget</span>
                  <strong className={team.budget < 0 ? 'neg' : ''}>{euroShort(team.budget)}</strong>
                </div>
                <div className="gh-stat">
                  <span>Saison {game.season}</span>
                  <strong>{PHASE_LABEL[game.phase]}</strong>
                </div>
              </>
            )}
            <span className="user-chip">👤 {user.name}</span>
            <button className="btn btn-ghost btn-sm" onClick={onLeave}>Salon</button>
            <button className="btn btn-ghost btn-sm" onClick={onLogout}>Déconnexion</button>
          </div>
        </div>
        {team && (
          <nav className="tabs" aria-label="Menu des sections">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                className={`tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
              >
                {t.label}
                {t.badge !== undefined && <span className="tab-badge">{t.badge}</span>}
              </button>
            ))}
          </nav>
        )}
      </header>

      {!team ? (
        <TeamSelect ctx={ctx} onClaimed={() => refresh(true)} />
      ) : (
        <>
          <div className="team-bar">
            <div className="team-ident">
              <span className="team-flag">{team.flag}</span>
              <div>
                <div className="team-name">{team.name}</div>
                <div className="team-sub">
                  {team.countryName} · {team.rules.label}
                  {state.league?.standings && (
                    <>
                      {' · '}
                      {(() => {
                        const me = state.league.standings.find((s: any) => s.teamId === team.id);
                        return me ? `${me.rank}e · ${me.points} pts` : '';
                      })()}
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="team-bar-right">
              {currentEvent && game.phase === 'season' && (
                <div className="event-pill">
                  <span className="event-pill-dot" />
                  Étape {currentEvent.index + 1}/{events.length} · {currentEvent.hostFlag} {currentEvent.name} · {currentEvent.categoryName}
                  <span className="muted"> · {currentEvent.dateLabel}</span>
                </div>
              )}
              {game.phase === 'preseason' && <div className="event-pill">Pré-saison — préparez votre effectif, vos sponsors et vos infrastructures</div>}
              {game.phase === 'offseason' && <div className="event-pill amber">Intersaison — sponsors, transferts et conservation des athlètes</div>}
              {liveBanner && liveRaceId !== liveBanner && (
                <button className="btn btn-live btn-sm" onClick={() => setLiveRaceId(liveBanner)}>
                  🔴 Regarder la course en direct
                </button>
              )}
            </div>
          </div>

          <main className="tab-content">
            {tab === 'dashboard' && <Dashboard ctx={ctx} />}
            {tab === 'roster' && <Roster ctx={ctx} />}
            {tab === 'training' && <Training ctx={ctx} />}
            {tab === 'calendar' && <CalendarTab ctx={ctx} />}
            {tab === 'standings' && <Standings ctx={ctx} />}
            {tab === 'market' && <Market ctx={ctx} />}
            {tab === 'contracts' && <Contracts ctx={ctx} />}
            {tab === 'facilities' && <Facilities ctx={ctx} />}
            {tab === 'history' && <History ctx={ctx} />}
          </main>
        </>
      )}

      {lineupRace && (
        <LineupModal
          race={lineupRace}
          state={state}
          meta={meta}
          onClose={() => setLineupRace(null)}
          onSaved={async (msg) => {
            setLineupRace(null);
            notify(msg || 'Alignement enregistré.');
            await refresh(true);
          }}
        />
      )}
      {registrationEvent && (
        <RegistrationModal
          event={registrationEvent}
          state={state}
          gameId={gameId}
          notify={notify}
          onClose={() => setRegistrationEvent(null)}
          onSaved={() => refresh(true)}
        />
      )}
      {resultRace && <ResultModal race={resultRace} myTeamId={state.team?.id} onClose={() => setResultRace(null)} />}

      {liveRaceId && (
        <LiveRace
          raceId={liveRaceId}
          myTeamId={state.team?.id || null}
          meta={meta}
          onClose={async () => {
            setLiveRaceId(null);
            if (liveBanner === liveRaceId) setLiveBanner(null);
            await refresh(true);
          }}
          onSeeResult={() => closeLiveAndSeeResult(liveRaceId)}
        />
      )}

      {transferNotices.length > 0 && (
        <Modal title="Contre-offre acceptée" onClose={() => setTransferNotices((current) => current.slice(1))}
          footer={<button className="btn btn-primary" onClick={() => setTransferNotices((current) => current.slice(1))}>Compris</button>}>
          <p>{transferNotices[0].message}</p>
        </Modal>
      )}

      {toast && (
        <div key={toast.id} className={`toast toast-${toast.kind}`}>
          {toast.text}
          <button className="toast-close" onClick={() => setToast(null)}>✕</button>
        </div>
      )}
    </div>
  );
}
