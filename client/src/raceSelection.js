export function pickRaceAthlete(raycaster, groups) {
  for (const hit of raycaster.intersectObjects(groups, true)) {
    let object = hit.object, key = null, visible = true;
    while (object) {
      if (!object.visible) visible = false;
      if (object.userData.raceAthleteKey) key = object.userData.raceAthleteKey;
      object = object.parent;
    }
    if (visible && key) return key;
  }
  return null;
}

// Les rangs aux pointages changent, l'ordre de départ reste stable.
export function orderChronoBoard(rows, customOrder = []) {
  const positions = new Map(customOrder.map((key, index) => [key, index]));
  return [...rows].sort((a, b) =>
    (positions.get(a.key) ?? Infinity) - (positions.get(b.key) ?? Infinity)
    || (a.meta.startAt ?? 0) - (b.meta.startAt ?? 0)
    || (a.meta.bib ?? Infinity) - (b.meta.bib ?? Infinity)
    || a.key.localeCompare(b.key));
}

export function moveRaceAthlete(keys, key, targetKey) {
  if (key === targetKey || !keys.includes(key) || !keys.includes(targetKey)) return keys;
  const reordered = keys.filter((entry) => entry !== key);
  // Déplacement vers la position d'origine de la cible, dans les deux sens.
  reordered.splice(keys.indexOf(targetKey), 0, key);
  return reordered;
}
