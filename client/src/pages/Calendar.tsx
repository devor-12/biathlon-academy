import { RACE_ICONS, RACE_NAMES, TACTIC_LABEL } from '../util';
import { StatusBadge } from '../ui';
import RaceActions from './RaceActions';

export default function CalendarTab({ ctx }: { ctx: any }) {
  const { state, meta } = ctx;
  const { game, events, team, roster } = state;
  const seniors = roster.filter((a: any) => !a.academy);
  const currentIndex = game.phase === 'season' ? game.currentEvent : -1;
  const categories = meta.categories || state.meta?.categories || {};

  let lastWeek: any = null;
  return (
    <div className="calendar-page">
      <div className="page-head">
        <div>
          <h2>Calendrier — Saison {game.season}</h2>
          <p className="muted">
            {events.length} étapes sur {meta.seasonWeeks || state.meta?.seasonWeeks || 15} semaines · 2 étapes de catégories différentes par semaine dans votre ligue ({team.rules.label} {team.flag}).
            Les points dépendent de la catégorie de l’étape : ×3 (cat. 1), ×2 (cat. 2), ×1 (cat. 3).
          </p>
        </div>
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

      <div className="calendar-list">
        {events.map((ev: any) => {
          const isCurrent = ev.index === currentIndex;
          const isPast = currentIndex >= 0 && ev.index < currentIndex;
          const reg = ev.registration || { registered: false, athleteIds: [], maxAthletes: team.rules.max, locked: true };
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
                  <span>Étape</span>
                  <strong>{ev.index + 1}</strong>
                  <span className="muted small">{ev.done ? 'Terminée' : isCurrent ? 'En cours' : 'À venir'}</span>
                  <span className={`cat-badge cat-${ev.category}`} title={`${ev.categoryName} · points ×${ev.pointsMultiplier}`}>×{ev.pointsMultiplier}</span>
                </div>
                <div className="cal-event-body">
                  <div className="cal-event-head">
                    <div>
                      <h3>{ev.hostFlag} {ev.name} <span className={`cat-tag cat-${ev.category}`}>{ev.categoryName}</span></h3>
                      <span className="muted small">
                        {ev.hostName} · {ev.kindName} ·
                        {' '}📅 {ev.dateLabel}{ev.endDate && ev.endDate !== ev.date ? ` → ${ev.endDateLabel}` : ''}
                        {' '}· {ev.program?.length || ev.races.length} course{(ev.program?.length || ev.races.length) > 1 ? 's' : ''} par ligue
                        {isCurrent && <span className="tag tag-green"> Étape en cours</span>}
                        {isPast && ev.done && <span className="tag tag-slate"> Terminée</span>}
                      </span>
                    </div>
                    <div className="cal-event-reg">
                      {reg.registered ? (
                        <span className="tag tag-green" title={regNames.join(', ')}>📝 {reg.athleteIds.length} inscrit{(reg.athleteIds || []).length > 1 ? 's' : ''}</span>
                      ) : (
                        <span className="tag tag-amber">Non inscrit</span>
                      )}
                      {canRegister ? (
                        <button className="btn btn-sm btn-secondary" onClick={() => ctx.openRegistration(ev)}>
                          📝 {reg.registered ? 'Modifier l’inscription' : 'S’inscrire'}
                        </button>
                      ) : isCurrent && !reg.registered ? (
                        <span className="small neg">Inscriptions closes</span>
                      ) : null}
                    </div>
                  </div>
                  {isCurrent && !reg.registered && game.phase === 'season' && (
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
                      return (
                        <div key={race.id} className={`cal-race status-${race.status}`}>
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
