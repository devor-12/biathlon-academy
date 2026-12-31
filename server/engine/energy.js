import { clamp } from './rng.js';

export const SHORT_ENERGY_THRESHOLD = 0.7;

// Points d'énergie par seconde simulée : récupération linéaire et coût exponentiel.
export function shortEnergyRate(effort, grade = 0) {
  const intensity = clamp(effort, 0, 1);
  const descent = clamp(-grade, 0, 12);
  const climb = clamp(grade, 0, 12);
  // +4 points de seuil par % de descente, jusqu'à 92 % d'effort. Le bonus
  // accélère aussi la recharge à effort égal ; 100 % reste toujours coûteux.
  const threshold = SHORT_ENERGY_THRESHOLD + Math.min(0.22, descent * 0.04);
  if (intensity <= threshold) return (threshold - intensity) * 4 * (1 + descent * 0.18);
  const drain = 0.16 * Math.expm1(3.2 * (intensity - threshold) / 0.3);
  // Au-delà de 70 %, chaque point de montée augmente encore le coût.
  return -drain * Math.exp(climb * 0.25);
}

// Valeur signée : un coût négatif rend de l'énergie longue en descente.
export function downhillLongEnergyDrain(drain, effort, grade = 0) {
  const descent = clamp(-grade, 0, 12);
  return drain * Math.exp(-descent * 0.55) - descent * 0.008 * (1 - clamp(effort, 0, 1));
}

export function advanceShortEnergy(energy, effort, seconds, shooting = false, grade = 0) {
  const value = clamp(energy, 0, 100);
  const rate = shooting ? 5 : shortEnergyRate(effort, grade);
  if (rate <= 0) return clamp(value + rate * seconds, 0, 100);
  // Sous 50 %, la remontée est deux fois plus lente, même au pas de tir.
  const belowTime = value < 50 ? Math.min(seconds, (50 - value) / (rate * 0.5)) : 0;
  return clamp(value + belowTime * rate * 0.5 + (seconds - belowTime) * rate, 0, 100);
}

export function shortEnergyAccuracyPenalty(energy) {
  return 0.22 * Math.pow(1 - clamp(energy, 0, 100) / 100, 1.4);
}
