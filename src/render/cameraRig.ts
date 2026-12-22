/**
 * The broadcast cameras: where the camera is and what it looks at, each frame.
 *
 * Moving cameras (chase, rear, roof, helicopter) glide with their car. Fixed ones
 * (trackside, jump, joker, start) stand on a spot from cameraSpots.ts, pan and
 * zoom, and cut from spot to spot. The director says which one is on.
 */
import * as THREE from 'three';
import { hottestBattle } from '../director/battles.ts';
import { REACH, spotScore, whereIs, type CameraSpot } from '../director/cameraSpots.ts';
import { usesSpot, type CamMode } from '../director/tuning.ts';
import { FLAG } from '../sim/types.ts';
import { sampleCar, type CarSample, type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { Effects } from './effects.ts';

/** What the cameras need from a game's 3D scene. createStage() makes one. */
export interface RigStage {
  camera: THREE.PerspectiveCamera;
  /** Height of the ground, so no camera ends up under it. */
  groundAt(x: number, z: number): number;
  /** Point the sun's shadow box at an area (half-size in metres). */
  shadowAt?(focus: THREE.Vector3, halfSize: number): void;
  /** Height of the picture in device pixels: particles are sized with it. */
  heightPx(): number;
}

/** A camera fixed to the car. Car space: metres, +X the car's left, +Y up, +Z the front. */
export interface Mount {
  at: [number, number, number];
  /** The point it looks at. */
  look: [number, number, number];
  fov: number;
}

export interface RigOptions {
  /** Cameras fixed to the car, by name. `roof` looks forward over the roof. Add an `onboard` here (and to DirectorConfig.mounted) if a game wants one. */
  mounts?: Record<CamMode, Mount>;
  /** How far behind the car the chase camera sits, and how far ahead the rear one does (m). */
  chase?: number;
  rear?: number;
}

const ROOF: Mount = { at: [0, 2.05, -1.0], look: [0, 1.0, 11], fov: 68 };

/** A fixed camera keeps its shot this long before a better one takes over (s on screen)... */
const SPOT_HOLD = 4.5;
/** ...or this long once it has lost the car. */
const LOST_HOLD = 2;
/** The helicopter stays with a fight this long before looking for another (s). */
const HELI_HOLD = 5;
/** A target further than this from the last one is a cut, not a camera move (m). */
const CUT_DISTANCE = 45;

/** The cameras' glide was tuned for cars up to about this fast (m/s). */
const RALLY_SPEED = 40;

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class CameraRig {
  /** The fixed spot in use, if any. */
  spot: CameraSpot | null = null;
  /** The director chose the spot: don't switch to another. */
  private locked = false;
  private mode: CamMode = 'chase';
  private snapNext = true;
  private heading = 0;
  /** Of the car being shown (m/s). */
  private speed = 0;
  private shownFor = 0;
  private heliCar = 0;
  private heliSince = 0;
  private readonly goal = new THREE.Vector3();
  private readonly lookGoal = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly lastTarget = new THREE.Vector3();
  private readonly tilt = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly s = {} as CarSample;
  private readonly o = {} as CarSample;

  private readonly mounts: Record<CamMode, Mount>;

  /** @param effects whose particles to size to the picture, if there are any */
  constructor(
    private readonly stage: RigStage,
    private readonly track: Track,
    readonly spots: CameraSpot[],
    private readonly effects: Effects | null = null,
    private readonly options: RigOptions = {},
  ) {
    this.mounts = { roof: ROOF, ...options.mounts };
  }

  /** Rides with a car or flies above it, so it isn't on a fixed spot. */
  private moving(mode: CamMode): boolean {
    return mode in this.mounts || !usesSpot(mode, mode);
  }

  /** Does this track have such a camera? */
  has(mode: CamMode): boolean {
    return this.moving(mode) || this.spots.some((s) => usesSpot(mode, s.kind));
  }

  setMode(mode: CamMode) {
    this.mode = mode;
    this.spot = null;
    this.locked = false;
    this.snap();
  }

  /** Cut to a camera, on a given spot if it is a fixed one. */
  cutTo(mode: CamMode, spot: CameraSpot | null) {
    this.setMode(mode);
    this.spot = spot;
    this.locked = spot !== null;
  }

  /** Cut to the next position instead of moving there. */
  snap() {
    this.snapNext = true;
    this.shownFor = Infinity;
    this.heliSince = -Infinity;
  }

  /**
   * @param car the car to show
   * @param free true when nobody picked that car, so the helicopter may prefer a fight
   */
  update(tl: TimelineView, t: number, car: number, dt: number, free = false) {
    this.shownFor += dt;
    if ((this.mode === 'heli' || this.mode === 'top') && free) car = this.heliTarget(tl, t, car);
    const s = sampleCar(tl, t, car, this.s);
    this.speed = s.speed;
    this.target.set(s.x, s.y, s.z);
    if (this.target.distanceTo(this.lastTarget) > CUT_DISTANCE && this.moving(this.mode) && this.mode !== 'heli' && this.mode !== 'top') this.snapNext = true;
    this.lastTarget.copy(this.target);

    // Follow the direction of travel, not a spinning car's nose.
    const to = s.flags & FLAG.spinning && !this.snapNext ? this.heading : s.yaw - s.slide * 0.6;
    const rate = this.mode === 'heli' ? 0.6 : 4;
    this.heading = this.snapNext ? to : this.heading + turn(this.heading, to) * Math.min(1, dt * rate);
    this.fwd.set(Math.sin(this.heading), 0, Math.cos(this.heading));

    if (!this.moving(this.mode)) this.fixed(tl, t, car, s, dt);
    else if (this.mode === 'heli') this.heli(tl, t, car, s, dt);
    else if (this.mode === 'top') this.top(dt);
    else if (this.mounts[this.mode]) this.mounted(this.mounts[this.mode], s, dt);
    else this.follow(dt);

    const { camera } = this.stage;
    camera.updateProjectionMatrix();
    this.effects?.setViewport(this.stage.heightPx(), camera.fov);
    this.snapNext = false;
  }

  /**
   * Glide to the goal (or cut there) and look. The camera trails a moving car by
   * speed / rate metres; past RALLY_SPEED the rates go up, so a faster car doesn't run out of the picture.
   */
  private move(dt: number, rate: number, lookRate = rate) {
    const { camera } = this.stage;
    const quicker = Math.max(1, this.speed / RALLY_SPEED);
    rate *= quicker;
    lookRate *= quicker;
    camera.up.set(0, 1, 0);
    camera.position.lerp(this.goal, this.snapNext ? 1 : 1 - Math.exp(-dt * rate));
    this.look.lerp(this.lookGoal, this.snapNext ? 1 : 1 - Math.exp(-dt * lookRate));
    camera.lookAt(this.look);
  }

  private zoom(fov: number, dt: number) {
    const { camera } = this.stage;
    camera.fov = this.snapNext ? fov : camera.fov + (fov - camera.fov) * (1 - Math.exp(-dt * 3));
  }

  /** Chase: behind the car. Rear: ahead of it, looking back at whoever is behind. */
  private follow(dt: number) {
    const { goal, lookGoal, fwd, target, stage } = this;
    const rear = this.mode === 'rear';
    goal.copy(target).addScaledVector(fwd, rear ? (this.options.rear ?? 8) : -(this.options.chase ?? 8.8));
    if (rear) {
      // A little to the side, so the cars behind show past this one.
      goal.x += fwd.z * 2.6;
      goal.z -= fwd.x * 2.6;
    }
    goal.y = Math.max(goal.y, stage.groundAt(goal.x, goal.z) + (rear ? 0.4 : 1)) + (rear ? 2.1 : 3.2);
    lookGoal.copy(target).addScaledVector(fwd, rear ? -9 : 6);
    lookGoal.y += rear ? 0.6 : 0.9;
    stage.camera.fov = rear ? 48 : 55;
    this.move(dt, rear ? 9 : 5);
    stage.shadowAt?.(target, 60);
  }

  /** Fixed to the car. */
  private mounted(mount: Mount, s: CarSample, dt: number) {
    const { goal, lookGoal, target, tilt, stage } = this;
    tilt.set(-s.pitch, s.yaw, s.roll, 'YXZ');
    goal.set(...mount.at).applyEuler(tilt).add(target);
    lookGoal.set(...mount.look).applyEuler(tilt).add(target);
    stage.camera.fov = mount.fov;
    // Rigid on the car, with the view a touch damped so bumps don't rattle it.
    this.stage.camera.position.copy(goal);
    this.look.lerp(lookGoal, this.snapNext ? 1 : 1 - Math.exp(-dt * 14));
    this.stage.camera.up.set(0, 1, 0);
    this.stage.camera.lookAt(this.look);
    stage.shadowAt?.(target, 60);
  }

  /** The hottest battle, or the leaders when nobody is fighting. */
  private heliTarget(tl: TimelineView, t: number, leader: number): number {
    if (t - this.heliSince > HELI_HOLD || t < this.heliSince) {
      this.heliCar = hottestBattle(tl, t)?.cars[0] ?? leader;
      this.heliSince = t;
    }
    return this.heliCar;
  }

  /** High and to the side, wide enough for every car near the one it follows. */
  private heli(tl: TimelineView, t: number, car: number, s: CarSample, dt: number) {
    const { goal, lookGoal, fwd, target, stage } = this;
    let n = 1;
    let spread = 0;
    const cx = s.x;
    const cz = s.z;
    for (let i = 0; i < tl.carCount; i++) {
      if (i === car) continue;
      const o = sampleCar(tl, t, i, this.o);
      const d = Math.hypot(o.x - cx, o.z - cz);
      if (d > 28 || o.flags & (FLAG.retired | FLAG.finished)) continue;
      target.x += o.x;
      target.y += o.y;
      target.z += o.z;
      spread = Math.max(spread, d);
      n++;
    }
    // The sum started from the car itself.
    target.divideScalar(n);
    goal.copy(target).addScaledVector(fwd, -20);
    goal.x += fwd.z * 20;
    goal.z -= fwd.x * 20;
    goal.y += 24 + spread * 0.5;
    goal.y = Math.max(goal.y, stage.groundAt(goal.x, goal.z) + 18);
    lookGoal.copy(target).addScaledVector(fwd, 5);
    this.zoom(38 + spread * 0.5, dt);
    this.move(dt, 1.8, 3);
    stage.shadowAt?.(target, 90);
  }

  /** Straight down on the car, a little ahead of it. */
  private top(dt: number) {
    const { goal, lookGoal, fwd, target, stage } = this;
    lookGoal.copy(target).addScaledVector(fwd, 12);
    // Never quite vertical: the camera would have no "up" left.
    goal.set(lookGoal.x, lookGoal.y + 110, lookGoal.z + 14);
    this.zoom(38, dt);
    this.move(dt, 3);
    stage.shadowAt?.(target, 90);
  }

  /** The best of the spots this mode may use for a car, or null if none can see it. */
  bestSpot(car: CarSample, mode: CamMode = 'trackside'): { spot: CameraSpot; score: number } | null {
    const at = whereIs(this.track, car);
    let best: { spot: CameraSpot; score: number } | null = null;
    for (const spot of this.spots) {
      if (!usesSpot(mode, spot.kind)) continue;
      const score = spotScore(this.track, spot, car, at);
      if (score > 0 && (!best || score > best.score)) best = { spot, score };
    }
    return best;
  }

  private fixed(tl: TimelineView, t: number, car: number, s: CarSample, dt: number) {
    const { goal, lookGoal, target, stage } = this;

    // Change spot once this one has lost the car, or another sees it much better.
    const now = this.spot ? spotScore(this.track, this.spot, s) : 0;
    if (!this.locked && (!this.spot || this.shownFor > (now > 0 ? SPOT_HOLD : LOST_HOLD))) {
      const best = this.bestSpot(s, this.mode);
      if (best && best.spot !== this.spot && best.score > now + 0.5) {
        this.spot = best.spot;
        this.snapNext = true;
        this.shownFor = 0;
      }
    }
    this.spot ??= this.spots.find((p) => usesSpot(this.mode, p.kind)) ?? null;
    const spot = this.spot;
    if (!spot) return this.follow(dt);

    // Point at the car; if this spot can't see it, at the nearest one it can.
    let size = 4;
    if (spotScore(this.track, spot, s) === 0) {
      let near = REACH;
      let found = false;
      for (let i = 0; i < tl.carCount; i++) {
        const o = sampleCar(tl, t, i, this.o);
        const d = Math.hypot(o.x - spot.x, o.z - spot.z);
        if (d >= near || spotScore(this.track, spot, o) === 0) continue;
        near = d;
        found = true;
        target.set(o.x, o.y, o.z);
      }
      // Lost for a moment behind something: keep panning with it.
      if (!found && Math.hypot(s.x - spot.x, s.z - spot.z) > REACH) {
        target.set(spot.aimX, spot.aimY - 0.8, spot.aimZ);
        size = 7;
      }
    } else {
      // Keep a rival alongside or right behind in frame.
      let near = 11;
      let rx = s.x;
      let rz = s.z;
      for (let i = 0; i < tl.carCount; i++) {
        if (i === car) continue;
        const o = sampleCar(tl, t, i, this.o);
        const d = Math.hypot(o.x - s.x, o.z - s.z);
        if (d < near) [near, rx, rz] = [d, o.x, o.z];
      }
      if (near < 11) {
        // Fades out with distance, so the picture doesn't jump when a rival drops back.
        const w = 0.5 * Math.min(1, (11 - near) / 4);
        target.x += (rx - s.x) * w;
        target.z += (rz - s.z) * w;
        size += near * 0.25 * w * 2;
      }
    }
    goal.set(spot.x, spot.y, spot.z);
    lookGoal.copy(target);
    lookGoal.y += 0.8;
    const d = goal.distanceTo(lookGoal);
    this.zoom(Math.max(13, Math.min(58, (2 * Math.atan(size / d) * 180) / Math.PI)), dt);
    this.move(dt, Infinity, 9);
    stage.shadowAt?.(target, 70);
  }
}
