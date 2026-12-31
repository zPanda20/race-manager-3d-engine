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
import { RALLY_CAR_LAYOUT } from './liveryLayout.js';
const WHEELS = ['FL', 'FR', 'RL', 'RR'];
const isMesh = (o) => o.isMesh;
const materialsOf = (m) => (Array.isArray(m.material) ? m.material : [m.material]);
/** Check a freshly loaded model and get it ready. Works in the browser and in Node; throws with everything that is missing. */
export function prepareCar(scene, spec) {
    const root = spec.root ? scene.getObjectByName(spec.root) : (scene.getObjectByName('Body')?.parent ?? undefined);
    const problems = [];
    if (!root)
        throw new Error(`car model: ${spec.root ?? 'Body (inside a parent node)'} not found`);
    for (const n of ['Body', ...WHEELS.map((w) => `Wheel_${w}`)])
        if (!root.getObjectByName(n))
            problems.push(`node ${n}`);
    const plates = problems.length ? spec.plates : (spec.prepare?.(root) ?? spec.plates);
    const liveryMaterials = {};
    root.traverse((o) => {
        if (isMesh(o))
            for (const m of materialsOf(o))
                if (m.name in spec.livery)
                    liveryMaterials[m.name] = m;
    });
    for (const n of Object.keys(spec.livery))
        if (!liveryMaterials[n])
            problems.push(`material ${n}`);
    if (problems.length)
        throw new Error(`car model: ${problems.join(', ')} not found`);
    // Where the file put the car in its scene doesn't matter.
    root.removeFromParent();
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    return { root, spec, layout: spec.layout ?? RALLY_CAR_LAYOUT, plates, liveryMaterials };
}
/** Browser: fetch a .glb and get it ready. Do it once per model. */
export async function loadCar(url, spec) {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    return prepareCar((await new GLTFLoader().loadAsync(url)).scene, spec);
}
/** Light a car's lamps, or put them out. All cars from one template share them. */
export function setLamps(template, on) {
    template.root.traverse((o) => {
        if (!isMesh(o))
            return;
        for (const m of materialsOf(o)) {
            const lamp = template.spec.lamps?.[m.name];
            if (lamp)
                m.emissive.set(on ? lamp.color : 0).multiplyScalar(lamp.strength);
        }
    });
}
/** Clone the car. Geometry and the other materials are shared; the livery ones are replaced by the caller's. */
export function cloneCar(template, materials) {
    const model = template.root.clone(true);
    const root = new THREE.Group();
    root.name = 'Car';
    root.add(model);
    model.traverse((o) => {
        if (!isMesh(o))
            return;
        o.material = Array.isArray(o.material) ? o.material.map((m) => materials[m.name] ?? m) : (materials[o.material.name] ?? o.material);
    });
    root.updateMatrixWorld(true);
    const wheels = Object.fromEntries(WHEELS.map((w) => [w, model.getObjectByName(`Wheel_${w}`)]));
    const [fl, rl] = [wheels.FL, wheels.RL].map((w) => w.getWorldPosition(new THREE.Vector3()));
    // A group at the wheel's place with the wheel inside, keeping its own
    // rotation (the right wheels may be turned 180 degrees on Y).
    const pivot = (w, name) => {
        const g = new THREE.Group();
        g.name = name;
        g.position.copy(w.position);
        w.parent.add(g);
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
