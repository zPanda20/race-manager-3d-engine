/** Filling a grid: AI pre-race calls from a driver's ratings, and seeded draws. */
import { createRng } from '../../math/rng.ts';
import type { DriverDef, Entry } from '../../sim/types.ts';
import type { Track } from '../../track/track.ts';
import { RALLYCROSS_CONFIG, type RallyWeather, type TyreCall } from './config.ts';
import type { JokerPlan, RallyCalls, RallyRatings } from './index.ts';

/** What the teams know when they pick tyres. */
export interface TrackConditions {
  weather: RallyWeather;
  /** See dirtShare(). */
  dirt: number;
}

/** Share of the lap that isn't asphalt (0..1). */
export function dirtShare(track: Track): number {
  const n = Math.floor(track.lapLength);
  let loose = 0;
  for (let s = 0; s < n; s++) if (track.surfaceAt('main', s) !== 'asphalt') loose++;
  return loose / n;
}

/** The tyres most engineers would fit. On a damp track it depends on how much of the lap is dirt. */
export function usualTyres(weather: RallyWeather, dirt: number, wetFrom = RALLYCROSS_CONFIG.dampWetTyresFrom): TyreCall {
  if (weather === 'damp') return dirt > wetFrom ? 'wet' : 'dry';
  return weather;
}

/**
 * AI pre-race calls from personality: hot-heads go early on the joker, drive
 * elbows-out and go for big launches; cool heads wait and keep it clean.
 * Tyres follow the weather. On a damp track the best choice depends on how much
 * of the lap is dirt, and teams misjudge that a little, so a close call splits the grid.
 */
export function aiCalls(driver: DriverDef, rng: () => number, on: TrackConditions = { weather: 'dry', dirt: 0 }): RallyCalls {
  const r = driver.ratings as RallyRatings;
  const w: [JokerPlan, number][] = [
    ['early', 0.15 + (r.aggression / 100) * 0.35],
    ['mid', 0.3],
    ['late', 0.1 + (r.consistency / 100) * 0.3],
    ['reactive', 0.1 + (r.racecraft / 100) * 0.4],
  ];
  const total = w.reduce((a, [, v]) => a + v, 0);
  let x = rng() * total;
  let joker: JokerPlan = 'mid';
  for (const [plan, v] of w) {
    if ((x -= v) <= 0) {
      joker = plan;
      break;
    }
  }
  const aggr = r.aggression + (rng() - 0.5) * 20;
  const aggression: RallyCalls['aggression'] = aggr > 78 ? 'elbows' : aggr < 58 ? 'clean' : 'balanced';
  const st = r.starts + (rng() - 0.5) * 20;
  const start: RallyCalls['start'] = st > 84 ? 'big' : st < 66 ? 'safe' : 'normal';
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  const setup = {
    surfaceBias: Math.round(clamp((r.tarmac - r.gravel) / 25 + (rng() - 0.5) * 0.4) * 10) / 10,
    suspension: Math.round(clamp((75 - r.jumps) / -25 + (rng() - 0.5) * 0.6) * 10) / 10,
  };
  const misjudged = on.weather === 'damp' ? (rng() + rng() - 1) * 0.15 : 0;
  return { joker, aggression, start, setup, tyres: usualTyres(on.weather, on.dirt + misjudged) };
}

/** Sensible defaults (what management mode starts from). */
export function defaultCalls(): RallyCalls {
  return { joker: 'mid', aggression: 'balanced', start: 'normal', setup: { surfaceBias: 0, suspension: 0 }, tyres: 'dry' };
}

/**
 * A seeded selection of drivers for one race.
 */
export function pickField<D>(drivers: D[], count: number, seed: number): D[] {
  const rng = createRng(seed ^ 0x5bd1e995);
  const pool = [...drivers];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

/** A grid of the given drivers in a seeded random order, with AI calls. */
export function drawGrid(drivers: DriverDef[], seed: number, on?: TrackConditions): Entry<RallyCalls>[] {
  const rng = createRng(seed ^ 0x9e3779b9);
  const order = [...drivers];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order.map((driver) => ({ driver, calls: aiCalls(driver, rng, on) }));
}
