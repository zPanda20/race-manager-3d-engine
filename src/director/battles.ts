/** Who is fighting whom: used by the helicopter and the director. */
import { standingsAt, type Standing, type TimelineView } from '../timeline/reader.ts';

export interface Battle {
  /** [car ahead, car behind]. */
  cars: [number, number];
  /** Seconds between them. */
  gap: number;
  /** Place being fought for. */
  position: number;
}

export const BATTLE_GAP = 0.5;

/** Neighbours on the road within `maxGap` seconds, both still racing, best places first. */
export function battlesAt(tl: TimelineView, t: number, maxGap = BATTLE_GAP, st: Standing[] = standingsAt(tl, t)): Battle[] {
  const out: Battle[] = [];
  for (let i = 1; i < st.length; i++) {
    const [a, b] = [st[i - 1], st[i]];
    // On different roads they aren't racing each other just now.
    if (a.finished || b.finished || a.retired || b.retired || a.onBranch !== b.onBranch) continue;
    const gap = (b.gap ?? 0) - (a.gap ?? 0);
    if (gap >= 0 && gap <= maxGap) out.push({ cars: [a.car, b.car], gap, position: a.position });
  }
  return out;
}

/** The fight worth watching: the closest one, with the front of the race counting for more. */
export function hottestBattle(tl: TimelineView, t: number): Battle | null {
  const heat = (b: Battle) => (1 - b.gap / BATTLE_GAP) + 1.2 / b.position;
  return battlesAt(tl, t).sort((a, b) => heat(b) - heat(a))[0] ?? null;
}
