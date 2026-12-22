/**
 * Loading a car that follows the node-name convention:
 *
 *   Body, Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR (wheels roll on their local X)
 *   metres, +Y up, front faces +Z, origin on the ground under the car's centre
 *   plainly named materials; the ones listed in the spec take the livery
 *
 * The file is never changed: anything it needs is done here, once, at load time.
 */
import * as THREE from 'three';
import { RALLY_CAR_LAYOUT, type LiveryLayout } from './liveryLayout.ts';
import type { PlateSpot } from './numberPlates.ts';

export type WheelId = 'FL' | 'FR' | 'RL' | 'RR';
const WHEELS: readonly WheelId[] = ['FL', 'FR', 'RL', 'RR'];

export interface CarSpec {
  /** Name of the node to use as the car. Default: whatever `Body` sits in. */
  root?: string;
  /**
   * Materials that take the livery, and which team colour shows where the
   * livery image is transparent: 1 or 2. RallyX: { Paint: 1, Paint2: 2, Stripe: 2 }.
   */
  livery: Record<string, 1 | 2>;
  /** The template its liveries are painted on. Default: RallyX's rally car. */
  layout?: LiveryLayout;
  /** Where the race numbers go. */
  plates: PlateSpot[];
  /** Materials that light up at night: colour and strength. */
  lamps?: Record<string, { color: THREE.ColorRepresentation; strength: number }>;
  /** Where engine smoke comes out (car space). Default: over the front axle. */
  engine?: [number, number, number];
  /**
   * Changes to this model at load time, before it is cloned: hide a baked-in
   * number, fix a normal. May return plates measured on the model, which replace `plates`.
   */
  prepare?(root: THREE.Object3D): PlateSpot[] | void;
}

export interface CarTemplate {
  /** The car after its load-time changes. Don't add it to a scene; make a RaceCar from it. */
  root: THREE.Object3D;
  spec: CarSpec;
  layout: LiveryLayout;
  plates: PlateSpot[];
  /** The model's own materials that take the livery, by name. */
  liveryMaterials: Record<string, THREE.MeshStandardMaterial>;
}

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh;
const materialsOf = (m: THREE.Mesh): THREE.Material[] => (Array.isArray(m.material) ? m.material : [m.material]);

/** Check a freshly loaded model and get it ready. Works in the browser and in Node; throws with everything that is missing. */
export function prepareCar(scene: THREE.Object3D, spec: CarSpec): CarTemplate {
  const root = spec.root ? scene.getObjectByName(spec.root) : (scene.getObjectByName('Body')?.parent ?? undefined);
  const problems: string[] = [];
  if (!root) throw new Error(`car model: ${spec.root ?? 'Body (inside a parent node)'} not found`);
  for (const n of ['Body', ...WHEELS.map((w) => `Wheel_${w}`)]) if (!root.getObjectByName(n)) problems.push(`node ${n}`);

  const plates = problems.length ? spec.plates : (spec.prepare?.(root) ?? spec.plates);
  const liveryMaterials: CarTemplate['liveryMaterials'] = {};
  root.traverse((o) => {
    if (isMesh(o)) for (const m of materialsOf(o)) if (m.name in spec.livery) liveryMaterials[m.name] = m as THREE.MeshStandardMaterial;
  });
  for (const n of Object.keys(spec.livery)) if (!liveryMaterials[n]) problems.push(`material ${n}`);
  if (problems.length) throw new Error(`car model: ${problems.join(', ')} not found`);
  // Where the file put the car in its scene doesn't matter.
  root.removeFromParent();
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  return { root, spec, layout: spec.layout ?? RALLY_CAR_LAYOUT, plates, liveryMaterials };
}

/** Browser: fetch a .glb and get it ready. Do it once per model. */
export async function loadCar(url: string, spec: CarSpec): Promise<CarTemplate> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  return prepareCar((await new GLTFLoader().loadAsync(url)).scene, spec);
}

/** Light a car's lamps, or put them out. All cars from one template share them. */
export function setLamps(template: CarTemplate, on: boolean) {
  template.root.traverse((o) => {
    if (!isMesh(o)) return;
    for (const m of materialsOf(o)) {
      const lamp = template.spec.lamps?.[m.name];
      if (lamp) (m as THREE.MeshStandardMaterial).emissive.set(on ? lamp.color : 0).multiplyScalar(lamp.strength);
    }
  });
}

export interface CarInstance {
  root: THREE.Group;
  /** Groups around the front wheels. Rotate on Y to steer. */
  steerFL: THREE.Group;
  steerFR: THREE.Group;
  /** Rotate on local X to roll. */
  wheels: Record<WheelId, THREE.Object3D>;
  wheelRadius: number;
  /** Where the axles are (z) and half the distance between a pair of wheels (m). */
  axles: { front: number; rear: number; halfTrack: number };
  engine: [number, number, number];
}

/** Clone the car. Geometry and the other materials are shared; the livery ones are replaced by the caller's. */
export function cloneCar(template: CarTemplate, materials: Record<string, THREE.Material>): CarInstance {
  const model = template.root.clone(true);
  const root = new THREE.Group();
  root.name = 'Car';
  root.add(model);
  model.traverse((o) => {
    if (!isMesh(o)) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => materials[m.name] ?? m) : (materials[o.material.name] ?? o.material);
  });
  root.updateMatrixWorld(true);
  const wheels = Object.fromEntries(WHEELS.map((w) => [w, model.getObjectByName(`Wheel_${w}`)!])) as CarInstance['wheels'];
  const [fl, rl] = [wheels.FL, wheels.RL].map((w) => w.getWorldPosition(new THREE.Vector3()));

  // A group at the wheel's place with the wheel inside, keeping its own
  // rotation (the right wheels may be turned 180 degrees on Y).
  const pivot = (w: THREE.Object3D, name: string) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(w.position);
    w.parent!.add(g);
    w.position.set(0, 0, 0);
    g.add(w);
    return g;
  };
  return {
    root,
    steerFL: pivot(wheels.FL, 'Steer_FL'),
    steerFR: pivot(wheels.FR, 'Steer_FR'),
    wheels,
    // The origin is on the ground, so the hub's height is the radius.
    wheelRadius: rl.y,
    axles: { front: fl.z, rear: rl.z, halfTrack: Math.abs(rl.x) },
    engine: template.spec.engine ?? [0, 1, fl.z - 0.12],
  };
}
