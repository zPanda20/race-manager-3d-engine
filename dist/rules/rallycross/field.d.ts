import type { DriverDef, Entry } from '../../sim/types.ts';
import type { Track } from '../../track/track.ts';
import { type RallyWeather, type TyreCall } from './config.ts';
import type { RallyCalls } from './index.ts';
/** What the teams know when they pick tyres. */
export interface TrackConditions {
    weather: RallyWeather;
    /** See dirtShare(). */
    dirt: number;
}
/** Share of the lap that isn't asphalt (0..1). */
export declare function dirtShare(track: Track): number;
/** The tyres most engineers would fit. On a damp track it depends on how much of the lap is dirt. */
export declare function usualTyres(weather: RallyWeather, dirt: number, wetFrom?: number): TyreCall;
/**
 * AI pre-race calls from personality: hot-heads go early on the joker, drive
 * elbows-out and go for big launches; cool heads wait and keep it clean.
 * Tyres follow the weather. On a damp track the best choice depends on how much
 * of the lap is dirt, and teams misjudge that a little, so a close call splits the grid.
 */
export declare function aiCalls(driver: DriverDef, rng: () => number, on?: TrackConditions): RallyCalls;
/** Sensible defaults (what management mode starts from). */
export declare function defaultCalls(): RallyCalls;
/**
 * A seeded selection of drivers for one race.
 */
export declare function pickField<D>(drivers: D[], count: number, seed: number): D[];
/** A grid of the given drivers in a seeded random order, with AI calls. */
export declare function drawGrid(drivers: DriverDef[], seed: number, on?: TrackConditions): Entry<RallyCalls>[];
