// Intégrer la distance à chaque image : une durée fixée à l'entrée de la
// boucle ne suivrait pas les changements de vitesse de diffusion.
export function advancePenaltyAnimation(visual, now, playbackSpeed, liveRate) {
  const elapsed = visual.lastAt == null ? 0 : Math.max(0, now - visual.lastAt) / 1000;
  visual.lastAt = now;
  const speed = Math.max(1, Number(playbackSpeed) || 1);
  const pace = visual.pace > 0 ? visual.pace : 4.8;
  visual.done = Math.min(visual.total, visual.done + elapsed * pace * liveRate * speed);
  return visual.total > 0 ? visual.done / visual.total : 1;
}
