/**
 * The livery template layout: one source of truth shared by the projection
 * shader, the template generator, the test livery and the fallback livery.
 *
 * Car space: metres, +Y up, front is +Z, origin on the ground under the car.
 * The car's own left side (driver's left, where Wheel_FL and Wheel_RL sit) is +X.
 *
 * Each panel is an orthographic view of the car from outside, drawn the way you
 * would see it standing on that side, so text painted on any panel reads
 * correctly on the car (never mirrored).
 */

export type PanelId = 'left' | 'right' | 'top' | 'front' | 'rear';
type Vec3 = readonly [number, number, number];

export interface Panel {
  id: PanelId;
  label: string;
  /** Outward direction of the faces that use this panel (car space). */
  normal: Vec3;
  /** Car-space direction that points right in the image. */
  uAxis: Vec3;
  /** Car-space direction that points down in the image. */
  vAxis: Vec3;
  /** Smallest u and v (metres) covered by the panel. */
  u0: number;
  v0: number;
  /** Panel size in metres. */
  widthM: number;
  heightM: number;
  /** Top-left corner in template pixels. */
  x: number;
  y: number;
  /** Words for "which way is the front" on the template. */
  hint: string;
}

export interface LiveryLayout {
  /** Template image size (px), and pixels per metre: the same on every panel. */
  width: number;
  height: number;
  pxPerM: number;
  panels: readonly Panel[];
}

/** The box a car's panels cover (m), centred on the car and standing on the ground: a little more than the car itself. */
export interface LiveryBox {
  length: number;
  width: number;
  height: number;
}

export const TEMPLATE_WIDTH = 2048;
export const TEMPLATE_HEIGHT = 1024;
/** Room around the panels for labels (px). */
const LEFT = 24;
const GAP = 22;
const ROW_1 = 46;
const ROW_GAP = 80.5;
const BOTTOM = 69.5;

/**
 * Lay out the five panels for a car: sides on top, then top, front and rear, as
 * large as they fit. Liveries are painted for one box, so a game settles on it once.
 */
export function liveryLayout({ length, width, height }: LiveryBox): LiveryLayout {
  const across = Math.max(length, 2 * width);
  const pxPerM = Math.floor(Math.min((TEMPLATE_WIDTH - 2 * LEFT - GAP) / (length + across), (TEMPLATE_HEIGHT - ROW_1 - ROW_GAP - BOTTOM) / (height + width)) + 1e-6);
  const colB = Math.round(LEFT + length * pxPerM + GAP);
  const row2 = Math.round(ROW_1 + height * pxPerM + ROW_GAP);
  const side = { u0: -length / 2, v0: -height, widthM: length, heightM: height, y: ROW_1 };
  const end = { u0: -width / 2, v0: -height, widthM: width, heightM: height, y: row2 };
  const panels: Panel[] = [
    { id: 'left', label: 'LEFT SIDE (driver\u2019s left, +X)', normal: [1, 0, 0], uAxis: [0, 0, -1], vAxis: [0, -1, 0], ...side, x: LEFT, hint: '\u2190 FRONT' },
    { id: 'right', label: 'RIGHT SIDE (driver\u2019s right, \u2212X)', normal: [-1, 0, 0], uAxis: [0, 0, 1], vAxis: [0, -1, 0], ...side, x: colB, hint: 'FRONT \u2192' },
    {
      id: 'top', label: 'TOP (looking down, +Y)', normal: [0, 1, 0], uAxis: [0, 0, 1], vAxis: [-1, 0, 0],
      u0: -length / 2, v0: -width / 2, widthM: length, heightM: width, x: LEFT, y: row2, hint: 'FRONT \u2192   (car\u2019s left side at the top)',
    },
    { id: 'front', label: 'FRONT (+Z)', normal: [0, 0, 1], uAxis: [1, 0, 0], vAxis: [0, -1, 0], ...end, x: colB, hint: 'facing the car' },
    { id: 'rear', label: 'REAR (\u2212Z)', normal: [0, 0, -1], uAxis: [-1, 0, 0], vAxis: [0, -1, 0], ...end, x: colB + width * pxPerM + GAP, hint: 'behind the car' },
  ];
  return { width: TEMPLATE_WIDTH, height: TEMPLATE_HEIGHT, pxPerM, panels };
}

/** RallyX's layout, pixel for pixel: every livery painted for its rally car fits this one. */
export const RALLY_CAR_LAYOUT: LiveryLayout = liveryLayout({ length: 4.3, width: 1.95, height: 1.65 });

export function panelById(layout: LiveryLayout, id: PanelId): Panel {
  return layout.panels.find((p) => p.id === id)!;
}

export function panelPixelSize(layout: LiveryLayout, p: Panel): { w: number; h: number } {
  return { w: p.widthM * layout.pxPerM, h: p.heightM * layout.pxPerM };
}

/** Car-space point to template pixel (top-left origin) for one panel. */
export function carToTemplate(layout: LiveryLayout, p: Panel, pt: Vec3): [number, number] {
  const u = pt[0] * p.uAxis[0] + pt[1] * p.uAxis[1] + pt[2] * p.uAxis[2];
  const v = pt[0] * p.vAxis[0] + pt[1] * p.vAxis[1] + pt[2] * p.vAxis[2];
  return [p.x + (u - p.u0) * layout.pxPerM, p.y + (v - p.v0) * layout.pxPerM];
}
