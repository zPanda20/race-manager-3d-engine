/** The cars on screen: poses from the timeline, and their dust, smoke, sparks and splashes. */
import * as THREE from 'three';
import { FLAG } from '../sim/types.ts';
import { sampleCar, type CarSample, type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { Effects } from './effects.ts';
import type { RaceCar } from './raceCar.ts';
import { castShadows } from './stage.ts';
import { fordsOf, surfaceStretches, type Stretches } from './stretches.ts';

/** How wet the road looks: what the wheels throw up. */
export type Wetness = 'dry' | 'damp' | 'wet';

export interface CarFieldOptions {
  /** Change it whenever the weather does. */
  wetness?: Wetness;
  /** The surface that throws up ice dust instead of smoke. */
  ice?: string;
}

export class CarField {
  cars: RaceCar[] = [];
  wetness: Wetness;
  private readonly s = {} as CarSample;
  private readonly emitAcc = new Map<string, number>();
  private readonly rearL = new THREE.Vector3();
  private readonly rearR = new THREE.Vector3();
  private readonly wheel = new THREE.Vector3();
  private readonly front = new THREE.Vector3();
  private readonly fords: Stretches;
  private readonly ice: Stretches;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly effects: Effects,
    track: Track,
    { wetness = 'dry', ice = 'ice' }: CarFieldOptions = {},
  ) {
    this.wetness = wetness;
    this.fords = fordsOf(track);
    this.ice = surfaceStretches(track, ice);
  }

  /** Put these cars on track, in entry order. The ones they replace are removed and disposed of. */
  setCars(next: RaceCar[]) {
    for (const c of this.cars) {
      this.scene.remove(c.object);
      if (!next.includes(c)) c.dispose();
    }
    for (const c of next) {
      castShadows(c.object);
      this.scene.add(c.object);
    }
    this.cars = next;
    this.emitAcc.clear();
  }

  /** Pose every car at time t; `dt` is the race time that passed since the last frame. */
  update(tl: TimelineView, t: number, dt: number) {
    this.cars.forEach((car, i) => {
      const s = sampleCar(tl, t, i, this.s);
      this.pose(car, s, t, i, dt);
      if (dt > 0) this.trail(car, s, i, dt);
    });
    if (dt > 0) this.bursts(tl, t - dt, t);
    this.effects.update(dt);
  }

  /** Run the particles up to time t, so a clip doesn't start in clean air. */
  preroll(tl: TimelineView, t: number, seconds = 1.5) {
    this.effects.clear();
    const STEP = 1 / 20;
    for (let k = Math.round(Math.min(seconds, t) / STEP); k > 0; k--) this.update(tl, t - (k - 1) * STEP, STEP);
  }

  private pose(car: RaceCar, s: CarSample, t: number, i: number, dt: number) {
    const o = car.object;
    let { roll, y } = s;
    if (s.flags & FLAG.puncture) {
      // A flat corner: wobble and sit low.
      roll += Math.sin(t * 17 + i) * 0.025 * Math.min(1, s.speed / 8) - 0.03;
      y -= 0.04;
    }
    o.position.set(s.x, y, s.z);
    o.rotation.set(-s.pitch, s.yaw, roll, 'YXZ');
    car.steer(s.steer);
    for (const w of Object.values(car.car.wheels)) w.rotation.x += (s.speed * dt) / car.car.wheelRadius;
  }

  /** How many particles to emit this frame for a steady rate (keeps the fraction per car and kind). */
  private due(key: string, rate: number, dt: number): number {
    const acc = (this.emitAcc.get(key) ?? 0) + rate * dt;
    const n = Math.floor(acc);
    this.emitAcc.set(key, acc - n);
    return n;
  }

  /** Dust, tyre smoke, splashes, spray, engine smoke and scraping sparks behind a moving car. */
  private trail(car: RaceCar, s: CarSample, i: number, dt: number) {
    const { effects, rearL, rearR, front } = this;
    const o = car.object;
    const { axles } = car.car;
    o.updateMatrixWorld();
    // Just behind the rear wheels.
    rearL.set(axles.halfTrack, 0.25, axles.rear - 0.07).applyMatrix4(o.matrixWorld);
    rearR.set(-axles.halfTrack, 0.25, axles.rear - 0.07).applyMatrix4(o.matrixWorld);
    const vx = Math.sin(s.yaw) * s.speed;
    const vz = Math.cos(s.yaw) * s.speed;
    const air = (s.flags & FLAG.airborne) !== 0;
    if (s.flags & FLAG.dirt && s.speed > 3 && !air && this.wetness !== 'wet') {
      // Damp dirt hardly dusts.
      const n = this.due(`d${i}`, (s.speed * 1.1 + Math.abs(s.slide) * 50) * (this.wetness === 'damp' ? 0.15 : 1), dt);
      for (let k = 0; k < n; k++) {
        const p = k % 2 ? rearL : rearR;
        effects.emit('dust', 1, p.x, p.y, p.z, vx * 0.2, 0.6, vz * 0.2, 1.4);
      }
    }
    // The sim flags spray off water and ice as tyre smoke too: neither smokes.
    const wet = !air && this.splash(car, s, i, vx, vz, dt);
    if (this.wetness !== 'dry' && !air && !wet) this.spray(s, i, vx, vz, dt);
    if (s.flags & FLAG.tyreSmoke && !air && !wet && this.ice.has(s.x, s.z)) {
      const n = this.due(`i${i}`, 60, dt);
      for (let k = 0; k < n; k++) {
        const p = k % 2 ? rearL : rearR;
        effects.emit('spray', 1, p.x, p.y - 0.1, p.z, vx * 0.3, 0.8, vz * 0.3, 1.6);
      }
    } else if (s.flags & FLAG.tyreSmoke && !air && !wet && this.wetness !== 'wet') {
      const n = this.due(`t${i}`, this.wetness === 'damp' ? 20 : 45, dt);
      for (let k = 0; k < n; k++) {
        const p = k % 2 ? rearL : rearR;
        effects.emit('tyreSmoke', 1, p.x, p.y, p.z, vx * 0.1, 0.4, vz * 0.1, 0.8);
      }
    }
    if (s.smoke > 0.05) {
      front.set(...car.car.engine).applyMatrix4(o.matrixWorld);
      effects.emit('smoke', this.due(`s${i}`, 26 * s.smoke, dt), front.x, front.y, front.z, vx * 0.3, 0.8, vz * 0.3, 0.5);
    }
    if (s.flags & FLAG.scrape) {
      effects.emit('spark', this.due(`k${i}`, 120, dt), o.position.x, o.position.y + 0.3, o.position.z, vx * 0.6, 2, vz * 0.6, 3);
    }
  }

  /** What the rear wheels throw up in the rain: a trailing cloud off the road, clods and a little of it off the dirt. */
  private spray(s: CarSample, i: number, vx: number, vz: number, dt: number) {
    const { effects, rearL, rearR } = this;
    if (s.speed < 5) return;
    const dirt = (s.flags & FLAG.dirt) !== 0;
    const much = this.wetness === 'wet' ? 1 : 0.22;
    const slide = Math.abs(s.slide);
    const mist = this.due(`m${i}`, (s.speed * 1.5 + slide * 30) * (dirt ? 0.4 : 1) * much, dt);
    for (let k = 0; k < mist; k++) {
      const p = k % 2 ? rearL : rearR;
      effects.emit('mist', 1, p.x, p.y, p.z, vx * 0.42, 1.1 + s.speed * 0.045, vz * 0.42, 1.1);
    }
    if (!dirt) return;
    const mud = this.due(`u${i}`, (s.speed * 2.2 + slide * 120) * (this.wetness === 'wet' ? 1 : 0.4), dt);
    for (let k = 0; k < mud; k++) {
      const p = k % 2 ? rearL : rearR;
      effects.emit('mud', 1, p.x, p.y, p.z, vx * 0.45, 2.2, vz * 0.45, 2.4);
    }
  }

  /** Sheets of water off the wheels in a ford, up and out to both sides. Says whether the car is in one. */
  private splash(car: RaceCar, s: CarSample, i: number, vx: number, vz: number, dt: number): boolean {
    const { effects, wheel } = this;
    const o = car.object;
    const { front, rear, halfTrack } = car.car.axles;
    let wet = false;
    for (const [axle, z] of [['f', front], ['r', rear]] as const) {
      wheel.set(0, 0, z).applyMatrix4(o.matrixWorld);
      if (!this.fords.has(wheel.x, wheel.z)) continue;
      wet = true;
      if (s.speed < 2) continue;
      // The front wheels hit the water first and throw the most.
      const force = Math.min(1, s.speed / 22) * (axle === 'f' ? 1 : 0.65);
      const n = this.due(`w${axle}${i}`, 420 * force, dt);
      for (let k = 0; k < n; k++) {
        const side = k % 2 ? 1 : -1;
        wheel.set(side * (halfTrack + 0.16), 0.15, z).applyMatrix4(o.matrixWorld);
        // The car's left (+X) in the world, times how hard the water goes out.
        const out = side * (2.5 + 4.5 * Math.random()) * force;
        const ox = Math.cos(s.yaw) * out;
        const oz = -Math.sin(s.yaw) * out;
        const mist = k % 6 < 2;
        effects.emit(mist ? 'spray' : 'splash', 1, wheel.x, wheel.y, wheel.z, vx * 0.35 + ox, (mist ? 2.6 : 3 + 3.6 * Math.random()) * force, vz * 0.35 + oz, 0.9);
      }
    }
    return wet;
  }

  /** One-off bursts for events in (from, to]. */
  private bursts(tl: TimelineView, from: number, to: number) {
    const { effects } = this;
    for (const e of tl.events) {
      if (e.t <= from || e.t > to) continue;
      if (e.type === 'contact') {
        const a = this.cars[e.cars[0]].object.position;
        const b = this.cars[e.cars[1]].object.position;
        effects.emit('spark', 10 + Math.round(Math.min(30, (e.value ?? 1) * 6)), (a.x + b.x) / 2, (a.y + b.y) / 2 + 0.4, (a.z + b.z) / 2, 0, 2.5, 0, 3.5);
      } else if (e.type === 'jump') {
        const s = sampleCar(tl, to, e.cars[0], this.s);
        const n = Math.round(18 + (e.value ?? 0.5) * 20);
        if (s.flags & FLAG.dirt) effects.emit(this.wetness === 'wet' ? 'mud' : 'dust', n, s.x, s.y, s.z, Math.sin(s.yaw) * s.speed * 0.25, 1.2, Math.cos(s.yaw) * s.speed * 0.25, 2.5);
      } else if (e.type === 'spin' || e.type === 'failure') {
        const s = sampleCar(tl, to, e.cars[0], this.s);
        if (!(s.flags & FLAG.dirt)) effects.emit(this.ice.has(s.x, s.z) || this.fords.has(s.x, s.z) || this.wetness === 'wet' ? 'spray' : 'tyreSmoke', 20, s.x, s.y + 0.2, s.z, 0, 0.5, 0, 1.5);
      }
    }
  }
}
