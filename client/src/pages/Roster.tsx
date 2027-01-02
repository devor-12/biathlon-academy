import { useMemo, useState } from 'react';
import { api } from '../api';
import { Bar, OverallBadge } from '../ui';
import { stateColor, euro, traitSummary } from '../util';
import AthleteDetail from '../AthleteDetail';

export default function Roster({ ctx }: { ctx: any }) {
  const { state, gameId, notify } = ctx;
  const seniors = useMemo(() => state.roster.filter((a: any) => !a.academy), [state.roster]);
  const youths = useMemo(() => state.roster.filter((a: any) => a.academy), [state.roster]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [sort, setSort] = useState('overall');
  const [showYouth, setShowYouth] = useState(false);
  const [listBusy, setListBusy] = useState('');

  const list = showYouth ? youths : seniors;
  const sorted = useMemo(() => {
    const arr = [...list];
    const cmp: Record<string, (a: any, b: any) => number> = {
      overall: (a, b) => b.overall - a.overall,
      value: (a, b) => b.value - a.value,
      points: (a, b) => b.seasonPoints - a.seasonPoints,
      age: (a, b) => a.age - b.age,
      name: (a, b) => a.name.localeCompare(b.name),
      fatigue: (a, b) => a.fatigue - b.fatigue,
      morale: (a, b) => (b.morale ?? 50) - (a.morale ?? 50),
    };
    return arr.sort(cmp[sort] || cmp.overall);
  }, [list, sort]);

  const selected = state.roster.find((a: any) => a.id === selectedId) || sorted[0];
  const team = state.team;
  const activeCount = seniors.filter((a: any) => !a.transferListed).length;
  const listedCount = seniors.filter((a: any) => a.transferListed).length;

  async function toggleListed(a: any) {
    const listed = !a.transferListed;
    const question = listed
      ? `Mettre ${a.name} sur la liste des transferts ? Sa place dans l’effectif actif sera libérée immédiatement.`
      : `Retirer ${a.name} de la liste des transferts ?`;
    if (!confirm(question)) return;
    setListBusy(a.id);
    try {
      const res = await api(`/games/${gameId}/market/${listed ? 'list' : 'unlist'}`, { method: 'POST', body: { athleteId: a.id } });
      notify(res.message || (listed ? `${a.name} est sur la liste des transferts.` : `${a.name} n’est plus sur la liste des transferts.`));
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setListBusy('');
    }
  }

  return (
    <div className="roster-page">
      <div className="page-head">
        <div>
          <h2>Effectif — {team.name}</h2>
          <p className="muted">
            {activeCount} athlète{activeCount > 1 ? 's' : ''} professionnel{activeCount > 1 ? 's' : ''} actif{activeCount > 1 ? 's' : ''}
            {listedCount > 0 ? ` · ${listedCount} sur la liste des transferts` : ''} · {team.rules.starters} titulaires par course en {team.rules.label} · étrangers {team.foreignCount}/{team.foreignMax}
            {!team.rosterOk && <span className="neg"> · {team.rosterMsg}</span>}
          </p>
        </div>
        <div className="row gap wrap">
          <div className="seg">
            <button className={`seg-btn ${!showYouth ? 'active' : ''}`} onClick={() => setShowYouth(false)}>Professionnels ({seniors.length})</button>
            <button className={`seg-btn ${showYouth ? 'active' : ''}`} onClick={() => setShowYouth(true)}>Academy ({youths.length})</button>
          </div>
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="select">
            <option value="overall">Tri : note</option>
            <option value="value">Tri : valeur</option>
            <option value="points">Tri : points</option>
            <option value="age">Tri : âge</option>
            <option value="fatigue">Tri : fatigue (faible)</option>
            <option value="morale">Tri : moral</option>
            <option value="name">Tri : nom</option>
          </select>
        </div>
      </div>

      <div className="roster-layout">
        <div className="roster-list panel">
          {sorted.length === 0 && (
            <div className="empty">
              {showYouth ? 'Aucun jeune à l’academy. Rendez-vous dans « Infrastructures & Academy ».' : 'Aucun athlète professionnel.'}
            </div>
          )}
          {sorted.map((a: any) => (
            <button key={a.id} className={`roster-row ${selected?.id === a.id ? 'active' : ''}`} onClick={() => setSelectedId(a.id)}>
              <OverallBadge value={a.overall} />
              <div className="roster-row-main">
                <div className="roster-row-name">
                  <span>{a.flag} <strong>{a.name}</strong></span>
                  <span className="muted small">{a.age} ans</span>
                  {a.foreign && <span className="tag tag-amber tiny">Étranger</span>}
                  {a.transferListed && <span className="tag tag-blue tiny">📋 Sur la liste</span>}
                  {a.statusInfo?.name && <span className={`tag tiny status-${a.statusInfo.key}`} title={a.statusInfo.desc}>{a.statusInfo.name}</span>}
                  {!showYouth && state.game.phase === 'offseason' && !a.retained && <span className="tag tag-red tiny">À conserver</span>}
                </div>
                <div className="roster-row-sub">
                  <span className="muted small">{traitSummary(a.traitLabels)}</span>
                </div>
                <div className="roster-row-bars">
                  <span className="mini-stat"><span>Forme</span><Bar value={a.form} color={stateColor(a.form)} height={4} /></span>
                  <span className="mini-stat"><span>Fatigue</span><Bar value={a.fatigue} color={a.fatigue > 70 ? '#f87171' : a.fatigue > 45 ? '#fbbf24' : '#34d399'} height={4} /></span>
                  <span className="mini-stat"><span>Confiance</span><Bar value={a.confShort} color={stateColor(a.confShort)} height={4} /></span>
                  <span className="mini-stat"><span>Moral</span><Bar value={a.morale ?? a.teamConf ?? 50} color={stateColor(a.morale ?? a.teamConf ?? 50)} height={4} /></span>
                </div>
              </div>
              <div className="roster-row-side">
                <strong>{a.seasonPoints} <small>pts</small></strong>
                <span className="muted small">{euro(a.value)}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="roster-detail panel">
          {selected ? (
            <AthleteDetail
              a={selected}
              gameId={gameId}
              showHidden
              extra={!selected.academy ? (
                <div className={`roster-list-action ${selected.transferListed ? 'listed' : ''}`}>
                  <div>
                    <strong>📋 Liste des transferts</strong>
                    <span className="muted small">
                      {selected.transferListed
                        ? 'Cet athlète est listé : il ne peut pas disputer de course, sa place active est libérée et les clubs peuvent faire des offres.'
                        : selected.transferLocked
                          ? `Mise sur la liste bloquée : délai de 2 mois après achat, promotion ou retrait de la liste (${selected.transferLockLabel || '2 mois'} restants, en temps de jeu). Il peut toujours courir.`
                          : 'Le mettre sur la liste libère une place active, mais cet athlète ne pourra plus courir tant qu’il est listé.'}
                    </span>
                  </div>
                  <button
                    className={`btn btn-sm ${selected.transferListed ? 'btn-secondary' : 'btn-primary'}`}
                    disabled={listBusy === selected.id || (!selected.transferListed && selected.transferLocked)}
                    onClick={() => toggleListed(selected)}
                  >
                    {listBusy === selected.id ? '…' : selected.transferListed ? 'Retirer de la liste' : selected.transferLocked ? `Bloqué (${selected.transferLockLabel || '2 mois'})` : 'Mettre sur la liste des transferts'}
                  </button>
                </div>
              ) : undefined}
            />
          ) : <div className="empty">Sélectionnez un athlète.</div>}
        </div>
      </div>
    </div>
  );
}
