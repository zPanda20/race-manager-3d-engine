/** From the engine's race events to what the market has to know. */
import type { RaceReport } from './types.ts';

/**
 * The crashes in a race's events. `drivers`: driver ids in entry order. Works on the engine's own
 * `barrier` and `contact` events, whose `value` is the speed (m/s).
 */
export function crashesFrom(events: readonly { type: string; cars: readonly number[]; value?: number }[], drivers: readonly string[]): RaceReport['crashes'] {
  return events.filter((e) => e.type === 'barrier' || e.type === 'contact').map((e) => ({ drivers: e.cars.map((i) => drivers[i]!), speed: e.value ?? 0 }));
}
