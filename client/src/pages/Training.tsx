import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Bar, OverallBadge } from '../ui';
import { attrColor, traitSummary } from '../util';

export default function Training({ ctx }: { ctx: any }) {
  const { gameId, state, meta, notify } = ctx;
  const team = state.team;
  const roster = state.roster || [];
  const [selectedId, setSelectedId] = useState<string>(() => roster[0]?.id || '');
  const [sort, setSort] = useState('overall');
  const [intensity, setIntensity] = useState<number>(1);
  const [focus, setFocus] = useState<string>('equilibre');
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => {
    const arr = [...roster];
    const cmp: Record<string, (a: any, b: any) => number> = {
      overall: (a, b) => b.overall - a.overall,
      fatigue: (a, b) => b.fatigue - a.fatigue,
      recovery: (a, b) => (a.attrs?.recovery ?? 0) - (b.attrs?.recovery ?? 0),
      name: (a, b) => a.name.localeCompare(b.name),
      status: (a, b) => b.value - a.value,
    };
    return arr.sort(cmp[sort] || cmp.overall);
  }, [roster, sort]);

  const selected = roster.find((a: any) => a.id === selectedId) || sorted[0] || null;

  useEffect(() => {
    if (!selected) return;
    const plan = selected.training || meta.defaultTraining || { intensity: 1, focus: 'equilibre' };
    setIntensity(plan.intensity ?? 1);
    setFocus(plan.focus || 'equilibre');
  }, [selected?.id, selected?.training?.intensity, selected?.training?.focus]);

  const focuses = meta.trainingFocuses || {};
  const intensities = meta.trainingIntensities || [];
  const currentPlan = selected?.training || { intensity: 1, focus: 'equilibre' };
  const dirty = !!selected && (currentPlan.intensity !== intensity || currentPlan.focus !== focus);

  async function save(target = selected) {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/games/${gameId}/training`, {
        method: 'POST',
        body: { athleteId: target.id, intensity, focus },
      });
      const iName = intensities.find((x: any) => x.key === intensity)?.name || String(intensity);
      notify(`🏋️ Plan d’entraînement enregistré pour ${target.name} : ${iName} · ${focuses[focus]?.name || focus}.`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function saveAll() {
    if (!selected) return;
    if (!confirm(`Appliquer le plan « ${intensities.find((x: any) => x.key === intensity)?.name || intensity} · ${focuses[focus]?.name || focus} » à tout l’effectif ?`)) return;
    setBusy(true);
    try {
      await api(`/games/${gameId}/training`, {
        method: 'POST',
        body: { athletes: roster.map((a: any) => ({ athleteId: a.id, intensity, focus })) },
      });
      notify('🏋️ Plan d’entraînement appliqué à tout l’effectif.');
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!team) return null;

  return (
    <div className="training-page">
      <div className="page-head">
        <div>
          <h2>Entraînement — plans individuels</h2>
          <p className="muted">
            Réglez l’intensité et l’axe de travail de chaque athlète, indépendamment des infrastructures du club.
            Les plans sont appliqués chaque semaine après les étapes ; les installations (centre d’entraînement, pas de tir, salle, récupération) en modulent les effets.
          </p>
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} className="select">
          <option value="overall">Tri : note</option>
          <option value="fatigue">Tri : fatigue (élevée)</option>
          <option value="recovery">Tri : récupération (faible)</option>
          <option value="status">Tri : statut / valeur</option>
          <option value="name">Tri : nom</option>
        </select>
      </div>

      <div className="roster-layout training-layout">
        <div className="roster-list panel">
          {sorted.map((a: any) => {
            const plan = a.training || meta.defaultTraining || { intensity: 1, focus: 'equilibre' };
            const f = focuses[plan.focus];
            return (
              <button key={a.id} className={`roster-row ${selected?.id === a.id ? 'active' : ''}`} onClick={() => setSelectedId(a.id)}>
                <OverallBadge value={a.overall} />
                <div className="roster-row-main">
                  <div className="roster-row-name">
                    <span>{a.flag} <strong>{a.name}</strong></span>
                    {a.academy && <span className="tag tag-blue tiny">Academy</span>}
                    {a.statusInfo?.name && <span className={`tag tiny status-${a.statusInfo.key}`}>{a.statusInfo.name}</span>}
                  </div>
                  <div className="roster-row-sub">
                    <span className="muted small">{f?.icon} {f?.name || plan.focus} · intensité {intensities.find((x: any) => x.key === plan.intensity)?.name || plan.intensity}</span>
                  </div>
                  <div className="roster-row-bars">
                    <span className="mini-stat"><span>Fatigue</span><Bar value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} height={4} /></span>
                    <span className="mini-stat"><span>Récup.</span><Bar value={a.attrs?.recovery ?? 0} color={attrColor(a.attrs?.recovery ?? 0)} height={4} /></span>
                    <span className="mini-stat"><span>Forme</span><Bar value={a.form} color={attrColor(a.form)} height={4} /></span>
                  </div>
                </div>
                <div className="roster-row-side">
                  <strong>{Math.round(a.morale ?? a.teamConf ?? 50)} <small>moral</small></strong>
                  <span className="muted small">{traitSummary(a.traitLabels)}</span>
                </div>
              </button>
            );
          })}
          {!sorted.length && <div className="empty">Aucun athlète sous contrat.</div>}
        </div>

        <div className="roster-detail panel">
          {!selected ? (
            <div className="empty">Sélectionnez un athlète.</div>
          ) : (
            <>
              <div className="training-athlete-head">
                <div>
                  <h3>{selected.flag} {selected.name}</h3>
                  <p className="muted small">
                    {selected.age} ans · {selected.countryName} · Note {Math.round(selected.overall)} · Moral {Math.round(selected.morale ?? selected.teamConf ?? 50)} · Récupération {Math.round(selected.attrs?.recovery ?? 0)}
                  </p>
                </div>
                <div className="training-quick">
                  <div><span>Fatigue</span><strong>{Math.round(selected.fatigue)}</strong></div>
                  <div><span>Forme</span><strong>{Math.round(selected.form)}</strong></div>
                  <div><span>Courses</span><strong>{selected.seasonRaces}</strong></div>
                </div>
              </div>

              <h4 className="section-title">Intensité hebdomadaire</h4>
              <div className="seg">
                {(intensities.length ? intensities : [
                  { key: 0, name: 'Léger', desc: 'Progression plus lente, fatigue réduite.' },
                  { key: 1, name: 'Normal', desc: 'Équilibre entre progression et fatigue.' },
                  { key: 2, name: 'Intense', desc: 'Progression accélérée, fatigue plus élevée.' },
                ]).map((it: any) => (
                  <button
                    key={it.key}
                    className={`seg-btn ${intensity === it.key ? 'active' : ''}`}
                    onClick={() => setIntensity(it.key)}
                    title={it.desc}
                  >
                    {it.key === 0 ? '🌿' : it.key === 1 ? '⚖️' : '🔥'} {it.name}
                  </button>
                ))}
              </div>
              <p className="muted small training-desc">
                {intensities.find((x: any) => x.key === intensity)?.desc}
              </p>

              <h4 className="section-title">Axe d’entraînement</h4>
              <div className="focus-grid">
                {Object.values(focuses).map((f: any) => (
                  <button
                    key={f.key}
                    className={`focus-card ${focus === f.key ? 'active' : ''}`}
                    onClick={() => setFocus(f.key)}
                  >
                    <span className="focus-icon">{f.icon}</span>
                    <strong>{f.name}</strong>
                    <span className="muted small">{f.desc}</span>
                  </button>
                ))}
              </div>

              <div className="training-effect">
                <div>
                  <span className="muted small">Plan sélectionné</span>
                  <strong>
                    {intensities.find((x: any) => x.key === intensity)?.name || intensity} · {focuses[focus]?.icon} {focuses[focus]?.name || focus}
                  </strong>
                </div>
                <div className="muted small">
                  Le plan est enregistré sur {selected.name} uniquement. L’intensité influe sur la progression et la fatigue ; « Récupération & repos » réduit la fatigue et développe l’axe Récupération.
                </div>
              </div>

              <div className="row gap wrap mt">
                <button className="btn btn-primary" onClick={() => save()} disabled={busy || !dirty}>
                  {busy ? 'Enregistrement…' : dirty ? '💾 Enregistrer ce plan' : '✅ Plan à jour'}
                </button>
                <button className="btn btn-secondary" onClick={saveAll} disabled={busy} title="Appliquer l’intensité et l’axe sélectionnés à tous les athlètes du club">
                  📋 Appliquer à tout l’effectif
                </button>
              </div>

              <p className="muted tiny mt">
                La caractéristique Récupération (Valeur actuelle {Math.round(selected.attrs?.recovery ?? 0)}) diminue la fatigue accumulée en course et accélère la récupération hebdomadaire.
                L’infrastructure Récupération ajoute +4 points de récupération par niveau ; le plan « Récupération & repos » ajoute un bonus supplémentaire.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
