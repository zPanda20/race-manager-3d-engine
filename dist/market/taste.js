/** The off-season's small differences of opinion. The mid-season code has no way to get at them. */
import { namedRandom } from './random.js';
import { Ranks } from './value.js';
export class View extends Ranks {
    /** From -1 to 1, the same all through one off-season. */
    taste(who, about, phase = 'drivers') {
        return namedRandom(this.state.seed, this.state.season, `${phase}/${who}/${about}`) * 2 - 1;
    }
    worth(team, driver) {
        return super.worth(team, driver) + 0.04 * this.taste(team.id, driver.id);
    }
}
