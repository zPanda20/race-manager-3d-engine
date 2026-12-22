/** The simulation, tracks and timelines. Runs in Node and in the browser. */
export * as dmath from './math/dmath.ts';
export { createRng, hash2, type Rng } from './math/rng.ts';
export { catmullRom, polylineLength } from './math/spline.ts';
export * from './track/trackTypes.ts';
export { TrackPath, type PathProjection, type PathSample } from './track/trackPath.ts';
export { Track, bankHeight, bridgeHeight, checkTrack, ridgeHeight, roadLift, type Branch, type Crossing, type GridSlot, type Junction } from './track/track.ts';
