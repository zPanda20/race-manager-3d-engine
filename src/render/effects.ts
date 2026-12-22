/**
 * Pooled particles for the race view: dust on the dirt, tyre smoke, engine
 * smoke, sparks, and water, mud and ice thrown up by the wheels. One THREE.Points draw call; soft round sprites sized in
 * world units. Visual only: the renderer emits them from the timeline as it
 * plays (the randomness here never touches the simulation).
 */
import * as THREE from 'three';

/** The usual dust: golden, sandy dirt. */
const TAN = '#bd9e70';

export type ParticleKind = 'dust' | 'tyreSmoke' | 'smoke' | 'spark' | 'splash' | 'spray' | 'mist' | 'mud';

interface KindDef {
  colour: [number, number, number];
  /** Random brightness variation. */
  shade: number;
  life: [number, number];
  size: [number, number];
  alpha: number;
  gravity: number;
  drag: number;
  rise: number;
}

/** Particles are drawn unlit, in the colour as it shows on screen. */
function rgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex).getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  return [c.r, c.g, c.b];
}

const KINDS: Record<ParticleKind, KindDef> = {
  dust: { colour: rgb(TAN), shade: 0.1, life: [1.3, 2.4], size: [1.0, 5.0], alpha: 0.5, gravity: 0, drag: 1.6, rise: 0.4 },
  tyreSmoke: { colour: [0.88, 0.88, 0.9], shade: 0.06, life: [1.2, 2.0], size: [0.8, 4.0], alpha: 0.45, gravity: 0, drag: 2.0, rise: 0.6 },
  smoke: { colour: [0.22, 0.22, 0.24], shade: 0.08, life: [1.6, 2.6], size: [0.7, 3.6], alpha: 0.6, gravity: 0, drag: 1.2, rise: 1.4 },
  /** Drops of water, up and down again. */
  splash: { colour: [0.9, 0.95, 0.98], shade: 0.06, life: [0.7, 1.2], size: [0.2, 0.62], alpha: 0.75, gravity: -9.8, drag: 0.5, rise: 0 },
  /** The fine mist around them, and ice dust off a sliding tyre: low and soon gone. */
  spray: { colour: [0.86, 0.91, 0.95], shade: 0.05, life: [0.5, 1.0], size: [0.5, 2.6], alpha: 0.38, gravity: -2.5, drag: 1.8, rise: 0 },
  /** The cloud a car drags along behind it on a wet road. */
  mist: { colour: [0.8, 0.84, 0.88], shade: 0.05, life: [0.6, 1.3], size: [0.7, 4.4], alpha: 0.24, gravity: -0.3, drag: 1.5, rise: 0.5 },
  /** Clods off wet dirt, in a darker shade of the track's dust. */
  mud: { colour: rgb(TAN), shade: 0.12, life: [0.5, 1.0], size: [0.07, 0.17], alpha: 1, gravity: -9.8, drag: 0.4, rise: 0 },
  spark: { colour: [1.0, 0.78, 0.32], shade: 0.15, life: [0.25, 0.55], size: [0.28, 0.12], alpha: 1, gravity: -9.8, drag: 0.6, rise: 0 },
};

const VERT = /* glsl */ `
attribute float size;
attribute float alpha;
attribute vec3 tint;
varying float vAlpha;
varying vec3 vTint;
uniform float scale;
uniform float light;
void main() {
  vAlpha = alpha;
  vTint = tint * light;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * scale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;
const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = vAlpha * (1.0 - smoothstep(0.25, 0.5, d));
  if (a < 0.01) discard;
  gl_FragColor = vec4(vTint, a);
}
`;

export class Effects {
  readonly object: THREE.Points;
  private readonly max: number;
  private count = 0;
  // Per particle state (struct of arrays).
  private px: Float32Array;
  private py: Float32Array;
  private pz: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private kind: Uint8Array;
  private shade: Float32Array;
  private readonly kindList: ParticleKind[] = ['dust', 'tyreSmoke', 'smoke', 'spark', 'splash', 'spray', 'mist', 'mud'];
  private geo: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private dustRgb = KINDS.dust.colour;
  private mudRgb = KINDS.mud.colour;

  /** Brightness of the dust and smoke, which the scene's lights don't reach. */
  set light(v: number) {
    this.material.uniforms.light.value = v;
  }

