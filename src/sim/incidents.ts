/** What contact and wear do to cars, unless the rules bring their own. */
import type { Car } from './car.ts';
import type { BarrierInfo, ContactInfo, Race } from './race.ts';
import { slip } from './types.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Bumps cost time and do damage; a hard hit on the rear quarter can spin a car, and any hard hit can puncture a tyre. */
export function defaultContact(race: Race, { hitter, victim, closing, kind, punt, across }: ContactInfo): void {
  const { rng } = race;
  const k = race.rules.knobs;
  race.event('contact', [hitter.idx, victim.idx], closing, punt ? 'punt' : kind);

  // Bumps cost time; both cars pick up damage.
  const sev = Math.min(1, closing / 6);
  hitter.v *= 1 - k.contactSpeedLoss * sev;
  victim.v *= 1 - k.contactSpeedLoss * 0.6 * sev;
  victim.unsettleT = Math.max(victim.unsettleT, 0.6 + sev);
  hitter.passSide = 0;
  hitter.damage += closing * 0.15;
  victim.damage += closing * 0.12;

  // A spin? Mostly when hit at the rear quarter.
  const vr = victim.entry.driver.ratings;
  const surface = race.surface(victim);
  const pSpin =
    k.spinChance *
    clamp((closing - 1.5) / 4, 0, 1.25) *
    (punt ? 1 : 0.25) *
    (0.6 + (hitter.aggr / 100) * 0.8) *
    race.rules.surfaces[surface].spins *
    slip(race.slip.spins, victim.grip[surface]) *
    (1.2 - (vr.consistency / 100) * 0.4);
  const u = rng();
  if (victim.state === 'drive' && u < pSpin) {
    const dir = across > 0.1 ? -1 : across < -0.1 ? 1 : rng() < 0.5 ? -1 : 1;
    race.startSpin(victim, dir * (3.5 + rng() * 2.5));
    race.event('spin', [victim.idx, hitter.idx], victim.lap);
  } else if (hitter.state === 'drive' && u > 1 - pSpin * 0.12) {
    race.startSpin(hitter, (rng() < 0.5 ? -1 : 1) * (3 + rng() * 2));
    race.event('spin', [hitter.idx, victim.idx], hitter.lap);
  }

  // A puncture?
  const pPunc = k.contactPunctureChance * clamp(closing / 6, 0, 1.5);
  if (!victim.puncture && rng() < pPunc) race.fail(victim, 'puncture');
  else if (!hitter.puncture && rng() < pPunc * 0.5) race.fail(hitter, 'puncture');
}

/** Hitting a barrier does damage, and a hard hit spins the car. */
export function defaultBarrier(race: Race, car: Car, { speed, across, kind }: BarrierInfo): void {
  car.damage += speed * 0.25 * ((kind !== null && race.rules.runoff?.barriers?.[kind]?.damage) || 1);
  if (speed > 6 && car.state === 'drive') {
    race.startSpin(car, (across > 0 ? -1 : 1) * Math.min(4, speed * 0.3));
    race.event('spin', [car.idx], car.lap);
  }
}

/** Of all failures. The others are the engine or the whole car. */
const PUNCTURES = 0.45;

/** Once a second: the chance of a mechanical failure. */
export function defaultFailures(race: Race): void {
  const { rng } = race;
  const k = race.rules.knobs;
  const raceSeconds = race.setup.laps * (race.rules.lapSeconds ?? 50);
  for (const c of race.cars) {
    if (!race.racing(c) || c.lap < 1) continue;
    const p = (k.failureRate + k.damageFailureFactor * c.damage) * (0.8 + (c.aggr / 100) * 0.4);
    // `engineRisk` changes how often the engine or the car fails, and leaves punctures alone. A car that
    // already has a puncture can't get another, so all of its failures are of the other kind.
    const punctures = c.puncture ? 0 : PUNCTURES;
    const total = c.engineRisk === 1 ? 1 : punctures + (1 - punctures) * c.engineRisk;
    if (rng() >= (p * total) / raceSeconds) continue;
    let u = rng();
    // Back to the shares below, which are those of a car with the usual risk.
    if (c.engineRisk !== 1) u = u * total < punctures ? u * total : punctures + (u * total - punctures) / c.engineRisk;
    if (u < PUNCTURES && !c.puncture) race.fail(c, 'puncture');
    else if (u < 0.85 && !c.engine) race.fail(c, 'engine');
    else race.fail(c, 'retired');
  }
}
