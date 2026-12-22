/**
 * A small set of open-wheel rules: tyres that wear, a pit lane with a speed
 * limit and stops, driving modes, and a safety car. It proves the plug-in
 * interface is enough for a game that isn't rallycross.
 */
import { RULES_FLAG, drawStart, type Car, type RaceKnobs, type RulesPlugin } from '../../src/index.ts';

const MODES = ['save', 'balanced', 'push'];
const PACE = [0.985, 1, 1.012];
const WEAR = [0.6, 1, 1.6];
/** Pit lane speed limit (m/s) and how long a stop takes (s). */
export const PIT_LIMIT = 22;
const STOP = 2.5;
const SAFETY_CAR_SPEED = 35;

export interface PitCar {
  mode: number;
  /** 0 = new, 1 = gone. */
  tyre: number;
  box: boolean;
  /** Seconds left standing in the box, or null before the stop. */
  stop: number | null;
  stops: number;
}
export interface PitState {
  safetyCar: boolean;
}

const knobs: RaceKnobs = {
  startHold: 2.5, lapVariation: 0.003, mistakeRate: 0.01, mistakeSpeedLoss: 0.15, mistakeSpinShare: 0.05,
  overtakeAttemptPerSecond: 1, defendChance: 0.4, slipstream: 0.02, offLinePenaltyInside: 0.04, offLinePenaltyOutside: 0.04,
  contactSpeedLoss: 0.2, contactMinClosing: 1, spinChance: 0.4, contactPunctureChance: 0.1, failureRate: 0.01, damageFailureFactor: 0.02,
  reactionBase: 0.18, reactionSpread: 0.25, launchSpread: 0.1, jumpStartChance: 0.003, jumpStartPenalty: 5, stallChance: 0.004, wheelspinChance: 0.08,
  hairpinDrift: 0.12,
};

export const pitRules: RulesPlugin<PitCar, PitState> = {
  id: 'test-pits',
  version: '1',
  vehicle: { length: 5.3, width: 1.9, mass: 800, wheelbase: 3.4, maxSpeed: 88, accel: 12, downforce: 0.0006, followGap: 6.2 },
  surfaces: { asphalt: { grip: 1.5, brake: 16, accel: 1, loose: false, slide: 0.03, tightSlide: 1, mistakes: 1, spins: 1, outsideLoss: 1, insidePass: 0.75, spinDrag: 9 } },
  knobs,
  branches: { pit: { decideAt: 250, lineUpAt: 120, catches: false } },
  channels: ['mode', 'tyre', 'stops'],
  lapSeconds: 35,

  createState: () => ({ safetyCar: false }),
  setupCar: ({ entry, rng }) => ({
    pace: { asphalt: 1 + 0.02 * ((entry.driver.ratings.pace - 75) / 25) },
    grip: { asphalt: 1 },
    aggression: entry.driver.ratings.aggression,
    style: 'balanced',
    start: drawStart(knobs, rng, entry.driver.ratings.starts),
    ext: { mode: 1, tyre: 0, box: false, stop: null, stops: 0 },
  }),

  command(race, car, { type, value }) {
    if (type === 'safety-car') {
      race.state.safetyCar = value === true;
      race.event('safety-car', [], value === true ? 1 : 0);
      return true;
    }
    if (!car) return 'say which car';
    if (type === 'mode') {
      const mode = MODES.indexOf(value as string);
      if (mode < 0) return 'no such mode';
      car.ext.mode = mode;
      return true;
    }
    if (type === 'box') {
      if (car.path === 'pit') return 'already in the pits';
      car.ext.box = value !== false;
      // It may be past the point where it is usually asked.
      race.planBranch(car, null);
      delete car.branchDecided.pit;
      return true;
    }
    return false;
  },

  mayPass: (race) => !race.state.safetyCar,
  takeBranch: (_race, car) => car.ext.box || car.ext.tyre > 0.8,
  onBranchIn(race, car) {
    car.ext.stop = null;
    race.event('pit-in', [car.idx], car.lap);
  },
  onBranchOut(race, car) {
    car.ext.box = false;
    race.event('pit-out', [car.idx], race.positionOf(car.idx) + 1);
  },

  drive(race, car, target) {
    const e = car.ext;
    if (car.path !== 'pit') {
      target.v *= PACE[e.mode] * (1 - 0.05 * e.tyre);
      if (race.state.safetyCar) target.v = Math.min(target.v, SAFETY_CAR_SPEED);
      return;
    }
    target.v = Math.min(target.v, PIT_LIMIT);
    const boxes = race.track.def.data!.pitBoxes as { from: number; spacing: number; side: number };
    const at = boxes.from + car.idx * boxes.spacing;
    if (e.stop !== null && e.stop <= 0) return;
    if (car.s < at - 40) return;
    target.d = car.s > at - 25 ? boxes.side : target.d;
    target.follow = false;
    target.v = Math.min(target.v, car.s > at - 0.3 ? 0 : Math.max(1.5, race.brakingSpeed(car, at - car.s)));
  },
  beforeTick(race, dt) {
    for (const car of race.cars) {
      const e = car.ext;
      if (car.path !== 'pit') {
        if (car.lap >= 1 && race.racing(car)) e.tyre = Math.min(1, e.tyre + (dt / 120) * WEAR[e.mode]);
        continue;
      }
      if (e.stop === null && car.v < 0.2 && car.s > 60) {
        e.stop = STOP;
        car.parked = true;
      }
      if (e.stop !== null && e.stop > 0) {
        e.stop -= dt;
        if (e.stop <= 0) finishStop(car);
      }
    }
  },
  /** Once the winner is home, everyone finishes at the line. */
  isFinished: (race, car) => car.lap >= race.setup.laps || race.cars.some((o) => o.finished),

  flags: (_race, car) => (car.parked ? RULES_FLAG : 0),
  channelValues: (_race, car) => [car.ext.mode, car.ext.tyre, car.ext.stops],
  result: (_race, car) => ({ stops: car.ext.stops }),
};

function finishStop(car: Car<PitCar>) {
  car.ext.tyre = 0;
  car.ext.stops++;
  car.ext.box = false;
  car.parked = false;
}
