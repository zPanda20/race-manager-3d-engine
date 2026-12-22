/** Jumps: cars leave the ground over a crest that falls away faster than they do, fly, and land. */
import * as D from '../../math/dmath.ts';
import type { Car } from '../../sim/car.ts';
import type { Race } from '../../sim/race.ts';
import { roadLift } from '../../track/track.ts';
import type { RallyCalls, RallyCar, RallyRatings } from './index.ts';

const G = 9.81;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Is the car on the run-up to (or over) one of the track's jumps? Only there can it fly. */
function nearJump(race: Race, c: Car): boolean {
  for (const j of race.track.def.jumps ?? []) {
    if (j.path !== c.path) continue;
    const path = race.pathOf(c);
    const L = path.length;
    let ds = c.s - j.s;
    if (path.closed) ds = ((((ds + L / 2) % L) + L) % L) - L / 2;
    if (ds > -25 && ds < 45) return true;
  }
  return false;
}

/** Take-off, flight and landing. The engine draws the height, pitch and bounce from `air`, `y`, `vy` and `compV`. */
export function fly(race: Race<RallyCar>, c: Car<RallyCar>, dt: number, badLandingChance: number) {
  if (dt === 0 || (!c.air && !nearJump(race, c))) return;
  const { track } = race;
  const h0 = track.heightOn(c.path, c.s, c.x, c.z);
  const ground = h0 + roadLift(c.path);
  const sp = D.hypot(c.vx, c.vz);
  const ux = sp > 0.5 ? c.vx / sp : D.sin(c.yaw);
  const uz = sp > 0.5 ? c.vz / sp : D.cos(c.yaw);
  const hF = track.heightOn(c.path, c.s, c.x + ux * 1.5, c.z + uz * 1.5);
  const hB = track.heightOn(c.path, c.s, c.x - ux * 1.5, c.z - uz * 1.5);
  const slope = (hF - hB) / 3;
  if (!c.air) {
    const curv = (hF - 2 * h0 + hB) / 2.25;
    if (sp > 8 && sp * sp * curv < -G && c.state !== 'retired') {
      c.air = true;
      c.airT = 0;
      c.y = ground;
      c.vy = sp * slope;
    }
  }
  if (c.air) {
    c.airT += dt;
    c.vy -= G * dt;
    c.y += c.vy * dt;
    if (c.y <= ground) {
      const impact = sp * slope - c.vy;
      c.air = false;
      c.y = ground;
      c.compV += Math.min(4, impact) * 0.55;
      if (c.airT > 0.3) land(race, c, impact, badLandingChance);
    }
  }
}

/** Events: 'jump' (value = seconds in the air) and 'landing' (a bad one; value = speed lost, m/s). */
function land(race: Race<RallyCar>, c: Car<RallyCar>, impact: number, badLandingChance: number) {
  c.landedT = 0.3;
  race.event('jump', [c.idx], c.airT);
  if (!race.racing(c)) return;
  const r = c.entry.driver.ratings as RallyRatings;
  const sus = (c.entry.calls as RallyCalls).setup.suspension;
  const p = badLandingChance * clamp(impact / 4, 0.3, 2) * (1.4 - r.jumps / 100) * (1 + 0.4 * sus);
  if (race.rng() < p) {
    const loss = c.v * (0.1 + race.rng() * 0.15);
    c.v -= loss;
    c.unsettleT = 1.4;
    c.damage += 0.5;
    race.event('landing', [c.idx], loss);
  }
}
