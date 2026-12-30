import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { Loading, Modal, OverallBadge, useMeta } from '../ui';
import { euro, euroShort, traitSummary } from '../util';
import AthleteDetail from '../AthleteDetail';

export default function Market({ ctx }: { ctx: any }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const team = state.team;
  const [items, setItems] = useState<any[] | null>(null);
  const [metaInfo, setMetaInfo] = useState<any>(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [country, setCountry] = useState('');
  const [division, setDivision] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [sameCountry, setSameCountry] = useState(false);
  const [sort, setSort] = useState('value_desc');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [offerAthlete, setOfferAthlete] = useState<any>(null);
  const [amount, setAmount] = useState('');
  const [offerBusy, setOfferBusy] = useState(false);
  const [offerMsg, setOfferMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [detail, setDetail] = useState<any>(null);
  const [busyOfferId, setBusyOfferId] = useState('');
  const [listBusy, setListBusy] = useState('');
  const [counterOffer, setCounterOffer] = useState<any>(null);
  const [counterAmount, setCounterAmount] = useState('');
  const reqSeq = useRef(0);

  const canTransfer = metaInfo?.canTransfer ?? false;
  const midSeason = metaInfo?.midSeason ?? (state.game.phase === 'season');
  const incoming = state.offers?.incoming || [];
  const outgoing = state.offers?.outgoing || [];
  const myPros = useMemo(() => (state.roster || []).filter((a: any) => !a.academy), [state.roster]);
  const myListed = myPros.filter((a: any) => a.transferListed);

  async function load(targetPage = page) {
    const seq = ++reqSeq.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (country) params.set('country', country);
      if (division) params.set('division', division);
      if (freeOnly) params.set('free', '1');
      if (sameCountry) params.set('foreign', '0');
      if (q.trim()) params.set('q', q.trim());
      params.set('sort', sort);
      params.set('page', String(targetPage));
      const res = await api(`/games/${gameId}/market?${params.toString()}`);
      if (seq !== reqSeq.current) return;
      setItems(res.items);
      setMetaInfo({ canTransfer: res.canTransfer, windowOpen: res.windowOpen, midSeason: res.midSeason, myTeam: res.myTeam, phase: res.phase });
      setTotal(res.total);
      setPages(res.pages);
    } catch (e: any) {
      if (seq === reqSeq.current) setError(e.message);
    } finally {
      if (seq === reqSeq.current) setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => {
      load(page);
    }, 220);
    return () => clearTimeout(t);
  }, [gameId, country, division, freeOnly, sameCountry, sort, q, page]);

  // Recharge quand le budget / effectif change côté serveur
  useEffect(() => {
    load(page);
  }, [state.team?.budget, state.team?.rosterCount, state.game.phase]);

  useEffect(() => {
    setPage(1);
  }, [country, division, freeOnly, sameCountry, sort, q]);

  function openOffer(a: any) {
    setOfferAthlete(a);
    setAmount(String(a.value));
    setOfferMsg(null);
  }

  async function submitOffer(e: React.FormEvent) {
    e.preventDefault();
    if (!offerAthlete) return;
    setOfferMsg(null);
    const val = Math.round(Number(amount));
    if (!Number.isFinite(val) || val <= 0) {
      setOfferMsg({ kind: 'error', text: 'Montant invalide.' });
      return;
    }
    if (val < offerAthlete.value) {
      setOfferMsg({ kind: 'error', text: `Le montant minimum est la valeur de l’athlète : ${euro(offerAthlete.value)}.` });
      return;
    }
    setOfferBusy(true);
    try {
      const res = await api(`/games/${gameId}/market/offer`, { method: 'POST', body: { athleteId: offerAthlete.id, amount: val } });
      setOfferMsg({ kind: 'ok', text: res.message || 'Offre envoyée.' });
      notify(res.message || 'Offre envoyée.');
      await ctx.refresh();
      await load(page);
      if (res.accepted || res.countered) setOfferAthlete(null);
      else if (res.rejected) setAmount(String(Math.max(val, Math.round((offerAthlete.value * 1.15) / 1000) * 1000)));
    } catch (err: any) {
      setOfferMsg({ kind: 'error', text: err.message });
    } finally {
      setOfferBusy(false);
    }
  }


  const budget = metaInfo?.myTeam?.budget ?? team.budget;
  async function respondOffer(offer: any, decision: 'accept' | 'reject' | 'counter', amountValue?: number) {
    const label = decision === 'accept'
      ? `Accepter l'offre de ${euro(offer.amount)} pour ${offer.athlete.name}`
      : decision === 'counter'
        ? `Envoyer une contre-proposition de ${euro(Math.round(Number(amountValue || 0)))} pour ${offer.athlete.name}`
        : `Refuser l'offre pour ${offer.athlete.name}`;
    if (!confirm(`${label} ?`)) return;
    setBusyOfferId(offer.id);
    try {
      const res = await api(`/games/${gameId}/offers/${offer.id}/respond`, { method: 'POST', body: { decision, amount: amountValue } });
      notify(res.message || (decision === 'accept' ? `${offer.athlete.name} transféré.` : decision === 'counter' ? 'Contre-proposition envoyée.' : 'Offre refusée.'), res.rejected && decision === 'counter' ? 'error' : undefined);
      setCounterOffer(null);
      setCounterAmount('');
      if (res.transferNotice) ctx.notifyTransferAccepted?.(res.transferNotice);
      await ctx.refresh();
      await load(page);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusyOfferId('');
    }
  }

  async function toggleListed(a: any, listed: boolean) {
    const question = listed
      ? `Mettre ${a.name} sur la liste des transferts ? Il ne pourra plus disputer de course tant qu'il sera listé, mais sa place active sera libérée.`
      : `Retirer ${a.name} de la liste des transferts ? Vous ne pourrez pas le remettre sur la liste avant 2 mois de temps de jeu (il pourra continuer à courir).`;
    if (!confirm(question)) return;
    setListBusy(a.id);
    try {
      const res = await api(`/games/${gameId}/market/${listed ? 'list' : 'unlist'}`, { method: 'POST', body: { athleteId: a.id } });
      notify(res.message || (listed ? `${a.name} est sur la liste des transferts.` : `${a.name} n’est plus sur la liste des transferts.`));
      await ctx.refresh();
      await load(page);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setListBusy('');
    }
  }

  const rosterCount = metaInfo?.myTeam?.rosterCount ?? team.rosterCount;
  const listedCount = metaInfo?.myTeam?.listedCount ?? team.listedCount ?? myListed.length;
  const foreignCount = metaInfo?.myTeam?.foreignCount ?? team.foreignCount;
  const rosterMax = team.rules.max;
  const rosterMin = team.rules.min;
  const canSign = useMemo(() => {
    const errors: string[] = [];
    if (!canTransfer) errors.push('Transferts indisponibles pour le moment.');
    if (rosterCount >= rosterMax) errors.push(`Effectif actif plein (${rosterCount}/${rosterMax}) : mettez un athlète sur la liste des transferts pour libérer une place.`);
    return errors;
  }, [canTransfer, rosterCount, rosterMax]);

  return (
    <div className="market-page">
      <div className="page-head">
        <div>
          <h2>Marché des transferts</h2>
          <p className="muted">
            À l’intersaison et en pré-saison, tout le marché est ouvert au prix minimum de la valeur de l’athlète.
            Pendant la saison, seuls les athlètes inscrits sur la liste des transferts sont recrutables : placez l’un des vôtres sur la liste
            pour libérer une place (promotion d’un jeune de l’academy, recrutement d’un autre athlète listé) ou provoquer des offres.
            Négociez avec les clubs : chaque club peut accepter, refuser ou faire une contre-proposition (4 contre-propositions maximum par offre).
            Délai de 2 mois en temps de jeu avant de mettre un athlète sur la liste après un achat, une promotion ou un retrait de la liste.
          </p>
        </div>
        <div className="market-summary">
          <div><span>Budget</span><strong>{euro(budget)}</strong></div>
          <div><span>Effectif actif</span><strong className={rosterCount >= rosterMax ? 'neg' : ''}>{rosterCount}/{rosterMax}</strong><small className="muted"> min {rosterMin}{listedCount > 0 ? ` · ${listedCount} sur liste` : ''}</small></div>
          <div><span>Étrangers</span><strong className={foreignCount >= team.foreignMax ? 'neg' : ''}>{foreignCount}/{team.foreignMax}</strong></div>
        </div>
      </div>

      {!canTransfer && (
        <div className="alert alert-warn">🔒 Le marché est indisponible pour le moment.</div>
      )}
      {midSeason && (
        <div className="alert alert-info">
          📋 Fenêtre de mi-saison : seuls les athlètes inscrits sur la liste des transferts sont proposés ci-dessous.
          Utilisez « Ma liste des transferts » ci-dessous pour inscrire un athlète de votre effectif ; sa place active est aussitôt libérée
          pour promouvoir un jeune de l’academy ou signer un autre athlète listé.
        </div>
      )}
      {canTransfer && canSign.length > 0 && (
        <div className="alert alert-warn">{canSign.join(' ')} Vous pouvez tout de même vendre ou mettre des athlètes sur la liste.</div>
      )}

      {myPros.length > 0 && (
        <section className="panel transfer-list-panel">
          <div className="panel-head">
            <div>
              <h3>📋 Ma liste des transferts ({myListed.length})</h3>
              <span className="muted small">
                Un athlète listé ne peut disputer aucune course tant qu’il est listé et ne compte plus dans l’effectif actif : sa place est libérée immédiatement.
                Retirer un athlète de la liste (ou l’acheter / le promouvoir) déclenche un délai de 2 mois en temps de jeu avant de pouvoir le (re)mettre sur la liste.
              </span>
            </div>
          </div>
          <div className="transfer-list-grid">
            {myPros.map((a: any) => (
              <div key={a.id} className={`transfer-list-row ${a.transferListed ? 'listed' : ''}`}>
                <OverallBadge value={a.overall} small />
                <div className="transfer-list-main">
                  <strong>{a.flag} {a.name}</strong>
                  <span className="muted small">{a.age} ans · {euro(a.value)} · {a.seasonPoints} pts</span>
                </div>
                {a.transferListed && <span className="tag tag-amber">Sur la liste</span>}
                <button
                  className={`btn btn-sm ${a.transferListed ? 'btn-secondary' : 'btn-primary'}`}
                  disabled={listBusy === a.id || (!a.transferListed && a.transferLocked)}
                  title={!a.transferListed && a.transferLocked ? `Délai de 2 mois après achat/promotion/retrait : ${a.transferLockLabel || '2 mois'} restants (temps de jeu)` : undefined}
                  onClick={() => toggleListed(a, !a.transferListed)}
                >
                  {listBusy === a.id ? '…' : a.transferListed ? 'Retirer' : a.transferLocked ? `Bloqué (${a.transferLockLabel || '2 mois'})` : 'Mettre sur la liste'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {(incoming.length > 0 || outgoing.length > 0) && (
        <div className="offers-grid">
          {incoming.length > 0 && (
            <section className="panel offers-panel">
              <div className="panel-head">
                <h3>📥 Offres & négociations ({incoming.length})</h3>
                <span className="muted small">Offres reçues et contre-propositions à traiter</span>
              </div>
              <div className="offer-list">
                {incoming.map((o: any) => (
                  <div key={o.id} className="offer-card">
                    <div className="offer-main">
                      <OverallBadge value={o.athlete.overall} small />
                      <div>
                        <strong>{o.athlete.flag} {o.athlete.name}</strong>
                        <div className="muted small">{o.athlete.age} ans · {o.athlete.countryName} · valeur {euro(o.athlete.value)}</div>
                        {o.iAmSeller && o.lastProposer === 'buyer' && <div className="muted small">Offre de {o.toTeamName} à votre tour de répondre.</div>}
                        {o.iAmSeller && o.lastProposer === 'seller' && <div className="muted small">Votre contre-proposition est en attente de réponse de {o.toTeamName}.</div>}
                        {o.counterCount > 0 && <div className="muted tiny">Contre-propositions : {o.counterCount}/{o.maxCounters || 4}</div>}
                      </div>
                    </div>
                    <div className="offer-side">
                      <div className="offer-amount">
                        <span className="muted small">{o.iAmSeller ? `Offre de ${o.toTeamName}` : `À ${o.fromTeamName}`}</span>
                        <strong>{euro(o.amount)}</strong>
                      </div>
                      <div className="row gap-sm">
                        {o.canRespond && (
                          <>
                            <button className="btn btn-sm btn-primary" disabled={busyOfferId === o.id} onClick={() => respondOffer(o, 'accept')}>Accepter</button>
                            <button className="btn btn-sm btn-secondary" disabled={busyOfferId === o.id || !o.canCounter} title={!o.canCounter ? 'Nombre maximal de contre-propositions atteint' : undefined} onClick={() => { setCounterOffer(o); setCounterAmount(String(Math.max(o.amount + 1000, Math.round(o.athlete.value)))); }}>Négocier</button>
                            <button className="btn btn-sm btn-ghost" disabled={busyOfferId === o.id} onClick={() => respondOffer(o, 'reject')}>Refuser</button>
                          </>
                        )}
                        {!o.canRespond && <span className="tag tag-amber">En attente de réponse du club</span>}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {outgoing.length > 0 && (
            <section className="panel offers-panel">
              <div className="panel-head">
                <h3>📤 Offres envoyées ({outgoing.length})</h3>
                <span className="muted small">Vos offres et négociations en cours</span>
              </div>
              <div className="offer-list">
                {outgoing.map((o: any) => (
                  <div key={o.id} className="offer-card pending">
                    <div className="offer-main">
                      <OverallBadge value={o.athlete.overall} small />
                      <div>
                        <strong>{o.athlete.flag} {o.athlete.name}</strong>
                        <div className="muted small">depuis {o.fromTeamName} · valeur {euro(o.athlete.value)}</div>
                        {o.canAcceptCounter && <div className="muted small">Contre-proposition du vendeur : {o.fromTeamName} demande {euro(o.amount)}.</div>}
                        {o.counterCount > 0 && <div className="muted tiny">Contre-propositions : {o.counterCount}/{o.maxCounters || 4}</div>}
                      </div>
                    </div>
                    <div className="row gap-sm">
                      <div className="offer-amount" style={{ marginRight: 8 }}>
                        <strong>{euro(o.amount)}</strong>
                      </div>
                      {o.canAcceptCounter ? (
                        <>
                          <button className="btn btn-sm btn-primary" disabled={busyOfferId === o.id} onClick={() => respondOffer(o, 'accept')}>Accepter</button>
                          <button className="btn btn-sm btn-secondary" disabled={busyOfferId === o.id || !o.canCounter} title={!o.canCounter ? 'Nombre maximal de contre-propositions atteint' : undefined} onClick={() => { setCounterOffer(o); setCounterAmount(String(Math.max(1000, Math.round(o.amount * 0.95 / 1000) * 1000))); }}>Contre-proposer</button>
                          <button className="btn btn-sm btn-ghost" disabled={busyOfferId === o.id} onClick={() => respondOffer(o, 'reject')}>Refuser</button>
                        </>
                      ) : (
                        <span className="tag tag-amber">En attente de réponse du club</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      <div className="panel market-filters">
        <input className="search-input" placeholder="Rechercher un athlète ou un club…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="select" value={country} onChange={(e) => setCountry(e.target.value)}>
          <option value="">Tous les pays</option>
          {meta.countries.map((c: any) => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
        </select>
        <select className="select" value={division} onChange={(e) => setDivision(e.target.value)}>
          <option value="">Toutes les divisions</option>
          {meta.divisions.map((d: any) => <option key={d.division} value={d.division}>{d.label}</option>)}
        </select>
        <select className="select" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="value_desc">Tri : valeur ↓</option>
          <option value="value_asc">Tri : valeur ↑</option>
          <option value="points_desc">Tri : points ↓</option>
          <option value="age_asc">Tri : âge ↑</option>
          <option value="salary_asc">Tri : salaire ↑</option>
        </select>
        <label className="check-label"><input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> Agents libres</label>
        <label className="check-label"><input type="checkbox" checked={sameCountry} onChange={(e) => setSameCountry(e.target.checked)} /> Mon pays uniquement</label>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="panel table-wrap">
        {items === null ? (
          <Loading text="Chargement du marché…" />
        ) : items.length === 0 ? (
          <div className="empty">Aucun athlète ne correspond à ces critères.</div>
        ) : (
          <table className="data-table market-table">
            <thead>
              <tr>
                <th>Note</th>
                <th>Athlète</th>
                <th>Âge</th>
                <th>Club</th>
                <th className="num">Valeur</th>
                <th className="num">Salaire</th>
                <th className="num">Pts</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((a: any) => (
                <tr key={a.id}>
                  <td><OverallBadge value={a.overall} small /></td>
                  <td>
                    <button className="link-btn" onClick={() => setDetail(a)}>
                      <strong>{a.flag} {a.name}</strong>
                    </button>
                    <div className="muted tiny">
                      {a.transferListed && <span className="tag tag-blue tiny">📋 Sur la liste</span>} {a.foreignForMe && <span className="tag tag-amber tiny">Étranger</span>} {traitSummary(a.traitLabels)}
                    </div>
                  </td>
                  <td>{a.age}</td>
                  <td>{a.isFree ? <span className="tag tag-green">Agent libre</span> : <>{a.teamName}<div className="muted tiny">{a.teamDivision ? `D${a.teamDivision}` : ''}</div></>}</td>
                  <td className="num">{euro(a.value)}</td>
                  <td className="num">{euro(a.salary)}<div className="muted tiny">/mois</div></td>
                  <td className="num">{a.seasonPoints}</td>
                  <td>
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={!canTransfer || rosterCount >= rosterMax || (a.foreignForMe && foreignCount >= team.foreignMax)}
                      onClick={() => openOffer(a)}
                    >
                      {a.isFree ? 'Signer' : 'Faire une offre'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="pager">
          <span className="muted small">
            {total} athlète{total > 1 ? 's' : ''} · page {page}/{pages} {loading && '· chargement…'}
          </span>
          <div className="row gap-sm">
            <button className="btn btn-sm btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>← Précédent</button>
            <button className="btn btn-sm btn-secondary" disabled={page >= pages} onClick={() => setPage((p) => Math.min(pages, p + 1))}>Suivant →</button>
          </div>
        </div>
      </div>

      {offerAthlete && (
        <Modal title={offerAthlete.isFree ? `Signer ${offerAthlete.name}` : `Offre pour ${offerAthlete.name}`} onClose={() => !offerBusy && setOfferAthlete(null)} footer={
          <div className="row gap end">
            <button className="btn btn-secondary" onClick={() => setOfferAthlete(null)} disabled={offerBusy}>Annuler</button>
            <button className="btn btn-primary" form="offer-form" type="submit" disabled={offerBusy}>
              {offerBusy ? 'Envoi…' : offerAthlete.isFree ? `Signer pour ${euro(Number(amount) || 0)}` : `Envoyer l’offre (${euro(Number(amount) || 0)})`}
            </button>
          </div>
        }>
          <form id="offer-form" onSubmit={submitOffer} className="offer-form">
            <div className="offer-athlete-head">
              <OverallBadge value={offerAthlete.overall} />
              <div>
                <strong>{offerAthlete.flag} {offerAthlete.name}</strong> <span className="muted">({offerAthlete.age} ans, {offerAthlete.countryName})</span>
                <div className="muted small">{traitSummary(offerAthlete.traitLabels)}</div>
              </div>
            </div>
            <div className="offer-facts">
              <div><span>Valeur de l’athlète</span><strong>{euro(offerAthlete.value)}</strong></div>
              <div><span>Salaire mensuel</span><strong>{euro(offerAthlete.salary)}</strong></div>
              <div><span>Points cette saison</span><strong>{offerAthlete.seasonPoints}</strong></div>
              <div><span>Votre budget</span><strong>{euro(budget)}</strong></div>
            </div>
            <label className="field">
              <span>Montant de l’offre (minimum {euro(offerAthlete.value)})</span>
              <input
                type="number"
                min={offerAthlete.value}
                step={1000}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                autoFocus
              />
            </label>
            {offerAthlete.isFree && <p className="muted small">Agent libre : la signature est immédiate au montant indiqué (minimum sa valeur).</p>}
            {!offerAthlete.isFree && <p className="muted small">Le club vendeur peut accepter, refuser ou négocier (contre-proposition). Un club IA répond immédiatement : il demande généralement une prime pour ses meilleurs joueurs (jusqu’à +20 %), mais vous pouvez ensuite accepter, refuser ou contre-proposer dans « Offres envoyées ».</p>}
            {offerMsg && <div className={`alert ${offerMsg.kind === 'ok' ? 'alert-ok' : 'alert-error'}`}>{offerMsg.text}</div>}
          </form>
        </Modal>
      )}

      {counterOffer && (() => {
        const asSeller = !!counterOffer.iAmSeller;
        const parsed = Math.round(Number(counterAmount));
        const minAllowed = asSeller ? counterOffer.amount + 1000 : 1000;
        const maxAllowed = asSeller ? Number.MAX_SAFE_INTEGER : Math.min(counterOffer.amount - 1000, budget);
        const valid = Number.isFinite(parsed) && parsed >= minAllowed && parsed <= maxAllowed;
        return (
          <Modal title={`Négocier : ${counterOffer.athlete?.name || 'offre'}`} onClose={() => !busyOfferId && setCounterOffer(null)} footer={
            <div className="row gap end">
              <button className="btn btn-secondary" onClick={() => setCounterOffer(null)} disabled={!!busyOfferId}>Annuler</button>
              <button className="btn btn-primary" disabled={!!busyOfferId || !valid} onClick={() => respondOffer(counterOffer, 'counter', parsed)}>
                Envoyer la contre-proposition
              </button>
            </div>
          }>
            <div className="offer-form">
              <div className="muted small">Montant actuellement sur la table : <strong>{euro(counterOffer.amount)}</strong></div>
              <p className="muted small">
                {asSeller
                  ? `En tant que vendeur, vous devez demander plus que l’offre reçue (minimum ${euro(counterOffer.amount + 1000)}). L’acheteur pourra accepter, refuser ou proposer un montant inférieur.`
                  : `Votre nouvelle proposition doit être inférieure à la demande du vendeur (maximum ${euro(counterOffer.amount - 1000)}) et ne pas dépasser votre budget (${euro(budget)}).`}
              </p>
              <label className="field">
                <span>Votre contre-proposition (contre-offre {Math.min((counterOffer.counterCount || 0) + 1, counterOffer.maxCounters || 4)}/{counterOffer.maxCounters || 4})</span>
                <input className="input" type="number" min={minAllowed} max={asSeller ? undefined : maxAllowed} step={1000} value={counterAmount} onChange={(e) => setCounterAmount(e.target.value)} autoFocus />
              </label>
              {!valid && <p className="neg small">Montant invalide pour cette étape de la négociation{!asSeller ? ` (entre ${euro(1000)} et ${euro(Math.min(maxAllowed, budget))} max)` : ''}.</p>}
            </div>
          </Modal>
        );
      })()}

      {detail && (
        <Modal title={`${detail.flag} ${detail.name}`} onClose={() => setDetail(null)} wide>
          <AthleteDetail a={detail} showHidden={false} />
          <div className="row gap end mt">
            <button className="btn btn-secondary" onClick={() => setDetail(null)}>Fermer</button>
            {canTransfer && (
              <button className="btn btn-primary" onClick={() => { const a = detail; setDetail(null); openOffer(a); }} disabled={rosterCount >= rosterMax}>
                {detail.isFree ? 'Signer cet agent libre' : 'Faire une offre'}
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
