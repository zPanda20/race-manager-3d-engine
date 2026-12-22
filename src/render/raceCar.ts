import * as THREE from 'three';
import { cloneCar, type CarInstance, type CarTemplate } from './carModel.ts';
import { drawFallbackLivery } from './fallbackLivery.ts';
import type { LiveryLayout } from './liveryLayout.ts';
import { configureLiveryTexture, createLiveryMaterial, setLiveryTexture } from './liveryMaterial.ts';
import { NumberPlates, type NumberStyle } from './numberPlates.ts';

/** What a car wears. */
export interface Livery {
  /** URL of an image painted on the template. Without one, a design is drawn from the two colours. */
  image?: string | null;
  /** Team colours: the generated design, and whatever shows through a transparent part of the image. */
  paint: string;
  paint2: string;
  number?: NumberStyle;
}

/** One car on the grid: shared geometry, its own livery materials and number plates. */
export class RaceCar {
  readonly car: CarInstance;
  readonly plates: NumberPlates;
  private readonly materials: Record<string, THREE.MeshStandardMaterial> = {};
  private numberValue: number | string = '';
  private numberStyle: NumberStyle = {};

  constructor(private readonly template: CarTemplate) {
    for (const [name, original] of Object.entries(template.liveryMaterials)) this.materials[name] = createLiveryMaterial(original, template.layout);
    this.car = cloneCar(template, this.materials);
    this.plates = new NumberPlates(template.plates);
    this.car.root.add(this.plates.group);
  }

  get object(): THREE.Group {
    return this.car.root;
  }

  /** Turn the front wheels (rad, positive = left). */
  steer(angle: number) {
    this.car.steerFL.rotation.y = angle;
    this.car.steerFR.rotation.y = angle;
  }

  setColours(paint: string, paint2: string) {
    for (const [name, m] of Object.entries(this.materials)) m.color.set(this.template.spec.livery[name] === 1 ? paint : paint2);
  }

  setLiveryTexture(tex: THREE.Texture | null) {
    for (const m of Object.values(this.materials)) setLiveryTexture(m, tex);
  }

  /** Put a livery on. An image that won't load gives the generated design and a warning. */
  async applyLivery(l: Livery) {
    this.setColours(l.paint, l.paint2);
    this.setLiveryTexture(await liveryTexture(l, this.template.layout));
    this.setNumber(this.numberValue, l.number ?? {});
  }

  setNumber(n: number | string, style?: NumberStyle) {
    this.numberValue = n;
    if (style) this.numberStyle = style;
    this.plates.set(this.numberValue, this.numberStyle);
  }

  dispose() {
    this.plates.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
  }
}

const images = new Map<string, Promise<THREE.Texture>>();
const generated = new Map<string, THREE.CanvasTexture>();

/** The texture for a livery. Each image and each generated design is made once and shared. */
export async function liveryTexture(l: Livery, layout: LiveryLayout): Promise<THREE.Texture> {
  if (l.image) {
    try {
      return await loadImage(l.image, layout);
    } catch (err) {
      images.delete(l.image);
      console.warn(`livery ${l.image} could not be loaded, using a generated design`, err);
    }
  }
  const key = JSON.stringify([l.paint, l.paint2, layout.panels]);
  let t = generated.get(key);
  if (!t) {
    const canvas = document.createElement('canvas');
    canvas.width = layout.width;
    canvas.height = layout.height;
    drawFallbackLivery(canvas.getContext('2d')!, layout, l.paint, l.paint2);
    t = configureLiveryTexture(new THREE.CanvasTexture(canvas));
    generated.set(key, t);
  }
  return t;
}

function loadImage(url: string, { width, height }: LiveryLayout): Promise<THREE.Texture> {
  let p = images.get(url);
  if (!p) {
    p = new THREE.TextureLoader().loadAsync(url).then((t) => {
      const img = t.image as HTMLImageElement;
      if (img.width !== width || img.height !== height) console.warn(`livery ${url} is ${img.width}x${img.height}, not ${width}x${height}. It will be stretched.`);
      return configureLiveryTexture(t);
    });
    images.set(url, p);
  }
  return p;
}
