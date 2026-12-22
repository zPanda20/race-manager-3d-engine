/**
 * The light physics layer: Rapier, in plan view. Every car is a box body that
 * can move in x/z and turn about y (height, pitch and roll are the sim's own
 * vertical model). The scripted layer steers each body by setting its
 * velocity; Rapier resolves car-to-car contact, so bumps push cars apart,
 * shove them wide and turn them round.
 *
 * Rapier is deterministic for the same sequence of calls on the same build, so
 * its version is pinned exactly in package.json.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import * as D from '../math/dmath.ts';
import type { VehicleDef } from './types.ts';

let ready: Promise<void> | null = null;

/** Load the physics engine (WebAssembly) once. Await this before simulating. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export interface ContactStart {
  a: number;
  b: number;
}

export class PhysicsWorld {
  private world: RAPIER.World;
  private queue: RAPIER.EventQueue;
  private bodies: RAPIER.RigidBody[] = [];
  private colliders: RAPIER.Collider[] = [];
  private carOfCollider = new Map<number, number>();

  constructor(
    dt: number,
    private readonly vehicle: VehicleDef,
  ) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    this.world.timestep = dt;
    // Car-on-car contact in plan view doesn't need many solver passes.
    this.world.integrationParameters.numSolverIterations = 2;
    this.queue = new RAPIER.EventQueue(true);
  }

  /** Add a car at plan position (x, z), facing yaw (three.js style: atan2(fx, fz)). Returns its index. */
  addCar(x: number, z: number, yaw: number): number {
    const idx = this.bodies.length;
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, 0, z)
      .setRotation({ x: 0, y: D.sin(yaw / 2), z: 0, w: D.cos(yaw / 2) })
      .enabledTranslations(true, false, true)
      .enabledRotations(false, true, false)
      .setCanSleep(false);
    const body = this.world.createRigidBody(desc);
    const hx = this.vehicle.width / 2;
    const hz = this.vehicle.length / 2;
    const volume = 2 * hx * 1.4 * 2 * hz;
    const col = this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, 0.7, hz)
        .setDensity(this.vehicle.mass / volume)
        .setFriction(0.1)
        .setRestitution(0.25)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );
    this.bodies.push(body);
    this.colliders.push(col);
    this.enabled.push(true);
    this.carOfCollider.set(col.handle, idx);
    return idx;
  }

  private enabled: boolean[] = [];

  /**
   * Take part in the next step or not. The sim only steps Rapier when cars
   * are close together and integrates free-running cars itself; a car that
   * isn't close to anyone is switched off so its stale pose can't collide.
   */
  setEnabled(idx: number, on: boolean) {
    if (this.enabled[idx] === on) return;
    this.enabled[idx] = on;
    this.colliders[idx].setEnabled(on);
  }

  private level: number[] = [];

  /**
   * Where the lap crosses over itself: 1 on the bridge, -1 on the road below, 0
   * anywhere else. Cars on the two levels don't touch.
   */
  setLevel(idx: number, level: -1 | 0 | 1) {
    if ((this.level[idx] ?? 0) === level) return;
    this.level[idx] = level;
    // Rapier's groups: what it is (high 16 bits), and what it touches (low 16 bits).
    const [is, touches] = level === 1 ? [2, 1 | 2] : level === -1 ? [4, 1 | 4] : [1, 0xffff];
    this.colliders[idx].setCollisionGroups(((is << 16) | touches) >>> 0);
  }

  /** Set a car's pose and this step's velocity. */
  setState(idx: number, x: number, z: number, yaw: number, vx: number, vz: number, yawRate: number) {
    const b = this.bodies[idx];
    b.setTranslation({ x, y: 0, z }, false);
    b.setRotation({ x: 0, y: D.sin(yaw / 2), z: 0, w: D.cos(yaw / 2) }, false);
    b.setLinvel({ x: vx, y: 0, z: vz }, false);
    b.setAngvel({ x: 0, y: yawRate, z: 0 }, true);
  }

  pose(idx: number): { x: number; z: number; yaw: number; vx: number; vz: number; yawRate: number } {
    const b = this.bodies[idx];
    const p = b.translation();
    const q = b.rotation();
    const v = b.linvel();
    const w = b.angvel();
    // Rotation about y only: yaw = 2 atan2(qy, qw).
    return { x: p.x, z: p.z, yaw: 2 * D.atan2(q.y, q.w), vx: v.x, vz: v.z, yawRate: w.y };
  }

  /** Advance one step; returns car pairs that started touching. */
  step(): ContactStart[] {
    this.world.step(this.queue);
    const out: ContactStart[] = [];
    this.queue.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      const a = this.carOfCollider.get(h1);
      const b = this.carOfCollider.get(h2);
      if (a === undefined || b === undefined) return;
      out.push(a < b ? { a, b } : { a: b, b: a });
    });
    out.sort((p, q) => p.a - q.a || p.b - q.b);
    return out;
  }

  free() {
    this.queue.free();
    this.world.free();
  }
}
