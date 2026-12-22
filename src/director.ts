/** The AI TV director: what to show, from which camera, live or recorded. No three.js; the cameras themselves are in render. */
export * from './director/tuning.ts';
export { battlesAt, hottestBattle, BATTLE_GAP, type Battle } from './director/battles.ts';
export { PlaybackClock } from './director/clock.ts';
export { findMoments, type Moment } from './director/moments.ts';
export { planShots, type Shot } from './director/shotPlan.ts';
export { Director } from './director/director.ts';
export { LiveDirector } from './director/live.ts';
export { Replays, type Incident, type OnReplay } from './director/replays.ts';
export { buildCameraSpots, covers, spotScore, whereIs, REACH, type CameraSpot, type SpotKind } from './director/cameraSpots.ts';
export { Sightlines, trackWorld, type CameraWorld, type Solid } from './director/sightlines.ts';