  /** Colour of the dust, as a hex string. Wet dirt is a darker shade of it. */
  set dust(hex: string) {
    this.dustRgb = rgb(hex);
    this.mudRgb = [this.dustRgb[0] * 0.42, this.dustRgb[1] * 0.4, this.dustRgb[2] * 0.38];
  }

  constructor(max = 4000) {
    this.max = max;
    this.px = new Float32Array(max);
    this.py = new Float32Array(max);
    this.pz = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.vz = new Float32Array(max);
    this.age = new Float32Array(max);
    this.life = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.shade = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { scale: { value: 600 }, light: { value: 1 } },
      transparent: true,
      depthWrite: false,
    });
    this.object = new THREE.Points(this.geo, this.material);
    this.object.frustumCulled = false;
    this.object.renderOrder = 2;
  }

  /** Match point sizes to the viewport (call on resize / fov change). */
  setViewport(heightPx: number, fovDeg: number) {
    this.material.uniforms.scale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  clear() {
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }

  /** Emit `n` particles of a kind at a point, with a base velocity and a random spread. */
  emit(kind: ParticleKind, n: number, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, spread = 1) {
    const k = KINDS[kind];
    const ki = this.kindList.indexOf(kind);
    for (let j = 0; j < n; j++) {
      // Pool full: overwrite the oldest-looking slot (a random one is good enough).
      const i = this.count < this.max ? this.count++ : Math.floor(Math.random() * this.max);
      this.px[i] = x + (Math.random() - 0.5) * 0.4;
      this.py[i] = y + Math.random() * 0.2;
      this.pz[i] = z + (Math.random() - 0.5) * 0.4;
      this.vx[i] = vx + (Math.random() - 0.5) * 2 * spread;
      this.vy[i] = vy + Math.random() * spread;
      this.vz[i] = vz + (Math.random() - 0.5) * 2 * spread;
      this.age[i] = 0;
      this.life[i] = k.life[0] + Math.random() * (k.life[1] - k.life[0]);
      this.kind[i] = ki;
      this.shade[i] = 1 + (Math.random() - 0.5) * 2 * k.shade;
    }
  }

  /** Age and move particles by dt (playback seconds), then upload. */
  update(dt: number) {
    const pos = this.geo.attributes.position.array as Float32Array;
    const size = this.geo.attributes.size.array as Float32Array;
    const alpha = this.geo.attributes.alpha.array as Float32Array;
    const tint = this.geo.attributes.tint.array as Float32Array;
    let n = this.count;
    for (let i = 0; i < n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        // Swap-remove.
        n--;
        this.px[i] = this.px[n];
        this.py[i] = this.py[n];
        this.pz[i] = this.pz[n];
        this.vx[i] = this.vx[n];
        this.vy[i] = this.vy[n];
        this.vz[i] = this.vz[n];
        this.age[i] = this.age[n];
        this.life[i] = this.life[n];
        this.kind[i] = this.kind[n];
        this.shade[i] = this.shade[n];
        i--;
        continue;
      }
      const k = KINDS[this.kindList[this.kind[i]]];
      const drag = Math.exp(-k.drag * dt);
      this.vx[i] *= drag;
      this.vz[i] *= drag;
      this.vy[i] = this.vy[i] * drag + (k.gravity + k.rise) * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
    }
    this.count = n;
    for (let i = 0; i < n; i++) {
      const k = KINDS[this.kindList[this.kind[i]]];
      const f = this.age[i] / this.life[i];
      pos[i * 3] = this.px[i];
      pos[i * 3 + 1] = this.py[i];
      pos[i * 3 + 2] = this.pz[i];
      size[i] = k.size[0] + (k.size[1] - k.size[0]) * Math.sqrt(f);
      alpha[i] = k.alpha * (1 - f) * Math.min(1, f * 8 + 0.2);
      const s = this.shade[i];
      const colour = k === KINDS.dust ? this.dustRgb : k === KINDS.mud ? this.mudRgb : k.colour;
      tint[i * 3] = Math.min(1, colour[0] * s);
      tint[i * 3 + 1] = Math.min(1, colour[1] * s);
      tint[i * 3 + 2] = Math.min(1, colour[2] * s);
    }
    for (const name of ['position', 'size', 'alpha', 'tint']) this.geo.attributes[name].needsUpdate = true;
    this.geo.setDrawRange(0, n);
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}
