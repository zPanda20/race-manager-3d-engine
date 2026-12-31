/** The simulation, tracks and timelines. Runs in Node and in the browser. */
export * as dmath from './math/dmath.js';
export { createRng, hash2 } from './math/rng.js';
export { catmullRom, polylineLength } from './math/spline.js';
export * from './track/trackTypes.js';
export { TrackPath } from './track/trackPath.js';
export { bankAt } from './sim/slopes.js';
export { Track, bankHeight, bridgeHeight, checkTrack, ridgeHeight, roadLift } from './track/track.js';
export { barrierKindsOf, barriersOf, buildBarriers } from './track/runoff.js';
export * from './sim/types.js';
export { ENGINE_VERSION } from './sim/commands.js';
export { initPhysics } from './sim/physics.js';
export { REJOIN_LENGTH, buildLines } from './sim/racingLine.js';
export * from './sim/rules.js';
export { defaultBarrier, defaultContact, defaultFailures } from './sim/incidents.js';
export { FRAME_TICKS, Race, TICK, TICK_RATE, createRaceContext } from './sim/race.js';
export { createRace, frameStride, raceChecksum, raceRecord, raceResults, replayRace, simulateRace, step, writeFrame } from './sim/live.js';
export * from './timeline/reader.js';
export { TimelineBuffer } from './timeline/buffer.js';
