import { useState } from 'react';
import { api } from '../api';
import { OverallBadge, useMeta } from '../ui';
import { euro, traitSummary } from '../util';
import AthleteDetail from '../AthleteDetail';

export default function Facilities({ ctx }: { ctx: any }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const { team, academy, roster } = state;
  const [busy, setBusy] = useState('');
  const [selectedYouth, setSelectedYouth] = useState<any>(null);
  const infra = team.infra || {};
  const youths = roster.filter((a: any) => a.academy);
  const seniorsCount = roster.filter((a: any) => !a.academy).length;

  async function upgrade(key: string) {
    const def = meta.facilities[key];
    const level = infra[key] ?? 0;
    const cost = def.baseCost * Math.max(1, level);
    if (!confirm(`Améliorer « ${def.name} » au niveau ${level + 1} pour ${euro(cost)} ?`)) return;
    setBusy('up-' + key);
    try {
      const res = await api(`/games/${gameId}/facilities/upgrade`, { method: 'POST', body: { key } });
      notify(`${def.icon} ${def.name} : niveau ${res.level} atteint (−${euro(res.cost)}).`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function setIntensity(level: number) {
    setBusy('intensity');
    try {
      await api(`/games/${gameId}/intensity`, { method: 'POST', body: { level } });
      notify(`Intensité d’entraînement réglée sur « ${['Légère', 'Normale', 'Intense'][level]} ».`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function recruit() {
    if (team.budget < academy.recruitCost) {
      notify(`Budget insuffisant : il faut ${euro(academy.recruitCost)}.`, 'error');
      return;
    }
    setBusy('recruit');
    try {
      await api(`/games/${gameId}/academy/recruit`, { method: 'POST', body: {} });
      notify('🎓 Un nouveau jeune rejoint votre academy.');
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function promote(y: any) {
    if (!confirm(`Promouvoir ${y.name} (${y.age} ans) en équipe professionnelle ?`)) return;
    setBusy('promote-' + y.id);
    try {
      await api(`/games/${gameId}/academy/promote`, { method: 'POST', body: { athleteId: y.id } });
      notify(`🎓 ${y.name} intègre l’équipe première !`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  const intensityDesc = [
    'Entraînement léger : progression plus lente, fatigue réduite et forme qui monte.',
    'Entraînement normal : équilibre entre progression et fatigue.',
    'Entraînement intense : progression accélérée, mais fatigue nettement plus élevée.',
  ];

  return (
    <div className="facilities-page">
      <div className="page-head">
        <div>
          <h2>Infrastructures & Academy</h2>
          <p className="muted">Investissez votre budget pour développer vos athlètes sur la durée. Chaque niveau améliore l’effet de l’infrastructure.</p>
        </div>
        <div className="market-summary">
          <div><span>Budget disponible</span><strong className={team.budget < 0 ? 'neg' : ''}>{euro(team.budget)}</strong></div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>💪 Intensité d’entraînement de la semaine</h3>
            <p className="muted small">Appliquée à tous vos athlètes à chaque fin de week-end. {intensityDesc[team.intensity] || intensityDesc[1]}</p>
          </div>
        </div>
        <div className="seg">
          {[0, 1, 2].map((lv) => (
            <button key={lv} className={`seg-btn ${team.intensity === lv ? 'active' : ''}`} disabled={busy === 'intensity'} onClick={() => setIntensity(lv)}>
              {['🌿 Léger', '⚖️ Normal', '🔥 Intense'][lv]}
            </button>
          ))}
        </div>
      </section>

      <div className="facility-grid">
        {Object.entries(meta.facilities).map(([key, def]: any) => {
          const level = infra[key] ?? 0;
          const maxed = level >= def.max;
          const cost = def.baseCost * Math.max(1, level);
          const canAfford = team.budget >= cost;
          return (
            <div key={key} className={`facility-card ${maxed ? 'maxed' : ''}`}>
              <div className="facility-top">
                <span className="facility-icon">{def.icon}</span>
                <div>
                  <strong>{def.name}</strong>
                  <div className="muted small">{def.desc}</div>
                </div>
              </div>
              <div className="facility-level">
                <div className="facility-pips">
                  {Array.from({ length: def.max }).map((_, i) => (
                    <span key={i} className={`pip ${i < level ? 'on' : ''}`} />
                  ))}
                </div>
                <span className="facility-level-label">Niveau {level} / {def.max}</span>
              </div>
              {maxed ? (
                <div className="facility-max">✅ Niveau maximum atteint</div>
              ) : (
                <button className="btn btn-primary btn-block" disabled={!canAfford || !!busy} onClick={() => upgrade(key)}>
                  {busy === 'up-' + key ? 'Construction…' : `Améliorer → niv. ${level + 1} · ${euro(cost)}`}
                </button>
              )}
            </div>
          );
        })}
      </div>

      <section className="panel academy-panel">
        <div className="panel-head">
          <div>
            <h3>🎓 Academy — détection et formation des jeunes</h3>
            <p className="muted small">
              L’academy accueille de jeunes athlètes (16–18 ans) qui progressent chaque semaine. À 20 ans, ils intègrent l’équipe première s’il reste une place ;
              à 21 ans, ceux qui n’ont pas été promus quittent le club. Un niveau d’academy plus élevé améliore la qualité des pépites et la capacité d’accueil.
            </p>
          </div>
          <div className="academy-stats">
            <div><span>Niveau</span><strong>{academy.level}/5</strong></div>
            <div><span>Capacité</span><strong>{academy.count}/{academy.capacity}</strong></div>
            <div><span>Places pro</span><strong>{seniorsCount}/{team.rules.max}</strong></div>
          </div>
        </div>

        {academy.level < 1 ? (
          <div className="alert alert-info">
            🏗️ Construisez d’abord l’<strong>Academy</strong> (bâtiment à 150 000 €) pour commencer à recruter et former des jeunes. Cliquez sur « Améliorer » sur la carte Academy ci-dessus.
          </div>
        ) : (
          <div className="row gap wrap academy-actions">
            <button className="btn btn-primary" onClick={recruit} disabled={busy === 'recruit' || academy.count >= academy.capacity || team.budget < academy.recruitCost}>
              {busy === 'recruit' ? 'Recrutement…' : `🔍 Recruter un jeune (${euro(academy.recruitCost)})`}
            </button>
            {academy.count >= academy.capacity && <span className="muted small">Capacité atteinte : améliorez l’academy pour accueillir plus de jeunes.</span>}
            {team.budget < academy.recruitCost && academy.count < academy.capacity && <span className="neg small">Budget insuffisant.</span>}
          </div>
        )}

        {youths.length > 0 ? (
          <div className="youth-grid">
            {youths.map((y: any) => (
              <div key={y.id} className={`youth-card ${selectedYouth?.id === y.id ? 'active' : ''}`} onClick={() => setSelectedYouth(y)}>
                <div className="youth-head">
                  <OverallBadge value={y.overall} small />
                  <div>
                    <strong>{y.flag} {y.name}</strong>
                    <div className="muted small">{y.age} ans · potentiel {y.potentialOverall} · {euro(y.value)}</div>
                  </div>
                </div>
                <div className="muted tiny">{traitSummary(y.traitLabels)}</div>
                <div className="youth-foot">
                  <span className="small">Forme {Math.round(y.form)} · Fatigue {Math.round(y.fatigue)}</span>
                  <button
                    className="btn btn-sm btn-secondary"
                    disabled={busy === 'promote-' + y.id || seniorsCount >= team.rules.max || (y.foreign && team.foreignCount >= team.foreignMax)}
                    onClick={(e) => { e.stopPropagation(); promote(y); }}
                    title={seniorsCount >= team.rules.max ? 'Effectif professionnel plein' : ''}
                  >
                    ⬆ Promouvoir
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          academy.level >= 1 && <div className="empty">Aucun jeune à l’academy pour l’instant.</div>
        )}

        {selectedYouth && (
          <div className="youth-detail panel">
            <div className="row between">
              <h3>Fiche du jeune — {selectedYouth.name}</h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setSelectedYouth(null)}>Fermer</button>
            </div>
            <AthleteDetail a={selectedYouth} showHidden />
          </div>
        )}
      </section>
    </div>
  );
}
