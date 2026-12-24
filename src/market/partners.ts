/** Oil partners: what each type does, what it pays, and which one a team wants. */
import type { View } from './taste.ts';
import type { MarketConfig, MarketDecision, MarketState, MarketTeam, OilPartner, OilType, RejectReason } from './types.ts';
import { clamp } from './value.ts';

interface OilEffect {
  /** Multiplies pace, fuel use and the chance of an engine failure. */
  pace: number;
  fuelBurn: number;
  engineRisk: number;
  /** Multiplies what the brand pays. */
  cash: number;
}

/** Every type is a trade-off: good at one thing or fairly good at two, never the best at everything. */
export const OIL_TYPES: Record<OilType, OilEffect> = {
  power: { pace: 1.0015, fuelBurn: 1, engineRisk: 1.25, cash: 0.8 },
  efficiency: { pace: 1, fuelBurn: 0.97, engineRisk: 1, cash: 0.9 },
  endurance: { pace: 0.9995, fuelBurn: 1, engineRisk: 0.6, cash: 1 },
  'power-efficiency': { pace: 1.0008, fuelBurn: 0.985, engineRisk: 1.15, cash: 0.75 },
  'efficiency-endurance': { pace: 1, fuelBurn: 0.985, engineRisk: 0.8, cash: 0.85 },
  budget: { pace: 1, fuelBurn: 1, engineRisk: 1, cash: 1.6 },
};

/** What a partner pays a team in a season. */
export const oilCash = (partner: OilPartner, team: MarketTeam): number => partner.cash * OIL_TYPES[partner.type].cash * team.seats.length;

/** Everything about the partners and tyres that doesn't suit this series. An empty list: nothing. */
export function partnerProblems(state: MarketState, { effects, tyres }: MarketConfig): string[] {
  const out: string[] = [];
  if (tyres.rule !== 'single') out.push("open tyre competition isn't built yet, so tyres.rule has to be 'single'");
  const needed = Math.ceil(state.teams.length / 6);
  if (state.oilPartners.length < needed) out.push(`${state.teams.length} teams need at least ${needed} oil partners, not ${state.oilPartners.length}`);
  for (const { id, type } of state.oilPartners) {
    const does = OIL_TYPES[type];
    if (!does) out.push(`${id}: there is no oil type "${type}"`);
    // In such a series the type would do nothing good, or only harm.
    else if (does.pace > 1 && !effects.pace) out.push(`${id} is a ${type} partner, in a series where the market doesn't change pace`);
    else if (does.fuelBurn < 1 && !effects.fuel) out.push(`${id} is an ${type} partner, in a series where the market doesn't change fuel use`);
    else if (type === 'endurance' && !effects.reliability) out.push(`${id} is an endurance partner, in a series where the market doesn't change reliability`);
  }
  return out;
}

/** Teams whose oil deal has ended. */
export const withoutOil = (s: MarketState) => s.teams.filter((t) => t.oil.until <= s.season);

/** Why a player's choice isn't possible, or null. */
export function partnerProblem(s: MarketState, d: Extract<MarketDecision, { type: 'partner' }>, config: MarketConfig): RejectReason | null {
  const team = s.teams.find((t) => t.id === d.team);
  if (!team) return 'no-such-team';
  if (team.oil.until > s.season) return 'deal-running';
  if (!s.oilPartners.some((p) => p.id === d.partner)) return 'no-such-partner';
  return Number.isInteger(d.seasons) && d.seasons >= 1 && d.seasons <= config.oil.maxSeasons ? null : 'bad-contract';
}

/**
 * The partner a team wants. Poor teams look at the money, title contenders at pace, and teams that finished
 * well below what they should have at reliability.
 */
export function bestPartner(s: MarketState, view: View, team: MarketTeam): OilPartner {
  const { effects } = view.config;
  const dearest = Math.max(...s.oilPartners.map((p) => oilCash(p, team)), 1e-9);
  const poor = 1 - view.wealthPlace(team.id);
  const contender = clamp((view.result(team.id) - 0.5) * 2);
  const unlucky = view.shortfall(team);
  const score = (p: OilPartner) => {
    const does = OIL_TYPES[p.type];
    const pace = effects.pace ? (does.pace - 1) / 0.0015 : 0;
    const fuel = effects.fuel ? (1 - does.fuelBurn) / 0.03 : 0;
    const safe = effects.reliability ? (1 - does.engineRisk) / 0.4 : 0;
    const w = view.config.oil.weights;
    return (
      w.cash * (0.5 + poor) * (oilCash(p, team) / dearest) +
      w.pace * (0.5 + contender) * pace +
      w.fuel * fuel +
      w.reliability * (0.5 + 2 * unlucky) * safe +
      0.1 * view.taste(team.id, p.id, 'partners')
    );
  };
  return s.oilPartners.map((p) => ({ p, score: score(p) })).sort((a, b) => b.score - a.score || (a.p.id < b.p.id ? -1 : 1))[0]!.p;
}
