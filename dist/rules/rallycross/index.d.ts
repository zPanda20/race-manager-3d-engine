import type { Race } from '../../sim/race.ts';
import { type DrivingStyle, type RulesPlugin } from '../../sim/rules.ts';
import { type DriverRatings } from '../../sim/types.ts';
import { type RallycrossConfig, type TyreCall } from './config.ts';
export * from './config.ts';
export * from './field.ts';
export interface RallyRatings extends DriverRatings {
    gravel: number;
    tarmac: number;
    jumps: number;
}
export type JokerPlan = 'early' | 'mid' | 'late' | 'reactive';
export interface RallyCalls {
    joker: JokerPlan;
    aggression: DrivingStyle;
    start: 'safe' | 'normal' | 'big';
    setup: {
        /** -1 = full gravel bias, +1 = full tarmac bias. */
        surfaceBias: number;
        /** -1 = soft (jumps), +1 = stiff (tarmac). */
        suspension: number;
    };
    tyres: TyreCall;
}
export interface RallyCar {
    jokerDone: boolean;
    /** The lap it was first taken on. */
    jokerLap: number | null;
    /** A live order that overrules the plan: take it on the next lap that allows it, or stay out. */
    order: 'take' | 'wait' | null;
}
export type RallyRace = Race<RallyCar, null>;
/** The rallycross rules. Pass a changed config to tune them. */
export declare function rallycross(config?: RallycrossConfig): RulesPlugin<RallyCar, null>;
export * from './director.ts';
