/** The off-season's small differences of opinion. The mid-season code has no way to get at them. */
import { namedRandom } from './random.ts';
import type { MarketDriver, MarketTeam } from './types.ts';
import { Ranks } from './value.ts';

export class View extends Ranks {
  /** From -1 to 1, the same all through one off-season. */
  taste(who: string, about: string, phase = 'drivers'): number {
    return namedRandom(this.state.seed, this.state.season, `${phase}/${who}/${about}`) * 2 - 1;
  }

  override worth(team: MarketTeam, driver: MarketDriver): number {
    return super.worth(team, driver) + 0.04 * this.taste(team.id, driver.id);
  }
}
