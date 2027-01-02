import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Bar, OverallBadge } from '../ui';
import { ATTR_KEYS, attrColor, stateColor, traitSummary } from '../util';

type HistoryPoint = {
  id: number;
  athleteId: string;
  season: number | null;
  eventIndex: number | null;
  week: number | null;
  label: string;
  reason: string;
  overall: number;
  attrs: Record<string, number>;
  form: number;
  fatigue: number;
  morale: number;
  value?: number;
  salary?: number;
  seasonPoints?: number;
  createdAt: number;
};

const REASON_LABEL: Record<string, string> = {
  'season-start': 'Début de saison',
  'season-end': 'Bilan de saison',
  race: 'Course',
  weekly: 'Développement hebdomadaire',
};

function fmtDelta(v: number): string {
  const r = Math.round(v * 10) / 10;
  if (Math.abs(r) < 0.05) return '±0';
  return `${r > 0 ? '+' : ''}${r}`;
}

function deltaClass(v: number, invert = false): string {
  if (Math.abs(v) < 0.05) return 'flat';
  const good = invert ? v < 0 : v > 0;
  return good ? 'up' : 'down';
}

export default function Training({ ctx }: { ctx: any }) {
  const { gameId, state, meta, notify } = ctx;
  const team = state.team;
  const roster = state.roster || [];
  const [selectedId, setSelectedId] = useState<string>(() => roster[0]?.id || '');
  const [sort, setSort] = useState('overall');
  const [intensity, setIntensity] = useState<number>(1);
  const [focus, setFocus] = useState<string>('equilibre');
  const [busy, setBusy] = useState(false);
  const [extraHistory, setExtraHistory] = useState<Record<string, HistoryPoint[]>>({});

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

  // Si le state ne contient pas encore l'historique de l'athlète, on charge
  // le détail complet via l'API dédiée.
  useEffect(() => {
    if (!selected) return;
    if (state.trainingHistory && state.trainingHistory[selected.id] !== undefined) return;
    let cancelled = false;
    api(`/games/${gameId}/athletes/${selected.id}/history`)
      .then((res: any) => {
        if (cancelled) return;
        setExtraHistory((m) => ({ ...m, [selected.id]: Array.isArray(res?.history) ? res.history : [] }));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [gameId, selected?.id, state.trainingHistory]);

  const history: HistoryPoint[] = selected
    ? (state.trainingHistory?.[selected.id] ?? extraHistory[selected.id] ?? [])
    : [];
  const chartHistory = history.slice(-30);
  const historyFirst = history[0] || null;
  const historyLast = history[history.length - 1] || null;
  const attrKeys: string[] = meta.pureAttrs || ATTR_KEYS;
  const chartSeries = [
    { key: 'overall', label: 'Note', color: '#38bdf8', value: (p: HistoryPoint) => p.overall },
    { key: 'form', label: 'Forme', color: '#34d399', value: (p: HistoryPoint) => p.form },
    { key: 'fatigue', label: 'Fatigue', color: '#fb923c', value: (p: HistoryPoint) => p.fatigue },
    { key: 'morale', label: 'Moral', color: '#c084fc', value: (p: HistoryPoint) => p.morale },
  ];
  const chartW = 360;
  const chartH = 130;
  const chartPadX = 10;
  const chartPadY = 12;
  const chartInnerW = chartW - chartPadX * 2;
  const chartInnerH = chartH - chartPadY * 2;
  const chartPoint = (i: number, value: number) => {
    const n = chartHistory.length;
    const x = n <= 1 ? chartW / 2 : chartPadX + (i / (n - 1)) * chartInnerW;
    const v = Math.max(0, Math.min(100, Number(value) || 0));
    const y = chartPadY + (1 - v / 100) * chartInnerH;
    return [x, y] as const;
  };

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

  const timeline = history
    .map((p: HistoryPoint, i: number) => ({ p, prev: i > 0 ? history[i - 1] : null }))
    .slice(-8)
    .reverse();
  const mainDeltas = historyFirst && historyLast
    ? [
        { key: 'overall', label: 'Note', from: historyFirst.overall, to: historyLast.overall, color: '#38bdf8', invert: false },
        { key: 'form', label: 'Forme', from: historyFirst.form, to: historyLast.form, color: '#34d399', invert: false },
        { key: 'fatigue', label: 'Fatigue', from: historyFirst.fatigue, to: historyLast.fatigue, color: '#fb923c', invert: true },
        { key: 'morale', label: 'Moral', from: historyFirst.morale, to: historyLast.morale, color: '#c084fc', invert: false },
      ]
    : [];
  const attrDeltas = historyFirst && historyLast
    ? attrKeys.map((k) => ({
        key: k,
        label: meta.attrLabels?.[k] || k,
        from: Number(historyFirst.attrs?.[k] ?? 0),
        to: Number(historyLast.attrs?.[k] ?? 0),
      }))
    : [];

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
                    <span className="mini-stat"><span>Forme</span><Bar value={a.form} color={stateColor(a.form)} height={4} /></span>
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

              <section className="training-evolution">
                <div className="training-evolution-head">
                  <div>
                    <h4 className="section-title">📈 Évolution de {selected.name}</h4>
                    <p className="muted tiny">
                      Suivi de la progression à chaque point de contrôle (début de saison, courses, développement hebdomadaire).
                    </p>
                  </div>
                  {historyFirst && historyLast && (
                    <div className="training-evolution-summary">
                      <span className="muted tiny">{history.length} point{history.length > 1 ? 's' : ''} de suivi</span>
                      <strong className={deltaClass(historyLast.overall - historyFirst.overall)}>
                        Note {historyFirst.overall.toFixed(1)} → {historyLast.overall.toFixed(1)}{' '}
                        ({fmtDelta(historyLast.overall - historyFirst.overall)})
                      </strong>
                    </div>
                  )}
                </div>

                {history.length === 0 ? (
                  <div className="training-history-empty">
                    <span>📊</span>
                    <div>
                      <strong>Aucune donnée d’évolution pour l’instant.</strong>
                      <p className="muted small">
                        Les points de suivi apparaîtront au démarrage de la saison, après les courses et lors du développement hebdomadaire.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="training-chart-wrap">
                      <svg
                        className="training-chart"
                        viewBox={`0 0 ${chartW} ${chartH}`}
                        role="img"
                        aria-label={`Évolution sur ${chartHistory.length} points de contrôle`}
                      >
                        {[0, 25, 50, 75, 100].map((v) => {
                          const y = chartPadY + (1 - v / 100) * chartInnerH;
                          return (
                            <g key={v}>
                              <line x1={chartPadX} x2={chartW - chartPadX} y1={y} y2={y} className="chart-grid-line" />
                              <text x={2} y={y + 3} className="chart-axis-label">{v}</text>
                            </g>
                          );
                        })}
                        {chartHistory.length > 1 && chartSeries.map((s) => {
                          const pts = chartHistory.map((p, i) => chartPoint(i, s.value(p)));
                          return (
                            <polyline
                              key={s.key}
                              fill="none"
                              stroke={s.color}
                              strokeWidth={2}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={pts.map(([x, y]) => `${x},${y}`).join(' ')}
                            />
                          );
                        })}
                        {chartSeries.map((s) => (
                          <g key={s.key}>
                            {chartHistory.map((p, i) => {
                              const [x, y] = chartPoint(i, s.value(p));
                              return (
                                <circle key={i} cx={x} cy={y} r={chartHistory.length <= 1 ? 4 : 2.2} fill={s.color}>
                                  <title>{`${s.label} : ${Number(s.value(p)).toFixed(1)}`}</title>
                                </circle>
                              );
                            })}
                          </g>
                        ))}
                      </svg>
                      <div className="training-chart-legend">
                        {chartSeries.map((s) => (
                          <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>
                        ))}
                      </div>
                    </div>

                    {mainDeltas.length > 0 && (
                      <div className="training-delta-grid">
                        {mainDeltas.map((d) => {
                          const delta = d.to - d.from;
                          return (
                            <div key={d.key} className="training-delta-card">
                              <span className="muted tiny">{d.label}</span>
                              <strong style={{ color: d.color }}>{d.to.toFixed(1)}</strong>
                              <span className={`training-delta-chip ${deltaClass(delta, d.invert)}`}>
                                {fmtDelta(delta)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {attrDeltas.length > 0 && (
                      <div className="training-attr-deltas">
                        {attrDeltas.map((a) => {
                          const delta = a.to - a.from;
                          return (
                            <span
                              key={a.key}
                              className={`training-attr-delta ${deltaClass(delta)}`}
                              title={`${a.label} : ${a.from.toFixed(1)} → ${a.to.toFixed(1)}`}
                            >
                              {a.label} <b>{a.to.toFixed(1)}</b>{' '}
                              <em>{fmtDelta(delta)}</em>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="training-history-list">
                      {timeline.map(({ p, prev }, idx) => {
                        const delta = prev ? p.overall - prev.overall : 0;
                        return (
                          <div key={p.id ?? idx} className="training-history-row">
                            <span className="training-history-marker" />
                            <div className="training-history-main">
                              <strong>{p.label || REASON_LABEL[p.reason] || p.reason || 'Point de suivi'}</strong>
                              <span className="muted tiny">
                                {p.season != null ? `Saison ${p.season}` : ''}
                                {p.week != null ? ` · Semaine ${p.week + 1}` : ''}
                                {p.reason ? ` · ${REASON_LABEL[p.reason] || p.reason}` : ''}
                              </span>
                            </div>
                            <div className="training-history-values">
                              <span>Note <b>{p.overall.toFixed(1)}</b>{prev && Math.abs(delta) >= 0.05 ? <em className={deltaClass(delta)}> {fmtDelta(delta)}</em> : null}</span>
                              <span className="muted tiny">Forme {p.form.toFixed(0)} · Fatigue {p.fatigue.toFixed(0)} · Moral {p.morale.toFixed(0)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </section>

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
