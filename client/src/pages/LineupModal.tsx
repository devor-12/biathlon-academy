import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Bar, Modal, OverallBadge } from '../ui';
import { RACE_ICONS, RACE_NAMES, TACTICS, stateColor, traitSummary } from '../util';

export default function LineupModal({ race, state, meta, onClose, onSaved }: { race: any; state: any; meta: any; onClose: () => void; onSaved: (msg?: string) => void }) {
  const gameId = state.game.id;
  const event = (state.events || []).find((e: any) => e.index === race.eventIndex);
  const maxSelect = race.type === 'relay' ? 4 : state.team.rules.starters;
  const minSelect = race.type === 'relay' ? 4 : 1;
  const registration = event?.registration;
  const registeredIds = useMemo(
    () => new Set<string>((registration?.athleteIds || []).filter((id: string) => typeof id === 'string')),
    [registration?.athleteIds],
  );
  const sprintEligible = useMemo(() => {
    if (race.type !== 'pursuit') return null;
    if (Array.isArray(event?.sprintAthleteIds)) return new Set<string>(event.sprintAthleteIds);
    const sprint = (event?.races || []).find((r: any) => r.type === 'sprint' && r.status === 'finished');
    const ids = (sprint?.results?.results || []).map((r: any) => r.athleteId).filter(Boolean);
    return new Set<string>(ids);
  }, [race.type, event?.sprintAthleteIds, event?.races]);

  const seniors = useMemo(
    () => state.roster.filter((a: any) => !a.academy).sort((a: any, b: any) => b.overall - a.overall),
    [state.roster],
  );
  const eligible = useMemo(() => {
    if (!registeredIds.size) return [];
    return seniors.filter((a: any) => {
      if (!registeredIds.has(a.id)) return false;
      if (a.transferListed) return false;
      if (race.type === 'pursuit') return !!sprintEligible?.has(a.id);
      return true;
    });
  }, [seniors, registeredIds, race.type, sprintEligible]);

  const eligibleById = useMemo(() => new Map(eligible.map((a: any) => [a.id, a])), [eligible]);
  const initialIds = (race.lineup?.athleteIds || [])
    .filter((id: string) => eligibleById.has(id))
    .slice(0, maxSelect);
  const [selected, setSelected] = useState<string[]>(initialIds);
  const [tactic, setTactic] = useState(race.lineup?.tactic || 'balanced');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [startList, setStartList] = useState<any>(null);
  useEffect(() => {
    let active = true;
    api(`/races/${race.id}/start-list`).then((data) => { if (active) setStartList(data); })
      .catch((e) => { if (active) setStartList({ ready: false, message: e.message }); });
    return () => { active = false; };
  }, [race.id]);
  const participants = (
    <details className="mt" open={race.type === 'mass' || race.type === 'pursuit' || undefined}>
      <summary>Participants et ordre de départ{startList?.ready ? ` (${startList.entrants.length})` : ''}</summary>
      {!startList ? <p className="muted small">Chargement…</p> : !startList.ready ? <p className="muted small">{startList.message}</p> : <>
        {race.type !== 'mass' && <p className="muted small">Selon les compositions actuellement enregistrées.</p>}
        {startList.entrants.length === 0 ? <p className="muted small">Aucun athlète qualifié.</p> : <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Place</th><th>Coureur</th><th>Équipe</th>{race.startMode !== 'mass' && <th>Départ</th>}</tr></thead>
          <tbody>{startList.entrants.map((entry: any) => <tr key={`${entry.athleteId}:${entry.leg}`} className={entry.teamId === state.team.id ? 'mine' : ''}>
            <td>{entry.position}{race.type === 'relay' ? ` · R${entry.leg + 1}` : ''}</td><td>{entry.name}</td><td>{entry.teamName}</td>
            {race.startMode !== 'mass' && <td>+{Math.floor(entry.startAt / 60)}:{String(Math.floor(entry.startAt % 60)).padStart(2, '0')}{entry.startAt % 1 ? `.${Math.round(entry.startAt % 1 * 10)}` : ''}</td>}
          </tr>)}</tbody>
        </table></div>}
      </>}
    </details>
  );

  const validCount = race.type === 'relay' ? selected.length === 4 : selected.length >= minSelect && selected.length <= maxSelect;

  function toggle(id: string) {
    setError('');
    setInfo('');
    if (race.type === 'relay') {
      setSelected((cur) => {
        if (cur.includes(id)) return cur.filter((x) => x !== id);
        if (cur.length >= 4) return cur;
        return [...cur, id];
      });
      return;
    }
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= maxSelect) return cur;
      return [...cur, id];
    });
  }

  async function save() {
    setError('');
    if (!validCount) {
      setError(race.type === 'relay'
        ? `Un relais nécessite exactement 4 athlètes (actuellement ${selected.length}).`
        : `Sélectionnez entre 1 et ${maxSelect} athlète${maxSelect > 1 ? 's' : ''} (actuellement ${selected.length}).`);
      return;
    }
    setBusy('save');
    try {
      await api(`/games/${gameId}/lineup`, { method: 'POST', body: { raceId: race.id, athleteIds: selected, tactic } });
      onSaved(`Alignement enregistré pour le ${race.typeName.toLowerCase()} (${selected.length} athlète${selected.length > 1 ? 's' : ''}).`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  async function auto() {
    setBusy('auto');
    setError('');
    setInfo('');
    try {
      const res = await api(`/games/${gameId}/lineup/auto`, { method: 'POST', body: { raceId: race.id, tactic } });
      setSelected(res.lineup.athleteIds);
      setInfo('Sélection automatique proposée : la meilleure équipe disponible parmi vos inscrits a été choisie. Vous pouvez l’ajuster puis enregistrer.');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }

  if (race.type === 'mass') {
    return (
      <Modal title={`${RACE_ICONS[race.type]} ${race.typeName} – ${race.eventName}`} onClose={onClose}>
        <div className="lineup-info">
          <p>{race.description}</p>
          <p className="muted small">
            Le Mass Start réunit automatiquement les <strong>30 meilleurs skieurs du classement de l’étape</strong> (courses individuelles précédentes).
            Aucun alignement manuel n’est nécessaire : seuls les athlètes inscrits à l’étape et qualifiés y participent.
          </p>
          {event?.registration && !event.registration.registered && (
            <p className="small warn-text">⚠️ Votre équipe n’est pas inscrite à cette étape : aucun de vos athlètes ne peut être qualifié.</p>
          )}
        </div>
        {participants}
        <div className="row gap mt">
          <button className="btn btn-secondary" onClick={onClose}>Fermer</button>
        </div>
      </Modal>
    );
  }

  const noRegistration = !registeredIds.size;
  const noEligible = !noRegistration && eligible.length === 0;

  return (
    <Modal
      title={`${RACE_ICONS[race.type]} ${race.typeName} – ${race.eventName}${race.dateLabel ? ` · ${race.dateLabel}` : ''}`}
      onClose={onClose}
      wide
      footer={
        <div className="lineup-foot">
          <span className={`counter ${validCount ? 'ok' : 'warn'}`}>
            {selected.length} / {maxSelect} {race.type === 'relay' ? 'relayeurs' : 'sélectionné' + (maxSelect > 1 ? 's' : '')}
          </span>
          <div className="row gap">
            <button className="btn btn-secondary" onClick={auto} disabled={!!busy || noRegistration || noEligible}>✨ Sélection auto</button>
            <button className="btn btn-secondary" onClick={onClose}>Annuler</button>
            <button className="btn btn-primary" onClick={save} disabled={!!busy || !validCount || noRegistration || noEligible}>
              {busy === 'save' ? 'Enregistrement…' : 'Enregistrer l’alignement'}
            </button>
          </div>
        </div>
      }
    >
      <div className="lineup-info">
        <p>{race.description}</p>
        <p className="muted small">
          {race.categoryName ? `${race.categoryName} · points ×${race.pointsMultiplier ?? race.weight} · ` : ''}
          {race.venue ? `📍 ${race.venue} · ` : ''}
          {race.courseInfo.kindName} · {race.courseInfo.wind.label} {race.courseInfo.wind.speed} m/s · {race.courseInfo.temp} °C · {race.courseInfo.snow}
        </p>
        {race.type === 'relay' && <p className="small note">🤝 Relais : l’ordre de sélection correspond à l’ordre de passage (1er, 2e, 3e et 4e relayeur).</p>}
        {race.type !== 'relay' && <p className="small note">Sélectionnez entre 1 et {maxSelect} athlète{maxSelect > 1 ? 's' : ''} parmi les athlètes inscrits à l’étape.</p>}
        {race.type === 'pursuit' && <p className="small note">🏃 Poursuite : seuls les athlètes ayant participé au sprint de la même étape peuvent être alignés ; les temps du sprint déterminent les écarts de départ.</p>}
        {race.type !== 'relay' && eligible.length < maxSelect && eligible.length > 0 && (
          <p className="small neg">⚠️ Seulement {eligible.length} athlète{eligible.length > 1 ? 's' : ''} éligible{eligible.length > 1 ? 's' : ''} sur les {maxSelect} titulaires habituels.</p>
        )}
      </div>

      {noRegistration && (
        <div className="alert alert-warn">
          📝 Votre équipe n’est pas inscrite à cette étape (ou aucun athlète n’a été inscrit). Fermez cette fenêtre et inscrivez vos athlètes depuis le Calendrier ou l’Accueil avant de composer.
        </div>
      )}
      {noEligible && registeredIds.size > 0 && (
        <div className="alert alert-warn">
          Aucun athlète éligible parmi vos inscrits{race.type === 'pursuit' ? ' (aucun n’a couru le sprint de l’étape)' : ''}.
        </div>
      )}

      <div className="tactic-row">
        {TACTICS.map((t) => (
          <button key={t.key} className={`tactic-card ${tactic === t.key ? 'active' : ''}`} onClick={() => setTactic(t.key)} type="button">
            <strong>{t.label}</strong>
            <span>{t.desc}</span>
          </button>
        ))}
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-ok">{info}</div>}
      {participants}

      <div className="lineup-list">
        {(eligible.length ? eligible : seniors).map((a: any) => {
          const isRegistered = registeredIds.has(a.id);
          const isEligible = eligibleById.has(a.id);
          const idx = selected.indexOf(a.id);
          const isSel = idx >= 0;
          const full = !isSel && selected.length >= maxSelect;
          const pref = a.hidden?.preferredType === race.type;
          const prefVenue = (a.hidden?.preferredCourse || a.hidden?.preferredVenue) === (race.venue || event?.venue);
          const disabled = !isEligible || full;
          return (
            <button
              key={a.id}
              type="button"
              className={`lineup-row ${isSel ? 'selected' : ''} ${disabled ? 'full' : ''}`}
              onClick={() => !disabled && toggle(a.id)}
              disabled={disabled}
              title={!isRegistered ? 'Non inscrit à cette étape' : !isEligible ? (race.type === 'pursuit' ? 'N’a pas couru le sprint de l’étape' : 'Non éligible') : ''}
            >
              <span className="lineup-check">{isSel ? (race.type === 'relay' ? idx + 1 : '✓') : ''}</span>
              <OverallBadge value={a.overall} small />
              <span className="flag">{a.flag}</span>
              <span className="lineup-name">
                <strong>{a.name}</strong>
                <span className="muted small">
                  {a.age} ans · {a.statusInfo?.name ? `${a.statusInfo.name} · ` : ''}{traitSummary(a.traitLabels)}
                  {!isRegistered && <span className="tag tag-amber tiny"> non inscrit</span>}
                  {race.type === 'pursuit' && isRegistered && !isEligible && <span className="tag tag-red tiny"> pas de sprint</span>}
                  {pref && <span className="pref-badge" title="Format préféré : +2 dans toutes les caractéristiques pures et +5 de confiance"> ⭐ format préféré</span>}
                  {prefVenue && <span className="pref-badge" title="Site préféré : +2 dans la caractéristique du terrain, +3 de confiance"> 📍 site préféré</span>}
                </span>
              </span>
              <span className="lineup-state">
                <span className="mini-stat"><span>Forme</span><Bar value={a.form} color={stateColor(a.form)} height={5} /></span>
                <span className="mini-stat"><span>Fatigue</span><Bar value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} height={5} /></span>
              </span>
              <span className="lineup-pts" title="Points marqués cette saison">{a.seasonPoints}<small> pts</small></span>
            </button>
          );
        })}
      </div>
      {tactic === 'aggressive' && <p className="muted small">Tactique offensive : les athlètes partiront sur un rythme élevé (effort automatique +7 %). En course en direct, vous pourrez reprendre la main sur le curseur d’effort (ou la plage min/max en course de peloton).</p>}
    </Modal>
  );
}
