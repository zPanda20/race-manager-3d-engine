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
export declare const TEMPLATE_WIDTH = 2048;
export declare const TEMPLATE_HEIGHT = 1024;
/**
 * Lay out the five panels for a car: sides on top, then top, front and rear, as
 * large as they fit. Liveries are painted for one box, so a game settles on it once.
 */
export declare function liveryLayout({ length, width, height }: LiveryBox): LiveryLayout;
/** RallyX's layout, pixel for pixel: every livery painted for its rally car fits this one. */
export declare const RALLY_CAR_LAYOUT: LiveryLayout;
export declare function panelById(layout: LiveryLayout, id: PanelId): Panel;
export declare function panelPixelSize(layout: LiveryLayout, p: Panel): {
    w: number;
    h: number;
};
/** Car-space point to template pixel (top-left origin) for one panel. */
export declare function carToTemplate(layout: LiveryLayout, p: Panel, pt: Vec3): [number, number];
export {};
