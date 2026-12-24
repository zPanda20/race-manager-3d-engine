/** What reaches the race. The game's own rules apply it to each car. */
import { OIL_TYPES } from './partners.ts';
import type { MarketConfig, MarketState } from './types.ts';
import { clamp } from './value.ts';

export interface EntryEffects {
  /** Multiplies pace. Always from 0.995 to 1.003. */
  pace: number;
  /** Multiplies the chance of an engine failure: `engineRisk` in the simulation's CarSetup. */
  engineRisk: number;
  /** Multiplies fuel use. */
  fuelBurn: number;
}

/** A team this new to its cars, or newer, loses the most. */
const NEW_SETUP = 0.4;
const NEW_SETUP_LOSS = 0.003;

/** The same for every car of a team. What the series switches off is exactly 1. */
export function entryEffects(state: MarketState, teamId: string, { effects }: MarketConfig): EntryEffects {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) throw new Error(`There is no team "${teamId}".`);
  const partner = state.oilPartners.find((p) => p.id === team.oil.partner);
  if (!partner) throw new Error(`${teamId}: unknown oil partner "${team.oil.partner}".`);
  const oil = OIL_TYPES[partner.type];
  const setup = 1 - NEW_SETUP_LOSS * clamp((1 - team.setupKnowledge) / (1 - NEW_SETUP));
  return {
    pace: effects.pace ? clamp(oil.pace * setup, 0.995, 1.003) : 1,
    engineRisk: effects.reliability ? oil.engineRisk : 1,
    fuelBurn: effects.fuel ? oil.fuelBurn : 1,
  };
}
