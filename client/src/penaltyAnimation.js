// Intégrer la distance à chaque image : une durée fixée à l'entrée de la
// boucle ne suivrait pas les changements de vitesse de diffusion.
export function advancePenaltyAnimation(visual, now, playbackSpeed, liveRate) {
  const elapsed = visual.lastAt == null ? 0 : Math.max(0, now - visual.lastAt) / 1000;
  visual.lastAt = now;
  const speed = Math.max(1, Number(playbackSpeed) || 1);
  const pace = visual.pace > 0 ? visual.pace : 4.8;
  if (visual.serverDone != null) {
    // Interpoler vers les mètres autoritaires, sans les dépasser. Prédire la
    // position à ×16 faisait prendre de l'avance à l'image, puis immobilisait
    // l'athlète le temps que le serveur la rattrape après un ralentissement.
    visual.done = Math.min(visual.total, visual.serverDone, visual.done + elapsed * pace * liveRate * speed);
  } else {
    visual.done = Math.min(visual.total, visual.done + elapsed * pace * liveRate * speed);
  }
  return visual.total > 0 ? visual.done / visual.total : 1;
}

// Les mètres restants du serveur recalent l'animation après une accélération,
// une reconnexion ou un tir dont l'animation s'est terminée après la simulation.
export function syncPenaltyAnimation(visual, { inPenalty, remaining, total, pace, t }, now) {
  if (!inPenalty || !(total > 0) || t === visual.serverT) return;
  const firstSync = visual.serverT == null;
  visual.serverT = t;
  visual.total = total;
  visual.serverDone = Math.max(visual.serverDone || 0, total - remaining);
  if (firstSync) {
    if (now != null) visual.lastAt = now;
    visual.done = Math.max(visual.done, visual.serverDone);
  }
  if (pace > 0) visual.pace = pace;
}

// Les accès au pas de tir utilisent aussi une durée à ×1, consommée selon
// la vitesse courante, plutôt qu'une heure de fin figée à leur entrée.
export function advanceRaceAccess(visual, now, playbackSpeed) {
  const elapsed = visual.lastAt == null ? 0 : Math.max(0, now - visual.lastAt);
  visual.lastAt = now;
  visual.elapsed = Math.min(visual.duration, (visual.elapsed || 0) + elapsed * Math.max(1, Number(playbackSpeed) || 1));
  return visual.duration > 0 ? visual.elapsed / visual.duration : 1;
}
