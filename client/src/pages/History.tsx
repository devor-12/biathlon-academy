import { useMeta } from '../ui';

export default function History({ ctx }: { ctx: any }) {
  const meta = useMeta();
  const history: any[] = ctx.state.history || [];
  const seasons = [...history].reverse();
  const countryName = (code: string) => meta.countries.find((c: any) => c.code === code)?.name || code;
  const countryFlag = (code: string) => meta.countries.find((c: any) => c.code === code)?.flag || '';
  const divLabel = (d: number) => meta.divisions.find((x: any) => x.division === d)?.label || `Division ${d}`;

  if (seasons.length === 0) {
    return (
      <div className="history-page">
        <div className="page-head">
          <div>
            <h2>Palmarès</h2>
            <p className="muted">Retrouvez ici les champions de chaque saison, les podiums et les meilleurs athlètes.</p>
          </div>
        </div>
        <div className="empty big">
          <span>🏆</span>
          <p>Aucune saison terminée pour l’instant. Le premier palmarès sera enregistré à la fin de la saison {ctx.state.game.season}.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="history-page">
      <div className="page-head">
        <div>
          <h2>Palmarès</h2>
          <p className="muted">{seasons.length} saison{seasons.length > 1 ? 's' : ''} terminée{seasons.length > 1 ? 's' : ''} · montées et descentes appliquées à l’issue de chaque saison.</p>
        </div>
      </div>

      {seasons.map((h: any) => (
        <section key={h.season} className="history-season panel">
          <div className="panel-head">
            <div>
              <h3><span className="panel-eyebrow">Saison {h.season}</span>Champions nationaux</h3>
              <p className="muted small">Dernière étape : {h.lastEvent}</p>
            </div>
          </div>
          {h.worldChampionship?.teamChampion && <div className="panel mb">
            <h3>🌍 Champions du monde</h3>
            <p>Équipe : <strong>{h.worldChampionship.teamChampion.name}</strong> · {h.worldChampionship.teamChampion.points} pts</p>
            {h.worldChampionship.athleteChampion && <p>Athlète : <strong>{h.worldChampionship.athleteChampion.name}</strong> · {h.worldChampionship.athleteChampion.points} pts</p>}
          </div>}
          <div className="champions-grid">
            {meta.countries.map((c: any) => (
              <div key={c.code} className="champion-country">
                <h4>{c.flag} {countryName(c.code)}</h4>
                {[1, 2, 3].map((div) => {
                  const ch = (h.champions || []).find((x: any) => x.country === c.code && x.division === div);
                  if (!ch) return null;
                  return (
                    <div key={div} className={`champion-card div-${div}`}>
                      <div className="champion-head">
                        <span className="champion-div">{divLabel(div)}</span>
                        <span className="champion-cup">🏆</span>
                      </div>
                      <strong className="champion-name">{ch.name || '—'}</strong>
                      <span className="muted small">{ch.points} pts</span>
                      <div className="champion-podium">
                        {(ch.podium || []).map((p: any, i: number) => (
                          <div key={p.teamId || i} className={`podium-row podium-${i + 1}`}>
                            <span>{['🥇', '🥈', '🥉'][i]}</span>
                            <span className="podium-name">{p.name}</span>
                            <span className="muted">{p.points} pts</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {h.topAthletes?.length > 0 && (
            <>
              <h4 className="section-title">🎯 Meilleurs athlètes de la saison {h.season}</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>#</th><th>Athlète</th><th>Club</th><th className="num">Points</th></tr>
                  </thead>
                  <tbody>
                    {h.topAthletes.map((a: any, i: number) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td><strong>{a.name}</strong></td>
                        <td>{a.team}{a.division ? <span className="muted small"> · D{a.division}</span> : null}</td>
                        <td className="num"><strong>{a.points}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ))}
    </div>
  );
}
