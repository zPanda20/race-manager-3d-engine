/**
 * Track data format (tracks/<id>.json). Plain data: the simulation
 * and the renderer both read it.
 *
 * Coordinates are metres in plan view: x to the right (east), z down the
 * drawing (south), origin at the start/finish line. Height (y) comes from
 * `elevation`, so the road, the terrain and the simulation all agree on it.
 */
export {};
