// Horloge des animations de course : une pause n'ajoute aucun temps à la reprise.
export function createRacePresentationClock(readTime = () => performance.now()) {
  let pauseStart = null;
  let pausedDuration = 0;
  return {
    now() { return (pauseStart ?? readTime()) - pausedDuration; },
    setPaused(paused) {
      if (paused && pauseStart === null) pauseStart = readTime();
      else if (!paused && pauseStart !== null) {
        pausedDuration += readTime() - pauseStart;
        pauseStart = null;
      }
    },
  };
}
