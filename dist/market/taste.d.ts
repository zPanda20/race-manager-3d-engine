import type { MarketDriver, MarketTeam } from './types.ts';
import { Ranks } from './value.ts';
export declare class View extends Ranks {
    /** From -1 to 1, the same all through one off-season. */
    taste(who: string, about: string, phase?: string): number;
    worth(team: MarketTeam, driver: MarketDriver): number;
}
