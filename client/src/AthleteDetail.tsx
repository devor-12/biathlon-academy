import { Bar, OverallBadge, StatBar, useMeta } from './ui';
import { ATTR_KEYS, attrColor, euro, traitSummary } from './util';

export default function AthleteDetail({ a, showHidden = true }: { a: any; showHidden?: boolean }) {
  const meta = useMeta();
  if (!a) return null;
  const raceNames = Object.fromEntries(meta.raceTypes.map((r: any) => [r.key, r.name]));
  return (
    <div className="athlete-detail">
      <div className="ad-head">
        <div className="ad-ident">
          <OverallBadge value={a.overall} />
          <div>
            <div className="ad-name">
              {a.flag} {a.name}
              {a.academy && <span className="tag tag-blue">Academy</span>}
              {a.foreign && <span className="tag tag-amber">Étranger</span>}
            </div>
            <div className="muted small">
              {a.age} ans · {a.countryName} · Valeur {euro(a.value)} · Salaire {euro(a.salary)}/mois
            </div>
            <div className="ad-traits">{traitSummary(a.traitLabels)}</div>
          </div>
        </div>
      </div>

      <div className="ad-quick">
        <div><span>Note</span><strong>{a.overall}</strong></div>
        {a.potentialOverall !== undefined && <div><span>Potentiel max</span><strong>{a.potentialOverall}</strong></div>}
        <div><span>Points saison</span><strong>{a.seasonPoints}</strong></div>
        <div><span>Courses saison</span><strong>{a.seasonRaces}</strong></div>
        <div><span>Courses carrière</span><strong>{a.careerRaces}</strong></div>
        {a.retained !== undefined && !a.academy && <div><span>Contrat</span><strong>{a.retained ? 'Conservé' : 'À décider'}</strong></div>}
      </div>

      <div className="ad-columns">
        <div>
          <h4 className="section-title">Caractéristiques pures</h4>
          {ATTR_KEYS.map((k) => {
            const v = a.attrs?.[k] ?? 0;
            const pot = a.potentials?.[k];
            return (
              <div key={k} className="attr-row">
                <div className="attr-row-top" title={meta.attrFormulas?.[k]}>
                  <span>{meta.attrLabels?.[k] || k}</span>
                  <span className="attr-vals">
                    <strong style={{ color: attrColor(v) }}>{Math.round(v * 10) / 10}</strong>
                    {pot !== undefined && <span className="muted"> / {Math.round(pot)}</span>}
                  </span>
                </div>
                <div className="bar with-potential" style={{ height: 8 }}>
                  {pot !== undefined && pot > v && <div className="bar-potential" style={{ width: `${pot}%` }} />}
                  <div className="bar-fill" style={{ width: `${v}%`, background: attrColor(v) }} />
                </div>
              </div>
            );
          })}
          <p className="muted tiny">La partie claire indique le potentiel maximum de l’athlète.</p>
        </div>

        <div>
          <h4 className="section-title">État & moral</h4>
          <StatBar label="Forme physique" value={a.form} color={attrColor(a.form)} note={(a.form >= 65 ? 'En grande forme' : a.form <= 35 ? 'En méforme' : 'Forme correcte') + ' — monte avec les courses et l’entraînement.'} />
          <StatBar label="Fatigue" value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} note="Monte avec l’intensité des courses et entraînements, redescend chaque semaine." />
          <StatBar label="Confiance courte" value={a.confShort} color={attrColor(a.confShort)} note="Évolue fortement d’une course à l’autre selon les résultats." />
          <StatBar label="Confiance longue" value={a.confLong} color={attrColor(a.confLong)} note="Liée aux performances de la saison." />
          <StatBar label="Confiance envers l’équipe" value={a.teamConf} color={attrColor(a.teamConf)} note="Évolue selon le nombre de courses où vous l’alignez." />

          {showHidden && a.hidden && (
            <>
              <h4 className="section-title">Profil caché (scouting)</h4>
              <div className="hidden-grid">
                <div><span>Âge d’or</span><strong>{a.hidden.goldenAge} ans</strong></div>
                <div><span>Âge de déclin</span><strong>{a.hidden.declineAge} ans</strong></div>
                <div><span>Course préférée</span><strong>{raceNames[a.hidden.preferredType] || a.hidden.preferredType}</strong></div>
                <div><span>Parcours préféré</span><strong>{meta.courseKinds[a.hidden.preferredCourse]?.name || a.hidden.preferredCourse}</strong></div>
              </div>
              <p className="muted tiny">
                Sur sa course préférée : +2 dans toutes les caractéristiques pures et +5 de confiance. Sur son parcours préféré : +2 dans la caractéristique associée.
                À l’âge d’or, la progression ralentit fortement ; après l’âge de déclin, les caractéristiques baissent.
              </p>
            </>
          )}

          {a.traitLabels?.length > 0 && (
            <>
              <h4 className="section-title">Caractère</h4>
              <div className="trait-list">
                {a.traitLabels.map((t: any) => (
                  <div key={t.key} className="trait-item">
                    <span className="trait-icon">{t.icon}</span>
                    <div>
                      <strong>{t.name}</strong>
                      <div className="muted small">{t.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
