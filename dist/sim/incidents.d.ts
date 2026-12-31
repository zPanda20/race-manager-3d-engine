/** What contact and wear do to cars, unless the rules bring their own. */
import type { Car } from './car.ts';
import type { BarrierInfo, ContactInfo, Race } from './race.ts';
/** Bumps cost time and do damage; a hard hit on the rear quarter can spin a car, and any hard hit can puncture a tyre. */
export declare function defaultContact(race: Race, { hitter, victim, closing, kind, punt, across }: ContactInfo): void;
/** Hitting a barrier does damage, and a hard hit spins the car. */
export declare function defaultBarrier(race: Race, car: Car, { speed, across, kind }: BarrierInfo): void;
/** Once a second: the chance of a mechanical failure. */
export declare function defaultFailures(race: Race): void;
