/** Centripetal Catmull-Rom through points, sampled every `step` units. */
export declare function catmullRom(points: [number, number][], closed: boolean, step: number): [number, number][];
export declare function polylineLength(pts: [number, number][], closed: boolean): number;
