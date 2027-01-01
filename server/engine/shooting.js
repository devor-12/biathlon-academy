import { clamp } from './rng.js';
import { MAX_ATHLETE_RATING } from './data.js';
import { shortEnergyAccuracyPenalty } from './energy.js';
import { shootingWindPenalty } from '../../shared/wind.js';

// Curseur visible 1..10. Le protocole existant conserve ses valeurs 10..100.
export function shootingDurationFactor(cursor) {
  const value = clamp(cursor, 1, 10);
  return value <= 5 ? 1 + (5 - value) * .5 : 1 - (value - 5) * .1;
}

export function shootingTiming(speed, cursor) {
  const deficit = 100 - clamp(speed, 0, MAX_ATHLETE_RATING);
  const factor = shootingDurationFactor(cursor);
  return { setup: (8 + deficit * .1) * factor,
    exit: (5 + deficit * .1) * factor,
    interval: (1 + deficit * .15) * factor };
}

export function shootingAccuracy(precision, windSpeed, cursor, shortEnergy = 100) {
  const value = clamp(cursor, 1, 10);
  const adjustment = value > 5 ? -(value - 5) * .03 : (5 - value) * .02;
  return clamp(clamp(precision, 0, MAX_ATHLETE_RATING) / 100 - shootingWindPenalty({ speed: windSpeed })
    + adjustment - shortEnergyAccuracyPenalty(shortEnergy), 0, 1);
}
