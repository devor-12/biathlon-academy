import { clamp } from './rng.js';

export const SHORT_ENERGY_THRESHOLD = 0.7;

// Points d'énergie par seconde simulée : récupération linéaire et coût exponentiel.
export function shortEnergyRate(effort) {
  const intensity = clamp(effort, 0, 1);
  if (intensity <= SHORT_ENERGY_THRESHOLD) return (SHORT_ENERGY_THRESHOLD - intensity) * 4;
  return -0.16 * Math.expm1(3.2 * (intensity - SHORT_ENERGY_THRESHOLD) / 0.3);
}

export function advanceShortEnergy(energy, effort, seconds, shooting = false) {
  const value = clamp(energy, 0, 100);
  const rate = shooting ? 5 : shortEnergyRate(effort);
  if (rate <= 0) return clamp(value + rate * seconds, 0, 100);
  // Sous 50 %, la remontée est deux fois plus lente, même au pas de tir.
  const belowTime = value < 50 ? Math.min(seconds, (50 - value) / (rate * 0.5)) : 0;
  return clamp(value + belowTime * rate * 0.5 + (seconds - belowTime) * rate, 0, 100);
}

export function shortEnergyAccuracyPenalty(energy) {
  return 0.22 * Math.pow(1 - clamp(energy, 0, 100) / 100, 1.4);
}
