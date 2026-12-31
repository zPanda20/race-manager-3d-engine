/** The cars on screen: poses from the timeline, and their dust, smoke, sparks and splashes. */
import * as THREE from 'three';
import { type TimelineView } from '../timeline/reader.ts';
import type { Track } from '../track/track.ts';
import type { Effects } from './effects.ts';
import type { RaceCar } from './raceCar.ts';
/** How wet the road looks: what the wheels throw up. */
export type Wetness = 'dry' | 'damp' | 'wet';
export interface CarFieldOptions {
    /** Change it whenever the weather does. */
    wetness?: Wetness;
    /** The surface that throws up ice dust instead of smoke. */
    ice?: string;
}
export declare class CarField {
    private readonly scene;
    private readonly effects;
    cars: RaceCar[];
    wetness: Wetness;
    private readonly s;
    private readonly emitAcc;
    private readonly rearL;
    private readonly rearR;
    private readonly wheel;
    private readonly front;
    private readonly fords;
    private readonly ice;
    constructor(scene: THREE.Scene, effects: Effects, track: Track, { wetness, ice }?: CarFieldOptions);
    /** Put these cars on track, in entry order. The ones they replace are removed and disposed of. */
    setCars(next: RaceCar[]): void;
    /** Pose every car at time t; `dt` is the race time that passed since the last frame. */
    update(tl: TimelineView, t: number, dt: number): void;
    /** Run the particles up to time t, so a clip doesn't start in clean air. */
    preroll(tl: TimelineView, t: number, seconds?: number): void;
    private pose;
    /** How many particles to emit this frame for a steady rate (keeps the fraction per car and kind). */
    private due;
    /** Dust, tyre smoke, splashes, spray, engine smoke and scraping sparks behind a moving car. */
    private trail;
    /** What the rear wheels throw up in the rain: a trailing cloud off the road, clods and a little of it off the dirt. */
    private spray;
    /** Sheets of water off the wheels in a ford, up and out to both sides. Says whether the car is in one. */
    private splash;
    /** One-off bursts for events in (from, to]. */
    private bursts;
}
