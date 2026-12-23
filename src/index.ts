/** The simulation, tracks and timelines. Runs in Node and in the browser. */
export * as dmath from './math/dmath.ts';
export { createRng, hash2, type Rng } from './math/rng.ts';
export { catmullRom, polylineLength } from './math/spline.ts';
export * from './track/trackTypes.ts';
export { TrackPath, type PathProjection, type PathSample } from './track/trackPath.ts';
export { Track, bankHeight, bridgeHeight, checkTrack, ridgeHeight, roadLift, type Branch, type Crossing, type GridSlot, type Junction } from './track/track.ts';
export { barriersOf, buildBarriers, type Barriers, type RunoffWidth, type Side } from './track/runoff.ts';
export * from './sim/types.ts';
export type { Car, CarState } from './sim/car.ts';
export { ENGINE_VERSION, type Command, type LoggedCommand, type RaceRecord, type RejectedCommand } from './sim/commands.ts';
export { initPhysics } from './sim/physics.ts';
export { REJOIN_LENGTH, buildLines, type Corner, type LineModel, type RacingLine, type TrackLines } from './sim/racingLine.ts';
export * from './sim/rules.ts';
export { defaultBarrier, defaultContact, defaultFailures } from './sim/incidents.ts';
export { FRAME_TICKS, Race, TICK, TICK_RATE, createRaceContext, type BarrierInfo, type ContactInfo, type RaceContext, type RaceOptions } from './sim/race.ts';
export { createRace, frameStride, raceChecksum, raceRecord, raceResults, replayRace, simulateRace, step, writeFrame, type StepResult } from './sim/live.ts';
export * from './timeline/reader.ts';
export { TimelineBuffer } from './timeline/buffer.ts';
