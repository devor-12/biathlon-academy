import type { ReactNode } from 'react';
import { Bar, OverallBadge, StatBar, useMeta } from './ui';
import { ATTR_KEYS, INTENSITY_LABEL, attrColor, euro, stateColor, traitSummary } from './util';
import AthleteResults from './AthleteResults';

export default function AthleteDetail({ a, gameId, showHidden = true, raceMode = false, extra }: { a: any; gameId?: string; showHidden?: boolean; raceMode?: boolean; extra?: ReactNode }) {
  const meta = useMeta();
  if (!a) return null;
  const raceNames = Object.fromEntries(meta.raceTypes.map((r: any) => [r.key, r.name]));
  const statusInfo = a.statusInfo || (a.status ? { key: a.status, ...(meta.teamStatuses?.[a.status] || {}) } : null);
  const plan = a.training || null;
  const morale = a.morale ?? a.teamConf ?? 50;
  const preferredVenue = a.hidden?.preferredCourse || a.hidden?.preferredVenue;
  return (
    <div className={`athlete-detail ${raceMode ? 'athlete-detail-race' : ''}`}>
      <div className="ad-head">
        <div className="ad-ident">
          {!raceMode && <OverallBadge value={a.overall} />}
          <div>
            <div className="ad-name">
              {a.flag} {a.name}
              {a.academy && <span className="tag tag-blue">Academy</span>}
              {a.foreign && <span className="tag tag-amber">Étranger</span>}
              {statusInfo?.name && <span className={`tag status-tag status-${statusInfo.key}`} title={statusInfo.desc}>👥 {statusInfo.name}</span>}
            </div>
            <div className="muted small">
              {!raceMode && <>{a.age} ans · </>}{a.countryName}
              {!raceMode && <> · Valeur {euro(a.value)} · Salaire {euro(a.salary)}/mois</>}
            </div>
            {!raceMode && <div className="ad-traits">{traitSummary(a.traitLabels)}</div>}
          </div>
        </div>
      </div>

      {extra}

      {!raceMode && (
        <div className="ad-quick">
          <div><span>Note</span><strong>{a.overall}</strong></div>
          {a.potentialOverall !== undefined && <div><span>Potentiel max</span><strong>{a.potentialOverall}</strong></div>}
          <div><span>Moral</span><strong>{Math.round(morale)}</strong></div>
          <div><span>Points saison</span><strong>{a.seasonPoints}</strong></div>
          <div><span>Courses saison</span><strong>{a.seasonRaces}</strong></div>
          <div><span>Courses carrière</span><strong>{a.careerRaces}</strong></div>
          {a.retained !== undefined && !a.academy && <div><span>Contrat</span><strong>{a.retained ? 'Conservé' : 'À décider'}</strong></div>}
        </div>
      )}

      {!raceMode && gameId && !a.academy && <AthleteResults key={`${gameId}:${a.id}`} gameId={gameId} athlete={a} />}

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
                    {!raceMode && pot !== undefined && <span className="muted"> / {Math.round(pot)}</span>}
                  </span>
                </div>
                <div className="bar with-potential" style={{ height: 8 }}>
                  {!raceMode && pot !== undefined && pot > v && <div className="bar-potential" style={{ width: `${pot}%` }} />}
                  <div className="bar-fill" style={{ width: `${v}%`, background: attrColor(v) }} />
                </div>
              </div>
            );
          })}
          {!raceMode && <p className="muted tiny">La partie claire indique le potentiel maximum de l’athlète.</p>}
        </div>

        <div>
          <h4 className="section-title">État & moral</h4>
          <StatBar label="Forme physique" value={a.form} color={stateColor(a.form)} note={(a.form >= 65 ? 'En grande forme' : a.form <= 35 ? 'En méforme' : 'Forme correcte') + ' — monte avec les bonnes courses et l’entraînement.'} />
          {typeof a.fatigue === 'number' && <StatBar label="Fatigue" value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} note="Monte avec l’intensité des courses et entraînements, redescend chaque semaine selon la Récupération, le plan et l’infrastructure." />}
          <StatBar label="Confiance courte" value={a.confShort} color={stateColor(a.confShort)} note="Évolue fortement d’une course à l’autre selon les résultats." />
          <StatBar label="Confiance longue" value={a.confLong} color={stateColor(a.confLong)} note="Liée aux performances de la saison." />
          {!raceMode && <StatBar label="Moral" value={morale} color={stateColor(morale)} note="Dépend de la personnalité, des résultats, du site préféré et du temps de jeu par rapport à son statut dans l’équipe." />}
          {!raceMode && plan && (
            <div className="ad-plan">
              <span className="muted small">Plan d’entraînement actuel</span>
              <strong>
                {meta.trainingIntensities?.find((x: any) => x.key === plan.intensity)?.name || INTENSITY_LABEL[plan.intensity] || plan.intensity}
                {' · '}
                {meta.trainingFocuses?.[plan.focus]?.icon} {meta.trainingFocuses?.[plan.focus]?.name || plan.focus}
              </strong>
            </div>
          )}

          {!raceMode && showHidden && a.hidden && (
            <>
              <h4 className="section-title">Profil caché (scouting)</h4>
              <div className="hidden-grid">
                <div><span>Âge d’or</span><strong>{a.hidden.goldenAge} ans</strong></div>
                <div><span>Âge de déclin</span><strong>{a.hidden.declineAge} ans</strong></div>
                <div><span>Format préféré</span><strong>{raceNames[a.hidden.preferredType] || a.hidden.preferredType}</strong></div>
                <div><span>Site préféré</span><strong>📍 {preferredVenue || '—'}</strong></div>
              </div>
              <p className="muted tiny">
                Sur son format préféré : +2 dans toutes les caractéristiques pures et +5 de confiance. Sur son site préféré : +2 dans la caractéristique liée au profil du parcours,
                +3 de confiance et un bonus de moral après la course. À l’âge d’or, la progression ralentit fortement ; après l’âge de déclin, les caractéristiques baissent.
              </p>
            </>
          )}

          {!raceMode && a.traitLabels?.length > 0 && (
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
