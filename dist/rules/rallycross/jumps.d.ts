import type { Car } from '../../sim/car.ts';
import type { Race } from '../../sim/race.ts';
import type { RallyCar } from './index.ts';
/** Take-off, flight and landing. The engine draws the height, pitch and bounce from `air`, `y`, `vy` and `compV`. */
export declare function fly(race: Race<RallyCar>, c: Car<RallyCar>, dt: number, badLandingChance: number): void;
