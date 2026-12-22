/**
 * A stand-in open-wheel car made of boxes, following the node-name convention,
 * so the demo and the tests need no model file. A game loads its own .glb with
 * loadCar() and a spec like this one.
 */
import * as THREE from 'three';
import { liveryLayout, type CarSpec } from '../src/render.ts';

export const BOX_CAR: CarSpec = {
  livery: { Paint: 1, Paint2: 2 },
  layout: liveryLayout({ length: 5.5, width: 2.0, height: 1.15 }),
  plates: [
    { name: 'nose', center: [0, 0.561, 1.55], normal: [0, 1, 0.2], up: [0, 0, -1], width: 0.34 },
    { name: 'left', center: [0.7, 0.42, -0.35], normal: [1, 0, 0], up: [0, 1, 0], width: 0.5 },
    { name: 'right', center: [-0.7, 0.42, -0.35], normal: [-1, 0, 0], up: [0, 1, 0], width: 0.5 },
  ],
  engine: [0, 0.8, -1.4],
};

export function buildBoxCar(): THREE.Group {
  const material = (name: string, color: string, roughness = 0.6) => Object.assign(new THREE.MeshStandardMaterial({ color, roughness, flatShading: true }), { name });
  const paint = material('Paint', '#cccccc', 0.4);
  const paint2 = material('Paint2', '#666666', 0.4);
  const trim = material('Trim', '#1b1d21');
  const tyre = material('Tyre', '#17181a', 0.95);
  const rim = material('Rim', '#8d9299', 0.35);

  const scene = new THREE.Group();
  const car = new THREE.Group();
  car.name = 'BoxCar';
  scene.add(car);
  const body = new THREE.Group();
  body.name = 'Body';
  car.add(body);
  const box = (m: THREE.Material, w: number, h: number, l: number, x: number, y: number, z: number, pitch = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m);
    // The livery is projected in body space, so bake each part's place in.
    mesh.geometry.rotateX(pitch).translate(x, y, z);
    body.add(mesh);
  };
  box(trim, 1.5, 0.05, 3.9, 0, 0.1, -0.35); // floor
  box(paint, 0.62, 0.42, 2.3, 0, 0.4, 0.15); // tub
  box(paint, 0.36, 0.22, 1.7, 0, 0.42, 1.75, 0.09); // nose
  for (const side of [1, -1]) {
    box(paint, 0.42, 0.38, 1.7, side * 0.49, 0.33, -0.55); // sidepod
    box(paint2, 0.04, 0.24, 0.5, side * 0.96, 0.22, 2.45); // front wing end
    box(paint2, 0.04, 0.55, 0.5, side * 0.5, 0.85, -2.4); // rear wing end
    box(trim, 0.05, 0.05, 0.62, side * 0.24, 0.74, 0.35); // halo
  }
  box(paint2, 1.9, 0.05, 0.45, 0, 0.14, 2.45); // front wing
  box(paint2, 1.0, 0.06, 0.4, 0, 1.08, -2.4); // rear wing
  box(paint, 0.34, 0.42, 1.7, 0, 0.72, -1.15, -0.1); // engine cover
  box(trim, 0.42, 0.06, 0.6, 0, 0.62, 0.35); // cockpit
  box(rim, 0.24, 0.24, 0.26, 0, 0.76, 0.2); // helmet

  for (const [name, x, z] of [['FL', 0.8, 1.7], ['FR', -0.8, 1.7], ['RL', 0.78, -1.7], ['RR', -0.78, -1.7]] as const) {
    const wheel = new THREE.Group();
    wheel.name = `Wheel_${name}`;
    wheel.position.set(x, 0.34, z);
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.34, 14).rotateZ(Math.PI / 2), tyre));
    wheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.36, 7).rotateZ(Math.PI / 2), rim));
    car.add(wheel);
  }
  return scene;
}
