/** RallyX Manager's numbers (its config/drama.json), as of RallyX commit fc7fd7c. */
import type { RaceKnobs, SlipFactors, SurfaceGrip } from '../../sim/types.ts';
export interface RallycrossKnobs extends RaceKnobs {
    /** Pace between a 50- and a 75-rated driver. */
    paceSpread: number;
    /** How much of that comes from the rating for the surface. */
    surfaceSkillWeight: number;
    /** How much less the outside line costs on the dirt. */
    outsideDirtBonus: number;
    /** Seconds for not taking the joker. */
    jokerMissPenalty: number;
    /** Chance of a bad landing off a big jump, before the jumps rating and suspension. */
    badLandingChance: number;
    /** Drift angle in fast corners on dirt (rad at the limit). */
    dirtSlide: number;
}
export type RallyWeather = 'dry' | 'damp' | 'wet';
export type TyreCall = 'dry' | 'wet';
export interface Conditions {
    /** Share of the dry grip, per tyre and surface. */
    grip: Record<TyreCall, SurfaceGrip>;
    /** How much of a driver's asphalt skill comes from their feel for a loose surface instead (0..1). */
    gravelFeel: number;
    /** What stiff suspension does on asphalt: 1 gains as in the dry, -1 loses as much. */
    stiffness: number;
    slip: SlipFactors;
}
export interface RallycrossConfig {
    knobs: RallycrossKnobs;
    conditions: Record<RallyWeather, Conditions>;
    /** On a damp track, wet tyres are quicker where more of the lap than this is loose. */
    dampWetTyresFrom: number;
}
export declare const RALLYCROSS_CONFIG: RallycrossConfig;
