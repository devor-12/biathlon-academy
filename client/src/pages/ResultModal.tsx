import { Modal, Tag } from '../ui';
import { RACE_ICONS, euro, fmtGap, fmtTime } from '../util';

export default function ResultModal({ race, myTeamId, onClose }: { race: any; myTeamId?: string | null; onClose: () => void }) {
  const r = race.results;
  if (!r) return null;
  const isRelay = r.type === 'relay';
  const mine = r.mine;
  const leaderTime = r.results?.[0]?.time || 0;
  const gapOf = (row: any) => {
    const g = typeof row?.gap === 'number' ? row.gap : Math.max(0, (row?.time || 0) - leaderTime);
    return g > 0.0001 ? fmtGap(g) : '—';
  };

  return (
    <Modal title={`${RACE_ICONS[race.type]} ${race.typeName} – ${race.eventName}`} onClose={onClose} wide>
      <div className="result-info">
        <span className="muted small">
          {race.dateLabel ? `📅 ${race.dateLabel} · ` : ''}📍 {race.venue || race.eventName}
          {race.categoryName ? ` · ${race.categoryName}` : ''} · {race.courseInfo.kindName} · {race.courseInfo.wind.label} {race.courseInfo.wind.speed} m/s · {race.courseInfo.temp} °C · {race.courseInfo.snow} · points ×{race.weight}
        </span>
      </div>

      {mine && (
        <div className="result-mine">
          {isRelay ? (
            <>
              <div className="result-mine-main">
                <span className="muted">Votre relais</span>
                <strong>{mine.rank}<sup>e</sup></strong>
                <span>{fmtTime(mine.time)}</span>
                {mine.gap > 0 && <span className="result-gap">({fmtGap(mine.gap)})</span>}
              </div>
              <div className="result-mine-sub">
                {mine.points} pts · prime {euro(mine.prize)} · {mine.misses} fautes
              </div>
            </>
          ) : (
            <>
              <div className="result-mine-main">
                <span className="muted">Votre équipe</span>
                <strong>{mine.teamRank}<sup>e</sup></strong>
                <span>{mine.points} pts</span>
              </div>
              <div className="result-mine-sub">prime {euro(mine.prize)}</div>
              <div className="result-mine-athletes">
                {mine.athletes.map((a: any) => (
                  <div key={a.athleteId} className="result-mine-athlete">
                    <span className="rank-chip">{a.rank}</span>
                    <span>{a.name}</span>
                    <span className="mono">{fmtTime(a.time)}</span>
                    <span className="mono muted">{gapOf(a)}</span>
                    <span className="muted">{a.misses} fautes</span>
                    <strong>{a.points} pts</strong>
                    <span className="muted small">{euro(a.prize)}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {isRelay ? (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr><th>#</th><th>Équipe</th><th>Temps</th><th>Écart</th><th>Fautes</th><th>Pts</th><th>Prime</th></tr>
            </thead>
            <tbody>
              {r.results.map((t: any) => (
                <tr key={t.teamId} className={t.isMine ? 'mine' : ''}>
                  <td>{t.rank}</td>
                  <td>
                    <strong>{t.teamName}</strong>
                    <div className="muted small">
                      {t.members.map((m: any) => `${m.leg + 1}. ${m.name} (${fmtTime(m.time)}, ${m.misses} f.)`).join(' · ')}
                    </div>
                  </td>
                  <td className="mono">{fmtTime(t.time)}</td>
                  <td className="mono muted">{gapOf(t)}</td>
                  <td>{t.misses}</td>
                  <td><strong>{t.points}</strong></td>
                  <td>{euro(t.prize)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>#</th><th>Athlète</th><th>Équipe</th><th>Temps</th><th>Écart</th><th>Fautes</th><th>Pts</th><th>Prime</th></tr>
              </thead>
              <tbody>
                {r.results.map((row: any) => (
                  <tr key={row.athleteId} className={row.isMine ? 'mine' : ''}>
                    <td>{row.rank}</td>
                    <td><strong>{row.name}</strong> <span className="muted small">{row.country}</span></td>
                    <td>{row.teamName}</td>
                    <td className="mono">
                      {fmtTime(row.time)}
                      {row.splits?.length > 0 && (
                        <div className="result-splits muted tiny">
                          {row.splits.map((sp: any, i: number) => (
                            <span key={i}>
                              T{sp.lap} {fmtTime(sp.elapsed)}
                              {sp.rank ? ` #${sp.rank}` : ''}
                              {sp.gap > 0 ? ` ${fmtGap(sp.gap)}` : ''}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="mono muted">{gapOf(row)}</td>
                    <td>{row.misses}</td>
                    <td><strong>{row.points}</strong></td>
                    <td>{euro(row.prize)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.totalAthletes > r.results.length && <p className="muted small">Seuls le top 10 et vos athlètes sont affichés ({r.totalAthletes} partants).</p>}
          {r.teamStandings && (
            <>
              <h4 className="section-title">Classement par équipe de la course</h4>
              <div className="team-race-grid">
                {r.teamStandings.slice(0, 6).map((t: any) => (
                  <div key={t.teamId} className={`team-race-card ${t.teamId === myTeamId ? 'mine' : ''}`}>
                    <span className="rank-chip">{t.teamRank}</span>
                    <span className="team-race-name">{t.teamName}</span>
                    <strong>{t.points} pts</strong>
                    <Tag color="slate">{t.athletes.length} athlètes</Tag>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}
