import { useState } from 'react';
import { api } from '../api';
import { Bar, OverallBadge, useMeta } from '../ui';
import { attrColor, euro } from '../util';

export default function Contracts({ ctx }: { ctx: any }) {
  const meta = useMeta();
  const { gameId, state, notify } = ctx;
  const { team, sponsors, roster, game } = state;
  const [busy, setBusy] = useState('');
  const [sort, setSort] = useState('value');
  const seniors = roster.filter((a: any) => !a.academy);
  const isOffseason = game.phase === 'offseason';
  const sponsor = team.sponsor;
  const availableOffers = (sponsors || []).filter((s: any) => s.signed === 0);
  const retainedList = seniors.filter((a: any) => a.retained);
  const undecided = seniors.filter((a: any) => !a.retained);
  const totalFees = undecided.reduce((s: number, a: any) => s + (a.retentionFee || Math.round(a.value * team.retentionRate)), 0);

  const sorted = [...seniors].sort((a: any, b: any) => {
    if (sort === 'value') return b.value - a.value;
    if (sort === 'overall') return b.overall - a.overall;
    if (sort === 'salary') return b.salary - a.salary;
    if (sort === 'age') return a.age - b.age;
    if (sort === 'status') return Number(a.retained) - Number(b.retained) || b.value - a.value;
    return 0;
  });

  async function sign(offer: any) {
    if (!confirm(`Signer avec ${offer.name} pour ${euro(offer.fixed)} fixes + primes de résultats ?`)) return;
    setBusy('sp-' + offer.id);
    try {
      await api(`/games/${gameId}/sponsor`, { method: 'POST', body: { offerId: offer.id } });
      notify(`🤝 Contrat signé avec ${offer.name} : +${euro(offer.fixed)}.`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function retain(a: any) {
    const fee = a.retentionFee || Math.round(a.value * team.retentionRate);
    if (!confirm(`Conserver ${a.name} pour la saison suivante ? Prime de conservation : ${euro(fee)}.`)) return;
    setBusy('ret-' + a.id);
    try {
      await api(`/games/${gameId}/retain`, { method: 'POST', body: { athleteId: a.id } });
      notify(`✍️ ${a.name} conservé (−${euro(fee)}).`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function release(a: any) {
    if (!confirm(`Libérer ${a.name} ? ${a.retained ? 'La prime de conservation déjà payée ne sera pas remboursée.' : 'Il sera placé sur le marché des agents libres.'}`)) return;
    setBusy('rel-' + a.id);
    try {
      await api(`/games/${gameId}/release`, { method: 'POST', body: { athleteId: a.id } });
      notify(`👋 ${a.name} est libéré.`);
      await ctx.refresh();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function retainAll() {
    if (undecided.length === 0) return;
    if (!confirm(`Conserver les ${undecided.length} athlète(s) restant(s) pour un total de ${euro(totalFees)} ?`)) return;
    setBusy('ret-all');
    try {
      for (const a of undecided) {
        try {
          await api(`/games/${gameId}/retain`, { method: 'POST', body: { athleteId: a.id } });
        } catch (e: any) {
          notify(e.message, 'error');
          break;
        }
      }
      await ctx.refresh();
      notify('Conservation en masse terminée.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="contracts-page">
      <div className="page-head">
        <div>
          <h2>Sponsors & contrats</h2>
          <p className="muted">
            Les sponsors se signent à l’intersaison (et en pré-saison) : prime fixe annuelle versée à la signature + primes de victoire, podium et points.
            Lors de l’intersaison, chaque athlète conservé coûte une prime de {Math.round(team.retentionRate * 100)} % de sa valeur.
          </p>
        </div>
      </div>

      <div className="contracts-grid">
        <section className="panel">
          <div className="panel-head">
            <h3>🤝 Sponsor principal — Saison {isOffseason ? game.season + 1 : game.season}</h3>
          </div>
          {sponsor ? (
            <div className="sponsor-current">
              <div className="sponsor-badge">🏅</div>
              <div className="sponsor-current-main">
                <strong>{sponsor.name}</strong>
                <div className="muted small">Partenaire officiel du club</div>
              </div>
              <div className="sponsor-terms">
                <div><span>Fixe annuel</span><strong>{euro(sponsor.fixed)}</strong></div>
                <div><span>Prime victoire</span><strong>{euro(sponsor.bonusWin)}</strong></div>
                <div><span>Prime podium</span><strong>{euro(sponsor.bonusPodium)}</strong></div>
                <div><span>Prime / point</span><strong>{euro(sponsor.bonusPoint)}</strong></div>
              </div>
            </div>
          ) : (
            <div className="alert alert-info">
              Aucun sponsor signé pour l’instant. Choisissez une offre ci-dessous : sans choix, le meilleur contrat disponible sera signé automatiquement au démarrage de la saison.
            </div>
          )}

          {availableOffers.length > 0 && (
            <div className="sponsor-offers">
              {availableOffers.map((s: any) => (
                <div key={s.id} className={`sponsor-offer tier-${s.tier}`}>
                  <div className="sponsor-offer-head">
                    <div>
                      <strong>{s.name}</strong>
                      <div className="muted small">{s.tier === 2 ? 'Partenaire international' : s.tier === 1 ? 'Partenaire national' : 'Partenaire régional'}</div>
                    </div>
                    <div className="sponsor-fixed">
                      <span className="muted small">Fixe annuel</span>
                      <strong>{euro(s.fixed)}</strong>
                    </div>
                  </div>
                  <div className="sponsor-bonuses">
                    <span>🏆 Victoire <strong>{euro(s.bonusWin)}</strong></span>
                    <span>🥉 Podium <strong>{euro(s.bonusPodium)}</strong></span>
                    <span>📊 Point <strong>{euro(s.bonusPoint)}</strong></span>
                  </div>
                  <button className="btn btn-primary btn-block" disabled={!!busy} onClick={() => sign(s)}>
                    {busy === 'sp-' + s.id ? 'Signature…' : `Signer avec ${s.name}`}
                  </button>
                </div>
              ))}
            </div>
          )}

          {(sponsors || []).some((s: any) => s.signed === -1) && (
            <div className="sponsor-others">
              <span className="muted small">Autres offres de la saison :</span>
              {(sponsors || []).filter((s: any) => s.signed === -1).map((s: any) => (
                <span key={s.id} className="tag tag-slate">{s.name} · {euro(s.fixed)}</span>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h3>📋 Règles de l’effectif — {team.rules.label}</h3>
          </div>
          <div className="rules-grid">
            <div><span>Effectif professionnel</span><strong>{team.rules.min} à {team.rules.max} athlètes</strong></div>
            <div><span>Titulaires par course</span><strong>{team.rules.starters} athlètes</strong><small className="muted"> (4 en relais)</small></div>
            <div><span>Coureurs étrangers</span><strong>max. {team.foreignMax}</strong></div>
            <div><span>Conservation</span><strong>{Math.round(team.retentionRate * 100)} % de la valeur</strong></div>
          </div>
          <div className="roster-check">
            <div className={`check-item ${team.rosterOk ? 'ok' : 'bad'}`}>
              <span>{team.rosterOk ? '✅' : '❌'}</span>
              <div>
                <strong>Effectif actuel : {team.rosterCount} athlète(s) · {team.foreignCount}/{team.foreignMax} étranger(s)</strong>
                <div className="small muted">{team.rosterOk ? 'Conforme aux règles de votre division.' : team.rosterMsg}</div>
              </div>
            </div>
            {!team.rosterOk && (
              <button className="btn btn-secondary btn-sm" onClick={() => ctx.setTab('market')}>🔁 Marché des transferts</button>
            )}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>✍️ Conservation des athlètes {isOffseason ? `— saison ${game.season + 1}` : ''}</h3>
            <p className="muted small">
              {isOffseason
                ? `Conservez vos athlètes en payant une prime de ${Math.round(team.retentionRate * 100)} % de leur valeur avant de démarrer la saison suivante. Ceux qui ne sont pas conservés seront libérés.`
                : 'La conservation des athlètes (prime de 6 % de la valeur) s’effectue pendant l’intersaison, à la fin de la saison.'}
            </p>
          </div>
          {isOffseason && (
            <div className="retention-summary">
              <div><span>Conservés</span><strong>{retainedList.length}/{seniors.length}</strong></div>
              <div><span>Restant à payer</span><strong>{euro(totalFees)}</strong></div>
              <div><span>Budget</span><strong className={team.budget < totalFees ? 'warn' : ''}>{euro(team.budget)}</strong></div>
            </div>
          )}
        </div>

        {isOffseason && undecided.length > 0 && (
          <div className="row gap wrap mb">
            <button className="btn btn-secondary" onClick={retainAll} disabled={!!busy}>✅ Tout conserver ({euro(totalFees)})</button>
            <span className="muted small">Vous pouvez aussi libérer des athlètes pour faire de la place et récupérer du budget.</span>
          </div>
        )}

        <div className="row between wrap gap">
          <div className="seg">
            <button className={`seg-btn ${sort === 'status' && isOffseason ? 'active' : ''}`} onClick={() => setSort('status')}>À décider d’abord</button>
            <button className={`seg-btn ${sort === 'value' ? 'active' : ''}`} onClick={() => setSort('value')}>Valeur</button>
            <button className={`seg-btn ${sort === 'overall' ? 'active' : ''}`} onClick={() => setSort('overall')}>Note</button>
            <button className={`seg-btn ${sort === 'salary' ? 'active' : ''}`} onClick={() => setSort('salary')}>Salaire</button>
            <button className={`seg-btn ${sort === 'age' ? 'active' : ''}`} onClick={() => setSort('age')}>Âge</button>
          </div>
        </div>

        {seniors.length === 0 ? (
          <div className="empty">Aucun athlète professionnel sous contrat.</div>
        ) : (
          <div className="contract-list">
            {sorted.map((a: any) => {
              const fee = a.retentionFee || Math.round(a.value * team.retentionRate);
              const isBusy = busy === 'ret-' + a.id || busy === 'rel-' + a.id || busy === 'ret-all';
              return (
                <div key={a.id} className={`contract-row ${isOffseason && !a.retained ? 'undecided' : ''}`}>
                  <OverallBadge value={a.overall} small />
                  <div className="contract-main">
                    <div>
                      <span className="flag">{a.flag}</span> <strong>{a.name}</strong>
                      <span className="muted small"> · {a.age} ans · {a.seasonPoints} pts</span>
                      {a.foreign && <span className="tag tag-amber tiny">Étranger</span>}
                    </div>
                    <div className="contract-meta muted small">
                      Valeur {euro(a.value)} · Salaire {euro(a.salary)}/mois · Forme {Math.round(a.form)} · Fatigue {Math.round(a.fatigue)}
                    </div>
                  </div>
                  <div className="contract-condition">
                    <span className="muted tiny">Conservation</span>
                    <strong>{euro(fee)}</strong>
                  </div>
                  {isOffseason ? (
                    <div className="contract-actions">
                      {a.retained ? (
                        <>
                          <span className="tag tag-green">Conservé ✓</span>
                          <button className="btn btn-sm btn-ghost" disabled={isBusy} onClick={() => release(a)}>Libérer</button>
                        </>
                      ) : (
                        <>
                          <button className="btn btn-sm btn-primary" disabled={isBusy || team.budget < fee} onClick={() => retain(a)} title={team.budget < fee ? 'Budget insuffisant' : ''}>
                            Conserver
                          </button>
                          <button className="btn btn-sm btn-secondary" disabled={isBusy} onClick={() => release(a)}>Libérer</button>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="contract-actions">
                      <span className="muted small">Décision à l’intersaison</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
