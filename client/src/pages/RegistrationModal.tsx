import { useMemo, useState } from 'react';
import { api } from '../api';
import { Bar, Modal, OverallBadge } from '../ui';
import { stateColor, traitSummary } from '../util';
import AthleteDetail from '../AthleteDetail';

export default function RegistrationModal({ event, state, gameId, onClose, onSaved, notify }: {
  event: any;
  state: any;
  gameId: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  notify: (text: string, kind?: 'ok' | 'error') => void;
}) {
  const team = state.team;
  const seniors = useMemo(
    () => (state.roster || []).filter((a: any) => !a.academy).sort((a: any, b: any) => b.overall - a.overall),
    [state.roster],
  );
  const maxAthletes = Math.min(event.registration?.maxAthletes ?? team.rules.registrationLimit ?? team.rules.starters, seniors.length);
  const regIds = event.registration?.athleteIds || [];
  const [selected, setSelected] = useState<string[]>(() => regIds.filter((id: string) => seniors.some((a: any) => a.id === id)).slice(0, maxAthletes));
  const [detailId, setDetailId] = useState<string>(() => {
    const firstReg = regIds.find((id: string) => seniors.some((a: any) => a.id === id));
    return firstReg || seniors[0]?.id || '';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const locked = !!event.registration?.locked;

  function toggle(id: string) {
    setError('');
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= maxAthletes) return cur;
      return [...cur, id];
    });
  }

  async function save() {
    setError('');
    if (selected.length > maxAthletes) {
      setError(`Vous pouvez inscrire au maximum ${maxAthletes} athlètes.`);
      return;
    }
    setBusy(true);
    try {
      await api(`/games/${gameId}/registration`, {
        method: 'POST',
        body: { eventIndex: event.index, athleteIds: selected },
      });
      notify(
        selected.length
          ? `📝 Inscription enregistrée pour ${event.name} : ${selected.length} athlète${selected.length > 1 ? 's' : ''}.`
          : `📝 Votre équipe ne participera pas à l’étape de ${event.name}.`,
      );
      onClose();
      await onSaved();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const venue = event.venue || event.name;
  const detailAthlete = seniors.find((a: any) => a.id === detailId) || seniors[0] || null;

  return (
    <Modal
      title={`📝 Inscription — Étape ${event.index + 1} · ${event.name}`}
      onClose={onClose}
      wide
      footer={
        <div className="lineup-foot">
          <span className={`counter ${selected.length ? 'ok' : 'warn'}`}>{selected.length} / {maxAthletes} inscrit{selected.length > 1 ? 's' : ''}</span>
          <div className="row gap">
            <button className="btn btn-secondary" onClick={onClose}>Annuler</button>
            <button className="btn btn-primary" onClick={save} disabled={busy || locked}>
              {busy ? 'Enregistrement…' : 'Enregistrer l’inscription'}
            </button>
          </div>
        </div>
      }
    >
      <div className="lineup-info">
        <p>
          {event.hostFlag} {event.hostName} · {event.kindName} · {event.categoryName} · points ×{event.pointsMultiplier}
          {event.dateLabel && <> · {event.dateLabel}{event.endDateLabel && event.endDate !== event.date ? ` → ${event.endDateLabel}` : ''}</>}
        </p>
        <p className="muted small">
          Inscrivez entre 0 (forfait) et {maxAthletes} athlète{maxAthletes > 1 ? 's' : ''} pour cette étape. Seuls les athlètes inscrits pourront être alignés sur les courses de l’étape.
          Un athlète dont le site préféré est <strong>📍 {venue}</strong> apprécie particulièrement cette étape (bonus de moral et de confiance).
        </p>
        {locked && <p className="small neg">🔒 Les inscriptions à cette étape sont closes.</p>}
        {!locked && selected.length === 0 && <p className="small warn-text">Aucun athlète sélectionné : votre équipe déclarera forfait pour cette étape.</p>}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="registration-layout">
        <div className="registration-list-col">
          <div className="lineup-list">
            {seniors.map((a: any) => {
              const isSel = selected.includes(a.id);
              const full = !isSel && selected.length >= maxAthletes;
              const prefVenue = (a.hidden?.preferredCourse || a.hidden?.preferredVenue) === venue;
              const blocked = !!a.transferListed;
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`lineup-row ${isSel ? 'selected' : ''} ${detailId === a.id ? 'focused' : ''} ${full || locked || blocked ? 'full' : ''}`}
                  onClick={() => {
                    // Même inscription complète ou close, la fiche complète reste consultable.
                    setDetailId(a.id);
                    if (!locked && !full && !blocked) toggle(a.id);
                  }}
                  aria-disabled={locked || full || blocked}
                  title={blocked ? 'Sur la liste des transferts : indisponible pour courir' : locked ? 'Inscriptions closes · consultation de la fiche' : full ? 'Effectif complet · consultation de la fiche' : 'Cliquer pour inscrire ou retirer et afficher la fiche'}
                >
                  <span className="lineup-top">
                    <span className="lineup-check">{isSel ? '✓' : ''}</span>
                    <OverallBadge value={a.overall} small />
                    <span className="flag">{a.flag}</span>
                    <span className="lineup-name">
                      <strong>
                        {a.name}
                        {prefVenue && <span className="pref-badge" title="Site préféré : bonus de confiance et de moral sur cette étape"> ⭐ site préféré</span>}
                        {a.transferListed && <span className="tag tag-amber tiny">📋 Liste transferts</span>}
                      </strong>
                      <span className="muted small">
                        {a.age} ans · {a.statusInfo?.name || '—'} · {traitSummary(a.traitLabels)}
                      </span>
                    </span>
                    <span className="lineup-pts" title="Points marqués cette saison">{a.seasonPoints}<small> pts</small></span>
                  </span>
                  <span className="lineup-state" aria-label="Forme, fatigue et confiance">
                    <span className="mini-stat" title={`Forme : ${Math.round(a.form)}/100`}>
                      <span>Forme</span>
                      <Bar value={a.form} color={stateColor(a.form)} height={5} />
                      <b>{Math.round(a.form)}</b>
                    </span>
                    <span className="mini-stat" title={`Fatigue : ${Math.round(a.fatigue)}/100`}>
                      <span>Fatigue</span>
                      <Bar value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} height={5} />
                      <b>{Math.round(a.fatigue)}</b>
                    </span>
                    <span className="mini-stat" title={`Confiance courte : ${Math.round(a.confShort)}/100`}>
                      <span>Confiance courte</span>
                      <Bar value={a.confShort} color={stateColor(a.confShort)} height={5} />
                      <b>{Math.round(a.confShort)}</b>
                    </span>
                    <span className="mini-stat" title={`Confiance longue : ${Math.round(a.confLong)}/100`}>
                      <span>Confiance longue</span>
                      <Bar value={a.confLong} color={stateColor(a.confLong)} height={5} />
                      <b>{Math.round(a.confLong)}</b>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <aside className="registration-detail" aria-label="Fiche détaillée de l’athlète sélectionné">
          <div className="registration-detail-head">
            <strong>🔍 Fiche athlète</strong>
            <span className="muted tiny">
              {detailAthlete ? (selected.includes(detailAthlete.id) ? 'Inscrit pour cette étape' : 'Non inscrit') : 'Sélectionnez un athlète'}
            </span>
          </div>
          {detailAthlete ? (
            <AthleteDetail a={detailAthlete} gameId={gameId} showHidden />
          ) : (
            <p className="muted small">Cliquez sur un athlète pour afficher toutes ses caractéristiques.</p>
          )}
        </aside>
      </div>
    </Modal>
  );
}
