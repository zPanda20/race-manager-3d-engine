/**
 * What is worth showing: scored moments from the race's events and frames.
 * The race is simulated before it plays, so this covers the whole race at once.
 */
import type { RaceEvent } from '../sim/types.ts';
import { type TimelineView } from '../timeline/reader.ts';
import { type AddMoment, type DirectorConfig, type MomentKind } from './tuning.ts';
export interface Moment {
    kind: MomentKind;
    /** When it happens (for a battle or calm stretch: the middle). */
    t: number;
    /** The stretch of race worth showing. */
    from: number;
    to: number;
    /** The car it is about, and the other one if there is one. */
    car: number;
    rival?: number;
    /** Which of the two is in front before it happens (for cameras that look forward or back). */
    ahead: number;
    behind: number;
    score: number;
}
export declare function findMoments(tl: TimelineView, focusCars?: number[], config?: DirectorConfig): Moment[];
/** Scores moments and puts them in `out`. */
export declare function momentAdder(tl: TimelineView, focusCars: number[], config: DirectorConfig, out: Moment[]): AddMoment;
/** Event types nobody knows are skipped. */
export declare function readEvent(tl: TimelineView, e: RaceEvent, add: AddMoment, config: DirectorConfig): void;
