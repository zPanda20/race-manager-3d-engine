import * as THREE from 'three';

/**
 * Runtime race numbers: one small canvas texture per car, shown on every plate
 * the car's spec lists. One livery can carry any number.
 */

/** Width / height, the same for all plates. */
export const PLATE_ASPECT = 1.5;

type Vec3 = readonly [number, number, number];

/** Where a plate goes on the car. Car space: metres, +X the car's left, +Y up, +Z the front. */
export interface PlateSpot {
  name: string;
  center: Vec3;
  /** Which way it faces: outwards from the bodywork. */
  normal: Vec3;
  /** Roughly which way the top of the number points. */
  up: Vec3;
  /** Width (m). The height follows from PLATE_ASPECT. */
  width: number;
}

/** A named plate, 'none', or any CSS hex colour for the plate background. */
export type PlateStyle = 'white' | 'black' | 'yellow' | 'none' | `#${string}`;

export interface NumberStyle {
  /** Number colour, CSS. Defaults depend on the plate. */
  color?: string;
  /** Plate background. 'none' draws the number straight on the livery. */
  plate?: PlateStyle;
}

const PLATE_BG: Record<'white' | 'black' | 'yellow', string> = {
  white: '#f4f4f1',
  black: '#111214',
  yellow: '#ffd21f',
};
const DEFAULT_NUMBER: Record<'white' | 'black' | 'yellow' | 'none', string> = {
  white: '#111214',
  black: '#f4f4f1',
  yellow: '#111214',
  none: '#ffffff',
};

const CANVAS_W = 384;
const CANVAS_H = Math.round(CANVAS_W / PLATE_ASPECT);

export function drawNumberPlate(
  ctx: CanvasRenderingContext2D,
  number: number | string,
  style: NumberStyle = {},
) {
  const plate = style.plate ?? 'white';
  const hex = plate.startsWith('#');
  const background = hex ? plate : plate === 'none' ? '' : PLATE_BG[plate as keyof typeof PLATE_BG];
  const color = style.color ?? (hex ? contrastingInk(plate) : DEFAULT_NUMBER[plate as keyof typeof DEFAULT_NUMBER]);
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (plate !== 'none') {
    const r = h * 0.12;
    ctx.fillStyle = background;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, r);
    ctx.fill();
    ctx.lineWidth = h * 0.035;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.roundRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12, r * 0.7);
    ctx.stroke();
  }
  const text = String(number);
  let size = h * 0.78;
  ctx.font = `900 ${size}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
  const maxW = w * 0.84;
  const measured = ctx.measureText(text).width;
  if (measured > maxW) {
    size *= maxW / measured;
    ctx.font = `900 ${size}px "Arial Black", "Segoe UI Black", Impact, sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (plate === 'none') {
    ctx.lineWidth = size * 0.1;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineJoin = 'round';
    ctx.strokeText(text, w / 2, h * 0.54);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, h * 0.54);
}

/** Black or white, whichever reads better on a hex background. */
function contrastingInk(hexColour: string): string {
  const n = parseInt(hexColour.slice(1, 7).padEnd(6, '0'), 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum > 140 ? DEFAULT_NUMBER.white : DEFAULT_NUMBER.black;
}

export class NumberPlates {
  readonly group = new THREE.Group();
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly geometry = new THREE.PlaneGeometry(1, 1 / PLATE_ASPECT);

  constructor(spots: readonly PlateSpot[]) {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    this.ctx = canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.material = new THREE.MeshStandardMaterial({
      map: this.texture,
      transparent: true,
      roughness: 0.55,
      metalness: 0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.group.name = 'NumberPlates';
    for (const spot of spots) {
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.name = `Plate_${spot.name}`;
      mesh.quaternion.setFromRotationMatrix(plateBasis(spot));
      mesh.position.set(...spot.center).addScaledVector(new THREE.Vector3(...spot.normal).normalize(), 0.004);
      mesh.scale.setScalar(spot.width);
      this.group.add(mesh);
    }
  }

  set(number: number | string, style?: NumberStyle) {
    drawNumberPlate(this.ctx, number, style);
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    this.texture.dispose();
    this.material.dispose();
  }
}

/** Turns a plate drawn facing +Z to its spot, so the number reads left to right for someone looking at it. */
export function plateBasis({ normal, up }: Pick<PlateSpot, 'normal' | 'up'>): THREE.Matrix4 {
  const n = new THREE.Vector3(...normal).normalize();
  const right = new THREE.Vector3(...up).cross(n).normalize();
  return new THREE.Matrix4().makeBasis(right, n.clone().cross(right), n);
}
