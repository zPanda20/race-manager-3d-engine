/** 1 with full grip, more as grip goes. */
export const slip = (factor, grip) => 1 + factor * (1 - grip);
/** Where each value is in a car's part of a frame. */
export const F = {
    x: 0,
    y: 1,
    z: 2,
    /** Facing, three.js style: atan2(fx, fz). */
    yaw: 3,
    speed: 4,
    /** Front-wheel steer (rad, positive = left, the car's +X). */
    steer: 5,
    /** Slide angle: facing minus direction of travel (rad, + = nose left). Already included in yaw. */
    slide: 6,
    /** Race distance covered (m). For ordering and gaps. */
    progress: 7,
    /** Laps started (0 on the grid, 1 after crossing the line the first time...). */
    lap: 8,
    flags: 9,
    /** Body pitch, nose up positive (rad). */
    pitch: 10,
    /** Body roll, left side up positive (rad). */
    roll: 11,
    /** Smoke amount 0..1 (damage, engine failure). */
    smoke: 12,
    /** Index into `routes`. */
    route: 13,
};
/** Floats per car before the rules' own channels. */
export const BASE_STRIDE = 14;
export const FLAG = {
    /** On a branch (joker, pit lane) instead of the lap. */
    onBranch: 1,
    /** Has done what the rules ask of it on a branch (joker taken). Set by the rules. */
    branchDone: 2,
    finished: 4,
    mistake: 8,
    airborne: 16,
    puncture: 32,
    spinning: 64,
    retired: 128,
    /** Wheelspin or a big slide where there is no dust: tyre smoke (or spray, in the wet). */
    tyreSmoke: 256,
    /** On a dusty surface. */
    dirt: 512,
    /** Scraping a wall or barrier: sparks. */
    scrape: 1024,
    /** Just landed hard. */
    landed: 2048,
};
/** Rules may use this bit and the ones above it, up to 1 << 23, for flags of their own. */
export const RULES_FLAG = 1 << 12;
