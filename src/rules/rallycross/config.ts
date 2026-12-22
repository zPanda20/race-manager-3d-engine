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

export const RALLYCROSS_CONFIG: RallycrossConfig = {
  knobs: {
    paceSpread: 0.028,
    surfaceSkillWeight: 0.4,
    lapVariation: 0.006,
    mistakeRate: 0.015,
    mistakeSpeedLoss: 0.2,
    overtakeAttemptPerSecond: 1.2,
    defendChance: 0.45,
    slipstream: 0.02,
    offLinePenaltyInside: 0.045,
    offLinePenaltyOutside: 0.03,
    outsideDirtBonus: 0.4,
    contactSpeedLoss: 0.12,
    contactMinClosing: 1.2,
    reactionBase: 0.16,
    reactionSpread: 0.35,
    launchSpread: 0.14,
    jokerMissPenalty: 5,
    startHold: 2.5,
    spinChance: 0.3,
    mistakeSpinShare: 0.06,
    contactPunctureChance: 0.06,
    failureRate: 0.015,
    damageFailureFactor: 0.01,
    jumpStartChance: 0.012,
    jumpStartPenalty: 3,
    stallChance: 0.008,
    wheelspinChance: 0.12,
    badLandingChance: 0.04,
    dirtSlide: 0.32,
    hairpinDrift: 0.6,
  },
  conditions: {
    dry: {
      grip: { dry: { asphalt: 1, dirt: 1, ice: 1 }, wet: { asphalt: 0.94, dirt: 0.96, ice: 1 } },
      gravelFeel: 0,
      stiffness: 1,
      slip: { mistakes: 2, spins: 1.5, wheelspin: 3, drift: { asphalt: 2, dirt: 2, ice: 2 }, snaps: 0 },
    },
    damp: {
      grip: { dry: { asphalt: 0.89, dirt: 0.88, ice: 0.9 }, wet: { asphalt: 0.85, dirt: 0.94, ice: 0.94 } },
      gravelFeel: 0.2,
      stiffness: 0,
      slip: { mistakes: 2, spins: 1.5, wheelspin: 3, drift: { asphalt: 2, dirt: 2, ice: 2 }, snaps: 0 },
    },
    wet: {
      grip: { dry: { asphalt: 0.68, dirt: 0.74, ice: 0.78 }, wet: { asphalt: 0.76, dirt: 0.83, ice: 0.86 } },
      gravelFeel: 0.45,
      stiffness: -1,
      slip: { mistakes: 4, spins: 6, wheelspin: 3, drift: { asphalt: 9, dirt: 3, ice: 3 }, snaps: 0.5 },
    },
  },
  dampWetTyresFrom: 0.4,
};
