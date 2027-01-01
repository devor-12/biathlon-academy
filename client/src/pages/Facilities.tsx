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
  const seniorsCount = roster.filter((a: any) => !a.academy && !a.transferListed).length;
  const listedCount = roster.filter((a: any) => !a.academy && a.transferListed).length;
  const upgradeCost = (def: any, level: number) => {
    const fromMeta = def.upgradeCosts?.[level];
    if (typeof fromMeta === 'number') return fromMeta;
    return Math.round(def.baseCost * Math.pow(meta.facilityCostMultiplier || 2, Math.max(0, level)));
  };

  async function upgrade(key: string) {
    const def = meta.facilities[key];
    const level = infra[key] ?? 0;
    const cost = upgradeCost(def, level);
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

  async function recruit() {
    if (team.budget < academy.recruitCost) {
      notify(`Budget insuffisant : il faut ${euro(academy.recruitCost)}.`, 'error');
      return;
    }
    setBusy('recruit');
    try {
      const res = await api(`/games/${gameId}/academy/recruit`, { method: 'POST', body: {} });
      notify(res.message || '🎓 Un nouveau jeune rejoint votre academy.');
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function promote(y: any) {
    if (youths.length === 0) {
      notify('Aucun jeune disponible à la promotion dans votre academy. Recrutez d’abord un jeune talent détecté.', 'error');
      return;
    }
    if (!confirm(`Promouvoir ${y.name} (${y.age} ans) en équipe professionnelle ? Il ne pourra pas être mis sur la liste des transferts avant 2 mois de temps de jeu.`)) return;
    setBusy('promote-' + y.id);
    try {
      const res = await api(`/games/${gameId}/academy/promote`, { method: 'POST', body: { athleteId: y.id } });
      notify(res.message || `🎓 ${y.name} intègre l’équipe première !`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="facilities-page">
      <div className="page-head">
        <div>
          <h2>Infrastructures & Academy</h2>
          {!team.transferWindowOpen && <p className="muted">Les talents continuent d’arriver pendant la saison. Leur promotion en équipe première sera possible à l’intersaison.</p>}
          <p className="muted">Investissez votre budget pour développer votre club sur la durée. Les plans d’entraînement individuels se règlent dans l’onglet <strong>Entraînement</strong> ; ici, chaque niveau améliore l’effet de l’infrastructure sur la progression et la récupération.</p>
        </div>
        <div className="market-summary">
          <div><span>Budget disponible</span><strong className={team.budget < 0 ? 'neg' : ''}>{euro(team.budget)}</strong></div>
        </div>
      </div>

      <div className="facility-grid">
        {Object.entries(meta.facilities).map(([key, def]: any) => {
          const level = infra[key] ?? 0;
          const maxed = level >= def.max;
          const cost = upgradeCost(def, level);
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
              Les talents sont détectés au fur et à mesure de la saison : de nouveaux jeunes deviennent disponibles au recrutement chaque semaine.
              Recruter un jeune détecté coûte {euro(academy.recruitCost)} et l’accueille dans votre academy ; promouvoir un jeune le fait passer en équipe professionnelle
              (impossible s’il n’y a aucun jeune dans l’academy). Un jeune promu ne peut pas être mis sur la liste des transferts avant 2 mois de temps de jeu.
              Astuce : placer un professionnel sur la liste des transferts libère immédiatement une place active, mais cet athlète ne pourra plus courir tant qu’il est listé.
            </p>
          </div>
          <div className="academy-stats">
            <div><span>Niveau</span><strong>{academy.level}/5</strong></div>
            <div><span>Talents à recruter</span><strong>{academy.pool ?? 0}</strong></div>
            <div><span>En formation</span><strong>{academy.count}/{academy.capacity}</strong></div>
            <div><span>Places pro</span><strong>{seniorsCount}/{team.rules.max}</strong></div>
            {listedCount > 0 && <div><span>Sur liste</span><strong>{listedCount}</strong></div>}
          </div>
        </div>

        {academy.level < 1 ? (
          <div className="alert alert-info">
            🏗️ Construisez d’abord l’<strong>Academy</strong> (bâtiment à 150 000 €) pour commencer à recruter et former des jeunes. Cliquez sur « Améliorer » sur la carte Academy ci-dessus.
          </div>
        ) : (
          <div className="row gap wrap academy-actions">
            <button className="btn btn-primary" onClick={recruit} disabled={busy === 'recruit' || academy.count >= academy.capacity || (academy.pool ?? 0) <= 0 || team.budget < academy.recruitCost}>
              {busy === 'recruit' ? 'Recrutement…' : (academy.pool ?? 0) <= 0 ? 'Aucun jeune disponible au recrutement' : `🔍 Recruter un jeune (${academy.pool} dispo · ${euro(academy.recruitCost)})`}
            </button>
            {(academy.pool ?? 0) <= 0 && academy.count < academy.capacity && (
              <span className="muted small">Plus aucun jeune disponible au recrutement pour le moment : de nouveaux talents sont détectés chaque semaine de la saison.</span>
            )}
            {academy.count >= academy.capacity && <span className="muted small">Capacité atteinte : améliorez l’academy pour accueillir plus de jeunes.</span>}
            {team.budget < academy.recruitCost && academy.count < academy.capacity && (academy.pool ?? 0) > 0 && <span className="neg small">Budget insuffisant.</span>}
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
                    disabled={!team.transferWindowOpen || busy === 'promote-' + y.id || seniorsCount >= team.rules.max || (y.foreign && team.foreignCount >= team.foreignMax)}
                    onClick={(e) => { e.stopPropagation(); promote(y); }}
                    title={!team.transferWindowOpen ? 'Promotion possible uniquement à l’intersaison' : seniorsCount >= team.rules.max ? 'Effectif professionnel plein (placez un athlète sur la liste des transferts pour libérer une place)' : y.foreign && team.foreignCount >= team.foreignMax ? `Limite de ${team.foreignMax} coureurs étrangers atteinte` : 'Promouvoir en équipe première (verrou transfert de 2 mois de temps de jeu)'}
                  >
                    ⬆ Promouvoir
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          academy.level >= 1 && (
            <div className="empty">
              <strong>Aucun jeune disponible à la promotion dans votre academy.</strong>
              <div className="muted small" style={{ marginTop: 4 }}>
                Promotion impossible tant qu’aucun jeune n’a été recruté en formation.
                {(academy.pool ?? 0) > 0
                  ? ` Vous avez ${academy.pool} talent(s) détecté(s) disponible(s) : cliquez sur « Recruter un jeune » ci-dessus pour le faire entrer à l’academy, puis vous pourrez le promouvoir.`
                  : ' De nouveaux talents arrivent chaque semaine de la saison : recrutez-les dès qu’ils sont détectés.'}
              </div>
            </div>
          )
        )}

        {selectedYouth && (
          <div className="youth-detail panel">
            <div className="row between">
              <h3>Fiche du jeune — {selectedYouth.name}</h3>
              <button className="btn btn-sm btn-ghost" onClick={() => setSelectedYouth(null)}>Fermer</button>
            </div>
            <AthleteDetail a={selectedYouth} gameId={gameId} showHidden />
          </div>
        )}
      </section>
    </div>
  );
}
