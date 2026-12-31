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
