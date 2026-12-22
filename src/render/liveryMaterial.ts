import * as THREE from 'three';
import { RALLY_CAR_LAYOUT, type LiveryLayout } from './liveryLayout.ts';

/**
 * Livery projection: an onBeforeCompile patch on MeshStandardMaterial that
 * paints the livery image onto the car using object-space position, picking a
 * template panel per face by its normal (left +X, right -X, top +Y, front +Z,
 * rear -Z). No UVs needed.
 *
 * The livery image's alpha shows through to the material colour, which is the
 * Paint / Paint2 fallback colour, so a partly transparent livery still works.
 */

export interface LiveryUniforms {
  liveryMap: { value: THREE.Texture | null };
  liveryOn: { value: number };
  /** Higher = harder switch between panels at angled faces. */
  liverySharpness: { value: number };
}

const f = (n: number) => n.toFixed(6);
const v3 = (a: readonly number[]) => `vec3(${a.map(f).join(', ')})`;

// Panel constants baked into the GLSL from the layout.
// Template UV (top-left origin, 0..1) = origin + (dot(p, U), dot(p, V)) * scale.
const panelGlsl = ({ panels, pxPerM, width, height }: LiveryLayout) => panels.map((p, i) => {
  const sx = pxPerM / width;
  const sy = pxPerM / height;
  const ox = p.x / width - p.u0 * sx;
  const oy = p.y / height - p.v0 * sy;
  return `
    // ${p.id}
    w = pow(max(dot(n, ${v3(p.normal)}), 0.0), liverySharpness);
    if (w > 1e-4) {
      vec2 uv${i} = vec2(${f(ox)}, ${f(oy)}) + vec2(dot(lp, ${v3(p.uAxis)}) * ${f(sx)}, dot(lp, ${v3(p.vAxis)}) * ${f(sy)});
      vec2 gx${i} = vec2(dot(dpx, ${v3(p.uAxis)}) * ${f(sx)}, -dot(dpx, ${v3(p.vAxis)}) * ${f(sy)});
      vec2 gy${i} = vec2(dot(dpy, ${v3(p.uAxis)}) * ${f(sx)}, -dot(dpy, ${v3(p.vAxis)}) * ${f(sy)});
      acc += w * textureGrad(liveryMap, vec2(uv${i}.x, 1.0 - uv${i}.y), gx${i}, gy${i});
      wsum += w;
    }`;
}).join('\n');

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D liveryMap;
uniform float liveryOn;
uniform float liverySharpness;
varying vec3 vLiveryPos;
varying vec3 vLiveryNormal;
`;

// Replaces <map_fragment>. These materials have no regular map.
const fragmentMain = (layout: LiveryLayout) => /* glsl */ `
if (liveryOn > 0.5) {
  vec3 lp = vLiveryPos;
  vec3 n = normalize(vLiveryNormal);
  // Derivatives of the (continuous) object-space position keep mip selection
  // smooth across face edges where the panel switches.
  vec3 dpx = dFdx(lp);
  vec3 dpy = dFdy(lp);
  vec4 acc = vec4(0.0);
  float wsum = 0.0;
  float w;
  ${panelGlsl(layout)}
  if (wsum > 1e-4) {
    vec4 liv = acc / wsum;
    // Faces pointing mostly down (underside) get no panel: keep the base colour.
    float coverage = smoothstep(0.02, 0.15, wsum);
    diffuseColor.rgb = mix(diffuseColor.rgb, liv.rgb, liv.a * coverage);
  }
}
`;

/**
 * Make a livery material from one of the car's original materials.
 * The returned material owns its uniforms, so each car can show its own livery
 * while all cars with the same layout share one compiled shader program.
 */
export function createLiveryMaterial(
  source: THREE.MeshStandardMaterial,
  layout: LiveryLayout = RALLY_CAR_LAYOUT,
): THREE.MeshStandardMaterial & { userData: { livery: LiveryUniforms } } {
  const mat = source.clone() as THREE.MeshStandardMaterial & { userData: { livery: LiveryUniforms } };
  mat.name = source.name;
  const uniforms: LiveryUniforms = {
    liveryMap: { value: null },
    liveryOn: { value: 0 },
    liverySharpness: { value: 6 },
  };
  mat.userData.livery = uniforms;

  const main = fragmentMain(layout);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLiveryPos;\nvarying vec3 vLiveryNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvLiveryPos = position;\nvLiveryNormal = normal;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <map_fragment>', main);
  };
  // The panels are baked into the shader, so another layout is another program.
  mat.customProgramCacheKey = () => `livery-projection-${main}`;
  return mat;
}

export function setLiveryTexture(mat: THREE.Material, tex: THREE.Texture | null) {
  const u = (mat.userData as { livery?: LiveryUniforms }).livery;
  if (!u) throw new Error(`material ${mat.name} is not a livery material`);
  u.liveryMap.value = tex;
  u.liveryOn.value = tex ? 1 : 0;
}

/** Texture settings for a livery image (PNG or canvas). */
export function configureLiveryTexture<T extends THREE.Texture>(tex: T): T {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}
