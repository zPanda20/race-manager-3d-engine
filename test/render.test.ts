/** The parts of render that work without a GPU: template layouts, the car loader and the projection's place on the car. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { BOX_CAR, buildBoxCar } from '../demo/boxCar.ts';
import { carToTemplate, cloneCar, createLiveryMaterial, liveryLayout, panelById, panelPixelSize, prepareCar, RALLY_CAR_LAYOUT, setLamps } from '../src/render.ts';
import { buildTrackModel } from '../src/render/trackModel.ts';
import { plateBasis } from '../src/render/numberPlates.ts';
import { Track } from '../src/index.ts';
import { pitTrack } from './fixtures/pitTrack.ts';

test("RallyX's liveries fit: the same template, pixel for pixel", () => {
  const { panels, ...size } = RALLY_CAR_LAYOUT;
  assert.deepEqual(size, { width: 2048, height: 1024, pxPerM: 230 });
  // From RallyX's src/livery/layout.ts.
  const want = { left: [24, 46, 4.3, 1.65], right: [1035, 46, 4.3, 1.65], top: [24, 506, 4.3, 1.95], front: [1035, 506, 1.95, 1.65], rear: [1505.5, 506, 1.95, 1.65] };
  assert.deepEqual(Object.fromEntries(panels.map((p) => [p.id, [p.x, p.y, p.widthM, p.heightM]])), want);
});

test('any car gets five panels that fit the image and do not overlap', () => {
  for (const box of [{ length: 5.5, width: 2, height: 1.15 }, { length: 3, width: 2.4, height: 2.2 }, { length: 7, width: 1.6, height: 1 }]) {
    const l = liveryLayout(box);
    const rects = l.panels.map((p) => ({ id: p.id, x0: p.x, y0: p.y, x1: p.x + panelPixelSize(l, p).w, y1: p.y + panelPixelSize(l, p).h }));
    for (const r of rects) assert.ok(r.x0 >= 0 && r.y0 >= 0 && r.x1 <= l.width && r.y1 <= l.height, JSON.stringify({ box, r }));
    for (const a of rects) for (const b of rects) if (a !== b) assert.ok(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0, `${a.id} is over ${b.id}`);
  }
});

test('text on any panel reads the right way round', () => {
  const l = RALLY_CAR_LAYOUT;
  // Standing on the car's left, its front is to the left; on its right, to the right.
  const x = (id: 'left' | 'right' | 'front', p: [number, number, number]) => carToTemplate(l, panelById(l, id), p)[0];
  assert.ok(x('left', [0, 1, 2]) < x('left', [0, 1, -2]));
  assert.ok(x('right', [0, 1, 2]) > x('right', [0, 1, -2]));
  // Facing the car, its left is on your right.
  assert.ok(x('front', [0.5, 1, 0]) > x('front', [-0.5, 1, 0]));
});

test('the car loader follows the node names', () => {
  const template = prepareCar(buildBoxCar(), BOX_CAR);
  const materials = { Paint: createLiveryMaterial(template.liveryMaterials.Paint, template.layout), Paint2: createLiveryMaterial(template.liveryMaterials.Paint2, template.layout) };
  const [a, b] = [cloneCar(template, materials), cloneCar(template, materials)];
  assert.notEqual(a.wheels.FL, b.wheels.FL);
  assert.ok(Math.abs(a.wheelRadius - 0.34) < 1e-6);
  assert.deepEqual(Object.values(a.axles).map((v) => +v.toFixed(3)), [1.7, -1.7, 0.78]);
  // Steering turns the front wheel on the spot; rolling is the wheel's own business.
  a.steerFL.rotation.y = 0.3;
  a.root.updateMatrixWorld(true);
  const at = a.wheels.FL.getWorldPosition(new THREE.Vector3());
  assert.deepEqual(at.toArray().map((v) => +v.toFixed(3)), [0.8, 0.34, 1.7]);
  const used = new Set<THREE.Material>();
  a.root.traverse((o) => (o as THREE.Mesh).isMesh && used.add((o as THREE.Mesh).material as THREE.Material));
  assert.ok(used.has(materials.Paint) && used.has(materials.Paint2) && !used.has(template.liveryMaterials.Paint));
});

test('a model that breaks the convention says what is missing', () => {
  const scene = buildBoxCar();
  scene.getObjectByName('Wheel_RR')!.name = 'wheel4';
  assert.throws(() => prepareCar(scene, BOX_CAR), /node Wheel_RR/);
  assert.throws(() => prepareCar(buildBoxCar(), { ...BOX_CAR, livery: { ...BOX_CAR.livery, Stripe: 2 } }), /material Stripe/);
});

test('prepare can change the model and move the plates; lamps go on and off', () => {
  const scene = buildBoxCar();
  const lamp = Object.assign(new THREE.MeshStandardMaterial(), { name: 'Taillight' });
  scene.getObjectByName('Body')!.add(new THREE.Mesh(new THREE.BoxGeometry(), lamp));
  const plate = { ...BOX_CAR.plates[0], name: 'measured' };
  const template = prepareCar(scene, { ...BOX_CAR, lamps: { Taillight: { color: '#ff0000', strength: 0.8 } }, prepare: () => [plate] });
  assert.deepEqual(template.plates, [plate]);
  setLamps(template, true);
  assert.ok(Math.abs(lamp.emissive.r - 0.8) < 1e-6);
  setLamps(template, false);
  assert.equal(lamp.emissive.r, 0);
});

test('cars with one layout share a shader, another layout gets its own', () => {
  const m = new THREE.MeshStandardMaterial();
  const key = (l = RALLY_CAR_LAYOUT) => createLiveryMaterial(m, l).customProgramCacheKey();
  assert.equal(key(), key());
  assert.notEqual(key(), key(BOX_CAR.layout));
});

test('numbers face outwards and read left to right', () => {
  const axes = (normal: [number, number, number], up: [number, number, number]) => {
    const [x, y, z] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    plateBasis({ normal, up }).extractBasis(x, y, z);
    return [x, y, z].map((v) => v.toArray().map((n) => Math.round(n) + 0));
  };
  // The same as RallyX's door and roof plates.
  assert.deepEqual(axes([1, 0, 0], [0, 1, 0]), [[0, 0, -1], [0, 1, 0], [1, 0, 0]]);
  assert.deepEqual(axes([-1, 0, 0], [0, 1, 0]), [[0, 0, 1], [0, 1, 0], [-1, 0, 0]]);
  assert.deepEqual(axes([0, 1, 0], [0, 0, 1]), [[-1, 0, 0], [0, 0, 1], [0, 1, 0]]);
});

test('the plain track model covers every road and faces up', () => {
  const track = new Track(pitTrack);
  const model = buildTrackModel(track);
  const names = model.children.map((c) => c.name);
  for (const n of ['Ground', 'Road_main_asphalt', 'Road_pit_asphalt', 'Lines_main', 'Marks']) assert.ok(names.includes(n), n);
  const box = new THREE.Box3().setFromObject(model.getObjectByName('Road_main_asphalt')!);
  assert.ok(box.max.x > 420 && box.min.x < -420);
  const normals = (model.getObjectByName('Road_main_asphalt') as THREE.Mesh).geometry.attributes.normal;
  for (let i = 0; i < normals.count; i += 97) assert.ok(normals.getY(i) > 0.9);
});
