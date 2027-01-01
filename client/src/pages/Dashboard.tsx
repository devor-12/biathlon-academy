import { euro, euroShort, RACE_ICONS, RACE_NAMES, relTime, TACTIC_LABEL, TACTICS } from '../util';
import { StatusBadge } from '../ui';
import RaceActions from './RaceActions';

export default function Dashboard({ ctx }: { ctx: any }) {
  const { state, user, meta, advance, busy, openLive } = ctx;
  const { game, team, events, roster, news, offers, sponsors, academy } = state;
  if (!team) return null;
  const seniors = roster.filter((a: any) => !a.academy);
  const salaryMass = seniors.reduce((s: number, a: any) => s + a.salary, 0);
  const currentEvent = events.find((e: any) => e.isCurrent);
  const myStanding = state.league?.standings?.find((s: any) => s.teamId === team.id);
  const seasonLen = events.length;
  const currentEventNumber = game.phase === 'season' ? game.currentEvent + 1 : game.currentEvent;
  const undecided = seniors.filter((a: any) => !a.retained).length;
  const unsignedSponsor = (sponsors || []).some((s: any) => s.signed === 0);
  const incoming = offers?.incoming?.length || 0;
  const salaryEvents: number[] = state.meta?.salaryMonthsEvents || meta.salaryMonthsEvents || [];
  const isOwner = game.isOwner;

  return (
    <div className="dashboard">
      {team.finances?.fundingGap > 0 && game.phase !== 'season' && <div className="alert alert-warn">
        Financement à trouver : <strong>{euro(team.finances.fundingGap)}</strong> pour renouveler les contrats et garder la réserve du premier mois. Vendez des coureurs ou réduisez la masse salariale avant la reprise.
      </div>}
      <div className="dash-grid">
        <div className="stat-card">
          <span className="stat-card-label">Budget du club</span>
          <strong className={`stat-card-value ${team.budget < 0 ? 'neg' : ''}`}>{euro(team.budget)}</strong>
          <span className="stat-card-sub">
            Masse salariale : {euroShort(salaryMass)}/mois · Fonctionnement : {euroShort(team.finances?.weeklyOperatingCost || 0)}/semaine · versée après les étapes {salaryEvents.map((i: number) => i + 1).join(', ')}
          </span>
          <div className="stat-card-foot">
            {team.sponsor ? <>🤝 {team.sponsor.name}</> : <span className="warn">Aucun sponsor signé</span>}
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-card-label">Classement — {team.rules.label} {team.flag}</span>
          <strong className="stat-card-value">
            {myStanding ? `${myStanding.rank}e` : '—'} <small>/ 20</small>
          </strong>
          <span className="stat-card-sub">{myStanding ? `${myStanding.points} pts · ${myStanding.played} courses jouées` : 'Aucune course jouée'}</span>
          <div className="stat-card-foot">Objectif : top 3 = montée · bottom 3 = descente</div>
        </div>
        <div className="stat-card">
          <span className="stat-card-label">Effectif professionnel</span>
          <strong className={`stat-card-value ${team.rosterOk ? '' : 'neg'}`}>
            {team.rosterCount} <small>/ {team.rules.min}–{team.rules.max}</small>
          </strong>
          <span className="stat-card-sub">
            {team.rosterCount < team.rules.min
              ? `Il manque ${team.rules.min - team.rosterCount} athlète(s)`
              : team.rosterCount > team.rules.max
                ? `Effectif trop grand de ${team.rosterCount - team.rules.max}`
                : 'Effectif conforme'}
            {' · '}Étrangers {team.foreignCount}/{team.foreignMax}
          </span>
          <div className="stat-card-foot">
            {team.rules.starters} titulaires par course (hors relais) · {academy?.level > 0 ? `Academy niv. ${academy.level} (${academy.count}/${academy.capacity})` : 'Pas d’academy'}
          </div>
        </div>
        <div className="stat-card">
          <span className="stat-card-label">Saison {game.season} — {game.phase === 'season' ? 'En cours' : game.phase === 'preseason' ? 'Pré-saison' : 'Intersaison'}</span>
          <strong className="stat-card-value">
            {game.phase === 'season' && currentEvent ? currentEvent.name : game.phase === 'preseason' ? 'Prêt ?' : 'Bilan & mercato'}
          </strong>
          <span className="stat-card-sub">
            {game.phase === 'season' && currentEvent
              ? `Étape ${currentEvent.index + 1}/${seasonLen} · ${currentEvent.hostFlag} ${currentEvent.name} · ${currentEvent.categoryName || ''} · ${currentEvent.races.map((r: any) => RACE_NAMES[r.type]).join(' + ')}`
              : game.phase === 'offseason'
                ? 'Conservez vos athlètes, signez un sponsor et renforcez l’équipe.'
                : 'Signez votre sponsor, ajustez l’effectif et lancez la saison.'}
          </span>
          <div className="stat-card-foot">
            {game.phase === 'preseason' ? `${team.budget >= 0 ? 'Trésorerie positive' : 'Trésorerie négative'}` : `Dernière étape jouée : ${Math.min(currentEventNumber, seasonLen)}/${seasonLen}`}
          </div>
        </div>
      </div>

      {(incoming > 0 || (game.phase === 'offseason' && (undecided > 0 || unsignedSponsor))) && (
        <div className="dash-alerts">
          {incoming > 0 && (
            <div className="alert alert-info clickable" onClick={() => ctx.setTab('market')}>
              💰 {incoming} offre{incoming > 1 ? 's' : ''} de transfert en attente pour vos athlètes — <u>répondre dans Transferts</u>
            </div>
          )}
          {game.phase === 'offseason' && undecided > 0 && (
            <div className="alert alert-warn clickable" onClick={() => ctx.setTab('contracts')}>
              ✍️ {undecided} athlète{undecided > 1 ? 's' : ''} non conservé{undecided > 1 ? 's' : ''} : {undecided > 1 ? 'ils seront libérés' : 'il sera libéré'} au début de la saison — <u>gérer les contrats</u>
            </div>
          )}
          {game.phase === 'offseason' && unsignedSponsor && (
            <div className="alert alert-warn clickable" onClick={() => ctx.setTab('contracts')}>
              🤝 Des offres de sponsors attendent votre signature — <u>choisir un sponsor</u>
            </div>
          )}
        </div>
      )}

      <div className="dash-main">
        <section className="panel">
          {game.phase === 'season' && currentEvent && (
            <>
              <div className="panel-head">
                <div>
                  <h3>
                    <span className="panel-eyebrow">Étape {currentEvent.index + 1}/{seasonLen} · {currentEvent.categoryName || 'Étape'} · points ×{currentEvent.pointsMultiplier || 1}</span>
                    {currentEvent.rest ? '🛌 Récupération' : `${currentEvent.hostFlag || ''} ${currentEvent.name} — ${currentEvent.kindName}`} {currentEvent.dateLabel ? `· ${currentEvent.dateLabel}` : ''}
                  </h3>
                  <p className="muted small">
                    {currentEvent.rest ? 'Ce créneau est réservé aux Mondiaux. Votre équipe reste au club pour récupérer.' : 'Inscrivez vos athlètes à l’étape, composez vos alignements, puis courez les courses en direct ou simulez-les.'}
                  </p>
                </div>
                <div className="row gap wrap">
                  {currentEvent.registration && !currentEvent.registration.locked && (
                    <button className="btn btn-secondary" onClick={() => ctx.openRegistration(currentEvent)}>
                      📝 {currentEvent.registration.registered ? `Inscription (${currentEvent.registration.athleteIds.length})` : 'Inscrire l’équipe'}
                    </button>
                  )}
                  {isOwner && (
                    <button className="btn btn-primary btn-lg" onClick={() => advance('simulateEvent')} disabled={!!busy}>
                      {busy === 'simulateEvent'
                        ? (currentEvent.done ? 'Passage à l’étape suivante…' : 'Simulation en cours…')
                        : (currentEvent.rest ? '⏭️ Avancer le calendrier' : currentEvent.done
                          ? (currentEvent.index + 1 >= seasonLen ? '🏁 Clôturer la saison' : '⏭️ Passer à l’étape suivante')
                          : '⏭️ Simuler l’étape')}
                    </button>
                  )}
                </div>
              </div>
              {!currentEvent.rest && currentEvent.registration && !currentEvent.registration.registered && (
                <div className="alert alert-warn">
                  ⚠️ Votre équipe n’est pas inscrite à cette étape : vos athlètes ne participeront à aucune course.
                  {!currentEvent.registration.locked && <> <button className="btn btn-sm btn-secondary" onClick={() => ctx.openRegistration(currentEvent)}>📝 Inscrire mes athlètes</button></>}
                </div>
              )}
              {currentEvent.registration?.registered && (
                <div className="cal-reg-line muted small">
                  👥 Athlètes inscrits à l’étape ({currentEvent.registration.athleteIds.length}/{currentEvent.registration.maxAthletes}) :{' '}
                  {currentEvent.registration.athleteIds.map((id: string) => seniors.find((a: any) => a.id === id)?.name).filter(Boolean).join(', ') || '—'}
                  {!currentEvent.registration.locked && <> · <button className="link-btn" onClick={() => ctx.openRegistration(currentEvent)}>modifier l’inscription</button></>}
                </div>
              )}
              {!isOwner && (
                <div className="alert alert-info">
                  ⏳ Le créateur de la partie lance l’avancement de l’étape. Vous pouvez déjà courir vos courses en direct ou les simuler.
                </div>
              )}
              <div className="race-cards">
                {currentEvent.races.map((race: any) => {
                  const lineup = race.lineup?.athleteIds || [];
                  const names = lineup.map((id: string) => seniors.find((a: any) => a.id === id)?.name).filter(Boolean);
                  return (
                    <div key={race.id} className={`race-card status-${race.status}`}>
                      <div className="race-card-head">
                        <span className="race-icon">{RACE_ICONS[race.type]}</span>
                        <div>
                          <strong>{race.typeName}</strong>
                          <div className="muted small">{race.description}</div>
                        </div>
                        <StatusBadge status={race.status} />
                      </div>
                      <div className="race-card-info">
                        {race.raceDate && <span>📅 {race.dateLabel}</span>}
                        <span>🏔️ {race.courseInfo.kindName}</span>
                        <span>💨 {race.courseInfo.wind.label} {race.courseInfo.wind.speed} m/s</span>
                        <span>🌡️ {race.courseInfo.temp} °C</span>
                        <span>⚖️ points ×{race.weight}</span>
                      </div>
                      {race.status === 'finished' ? (
                        race.results?.mine ? (
                          <div className="race-card-result">
                            {race.type === 'relay' ? (
                              <>Relais : <strong>{race.results.mine.rank}e</strong> · {race.results.mine.points} pts · +{euro(race.results.mine.prize)}</>
                            ) : (
                              <>Équipe : <strong>{race.results.mine.teamRank}e</strong> · {race.results.mine.points} pts · +{euro(race.results.mine.prize)}</>
                            )}
                          </div>
                        ) : null
                      ) : race.type === 'mass' ? (
                        <div className="race-card-lineup ok">
                          🔥 Mass Start : les 30 meilleurs skieurs de l’étape sont qualifiés automatiquement{currentEvent.registration && !currentEvent.registration.registered ? ' (votre équipe doit être inscrite à l’étape)' : ''}.
                        </div>
                      ) : (
                        <div className={`race-card-lineup ${lineup.length ? 'ok' : 'warn'}`}>
                          {lineup.length ? (
                            <>
                              {lineup.length} aligné{lineup.length > 1 ? 's' : ''} · {TACTIC_LABEL[race.lineup.tactic] || TACTICS[1].label} : <span className="muted">{names.join(', ') || '—'}</span>
                            </>
                          ) : (
                            <>Aucun alignement enregistré — la sélection automatique sera utilisée si vous ne composez pas.</>
                          )}
                        </div>
                      )}
                      <div className="race-card-actions">
                        <RaceActions race={race} ctx={ctx} />
                        {race.status === 'pending' && (
                          <button className="btn btn-sm btn-ghost" onClick={() => ctx.openLineup(race)}>Voir la composition</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {currentEvent.done && (
                <div className="alert alert-ok alert-advance">
                  <span>
                    ✅ Toutes les courses de cette étape sont terminées.{' '}
                    {isOwner
                      ? 'L’étape suivante se charge automatiquement ; vous pouvez aussi forcer le passage.'
                      : 'L’étape suivante se chargera automatiquement.'}
                  </span>
                  {isOwner && (
                    <button className="btn btn-primary" onClick={() => advance('simulateEvent')} disabled={!!busy}>
                      {busy === 'simulateEvent'
                        ? 'Passage à l’étape suivante…'
                        : (currentEvent.index + 1 >= seasonLen
                          ? '🏁 Clôturer la saison'
                          : `⏭️ Passer à l’étape ${currentEvent.index + 2}`)}
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {game.phase === 'preseason' && (
            <>
              <div className="panel-head">
                <div>
                  <h3><span className="panel-eyebrow">Pré-saison · Saison 1</span>Préparez votre club avant le coup d’envoi</h3>
                  <p className="muted small">
                    Signez un sponsor, recrutez ou vendez des athlètes, construisez l’academy et améliorez vos infrastructures.
                    La saison compte 24 étapes classiques et 8 créneaux Mondiaux/repos sur 16 semaines. La première se déroulera à {events[0]?.hostFlag} {events[0]?.name} ({events[0]?.kindName}, {events[0]?.categoryName || 'catégorie'}).
                    Vous pourrez inscrire vos athlètes dès l’ouverture.
                  </p>
                </div>
                {isOwner && (
                  <button className="btn btn-primary btn-lg" onClick={() => advance('startSeason')} disabled={!!busy}>
                    {busy === 'startSeason' ? 'Démarrage…' : '🚀 Démarrer la saison 1'}
                  </button>
                )}
              </div>
              {!isOwner && <div className="alert alert-info">⏳ En attente du créateur de la partie pour démarrer la saison.</div>}
              <div className="checklist">
                <div className={`check-item ${team.rosterOk ? 'ok' : 'bad'}`}>
                  <span>{team.rosterOk ? '✅' : '❌'}</span>
                  <div>
                    <strong>Effectif</strong>
                    <div className="small muted">{team.rosterOk ? `${team.rosterCount} athlètes (${team.rules.min}–${team.rules.max} requis en ${team.rules.label}), ${team.foreignCount}/${team.foreignMax} étrangers.` : team.rosterMsg}</div>
                  </div>
                </div>
                <div className={`check-item ${team.sponsor ? 'ok' : 'warn'}`}>
                  <span>{team.sponsor ? '✅' : '⚠️'}</span>
                  <div>
                    <strong>Sponsor</strong>
                    <div className="small muted">{team.sponsor ? `${team.sponsor.name} — ${euro(team.sponsor.fixed)} fixes + primes.` : 'Aucun sponsor signé : le meilleur contrat disponible sera signé automatiquement au démarrage.'}</div>
                  </div>
                </div>
                <div className="check-item">
                  <span>🧭</span>
                  <div>
                    <strong>Calendrier</strong>
                    <div className="small muted">{seasonLen} créneaux sur 16 semaines, dont 24 étapes classiques en 3 catégories (×3, ×2, ×1 points) : 4 courses individuelles + relais en cat. 1, 3 courses + relais en cat. 2, 2 courses sans relais en cat. 3. Le Mass Start clôture les courses individuelles avec les 30 meilleurs de l’étape.</div>
                  </div>
                </div>
              </div>
              <div className="row gap wrap mt">
                <button className="btn btn-secondary" onClick={() => ctx.setTab('contracts')}>🤝 Sponsors & contrats</button>
                <button className="btn btn-secondary" onClick={() => ctx.setTab('market')}>🔁 Marché des transferts</button>
                <button className="btn btn-secondary" onClick={() => ctx.setTab('facilities')}>🏗️ Infrastructures & Academy</button>
                <button className="btn btn-secondary" onClick={() => ctx.setTab('roster')}>👥 Effectif</button>
              </div>
            </>
          )}

          {game.phase === 'offseason' && (
            <>
              <div className="panel-head">
                <div>
                  <h3><span className="panel-eyebrow">Intersaison · Bilan de la saison {game.season}</span>Construisez l’équipe de la saison {game.season + 1}</h3>
                  <p className="muted small">
                    Les montées et descentes ont été appliquées. Conservez vos athlètes (prime de {Math.round(team.retentionRate * 100)} % de leur valeur),
                    répondez aux offres de transfert, signez un sponsor et complétez votre effectif selon les règles de votre division.
                  </p>
                </div>
                {isOwner && (
                  <button className="btn btn-primary btn-lg" onClick={() => advance('startSeason')} disabled={!!busy}>
                    {busy === 'startSeason' ? 'Démarrage…' : `🚀 Démarrer la saison ${game.season + 1}`}
                  </button>
                )}
              </div>
              {!isOwner && <div className="alert alert-info">⏳ En attente du créateur de la partie pour démarrer la saison suivante.</div>}
              <div className="checklist">
                <div className={`check-item ${team.rosterOk ? 'ok' : 'bad'}`}>
                  <span>{team.rosterOk ? '✅' : '❌'}</span>
                  <div>
                    <strong>Effectif pour la saison suivante</strong>
                    <div className="small muted">{team.rosterOk ? `${team.rosterCount} athlètes (${team.rules.min}–${team.rules.max} requis en ${team.rules.label}), ${team.foreignCount}/${team.foreignMax} étrangers.` : `${team.rosterMsg} Les athlètes non conservés seront libérés au démarrage.`}</div>
                  </div>
                </div>
                <div className="check-item">
                  <span>✍️</span>
                  <div>
                    <strong>Conservation : {seniors.length - undecided}/{seniors.length}</strong>
                    <div className="small muted">
                      {undecided > 0 ? `${undecided} athlète(s) sans décision : ils seront libérés au démarrage de la saison.` : 'Tous vos athlètes sont conservés (ou l’effectif a été ajusté).'}
                    </div>
                  </div>
                </div>
                <div className={`check-item ${team.sponsor ? 'ok' : 'warn'}`}>
                  <span>{team.sponsor ? '✅' : '⚠️'}</span>
                  <div>
                    <strong>Sponsor saison {game.season + 1}</strong>
                    <div className="small muted">{team.sponsor ? `${team.sponsor.name} — ${euro(team.sponsor.fixed)} fixes.` : 'Choisissez une offre : sinon la meilleure sera signée automatiquement.'}</div>
                  </div>
                </div>
              </div>
              <div className="row gap wrap mt">
                <button className="btn btn-secondary" onClick={() => ctx.setTab('contracts')}>🤝 Sponsors & conservation</button>
                <button className="btn btn-secondary" onClick={() => ctx.setTab('market')}>🔁 Marché des transferts</button>
                <button className="btn btn-secondary" onClick={() => ctx.setTab('facilities')}>🏗️ Infrastructures & Academy</button>
              </div>
            </>
          )}
        </section>

        <aside className="panel news-panel">
          <div className="panel-head">
            <h3>📰 Actualités du club</h3>
          </div>
          {news.length === 0 ? (
            <div className="empty">Aucune actualité pour l’instant. Les résultats de vos courses apparaîtront ici.</div>
          ) : (
            <div className="news-list">
              {news.slice(0, 14).map((n: any) => (
                <div key={n.id} className="news-item">
                  <p>{n.message}</p>
                  <span className="muted small">{relTime(n.created_at)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="tips">
            <h4>💡 Le saviez-vous ?</h4>
            <ul>
              <li>Chaque athlète a un <strong>âge d’or</strong> et un <strong>âge de déclin</strong> cachés : au-delà, il ne progresse plus et régresse.</li>
              <li>Un coureur aligné sur son <strong>format préféré</strong> gagne +2 dans toutes ses caractéristiques pures et +5 de confiance. Sur son <strong>site préféré</strong> (lieu de course), il gagne +2 dans la caractéristique du terrain, +3 de confiance et du moral après la course.</li>
              <li>Le <strong>moral</strong> dépend de la personnalité, des résultats, des sites préférés et du temps de jeu par rapport au <strong>statut</strong> de l’athlète (meneur, cadre, rotation, espoir).</li>
              <li>Chaque athlète a un <strong>plan d’entraînement individuel</strong> (onglet Entraînement) : intensité et axe de travail pilotent sa progression et sa récupération, en plus des infrastructures du club.</li>
              <li>Maximum <strong>2 coureurs étrangers</strong> par club, dans tous les pays.</li>
              <li>En course en direct, sélectionnez n’importe quel athlète pour voir sa fiche et le suivre en caméra rapprochée. Pour vos athlètes : un <strong>curseur d’effort</strong> en sprint/individuel, et deux curseurs <strong>min/max</strong> en poursuite, mass start et relais pour rester dans les skis du skieur devant.</li>
              <li>Rester dans l’aspiration d’un skieur devant (moins de 25 m) réduit la dépense d’énergie et protège du vent de face ; l’effet dépend de la caractéristique <strong>aspiration</strong>.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
