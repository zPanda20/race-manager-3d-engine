/** Renderer, scene, sky and sun. A game with its own scene only needs to give the camera rig a RigStage. */
import * as THREE from 'three';
import type { Track } from '../track/track.ts';
import type { RigStage } from './cameraRig.ts';

export interface Stage extends RigStage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  shadowAt(focus: THREE.Vector3, halfSize: number): void;
  /** Match the canvas size; call every frame. */
  resize(): void;
}

export interface StageOptions {
  sky?: THREE.ColorRepresentation;
  /** Colour of the light from below. */
  ground?: THREE.ColorRepresentation;
  sun?: THREE.ColorRepresentation;
  /** Which way the sun is. */
  sunFrom?: [number, number, number];
  /** Passed to the WebGLRenderer. */
  renderer?: THREE.WebGLRendererParameters;
}

export function createStage(canvas: HTMLCanvasElement, track: Track, options: StageOptions = {}): Stage {
  const { sky = '#a9cbe6', ground = '#8a9a70', sun: sunColour = '#fff3dc', sunFrom = [-0.55, 0.75, 0.4] } = options;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, ...options.renderer });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  // Neutral keeps painted livery colours close to what was painted.
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(sky);
  scene.fog = new THREE.Fog(sky, 400, 1800);
  scene.add(new THREE.HemisphereLight(sky, ground, 1.6));
  const sunDir = new THREE.Vector3(...sunFrom).normalize();
  const sun = new THREE.DirectionalLight(sunColour, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.3, 6000);
  let lastSize = -1;

  return {
    renderer,
    scene,
    camera,
    groundAt: (x, z) => track.heightAt(x, z),
    heightPx: () => renderer.domElement.height,
    shadowAt(focus, halfSize) {
      if (halfSize !== lastSize) {
        const c = sun.shadow.camera;
        c.left = c.bottom = -halfSize;
        c.right = c.top = halfSize;
        c.near = 1;
        c.far = 900;
        c.updateProjectionMatrix();
        lastSize = halfSize;
      }
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 400);
    },
    resize() {
      const { clientWidth: w, clientHeight: h } = canvas;
      const pr = renderer.getPixelRatio();
      if (canvas.width !== Math.floor(w * pr) || canvas.height !== Math.floor(h * pr)) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    },
  };
}

/** Make every mesh under an object cast shadows. */
export function castShadows(o: THREE.Object3D) {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.castShadow = true;
  });
}
