/** What the director looks for and how it cuts. A game passes its own DirectorConfig, usually this one with its own moments added. */
import type { RaceEvent } from '../sim/types.ts';
import type { TimelineView } from '../timeline/reader.ts';

/**
 * A camera. `chase`, `rear` and `roof` ride with a car, `heli` flies beside the
 * race and `top` looks straight down on it. Anything else is a fixed one: `trackside` is whichever spot sees best, and the
 * others are spots of that kind only (`start`, `jump`, or a branch such as `pit`).
 */
export type CamMode = string;
export const MOVING_CAMS: readonly CamMode[] = ['chase', 'rear', 'roof', 'heli', 'top'];
/** May this camera use a spot of this kind? */
export const usesSpot = (cam: CamMode, spotKind: string): boolean => !MOVING_CAMS.includes(cam) && (cam === 'trackside' || cam === spotKind);

/** What is happening: one of the engine's kinds (see MOMENTS) or one of the game's own. */
export type MomentKind = string;

export interface KindTuning {
  /** Base score. */
  score: number;
  /** Seconds shown before and after the moment itself. */
  lead: number;
  tail: number;
  /** How well each camera tells this story (0..1). Cameras left out aren't used. */
  cams: Partial<Record<CamMode, number>>;
}

/** Moments every race can have. */
export const MOMENTS: Record<MomentKind, KindTuning> = {
  start: { score: 20, lead: 3, tail: 3.2, cams: { start: 1, heli: 0.5 } },
  'photo-finish': { score: 18, lead: 3, tail: 1.5, cams: { trackside: 1, heli: 0.7 } },
  finish: { score: 11, lead: 2.5, tail: 1.5, cams: { trackside: 1, heli: 0.6, rear: 0.5 } },
  spin: { score: 11, lead: 1.4, tail: 2.6, cams: { trackside: 1, heli: 0.8, chase: 0.6 } },
  lead: { score: 9, lead: 2, tail: 2, cams: { heli: 1, trackside: 0.95, chase: 0.6 } },
  failure: { score: 7, lead: 0.6, tail: 3, cams: { trackside: 1, chase: 0.8, heli: 0.6 } },
  contact: { score: 4.5, lead: 1.4, tail: 1.8, cams: { trackside: 0.95, chase: 0.85, rear: 0.8, heli: 0.75, roof: 0.6 } },
  overtake: { score: 6, lead: 2, tail: 1.8, cams: { heli: 0.95, trackside: 0.95, rear: 0.85, chase: 0.8, roof: 0.75 } },
  'last-lap': { score: 5, lead: 1.5, tail: 2.5, cams: { trackside: 1, heli: 0.7 } },
  'jump-start': { score: 5, lead: 0.5, tail: 2, cams: { start: 1 } },
  stall: { score: 5, lead: 0.5, tail: 2, cams: { start: 1 } },
  battle: { score: 4, lead: 0, tail: 0, cams: { chase: 0.9, rear: 0.9, trackside: 0.9, heli: 0.8, roof: 0.88 } },
  off: { score: 5, lead: 1.2, tail: 2.8, cams: { trackside: 1, heli: 0.85, chase: 0.6 } },
  barrier: { score: 9, lead: 1.6, tail: 2.4, cams: { trackside: 1, heli: 0.8, chase: 0.6 } },
  mistake: { score: 2.5, lead: 0.8, tail: 1.8, cams: { trackside: 1, chase: 0.8 } },
  cruise: { score: 1, lead: 0, tail: 0, cams: { trackside: 1, heli: 0.75, chase: 0.75, roof: 0.75, rear: 0.5 } },
};

export const SHOTS = {
  /** Shortest and longest shot, and what to aim for when nothing decides it (s the viewer sees). */
  minShot: 2,
  maxShot: 7.5,
  calmShot: 5,
  /** Places near the front count for more: x (1 + frontBonus / position). */
  frontBonus: 0.6,
  /** The player's own drivers count for a little more. */
  focusBonus: 1.3,
  /** A moment loses this share for each shot of the same kind, or with the same car, close by in time. */
  repeatKind: 0.3,
  repeatCar: 0.12,
  /** "Close by" (s). */
  repeatWindow: 20,
  /** Below this a moment doesn't interrupt battles and calm shots. */
  worthCutting: 1.6,
  /** Taken off a camera used in the last shot, and in the two before that. */
  sameCam: 0.45,
  recentCam: 0.12,
  /** Taken off a fixed spot seen in the last 25 s. */
  sameSpot: 0.2,
  /** Share of a shot a fixed camera must be able to see its car. */
  mustSee: 0.85,
};

/** Replays. The scores are the ones in MOMENTS after their bonuses. */
export const REPLAY = {
  /** Kinds that get an instant replay, from this score up. */
  instant: { spin: 9, contact: 6.5, failure: 8 } as Record<MomentKind, number>,
  /** Kinds the "Replay" button goes back to, from this score up. */
  onRequest: { spin: 0, contact: 4, failure: 0, lead: 0, overtake: 0, stall: 0, 'jump-start': 0 } as Record<MomentKind, number>,
  /** Instant replays are at least this far apart in the race (s). */
  apart: 22,
  /** No instant replay of something longer ago than this (s of race). */
  stale: 9,
  /** Race seconds shown before and after the moment, and the longest clip. */
  before: 1.5,
  after: 1.6,
  longest: 5,
  /** Playback speed at the key moment, and on the way there and back. */
  slow: 0.35,
  approach: 0.65,
  /** What the top moments reel may use, and how many clips it has (the win included). */
  top: ['spin', 'contact', 'lead', 'overtake', 'failure'] as MomentKind[],
  topCount: 5,
};

/** What a moment is about, besides when and which car. */
export interface MomentDetails {
  rival?: number;
  /** Which of the two is in front before it happens. */
  ahead?: number;
  behind?: number;
  /** Multiplies the kind's score: how big a one this is. */
  factor?: number;
  /** The place it is about, if not the car's own. */
  position?: number;
  from?: number;
  to?: number;
}
export type AddMoment = (kind: MomentKind, t: number, car: number, details?: MomentDetails) => void;
/** Turns an event into the moments worth showing. */
export type EventReader = (e: RaceEvent, add: AddMoment, tl: TimelineView) => void;

export interface DirectorConfig {
  moments: Record<MomentKind, KindTuning>;
  shots: typeof SHOTS;
  replay: typeof REPLAY;
  /** Kinds that always happen at the same place: the next car there would be the same picture again. */
  samePlace: MomentKind[];
  /** Cameras of the game's own that ride with a car (an onboard; see RigOptions.mounts), so they need no fixed spot. */
  mounted?: CamMode[];
  /** Readers for the game's own event types, or to replace the engine's. */
  events: Record<string, EventReader>;
}

export const DIRECTOR: DirectorConfig = { moments: MOMENTS, shots: SHOTS, replay: REPLAY, samePlace: [], events: {} };
