// La distance d'un relayeur est globale, y compris avant son départ. Ramener
// les informations affichées à son seul relais, sans compter les suivants.
export function raceProgress(course, row) {
  const relay = course.type === 'relay';
  const length = relay ? course.legLen || course.total / (course.legs || 4) : course.total;
  const lapLength = course.total / (course.lapCount || 1);
  const leg = relay ? row?.meta?.leg ?? row?.leg ?? 0 : 0;
  const distance = Math.max(0, Math.min(length, (row?.dist || 0) - leg * length));
  const remaining = Math.max(0, length - distance);
  const laps = Math.max(1, Math.round(length / lapLength));
  const lap = Math.max(1, Math.min(laps, Math.floor(distance / lapLength) + 1));
  return { length, distance, remaining, laps, lap, finalKilometre: !!row?.started && !(row.flags & 6) && remaining > 0 && remaining < 1000 };
}
