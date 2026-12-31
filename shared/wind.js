const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const normalize = (degrees) => ((degrees % 360) + 360) % 360;
const round = (x) => Math.round(x * 100) / 100;

// Convention météo : direction de PROVENANCE, 0° = nord (-Z), 90° = est (+X).
export function relativeWind(wind, heading) {
  const rad = normalize(wind?.dir || 0) * Math.PI / 180;
  const x = Math.sin(rad) * (wind?.speed || 0), z = -Math.cos(rad) * (wind?.speed || 0);
  const length = Math.hypot(...heading) || 1;
  const head = (x * heading[0] + z * heading[1]) / length;
  const right = (z * heading[0] - x * heading[1]) / length;
  const cross = Math.abs(right);
  return { head, cross, right, angle: Math.atan2(right, head) * 180 / Math.PI,
    label: Math.hypot(head, cross) < 0.1 ? 'Vent calme' : Math.abs(head) >= cross
      ? head >= 0 ? 'Vent de face' : 'Vent de dos' : right > 0 ? 'Vent de droite' : 'Vent de gauche' };
}

// Gain de l'abri dans les skis : renforcé de face, réduit de dos et par vent
// latéral (la formation reste dans l'axe de la piste, sans éventail).
export function draftingWindFactor({ head, cross }) {
  return clamp((1 + Math.max(0, head) * 0.12) / (1 + Math.max(0, -head) * 0.18 + cross * 0.12), 0.2, 2.2);
}

export function describeWind(wind) {
  const dir = normalize(wind?.dir || 0), speed = Math.max(0, wind?.speed || 0);
  const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(dir / 45) % 8];
  return { dir: normalize(round(dir)), speed: round(speed), cardinal, label: speed < 0.1 ? 'Vent calme' : `Vent ${cardinal}` };
}

// Champ commun à tous les athlètes, déterministe et continu. Aucun tirage dans
// la boucle de simulation : changer le pas de temps ne change pas la météo.
export function createWindField(wind = {}, seed = '') {
  let hash = 2166136261;
  for (const c of `${seed}:${wind.dir}:${wind.speed}`) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  const p = (hash % 6283) / 1000, q = ((hash >>> 12) % 6283) / 1000;
  const baseSpeed = Math.max(0, wind.speed || 0), baseDir = wind.dir || 0;
  return (time) => {
    const t = Math.max(0, time);
    if (wind.variable === false) return { speed: baseSpeed, dir: normalize(baseDir) };
    const variation = 1 + 0.4 * (Math.sin(t / 115 + p) - Math.sin(p)) + 0.2 * (Math.sin(t / 23 + q) - Math.sin(q));
    return {
      speed: clamp(baseSpeed * clamp(variation, 0.08, 1.9), 0, 14),
      dir: normalize(baseDir + 65 * (Math.sin(t / 170 + p) - Math.sin(p)) + 28 * (Math.sin(t / 61 + q) - Math.sin(q))),
    };
  };
}

export function shootingWindPenalty(wind, direction, precision, prone) {
  const { head, cross } = relativeWind(wind, direction);
  return cross * (prone ? 0.014 : 0.024) * clamp(1.25 - precision / 180, 0.35, 1.2) + Math.abs(head) * (prone ? 0.004 : 0.007);
}
