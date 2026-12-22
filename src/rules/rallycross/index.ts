/**
 * RallyX Manager's rules as a plug-in: a joker lap, asphalt, dirt and ice,
 * jumps, and pre-race calls. It is the reference for writing one, and it gives
 * the same races as RallyX's own simulation, bit for bit (test/rallycross.test.ts).
 */
import type { Car } from '../../sim/car.ts';
import type { Race } from '../../sim/race.ts';
import { drawStart, type DrivingStyle, type RulesPlugin } from '../../sim/rules.ts';
import { FLAG, slip, type DriverRatings, type RaceSetup, type SurfaceDef, type VehicleDef } from '../../sim/types.ts';
import { RALLYCROSS_CONFIG, type RallycrossConfig, type RallyWeather, type TyreCall } from './config.ts';
import { fly } from './jumps.ts';

export * from './config.ts';
export * from './field.ts';

export interface RallyRatings extends DriverRatings {
  gravel: number;
  tarmac: number;
  jumps: number;
}

export type JokerPlan = 'early' | 'mid' | 'late' | 'reactive';

export interface RallyCalls {
  joker: JokerPlan;
  aggression: DrivingStyle;
  start: 'safe' | 'normal' | 'big';
  setup: {
    /** -1 = full gravel bias, +1 = full tarmac bias. */
    surfaceBias: number;
    /** -1 = soft (jumps), +1 = stiff (tarmac). */
    suspension: number;
  };
  tyres: TyreCall;
}

export interface RallyCar {
  jokerDone: boolean;
  /** The lap it was first taken on. */
  jokerLap: number | null;
  /** A live order that overrules the plan: take it on the next lap that allows it, or stay out. */
  order: 'take' | 'wait' | null;
}

export type RallyRace = Race<RallyCar, null>;

