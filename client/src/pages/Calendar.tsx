import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RACE_ICONS, RACE_NAMES, TACTIC_LABEL } from '../util';
import { StatusBadge } from '../ui';
import RaceActions from './RaceActions';

export default function CalendarTab({ ctx }: { ctx: any }) {
  const { state, meta } = ctx;
  const { game, events, team, roster } = state;
  const seniors = roster.filter((a: any) => !a.academy);
  const currentIndex = game.phase === 'season' ? game.currentEvent : -1;
  const categories = meta.categories || state.meta?.categories || {};

  // Prochaine course : première course non terminée à partir de l'étape en cours
  // (puis en reprenant depuis le début si la saison en cours est terminée).
  const nextRace = useMemo(() => {
    const start = currentIndex >= 0 ? currentIndex : 0;
    const ordered = [...events.slice(start), ...events.slice(0, start)];
    for (const ev of ordered) {
      for (const race of ev.races || []) {
        if (race.status !== 'finished') {
          return { eventIndex: ev.index, raceId: race.id, key: `${ev.index}:${race.id}` };
        }
      }
    }
    return null;
  }, [events, currentIndex]);

  const nextRaceRef = useRef<HTMLDivElement | null>(null);
  const focusTimer = useRef<any>(null);
  const [focusFlash, setFocusFlash] = useState(false);

  const focusNextRace = useCallback((smooth = true) => {
    const el = nextRaceRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    el.focus({ preventScroll: true });
    setFocusFlash(true);
    clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => setFocusFlash(false), 1500);
  }, []);

  // Comportement par défaut : à l'arrivée sur le calendrier, se placer sur la prochaine course.
  useEffect(() => {
    if (!nextRace) return;
    const id = window.setTimeout(() => {
      const el = nextRaceRef.current;
      if (!el) return;
      el.scrollIntoView({ behavior: 'auto', block: 'center' });
      el.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(id);
  }, [nextRace?.key]);

  useEffect(() => () => clearTimeout(focusTimer.current), []);

  let lastWeek: any = null;
  return (
    <div className="calendar-page">
      <div className="page-head">
        <div>
          <h2>Calendrier — Saison {game.season}</h2>
          <p className="muted">
            {events.filter((e: any) => e.competition !== 'world').length} étapes classiques et 8 créneaux Mondiaux/repos sur {Math.max(...events.map((e: any) => e.week || 0)) + 1} semaines dans votre ligue ({team.rules.label} {team.flag}).
            Les points dépendent de la catégorie de l’étape : ×3 (cat. 1), ×2 (cat. 2), ×1 (cat. 3).
          </p>
        </div>
        <div className="calendar-head-tools">
          <button
            type="button"
            className="btn btn-secondary btn-sm calendar-focus-btn"
            onClick={() => focusNextRace(true)}
            disabled={!nextRace}
            title={nextRace ? `Mettre le focus sur la prochaine course (étape ${nextRace.eventIndex + 1})` : 'Aucune course à venir'}
            data-testid="calendar-focus-next"
          >
            🎯 Prochaine course
          </button>
          <div className="legend-row">
            {Object.values(categories).map((c: any) => (
              <span key={c.key} className={`legend-chip cat-chip cat-${c.key}`} title={c.desc}>
                {c.shortName || c.name} <small className="muted">×{c.pointsMultiplier}</small>
              </span>
            ))}
            {meta.raceTypes.map((rt: any) => (
              <span key={rt.key} className="legend-chip" title={rt.description}>
                {RACE_ICONS[rt.key]} {rt.name}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="calendar-list">
        {events.map((ev: any) => {
          const isCurrent = ev.index === currentIndex;
          const isPast = currentIndex >= 0 && ev.index < currentIndex;
          const reg = ev.registration || { registered: false, athleteIds: [], maxAthletes: team.rules.registrationLimit ?? team.rules.starters, locked: true };
          const regNames = (reg.athleteIds || []).map((id: string) => seniors.find((a: any) => a.id === id)?.name).filter(Boolean);
          const newWeek = ev.week !== lastWeek;
          lastWeek = ev.week;
          const canRegister = !reg.locked;
          return (
            <div key={ev.index}>
              {newWeek && ev.week != null && (
                <div className="week-sep">
                  <span>Semaine {ev.week + 1}</span>
                  <small className="muted">Étapes {ev.index + 1}{events[ev.index + 1]?.week === ev.week ? `–${ev.index + 2}` : ''}</small>
                </div>
              )}
              <div className={`cal-event ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''} ${ev.done ? 'done' : ''}`}>
                <div className="cal-event-num">
                  <span>{ev.rest ? 'Repos' : ev.competition === 'world' ? 'Mondiaux' : 'Étape'}</span>
                  <strong>{ev.index + 1}</strong>
                  <span className="muted small">{ev.done ? 'Terminée' : isCurrent ? 'En cours' : 'À venir'}</span>
                  <span className={`cat-badge cat-${ev.category}`} title={`${ev.categoryName} · points ×${ev.pointsMultiplier}`}>×{ev.pointsMultiplier}</span>
                </div>
                <div className="cal-event-body">
                  <div className="cal-event-head">
                    <div>
                      <h3>{ev.rest ? '🛌 Récupération' : `${ev.competition === 'world' ? '🌍 ' : ''}${ev.hostFlag || ''} ${ev.name}`} <span className={`cat-tag cat-${ev.category}`}>{ev.categoryName}</span></h3>
                      <span className="muted small">
                        {ev.hostName} · {ev.kindName} ·
                        {' '}📅 {ev.dateLabel}{ev.endDate && ev.endDate !== ev.date ? ` → ${ev.endDateLabel}` : ''}
                        {' '}· {ev.program?.length || ev.races.length} course{(ev.program?.length || ev.races.length) > 1 ? 's' : ''} par ligue
                        {isCurrent && <span className="tag tag-green"> Étape en cours</span>}
                        {isPast && ev.done && <span className="tag tag-slate"> Terminée</span>}
                      </span>
                    </div>
                    <div className="cal-event-reg">
                      {ev.rest ? <span className="tag tag-slate">Repos · équipe non qualifiée</span> : reg.registered ? (
                        <span className="tag tag-green" title={regNames.join(', ')}>📝 {reg.athleteIds.length} inscrit{(reg.athleteIds || []).length > 1 ? 's' : ''}</span>
                      ) : (
                        <span className="tag tag-amber">Non inscrit</span>
                      )}
                      {!ev.rest && canRegister ? (
                        <button className="btn btn-sm btn-secondary" onClick={() => ctx.openRegistration(ev)}>
                          📝 {reg.registered ? 'Modifier l’inscription' : 'S’inscrire'}
                        </button>
                      ) : !ev.rest && isCurrent && !reg.registered ? (
                        <span className="small neg">Inscriptions closes</span>
                      ) : null}
                    </div>
                  </div>
                  {!ev.rest && isCurrent && !reg.registered && game.phase === 'season' && (
                    <div className="alert alert-warn">
                      ⚠️ Votre équipe n’est pas inscrite à cette étape : vos athlètes ne participeront à aucune course.{canRegister ? ' Inscrivez-les avant le début de l’étape.' : ''}
                    </div>
                  )}
                  {reg.registered && (
                    <div className="cal-reg-line muted small">
                      👥 Inscrits ({reg.athleteIds.length}/{reg.maxAthletes}) : {regNames.join(', ') || '—'}
                    </div>
                  )}
                  <div className="cal-races">
                    {ev.races.map((race: any) => {
                      const lineup = race.lineup?.athleteIds || [];
                      const names = lineup.map((id: string) => seniors.find((a: any) => a.id === id)?.name).filter(Boolean);
                      const playable = isCurrent && game.phase === 'season';
                      const isNextRace = nextRace?.raceId === race.id && nextRace?.eventIndex === ev.index;
                      return (
                        <div
                          key={race.id}
                          ref={isNextRace ? nextRaceRef : undefined}
                          tabIndex={isNextRace ? -1 : undefined}
                          data-next-race={isNextRace ? '1' : undefined}
                          className={`cal-race status-${race.status} ${isNextRace ? 'next-race' : ''} ${isNextRace && focusFlash ? 'next-race-flash' : ''}`}
                        >
                          <div className="cal-race-main">
                            <span className="race-icon">{RACE_ICONS[race.type]}</span>
                            <div>
                              <strong>{RACE_NAMES[race.type] || race.typeName}</strong>
                              {race.raceDate && <span className="cal-race-date muted small"> · 📅 {race.dateLabel}</span>}
                              {race.venue && <span className="cal-race-venue muted small"> · 📍 {race.venue}</span>}
                              <div className="muted small">{race.description}</div>
                              <div className="cal-race-meta">
                                <span>🏔️ {race.courseInfo.kindName}</span>
                                <span>💨 {race.courseInfo.wind.label} {race.courseInfo.wind.speed} m/s</span>
                                <span>🌡️ {race.courseInfo.temp} °C</span>
                                <span>⚖️ points ×{race.weight}</span>
                                {isNextRace && <span className="next-race-badge">🎯 Prochaine course</span>}
                              </div>
                            </div>
                          </div>
                          <div className="cal-race-side">
                            <StatusBadge status={race.status} />
                            {race.status === 'finished' && race.results?.mine && (
                              <div className="cal-race-result">
                                {race.type === 'relay' ? (
                                  <><strong>{race.results.mine.rank}e</strong> · {race.results.mine.points} pts</>
                                ) : (
                                  <><strong>{race.results.mine.teamRank}e</strong> · {race.results.mine.points} pts</>
                                )}
                              </div>
                            )}
                            {race.status === 'pending' && isCurrent && (
                              <div className={`cal-race-lineup ${race.type === 'mass' || lineup.length ? 'ok' : 'warn'}`}>
                                {race.type === 'mass'
                                  ? 'Mass Start : top 30 de l’étape automatique'
                                  : lineup.length
                                    ? `${lineup.length} aligné${lineup.length > 1 ? 's' : ''} · ${TACTIC_LABEL[race.lineup.tactic]}${names.length ? ' : ' + names.join(', ') : ''}`
                                    : 'Aucun alignement (sélection auto si inscrit)'}
                              </div>
                            )}
                            {playable && (
                              <div className="cal-race-actions">
                                <RaceActions race={race} ctx={ctx} />
                              </div>
                            )}
                            {race.status === 'finished' && !playable && (
                              <div className="cal-race-actions">
                                <RaceActions race={race} ctx={ctx} />
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
