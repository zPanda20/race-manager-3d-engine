/** Which manufacturer each customer team races with. Factory teams never change. */
import { namedRandom } from './random.ts';
import type { MarketConfig, MarketDecision, MarketState, MarketTeam, RejectReason } from './types.ts';
import { makerScore, type View } from './value.ts';

type Choice = Extract<MarketDecision, { type: 'manufacturer' }>;

export interface Deal {
  team: MarketTeam;
  manufacturer: string;
  seasons: number;
}

/** Customer teams whose deal has ended. */
export const choosers = (s: MarketState) => s.teams.filter((t) => t.kind === 'customer' && t.manufacturerUntil <= s.season);

/** Why a player's choice isn't possible, or null. */
export function choiceProblem(s: MarketState, d: Choice, config: MarketConfig): RejectReason | null {
  const team = s.teams.find((t) => t.id === d.team);
  if (!team) return 'no-such-team';
  if (team.kind === 'factory') return 'factory-team';
  if (team.manufacturerUntil > s.season) return 'deal-running';
  const maker = s.manufacturers.find((m) => m.id === d.manufacturer);
  if (!maker) return 'no-such-manufacturer';
  const { min, max } = config.deals.seasons;
  if (!Number.isInteger(d.seasons) || d.seasons < min || d.seasons > max) return 'bad-contract';
  // Staying is always allowed, or a team without money would have nowhere to go.
  return maker.price > team.money && maker.id !== team.manufacturer ? 'no-money' : null;
}

/**
 * Every team asks its favourite first. A manufacturer with too few places keeps the best teams that
 * ask, and the others ask their next one, until everybody has a deal. The order of asking makes no
 * difference to the result.
 */
export function agreeDeals(s: MarketState, view: View, choices: ReadonlyMap<string, Choice>, config: MarketConfig): Deal[] {
  const asking = choosers(s);
  const free = new Map(s.manufacturers.map((m) => [m.id, m.customerSlots]));
  for (const t of s.teams) if (t.kind === 'customer' && !asking.includes(t)) free.set(t.manufacturer, free.get(t.manufacturer)! - 1);

  const wishes = new Map(
    asking.map((team) => {
      const score = new Map(s.manufacturers.map((m) => [m.id, m.id === choices.get(team.id)?.manufacturer ? Infinity : makerScore(view, team, m)]));
      return [team, [...score.keys()].sort((a, b) => (score.get(a) === score.get(b) ? (a < b ? -1 : 1) : score.get(b)! - score.get(a)!))];
    }),
  );
  const customers = new Map<string, MarketTeam[]>(s.manufacturers.map((m) => [m.id, []]));
  const waiting = [...asking];
  while (waiting.length) {
    const team = waiting.pop()!;
    const maker = wishes.get(team)!.shift();
    if (!maker) throw new Error(`No manufacturer has a place for ${team.id}.`);
    const list = customers.get(maker)!;
    list.push(team);
    list.sort((a, b) => view.standing(b) - view.standing(a) || (a.id < b.id ? -1 : 1));
    if (list.length > free.get(maker)!) waiting.push(list.pop()!);
  }

  const { min, max } = config.deals.seasons;
  return [...customers]
    .flatMap(([manufacturer, teams]) =>
      teams.map((team) => {
        const seasons = choices.get(team.id)?.seasons ?? min + Math.floor(namedRandom(s.seed, s.season, `manufacturers/seasons/${team.id}`) * (max - min + 1));
        return { team, manufacturer, seasons };
      }),
    )
    .sort((a, b) => (a.team.id < b.team.id ? -1 : 1));
}