const VEHICLE: VehicleDef = { length: 4.25, width: 1.95, mass: 1300, wheelbase: 2.55, maxSpeed: 44, accel: 8.2, downforce: 0, followGap: 4.8 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const aggressionOf = (rating: number, style: DrivingStyle) => clamp(rating + (style === 'elbows' ? 18 : style === 'clean' ? -20 : 0), 15, 100);

/** The rallycross rules. Pass a changed config to tune them. */
export function rallycross(config: RallycrossConfig = RALLYCROSS_CONFIG): RulesPlugin<RallyCar, null> {
  const { knobs } = config;
  const conditionsFor = (setup: RaceSetup) => config.conditions[(setup.weather ?? 'dry') as RallyWeather];

  const loose: Omit<SurfaceDef, 'grip' | 'brake' | 'accel'> = {
    loose: true,
    label: 'dirt',
    slide: knobs.dirtSlide,
    tightSlide: 1.1,
    mistakes: 1.3,
    spins: 1.3,
    outsideLoss: 1 - knobs.outsideDirtBonus,
    insidePass: 0.45,
    spinDrag: 6,
  };
  const surfaces: Record<string, SurfaceDef> = {
    asphalt: { grip: 0.95, brake: 10.5, accel: 1, loose: false, slide: 0.08, tightSlide: 1, mistakes: 1, spins: 1, outsideLoss: 1, insidePass: 0.75, spinDrag: 8 },
    dirt: { grip: 0.75, brake: 8.5, accel: 0.82, dust: true, ...loose },
    ice: { grip: 0.45, brake: 5, accel: 0.55, ...loose },
  };

  /** Take the joker this lap? From the plan, unless a live order says otherwise. The last lap is the last chance. */
  function wantsJoker(race: RallyRace, c: Car<RallyCar>): boolean {
    const { laps } = race.setup;
    if (c.lap >= laps) return true;
    if (c.ext.order !== null) return c.ext.order === 'take';
    const plan = (c.entry.calls as RallyCalls).joker;
    if (plan === 'early') return c.lap === 1;
    if (plan === 'mid') return c.lap >= Math.ceil(laps / 2);
    if (plan === 'late') return c.lap >= laps;
    // Reactive: stuck behind someone, or clear air behind, from lap 2.
    if (c.lap < 2) return false;
    const behindClear = !race.cars.some((o) => o !== c && race.racing(o) && c.progress - o.progress > 0 && c.progress - o.progress < 60);
    return c.stuckTimer > 6 || (behindClear && race.rng() < 0.5);
  }

  return {
    id: 'rallycross',
    version: '1',
    vehicle: VEHICLE,
    surfaces,
    knobs,
    branches: { joker: { decideAt: 160, lineUpAt: 90, catches: true } },
    lapSeconds: 50,
    maxLapSeconds: 120,

    slip: (setup) => conditionsFor(setup).slip,

    setupCar({ track, setup, entry, rng }) {
      const r = entry.driver.ratings as RallyRatings;
      const calls = entry.calls as RallyCalls;
      const conditions = conditionsFor(setup);
      const skill = (surface: number) => (1 - knobs.surfaceSkillWeight) * r.pace + knobs.surfaceSkillWeight * surface;
      const paceOf = (surface: number) => 1 + knobs.paceSpread * ((skill(surface) - 75) / 25);
      const grip = conditions.grip[calls.tyres];
      // Asphalt with little grip suits drivers with a feel for gravel.
      const asphaltSkill = r.tarmac + (r.gravel - r.tarmac) * conditions.gravelFeel;
      const b = calls.setup.surfaceBias;
      const sus = calls.setup.suspension;
      const dirt = paceOf(r.gravel) * (1 - 0.006 * b - 0.002 * sus);
      const startSurface = track.surfaceAt(track.def.grid.path, 0);
      return {
        pace: { asphalt: paceOf(asphaltSkill) * (1 + 0.006 * b + 0.003 * sus * conditions.stiffness), dirt, ice: dirt },
        grip,
        aggression: aggressionOf(r.aggression, calls.aggression),
        style: calls.aggression,
        start: drawStart(knobs, rng, r.starts, calls.start, slip(conditions.slip.wheelspin, grip[startSurface])),
        ext: { jokerDone: false, jokerLap: null, order: null },
      };
    },

    /**
     * RallyX has no live input, so its games never send these. They are here for
     * a game that wants them, and to show how commands work:
     * - `joker`: 'take' | 'wait' | null (back to the plan)
     * - `aggression`: 'clean' | 'balanced' | 'elbows'
     */
    command(race, car, { type, value }) {
      if (!car) return 'say which car';
      if (!race.racing(car)) return 'that car is out of the race';
      if (type === 'joker') {
        if (value !== 'take' && value !== 'wait' && value !== null) return "joker takes 'take', 'wait' or null";
        if (car.ext.jokerDone || car.path === 'joker') return 'the joker is already used';
        car.ext.order = value;
        // Ask again on this approach, if it had already made up its mind.
        race.planBranch(car, null);
        delete car.branchDecided.joker;
        return true;
      }
      if (type === 'aggression') {
        if (value !== 'clean' && value !== 'balanced' && value !== 'elbows') return "aggression takes 'clean', 'balanced' or 'elbows'";
        car.style = value;
        car.aggr = aggressionOf(car.entry.driver.ratings.aggression, value);
        return true;
      }
      return `no such command: ${type}`;
    },

    canTakeBranch: (_race, car) => !car.ext.jokerDone,
    takeBranch: wantsJoker,
    onBranchIn(race, car, _branch, forced) {
      car.ext.jokerLap ??= car.lap;
      race.event('joker-in', [car.idx], car.lap, forced ? (car.ext.jokerDone ? 'again' : 'forced') : undefined);
    },
    onBranchOut(race, car) {
      car.ext.jokerDone = true;
      race.event('joker-out', [car.idx], race.positionOf(car.idx) + 1);
    },
    onFinish(race, car) {
      if (!car.ext.jokerDone) race.addPenalty(car, knobs.jokerMissPenalty, 'joker not taken');
    },

    afterMove: (race, car, dt) => fly(race, car, dt, knobs.badLandingChance),

    flags: (_race, car) => (car.ext.jokerDone ? FLAG.branchDone : 0),
    result: (_race, car) => ({ jokerLap: car.ext.jokerLap }),
  };
}
export * from './director.ts';
