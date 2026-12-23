import { RACE_ICONS, RACE_NAMES, TACTIC_LABEL } from '../util';
import { StatusBadge } from '../ui';
import RaceActions from './RaceActions';

export default function CalendarTab({ ctx }: { ctx: any }) {
  const { state, meta } = ctx;
  const { game, events, team, roster } = state;
  const seniors = roster.filter((a: any) => !a.academy);
  const currentIndex = game.phase === 'season' ? game.currentEvent : -1;

  return (
    <div className="calendar-page">
      <div className="page-head">
        <div>
          <h2>Calendrier — Saison {game.season}</h2>
          <p className="muted">
            {events.length} week-ends · 2 courses par week-end dans votre ligue ({team.rules.label} {team.flag}) · {events.length * 2} courses.
            Chaque course rapporte des points et une prime selon son importance (poids ×{meta.raceTypes.find((r: any) => r.key === 'sprint')?.weight} à ×1,5).
          </p>
        </div>
        <div className="legend-row">
          {meta.raceTypes.map((rt: any) => (
            <span key={rt.key} className="legend-chip" title={rt.description}>
              {RACE_ICONS[rt.key]} {rt.name} <small className="muted">×{rt.weight}</small>
            </span>
          ))}
        </div>
      </div>

      <div className="calendar-list">
        {events.map((ev: any) => {
          const isCurrent = ev.index === currentIndex;
          const isPast = currentIndex >= 0 && ev.index < currentIndex;
          return (
            <div key={ev.index} className={`cal-event ${isCurrent ? 'current' : ''} ${isPast ? 'past' : ''} ${ev.done ? 'done' : ''}`}>
              <div className="cal-event-num">
                <span>Étape</span>
                <strong>{ev.index + 1}</strong>
                <span className="muted small">{ev.done ? 'Terminée' : isCurrent ? 'En cours' : 'À venir'}</span>
              </div>
              <div className="cal-event-body">
                <div className="cal-event-head">
                  <div>
                    <h3>{ev.hostFlag} {ev.name}</h3>
                    <span className="muted small">{ev.hostName} · {ev.kindName} {isCurrent && <span className="tag tag-green">Week-end en cours</span>}</span>
                  </div>
                </div>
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
                            <div className="muted small">{race.description}</div>
                            <div className="cal-race-meta">
                              <span>🏔️ {race.courseInfo.kindName}</span>
                              <span>💨 {race.courseInfo.wind.label} {race.courseInfo.wind.speed} m/s</span>
                              <span>🌡️ {race.courseInfo.temp} °C</span>
                              <span>⚖️ ×{race.weight}</span>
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
                            <div className={`cal-race-lineup ${lineup.length ? 'ok' : 'warn'}`}>
                              {lineup.length ? `${lineup.length} aligné${lineup.length > 1 ? 's' : ''} · ${TACTIC_LABEL[race.lineup.tactic]}${names.length ? ' : ' + names.join(', ') : ''}` : 'Aucun alignement (sélection auto)'}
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
          );
        })}
      </div>
    </div>
  );
}
