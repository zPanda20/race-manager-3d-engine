/** Who is fighting whom: used by the helicopter and the director. */
import { type Standing, type TimelineView } from '../timeline/reader.ts';
export interface Battle {
    /** [car ahead, car behind]. */
    cars: [number, number];
    /** Seconds between them. */
    gap: number;
    /** Place being fought for. */
    position: number;
}
export declare const BATTLE_GAP = 0.5;
/** Neighbours on the road within `maxGap` seconds, both still racing, best places first. */
export declare function battlesAt(tl: TimelineView, t: number, maxGap?: number, st?: Standing[]): Battle[];
/** The fight worth watching: the closest one, with the front of the race counting for more. */
export declare function hottestBattle(tl: TimelineView, t: number): Battle | null;
