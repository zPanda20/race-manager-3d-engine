/** The director's tuning for rallycross: the engine's moments, with jumps and the joker. RallyX Manager's numbers. */
import { DIRECTOR } from '../../director/tuning.js';
export const RALLYCROSS_DIRECTOR = {
    ...DIRECTOR,
    moments: {
        ...DIRECTOR.moments,
        landing: { score: 4.5, lead: 1.4, tail: 1.6, cams: { jump: 1, trackside: 0.7, chase: 0.5 } },
        'joker-in': { score: 3.2, lead: 1.4, tail: 2.2, cams: { joker: 1, heli: 0.7 } },
        'joker-out': { score: 4, lead: 1.8, tail: 1.8, cams: { joker: 1, heli: 0.8 } },
        jump: { score: 2.6, lead: 1.1, tail: 1.6, cams: { jump: 1, trackside: 0.6, heli: 0.5 } },
    },
    replay: {
        ...DIRECTOR.replay,
        instant: { ...DIRECTOR.replay.instant, landing: 7 },
        onRequest: { ...DIRECTOR.replay.onRequest, landing: 0 },
        top: [...DIRECTOR.replay.top, 'landing'],
    },
    samePlace: ['jump', 'joker-in', 'joker-out'],
    events: {
        jump: (e, add) => add('jump', e.t, e.cars[0], { factor: Math.min(1.5, 0.6 + (e.value ?? 0) * 0.6) }),
        landing: (e, add) => add('landing', e.t, e.cars[0]),
        'joker-in': (e, add) => add('joker-in', e.t, e.cars[0]),
        'joker-out': (e, add) => add('joker-out', e.t, e.cars[0], { position: e.value || undefined }),
    },
};
