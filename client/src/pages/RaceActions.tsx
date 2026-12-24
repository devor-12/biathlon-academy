export default function RaceActions({ race, ctx, size = 'sm' }: { race: any; ctx: any; size?: string }) {
  if (race.status === 'finished') {
    return (
      <button className={`btn btn-${size} btn-secondary`} onClick={() => ctx.openResult(race)}>
        📊 Résultat
      </button>
    );
  }
  if (race.status === 'live') {
    return (
      <button className={`btn btn-${size} btn-live`} onClick={() => ctx.openLive(race.id)}>
        🔴 Regarder en direct
      </button>
    );
  }
  return (
    <div className="row gap-sm wrap">
      {race.type !== 'mass' && (
        <button className={`btn btn-${size} btn-secondary`} onClick={() => ctx.openLineup(race)}>
          📝 Composer
        </button>
      )}
      {race.type === 'mass' && (
        <button className={`btn btn-${size} btn-secondary`} onClick={() => ctx.openLineup(race)} title="Le mass start rassemble automatiquement les 30 meilleurs de l’étape">
          ℹ️ Mass Start auto
        </button>
      )}
      <button className={`btn btn-${size} btn-live`} onClick={() => ctx.openLive(race.id)}>
        ▶ Courir en direct
      </button>
      <button className={`btn btn-${size} btn-ghost`} onClick={() => ctx.simulateRace(race.id)} title="Simuler cette course instantanément avec votre alignement">
        ⏩ Simuler
      </button>
    </div>
  );
}
