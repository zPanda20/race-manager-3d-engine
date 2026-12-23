/**
 * What is worth showing: scored moments from the race's events and frames.
 * The race is simulated before it plays, so this covers the whole race at once.
 */
import type { RaceEvent } from '../sim/types.ts';
import { standingsAt, type TimelineView } from '../timeline/reader.ts';
import { battlesAt, BATTLE_GAP } from './battles.ts';
import { DIRECTOR, type AddMoment, type DirectorConfig, type EventReader, type MomentKind } from './tuning.ts';

export interface Moment {
  kind: MomentKind;
  /** When it happens (for a battle or calm stretch: the middle). */
  t: number;
  /** The stretch of race worth showing. */
  from: number;
  to: number;
  /** The car it is about, and the other one if there is one. */
  car: number;
  rival?: number;
  /** Which of the two is in front before it happens (for cameras that look forward or back). */
  ahead: number;
  behind: number;
  score: number;
}

/** A finish this close to the car in front is a photo finish (s). */
const PHOTO = 0.35;

export function findMoments(tl: TimelineView, focusCars: number[] = [], config: DirectorConfig = DIRECTOR): Moment[] {
  const out: Moment[] = [];
  const add = momentAdder(tl, focusCars, config, out);
  for (const e of tl.events) readEvent(tl, e, add, config);
  findBattles(tl, add, config.shots.maxShot);
  return out.sort((a, b) => a.from - b.from);
}

/** Scores moments and puts them in `out`. */
export function momentAdder(tl: TimelineView, focusCars: number[], config: DirectorConfig, out: Moment[]): AddMoment {
  return (kind, t, car, opts = {}) => {
    const k = config.moments[kind];
    // A game can switch a kind off by leaving it out.
    if (!k) return;
    const position = opts.position ?? positionAt(tl, t, car);
    const focus = focusCars.includes(car) || (opts.rival !== undefined && focusCars.includes(opts.rival));
    out.push({
      kind,
      t,
      from: Math.max(0, opts.from ?? t - k.lead),
      to: Math.min(tl.endTime, opts.to ?? t + k.tail),
      car,
      rival: opts.rival,
      ahead: opts.ahead ?? car,
      behind: opts.behind ?? opts.rival ?? car,
      score: k.score * (opts.factor ?? 1) * (1 + config.shots.frontBonus / position) * (focus ? config.shots.focusBonus : 1),
    });
  };
}

/** Event types nobody knows are skipped. */
export function readEvent(tl: TimelineView, e: RaceEvent, add: AddMoment, config: DirectorConfig) {
  (config.events[e.type] ?? fromEvent)(e, add, tl);
}

const fromEvent: EventReader = (e, add, tl) => {
  const [a, b] = e.cars;
  const v = e.value ?? 0;
  switch (e.type) {
    case 'lights-out':
      return add('start', e.t, 0, { position: 1, from: 0 });
    case 'spin':
      return add('spin', e.t, a, { rival: b });
    case 'contact':
      // [hitter, hit]; a gentle rub is worth little.
      return add('contact', e.t, b, { rival: a, ahead: b, behind: a, factor: Math.min(2, 0.35 + v * 0.3) });
    case 'overtake':
      return add('overtake', e.t, a, { rival: b, ahead: b, behind: a, position: v || undefined });
    case 'lead':
      return add('lead', e.t, a, { rival: b, ahead: b, behind: a, position: 1 });
    case 'failure':
      return add('failure', e.t, a, { factor: e.note === 'retired' ? 1.3 : e.note === 'puncture' ? 1 : 0.8 });
    case 'jump-start':
      return add('jump-start', e.t, a);
    case 'stall':
      return add('stall', e.t, a);
    case 'off':
      return add('off', e.t, a);
    case 'barrier':
      return add('barrier', e.t, a, { factor: Math.min(1.3, 0.2 + v * 0.1) });
    case 'mistake':
      return add('mistake', e.t, a);
    case 'lap':
      if (v === tl.laps && tl.laps > 1) add('last-lap', e.t, a, { position: 1 });
      return;
    case 'finish': {
      const before = tl.events.filter((f) => f.type === 'finish' && f.t < e.t).pop();
      const position = v || 1;
      // The win, and close finishes behind it. The rest of the field just rolls in.
      if (before && e.t - before.t < PHOTO) add('photo-finish', e.t, a, { rival: before.cars[0], ahead: before.cars[0], behind: a, position, factor: position <= 3 ? 1 : 0.5 });
      else add('finish', e.t, a, { position, factor: position === 1 ? 1.2 : 0.4 });
      return;
    }
    default:
      return;
  }
};

/** Stretches of at least 2 s where two cars stay within BATTLE_GAP of each other, cut into shot-sized pieces. */
function findBattles(tl: TimelineView, add: AddMoment, maxShot: number) {
  const STEP = 0.5;
  const open = new Map<string, { a: number; b: number; from: number; last: number; gaps: number; n: number; position: number }>();
  const close = (key: string) => {
    const f = open.get(key)!;
    open.delete(key);
    const len = f.last - f.from;
    if (len < 2) return;
    const parts = Math.ceil(len / maxShot);
    for (let i = 0; i < parts; i++) {
      const from = f.from + (len * i) / parts;
      const to = f.from + (len * (i + 1)) / parts;
      add('battle', (from + to) / 2, f.a, { rival: f.b, from, to, position: f.position, factor: 0.6 + 0.8 * (1 - f.gaps / f.n / BATTLE_GAP) });
    }
  };
  // Once the field has strung out a little: at the start everyone is in a battle.
  for (let t = tl.startTime + 5; t < tl.endTime; t += STEP) {
    const now = new Set<string>();
    for (const { cars, gap, position } of battlesAt(tl, t)) {
      const [a, b] = cars;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      now.add(key);
      const f = open.get(key) ?? { a, b, from: t, last: t, gaps: 0, n: 0, position };
      f.last = t;
      f.gaps += gap;
      f.n++;
      open.set(key, f);
    }
    for (const key of [...open.keys()]) if (!now.has(key)) close(key);
  }
  for (const key of [...open.keys()]) close(key);
}

function positionAt(tl: TimelineView, t: number, car: number): number {
  return standingsAt(tl, t).find((s) => s.car === car)?.position ?? tl.carCount;
}

