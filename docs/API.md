# API: race-manager-3d-engine

This is the contract games code against. If something isn't described here, it may change without a new minor version. Working examples are in `demo/main.ts` (a whole game loop on one page) and `test/fixtures/pitRules.ts` (open-wheel rules in about 150 lines).

- [Install](#install)
- [The idea in one minute](#the-idea-in-one-minute)
- [Running a race live](#running-a-race-live)
- [Commands](#commands)
- [Records, replays and restarts](#records-replays-and-restarts)
- [Simulating a whole race at once](#simulating-a-whole-race-at-once)
- [Showing a race](#showing-a-race)
- [Tracks](#tracks)
- [Rules plug-ins](#rules-plug-ins)
- [The TV director](#the-tv-director)
- [Rendering](#rendering)
- [The driver market](#the-driver-market)
- [Determinism](#determinism)
- [Versions](#versions)

## Install

```json
"dependencies": {
  "race-manager-3d-engine": "github:zPanda20/race-manager-3d-engine#v0.10.0"
}
```

The tag holds the built JavaScript and its types, so there is nothing to compile. The repository is public, so CI and hosts can install it without a token.

| Import | What it has | Runs in |
|---|---|---|
| `race-manager-3d-engine` | simulation, tracks, commands, timelines | Node 20+ and browsers |
| `race-manager-3d-engine/director` | camera spots, the AI director, replays | Node 20+ and browsers |
| `race-manager-3d-engine/rules/rallycross` | RallyX's rules, as a reference plug-in | Node 20+ and browsers |
| `race-manager-3d-engine/market` | the driver market: off-season, mid-season changes, news | Node 20+ and browsers |
| `race-manager-3d-engine/render` | cameras, cars, liveries, effects | browsers, with `three` installed |

`three` is an optional peer dependency. Only the client needs it. The package is ESM only.

Units everywhere: metres, seconds, radians, +Y up. Distances along a road are `s`. Distances across it are `d` or `lateral`, positive to the right of the direction of travel. Cars are numbered by their place in `setup.entries`, which is also grid order (0 is pole).

## The idea in one minute

```
 server (Node)                                             client (browser)
 Track + RulesPlugin -> createRaceContext
 createRace(ctx, setup) -> step() 60 times a second
      | race.info()            once, JSON            ->    new TimelineBuffer(info)
      | writeFrame(race)       10 to 30 a second     ->    buffer.addFrame(tick, frame)
      | step().events          as they happen, JSON  ->    buffer.addEvents(events)
      ^ commands, JSON                               <-    a player presses a button
                                                           draw the race 1 to 2 s behind buffer.newest
```

The race is simulated in one place and shown in others. A viewer never simulates: it reads a timeline, whether that is a finished recording or a buffer that is still filling.

## Running a race live

```ts
import { createRace, createRaceContext, initPhysics, raceResults, step, TICK_RATE, Track, writeFrame } from 'race-manager-3d-engine';
import type { Command, RaceSetup, RulesPlugin, TrackDef } from 'race-manager-3d-engine';

declare const trackDef: TrackDef; // JSON
declare const rules: RulesPlugin;
declare const setup: RaceSetup;
declare function send(message: unknown): void;

await initPhysics(); // once per process
const ctx = createRaceContext(new Track(trackDef), rules); // once per track and rules, then reuse it
const race = createRace(ctx, setup, { frames: 'latest' });
send({ type: 'race', info: race.info() });

const inbox: Command[] = []; // filled by the players' messages
const startedAt = Date.now();
const timer = setInterval(() => {
  const due = Math.floor(((Date.now() - startedAt) / 1000) * TICK_RATE);
  while (race.tick < due && !race.finished) {
    const { events, rejected } = step(race, inbox.splice(0));
    if (events.length) send({ type: 'events', events });
    if (rejected.length) send({ type: 'rejected', rejected });
    if (race.tick % 4 === 0) send({ type: 'frame', tick: race.tick, frame: writeFrame(race) });
  }
  if (race.finished) {
    clearInterval(timer);
    send({ type: 'results', results: raceResults(race) });
  }
}, 1000 / TICK_RATE);
```

| Function | What it does |
|---|---|
| `initPhysics()` | Loads the physics engine. Await it once, before the first race. |
| `createRaceContext(track, rules, book?)` | Works out racing lines and corner speeds. Slow: about 0.5 to 0.8 s per km, and several times that with `lines.fine`. Races can share a context, at the same time too. With a `book` it is a quarter of a second, see below. |
| `createRace(ctx, setup, { frames })` | Puts the cars on the grid at tick 0. `frames`: `'all'` keeps every frame for a timeline (default), `'latest'` is for a server that streams them, `'none'` leaves out the visual side, for simulating many races quickly. The race is the same with all three. |
| `step(race, commands?, dt?)` | Runs one tick (1/60 s), or `dt` seconds if that is a whole number of ticks. Returns `{ tick, events, rejected }`. A finished race doesn't move. |
| `writeFrame(race, out?)` | Every car's place as a `Float32Array`: `carCount * stride` values. Poses are refreshed every second tick, so send frames on even ticks. |
| `raceResults(race)` | The results as they stand, best first. Final once `race.finished`. |
| `race.dispose()` | Frees physics memory. Call it if you drop a race before it ends. |

**Lines worked out ahead of time.** The slow part is a search that nudges the line and keeps what is quicker. A `LineBook` remembers which nudges were kept, so the same line, to the last bit, comes back without the search:

```ts
const book: LineBook = {
  get: (key) => stored.get(key),              // Uint8Array, or undefined to search
  set: (key, moves) => stored.set(key, moves), // called after a search; leave it out in the game itself
};
```

A key stands for one road and one car: every point and width, the hills and surfaces, the car's top speed, acceleration, downforce, grip and brakes. After a change to any of them the key is another one, so a stale entry is never used; the line is just searched again. An entry is 1 to 3 kB. Fill the book in a script with `buildLines(rules, track, book)`.

`setup` is plain JSON:

| Field | |
|---|---|
| `seed` | Whole number. Decides everything random. |
| `laps` | Race distance. |
| `entries` | In grid order, no more than the track's `grid.slots`. Each is `{ driver, calls, livery? }`. |
| `entries[].driver` | `{ id, team, name, code, number, ratings }`. The engine reads the ratings `pace`, `racecraft`, `aggression`, `consistency` and `starts` (0 to 100). Your rules may read others. |
| `entries[].calls` | Whatever your rules want decided before the start. |
| `weather` | Optional text. Your rules give it a meaning. |

**Speed.** A tick with 10 cars takes about 0.1 ms, so one small server can run several races. `step` is synchronous.

**Time.** `race.t` starts at 0 with the cars on the grid. Lights go out at `race.startTime` (`knobs.startHold`). `race.finished` turns true a few seconds after the last car is home.

## Commands

A command is `{ car, type, value?, tick? }`, plain JSON. `car: -1` is for the whole race (a safety car). What `type` and `value` mean is up to your rules.

- `tick` is the tick to apply it in, at its very start. Without one, or if that tick has gone, it goes into the next tick.
- Commands for the same tick are applied in the order they were given to `step`.
- A command for a later tick waits in the queue. You don't have to send it again.
- Refused commands come back in `rejected` as `{ command, reason }` and are not logged. They change nothing, as long as your `command` hook refuses before it changes anything.
- Applied ones are in `race.log`, with the tick they really got.

The engine doesn't know who sent a command. **Check on the server that this player may command this car.**

## Records, replays and restarts

```ts
import { raceChecksum, raceRecord, replayRace, step } from 'race-manager-3d-engine';
import type { Race, RaceContext, RaceRecord } from 'race-manager-3d-engine';

declare const race: Race;
declare const ctx: RaceContext;

const saved = JSON.stringify(raceRecord(race)); // seed, setup and command log: a few KB
const again = replayRace(ctx, JSON.parse(saved) as RaceRecord);
console.log(raceChecksum(again) === raceChecksum(race)); // true
step(again); // carries on from where the record was made
```

- Save the record now and then during a race. After a server crash, `replayRace` brings the race back to that tick. It has to run the race again to get there, at roughly 100 times real speed.
- Commands still waiting for a later tick are not in the record.
- A record only runs on the same track id, the same rules `id` and `version`, and the same `ENGINE_VERSION`. Anything else throws, rather than giving a different race.
- `replayRace(...).timeline()` gives the whole race as a recording, for a steward's review or a highlights reel.
- `raceChecksum(race)` is a fingerprint of the whole state, to check that two machines agree.

## Simulating a whole race at once

`simulateRace(ctx, setup)` runs a race to its end without commands and returns a `RaceTimeline`. That is how RallyX works, and it suits practice sessions, AI-only races and measuring many races (pass `{ frames: 'none' }`).

## Showing a race

Everything on screen reads a `TimelineView`. There are two: `RaceTimeline` (a recording) and `TimelineBuffer` (a live race).

```ts
import { sampleCar, sampleChannel, standingsAt, TimelineBuffer } from 'race-manager-3d-engine';
import type { CarResult, RaceEvent, TimelineInfo } from 'race-manager-3d-engine';

declare const info: TimelineInfo;
declare const message: { tick: number; frame: Float32Array; events: RaceEvent[]; results: CarResult[] };

const buffer = new TimelineBuffer(info, 4); // 4: the server sends every fourth tick
buffer.addFrame(message.tick, message.frame);
buffer.addEvents(message.events);
buffer.finish(message.results); // once, at the end

const t = buffer.newest - 1.5; // what to show now
const car = sampleCar(buffer, t, 0); // { x, y, z, yaw, speed, steer, flags, lap, route, ... }
const tower = standingsAt(buffer, t); // [{ car, position, gap, onBranch, finished, retired, ... }]
const tyre = sampleChannel(buffer, t, 0, 'tyre'); // a value your rules put in every frame
```

- **Ticks** passed to `addFrame` must be multiples of the second constructor argument. Missed frames are bridged and late ones ignored, so an unreliable connection is fine.
- **Play smoothly.** Let your own clock run in real time and nudge it towards `buffer.newest - 1.5`. Don't use `newest` directly as above: it moves in jumps.
- **Joining late.** On the server take `const { events, firstReach } = race.timeline()`, send both with `info`, and pass them as the third constructor argument. Standings and gaps are then right from the first frame. `buffer.from` is the first time there is a picture for.
- **Frame layout:** `F` gives the index of each value, and your rules' `channels` come after `BASE_STRIDE`. `flags` is a bit field: see `FLAG`.
- **Size:** 20 cars are about 1.4 KB a frame, so about 20 KB a second at 15 frames a second. Send frames as binary.
- `leaderLap(view, t)` is the lap to show. `gap` is in seconds.

**Events** are `{ t, tick, type, cars, value?, note? }`. The engine makes these, and rules add their own:

| Type | `cars` | `value` | `note` |
|---|---|---|---|
| `lights-out` | | | |
| `lap` | leader | the lap | |
| `overtake` | passer, passed | the place gained | |
| `lead` | new leader, old one | | the branch that did it |
| `contact` | hitter, hit | closing speed (m/s) | `punt`, `rear`, `front`, `side` |
| `spin` | spinner, who caused it | | |
| `mistake` | car | | `wide`, `wide on the dirt` |
| `off` | car | the lap | |
| `rejoin` | car | seconds off | |
| `barrier` | car | speed into it (m/s) | |
| `failure` | car | the lap | `puncture`, `engine`, `retired` |
| `penalty` | car | seconds | why |
| `fastest-lap` | car | seconds | |
| `finish` | car | the place | |
| `jump-start`, `stall` | car | | |

`t` is when it happened and `tick` is when the race knew. An overtake only counts once it has held for a while, so its `t` is a few seconds before its `tick`. A viewer 1.5 s behind can therefore get an event whose time has just passed. For pop-ups, go through the events you haven't shown yet rather than looking for ones at the current time.

## Tracks

A track is a JSON `TrackDef`. `new Track(def)` throws with a clear message if it can't work. RallyX's track files load as they are.

```ts
import type { TrackDef } from 'race-manager-3d-engine';

const track: TrackDef = {
  id: 'riverside',
  name: 'Riverside',
  paths: {
    // Control points [x, z], about 6 to 10 m apart. The start line is at the first point.
    main: { closed: true, width: 13, points: [[0, 0], [10, 0], [20, 0], [30, 4]] /* ... */ },
    pit: { closed: false, width: 9, points: [[-200, 0], [-185, 1], [-170, 4], [-155, 10]] /* ... */, from: { path: 'main' }, to: { path: 'main' } },
  },
  surfaces: {}, // asphalt everywhere, or { main: [{ from: 100, to: 250, type: 'gravel' }] }
  elevation: { plane: { h0: 0, dhdx: 0, dhdz: 0 }, bumps: [] }, // also profiles, ridges (jumps), banks, a bridge
  grid: { path: 'main', frontRowGap: 6, rowSpacing: 9, perRow: 2, lateralSpacing: 5, stagger: 4, poleSide: 'right', slots: 20 },
  data: { pitBoxes: { from: 75, spacing: 11 } }, // anything your rules need: the engine ignores it
};
```

- **Routes.** `main` is the lap. `start` is an optional spur the grid stands on. **Any other route is a branch**: it leaves the lap and joins it again. A joker is a branch, and so is a pit lane.
- A pit lane may run past the start line. The lap is counted as the car passes the line, and `track.branch('pit').lineAt` is where that is along the pit lane.
- A branch should leave and join at a shallow angle, over the lap's road. `test/fixtures/pitTrack.ts` is a complete example.
- `widths: [[600, 12], [640, 15.2]]` on a route changes its width along the way: [distance, width] pairs, evenly from one to the next. Lines, passing, edges and barriers all follow it. `path.halfAt(s)` is half the width there.
- `roads` holds roads that are there but not raced on, such as the rest of an oval. They are drawn, and the ground follows their heights in `elevation.profiles`. `track.otherRoads` has them.
- Useful methods: `track.lapLength`, `paths[id].pointAt(s, lateral)`, `paths[id].project(x, z)`, `heightAt(x, z)`, `surfaceAt(path, s)`, `gridSlots()`, `bounds()`, `roadDistance(x, z)`.
- `cameras` places TV cameras by hand. Any kind you leave out is generated.

## Rules plug-ins

A game's rules are one object: `RulesPlugin<X, S>`. `X` is your state per car (`car.ext`) and `S` your state per race (`race.state`). The full list of hooks, with the order they run in, is in the comments on `RulesPlugin` (your editor shows them; the source is `src/sim/rules.ts`).

```ts
import { defaultSlip, drawStart } from 'race-manager-3d-engine';
import type { RaceKnobs, RulesPlugin, SurfaceDef } from 'race-manager-3d-engine';

declare const knobs: RaceKnobs; // chances and sizes of mistakes, passes, contact, failures, starts
declare const asphalt: SurfaceDef;

interface MyCar { mode: 'save' | 'balanced' | 'push'; tyre: number }

export const openWheel: RulesPlugin<MyCar, { safetyCar: boolean }> = {
  id: 'openwheel',
  version: '1', // change it whenever the same race would come out differently
  vehicle: { length: 5.3, width: 1.9, mass: 800, wheelbase: 3.4, maxSpeed: 88, accel: 12, downforce: 0.0006, followGap: 6.2 },
  surfaces: { asphalt },
  knobs,
  channels: ['tyre'], // sent with every frame

  createState: () => ({ safetyCar: false }),
  setupCar: ({ entry, rng }) => ({
    pace: { asphalt: 1 + (entry.driver.ratings.pace - 75) / 1250 },
    grip: { asphalt: 1 },
    aggression: entry.driver.ratings.aggression,
    style: 'balanced',
    start: drawStart(knobs, rng, entry.driver.ratings.starts),
    ext: { mode: 'balanced', tyre: 0 },
  }),
  slip: () => defaultSlip({ asphalt }),

  command(race, car, { type, value }) {
    if (type === 'safety-car') {
      race.state.safetyCar = value === true;
      race.event('safety-car', [], value === true ? 1 : 0);
      return true;
    }
    if (type !== 'mode' || !car) return 'no such command';
    if (value !== 'save' && value !== 'balanced' && value !== 'push') return 'no such mode';
    car.ext.mode = value;
    return true;
  },
  drive(race, car, target) {
    target.v *= 1 - 0.05 * car.ext.tyre;
    if (race.state.safetyCar) target.v = Math.min(target.v, 35);
  },
  mayPass: (race) => !race.state.safetyCar,
  channelValues: (_race, car) => [car.ext.tyre],
};
```

**What each part is for**

| You want | Use |
|---|---|
| Modes, tyre wear, fuel weight, speed limits | `drive`: change `target.v` |
| Things that change over time (wear, fuel) | `beforeTick`, state in `car.ext` |
| New tyres, rain | `race.setGrip(car, grip)`, when it changes. Not every tick with new values: use `drive` for gradual loss |
| The pit lane or a joker | `branches: { pit: { decideAt, lineUpAt, catches } }`, then `takeBranch`, `onBranchIn`, `onBranchOut` |
| A pit stop | In `drive`, brake with `race.brakingSpeed(car, distance)` down to 0. Set `car.parked = true` while it stands, or the engine takes it for a jam |
| Hills and banking that change speed and grip | `slopes: true`. See below |
| Cars that leave the road and come back | `runoff`. See below |
| Racing lines that use the kerbs and more of the road | `lines`. See below |
| Fuel that weighs the car down and burns off | `fuel`. See below |
| A tow that lets the car behind slingshot past | `tow`. See below |
| Spins that cost time | `recovery`. See below |
| Asking again after a late call | `race.planBranch(car, null)` and `delete car.branchDecided.pit` |
| No overtaking | `mayPass` |
| Penalties, breakdowns, spins | `race.addPenalty`, `race.fail`, `race.startSpin` |
| Cars that break down more or less often than others | `engineRisk` from `setupCar`. It multiplies the chance of an engine failure or a retirement, not of a puncture |
| Leaning on a car alongside, to push it off its line | `target.lean` in `drive`. See below |
| Your own contact, barrier or failure rules | `onContact`, `onBarrier`, `failures`. `defaultContact`, `defaultBarrier` and `defaultFailures` can be called from them |
| When the race ends | `isFinished`: for example everyone at the line once the winner is home |
| News for players and the director | `race.event(type, cars, value?, note?)` |
| Extra numbers in the results | `result` |

**What rules may change:** `car.ext`, `race.state`, `car.parked`, `car.pace`, `car.aggr`, `car.style`, `race.slip`, `target` in `drive`, and anything through the methods above. They may start a pass with `car.passSide`, `passTarget` and `passTimer`, and cause a mistake with `car.mistakeTimer`, `mistakeDir`, `mistakeLoss` and `mistakeWide`. In `afterMove` also the vertical motion (`car.y`, `vy`, `air`...). Read everything else, but leave it alone.

**Hills and banking.** With `slopes: true`, the road's shape counts in the race. It is off by default, and then a track's heights are only seen.

- Climbs slow a car's acceleration and shorten its braking. Descents do the opposite, and can carry it a little past `vehicle.maxSpeed`.
- Banking towards the inside of a bend raises the speed a car can take it at. A road that falls away to the outside lowers it.
- **Progressive banking**, steeper towards the wall, comes from `across` on a bank: `{ ...bank, slope: 0.34, across: [[-7, -0.02], [7, 0.02]] }` is 0.32 on the inside, 0.34 in the middle and 0.36 outside. The road curves up smoothly from one lane to the next, and a car anywhere on it, also between two lanes, gets the tilt and the grip of that very place. `bankAt(line.slopes, i, d)` gives your rules the banking `d` metres right of the centreline.
- Dips press the car onto the road, and crests make it light: less grip for turning and braking.

The racing lines and braking points take all of it into account. It is measured over about 25 m of road, so small wrinkles in a track's height data don't matter. Race the same track with and without it to compare. Change your rules' `version` when you switch it on. Don't use it on tracks with `ridges`: jumps are the rules' own business.

**Leaving the road.** Without `runoff`, the road's edges are walls. With it, a car can run wide, be pushed off or spin off, and there is a barrier further out:

```ts
import type { RecoveryRules, RunoffRules } from 'race-manager-3d-engine';

const runoff: RunoffRules = {
  surface: 'grass', // one of your `surfaces`. Give it `dust: true` for dust, and give every car a pace and a grip for it
  width: (track, s, side) => (track.def.id === 'streets' ? 2 : 15), // metres from the road's edge to the barrier; side: +1 right, -1 left
  kerb: 0.6, // how far a car's centre may go past the edge before it counts as off
  speed: 35, // the fastest anyone drives out there (m/s)
  mistakes: { share: 0.5, from: 1, to: 6 }, // half of the mistakes end 1 to 6 m past the edge
};
const recovery: RecoveryRules = {
  pause: [1, 2.5], // s at a standstill
  turnRate: 0.9, turnSpeed: 2.5, // then it turns round
  gap: 2.5, waitSpeed: 5, maxWait: 8, // and, off the road, waits for a gap in the traffic
  returnSpeed: 12, // before it drives back on
};
```

- `car.off` is how far off it is (m), 0 on the road. `race.runWide(car, dir, metres)` sends a car off, for example after a failed pass.
- A car that is off has the surface's grip, so in a bend it can slide on into the barrier. It comes back beside where it is. Barriers stop short of other parts of the lap, so nobody can cut across to them.
- Only the lap has run-off. Branches keep their walls, and barriers stop short of a pit lane.
- `paved: (track, s, side) => metres` is how much of that ground is paved, from the road's edge outwards, such as the apron of an oval. Cars on it aren't off the road. The barrier's distance still counts from the road's edge.
- `barriersOf(track, runoff.width)` says where the barriers stand, so that you can draw them where the cars hit them.
- Events: `off`, `rejoin` (value: seconds off) and `barrier` (value: speed into it).
- `onBarrier(race, car, { speed, along, across })` says how hard and where on the car, in metres ahead of its centre and to its right.
- With `runoff`, cars also hold their line in fast bends. Without it, a small drift towards the outside is left as it always was, held by the edge of the road, so that older games' races don't change.

`runoff` and `recovery` are separate, and both are off by default. Change your rules' `version` when you switch them on.

**What a barrier is made of.** Every barrier is a hard wall unless `runoff.barrier` names another kind for a stretch, and `runoff.barriers` says how each kind behaves:

```ts
import { TYRE_WALL, type RunoffRules } from 'race-manager-3d-engine';

const runoff: RunoffRules = {
  // ...as above
  barrier: (track, s, side) => (tyresStandAt(track, s, side) ? 'tyres' : null), // null: the plain wall
  barriers: { tyres: TYRE_WALL },
};
```

- A hard wall lets a car scrape along and keep going. A soft one (`depth` over 0, as `TYRE_WALL` has) lets the car sink in up to `depth` metres, uses its speed up, and holds on to it. A car that brushes it loses a good part of its speed and drives on. One that hits faster than `catches` m/s, measured square on, is caught: it is turned nose first into the barrier and stopped, and stands for `dig` seconds on top of the usual pause before it backs out and rejoins. A car that spins in is stopped there too.
- `BarrierDef`: `bounce` (share of the speed into it that comes back), `scrub` (speed along it lost at the hit, per m/s into it), `drag` (m/s² along it while touching), `depth`, `catches`, `dig: [from, to]` and `damage` (times what `onBarrier` gets as speed). Write your own for foam, gravel banks or catch fences.
- The function is asked once per track, for every point of the lap's centreline. Use the same test for your scenery, so that the barrier is soft exactly where it looks soft. `barrierKindsOf(track, runoff.barrier)` gives the answers.
- Events: `barrier` carries the kind as its note, and a caught car gives `spin` with the note `in the <kind>`. `BarrierInfo.kind` tells `onBarrier`.
- Without `barrier`, every race is exactly as before.

**Huge crashes.** Rare, at high speed, and the cars in them are out of the race:

```ts
const rules: RulesPlugin = {
  // ...
  bigCrashes: { perRace: 0.08, minSpeed: 55 }, // on average one race in twelve; only above 55 m/s
};
```

- How many a race has is drawn before the start, from the seed, and so is how far into the race each is due. From then on the next fitting moment becomes the crash: a contact at speed, a hard hit on a barrier, or two cars racing closely at speed. If none comes within about an eighth of the race, a car at speed has a failure. So `perRace` is close to what you get, and races without one are the same as with `bigCrashes` off.
- A car in one has the state `'wreck'`: it spins, may leave the ground (`fly`, the chance), roll, bounce, hit barriers, and stops where it stops. Then it is `'retired'` with `car.wrecked` set, and its result's note is `crash`. It lies there for `clear` seconds (20) and is then taken away. A car that hits a wreck at speed may become one (`chain`).
- The event is `crash`: cars `[wreck, other]`, value the speed, note `contact`, `battle`, `barrier`, `failure` or `chain`. `race.bigCrashes` counts them. `race.bigCrash(car, other, why)` starts one yourself.
- **The engine has no safety car.** Yours should come out on every `crash` event, and treat a `'wreck'` and a wrecked car that still lies there (`race.t - car.restT < clear`) as a hazard.
- Frames show a wreck through the height, pitch and roll every car has, with smoke. The car model is not changed: parts that fly off are for a later version.

**Racing lines, kerbs and the road's edge.** By default a racing line keeps the middle of the car 1.7 m inside the road's edge, everywhere. `lines` changes that. It is off by default, and without it every line and every race is as before.

```ts
const lines: LineRules = {
  edgeMargin: 1.7,                  // m from the edge, where there is a wall or no kerb. The default
  kerbs: { margin: 0.8, room: 3 },  // where the barrier is at least `room` m from the edge: this near the edge
  commit: true,                     // a car on its line follows it right to the edge
  fine: true,                       // a finer search for the line: about 0.5% of a lap, and twice the time to build it
};
```

- `kerbs` needs `runoff`, which says where the barriers stand. It counts on the lap only, and never beside a wall: there the line keeps `edgeMargin`. Half the car's width minus `margin` is how far its outer wheels go past the white line, so draw your kerbs at least that wide.
- `commit` is what makes cars hit their apexes. Without it, a driver closes on the road's edge slowly, however the line runs, so on a line that crosses the road quickly (a chicane) the car turns in late, misses the apex and the exit kerb by up to a metre, and then corrects. It also lets the line's move across the road follow the road's own bend, so a car that goes straight on through a kink no longer overshoots. Use it with `kerbs`: lines that near the edge can't be followed without it. It only counts for a car with the road to itself: beside another car, or within a few lengths of one, a driver is as careful near the edge as ever (`car.company`).
- With `kerbs`, a car that has another car near it keeps to the road as it was without them (`edgeMargin` from each edge), unless it is already out on a kerb. Side by side, two cars need the room the kerbs would take.
- Laps get 1 to 3% quicker with all of it on, so tune lap times again. The less room a line leaves, the more often a mistake ends on the grass: measure offs, spins and barrier hits before and after, and give `margin` more if they rise.
- It changes every line, so every race: raise your rules' `version`. A check of your own that lines stay `edgeMargin` inside the road has to allow for the kerbs.

**Fuel weight.** With `fuel`, a car carries fuel that burns off. `vehicle.mass` is then the car without fuel.

```ts
const fuel: FuelRules = { load: 60, burn: 0.045 }; // kg at the start, and kg per second at full throttle
// per car, in setupCar: fuel: { load: 75, burn: 1.2 }   a bigger engine burns 20% more
```

- A heavy car accelerates less and corners slower: its tyres carry more (`tyres`, default 0.1: 10% more weight, 1% less grip), and its downforce is worth less beside its weight. Top speed doesn't change. With the numbers above, a 900 kg prototype loses about 0.024 s per kg on a 93 s lap. `effect` multiplies all of it.
- Burning takes throttle: nothing while braking, the full rate while accelerating, and as much as the air takes away while holding a speed. So a lap of slow corners burns less than a lap of straights, and a car in a tow burns less than the one that leads.
- `car.fuel` is what is left (kg). Your rules may change it (a refuelling stop) and read it (lift and coast, a strategy call). An empty tank changes nothing by itself: what happens then is for your rules.
- Compare cars with solo laps at the same fuel, never in one race.

**The tow.** `knobs.slipstream` is a fixed gain 4 to 22 m behind a car. `tow` is the real thing: a hole in the air that reaches up to `reach` seconds back, is strongest right behind a fast car, and fades to the side. Set `knobs.slipstream` to 0 when you use it.

```ts
const tow: TowRules = { strength: 0.1 }; // 10% more top speed right behind a car at full speed
// per car, in setupCar: aero: 1.3   a high downforce car: its hole is 30% bigger, and it gains 30% more in another's
```

- **The slingshot:** a car that pulls out keeps its tow for `fade` seconds (2.5 by default) while it dies away, and above its own top speed the air slows it, not the brakes. That carries it alongside and past. Two equal cars swap places on a long straight from a `strength` of about 0.1.
- A car's tow is `strength` × its own `aero` × the `aero` of the car ahead × how well it sits in the hole. `car.tow` is that share, for your rules and your screen.
- It works on the lap's straights only, between cars that are on the road, and ends where braking begins.
- Both `fuel` and `tow` are off by default, and then nothing changes. Switched on, they are part of `raceChecksum`. Raise your rules' `version` when you switch one on.

**Cars that roll.** By default a car's middle rides its line and the body is turned afterwards: a drift in tight corners, a tail that steps out 20 to 37 degrees on a slippery road, a body at an angle after a mistake. That suits rallycross. On tarmac it looks like a slot car pulled along at the wrong angle. `rolling` is for cars that roll on their tyres:

```ts
const rolling: RollingRules = { catch: 0.12 }; // rad: about 0.12 single-seater, 0.14 prototype, 0.17 GT, 0.26 stock car
```

- The body follows its rear axle, as a car does: it turns in as the rear wheels come round, not as its middle does. `rear` is how far back the axle is (default: half the wheelbase).
- A slide is only as big as a driver catches (`catch`), and it moves the car: `wide` of its sideways slip carries it to the outside of the bend (default 0.3, and never more than 2 m/s), as far as there is road.
- A mistake shows as understeer: more steering lock and a car that runs wide, with the body straight. A knock unsettles a car by 2 degrees, not 10.
- A caught slide is tail out only: it comes back to straight without swinging past it.
- `surfaces.*.slide` and `knobs.hairpinDrift` still apply on top, as the rear tyres' slip under load. Keep some: a body that only trails its rear axle points its nose outside its path in a slow corner (by the axle's distance over the corner's radius, 9 degrees in a hairpin), and that reads as understeer. About 0.1 for `hairpinDrift` brings it back to within 3 degrees.
- Off by default, and then nothing changes. Switched on, races come out differently: raise your rules' `version`.

**Leaning.** Drivers keep clear of a car beside them, so they don't push. In `drive`, `target.lean = { car, by }` makes one push another that is alongside: it steers for a place `by` metres inside it, and the bodies touch and shove.

- Ask for it each tick it should last. It is `null` at the start of every tick, and nothing changes for rules that never set it.
- `by` between 0.4 and 1.2 works well: more means a harder touch. The other car moves over by about 0.6 m/s. One whose `style` is `'elbows'` holds its place.
- It does nothing until the cars overlap along the road, and it never steers over the road's edge.
- The two don't brake for each other meanwhile. Keep it short, and look at the corner ahead yourself.
- It works only between two cars that are driving on the same path. A car that spins, or waits beside the road to come back, is left alone.
- `onContact` hears only of a new touch that closes at `contactMinClosing` or more. Most pushes are softer than that, and a push that is held isn't told again. Decide what leaning costs in your own rules, from where the two cars are.
- `car.leanOn` is the car the rules asked for (-1: none), also while it is still out of reach.

**Surfaces.** Give a `SurfaceDef` for every surface name your tracks use. `asphalt` is always needed: it is the surface of any road with no surface listed.

The `rallycross` plug-in shows a complete set: `rallycross(config?)` gives RallyX's rules, and `drawGrid`, `pickField`, `aiCalls` and `defaultCalls` make its entries. Its live commands are `joker` (`'take'`, `'wait'`, `null`) and `aggression` (`'clean'`, `'balanced'`, `'elbows'`).

## The TV director

```ts
import { buildCameraSpots, Director, DIRECTOR, LiveDirector, Replays, trackWorld } from 'race-manager-3d-engine/director';
import type { DirectorConfig } from 'race-manager-3d-engine/director';
import type { RaceTimeline, TimelineBuffer, Track } from 'race-manager-3d-engine';

declare const track: Track;
declare const buffer: TimelineBuffer;
declare const recording: RaceTimeline;

const config: DirectorConfig = {
  ...DIRECTOR,
  moments: { ...DIRECTOR.moments, 'pit-stop': { score: 7, lead: 1, tail: 4, cams: { pit: 1, heli: 0.6 } } },
  events: { 'pit-in': (event, add) => add('pit-stop', event.t, event.cars[0]) },
};
const spots = buildCameraSpots(track, trackWorld(track));

// Live: call update() every frame.
const live = new LiveDirector(buffer, track, spots, [], config);
const shot = live.update(12.5, 1 / 60); // { cam, car, spot, moment, from, to }

// Recorded: the whole race is planned up front.
const director = new Director(recording, track, spots, [], config);
const replays = new Replays(recording, track, spots, director.moments, config);
```

- `trackWorld(track, solids?)` tells the cameras what they can see. Pass your stands and buildings as triangles, so no camera ends up behind one.
- The fourth argument of both directors is a list of cars to favour a little, such as the player's own.
- `LiveDirector.update(t, dt, only?)` stays with one car if you pass `only`. It needs at least one frame in the buffer. The further playback is behind `newest`, the earlier it can cut to something.
- Cameras are named: `chase`, `rear`, `roof`, `heli` and `top` move. `trackside` is the best fixed spot. `start`, `jump` and each branch id (`pit`) are the fixed spots there. To add an onboard, put it in `mounted` here and in `RigOptions.mounts`.
- `Replays` works on recordings. For an instant replay in a live race, build it on the race so far.
- `RALLYCROSS_DIRECTOR` (from `rules/rallycross`) is RallyX's config.

## Rendering

The engine draws cars, liveries, effects and moves the camera. The world around the track is the game's own. `createStage` and `buildTrackModel` give a plain one to start with.

```ts
import { buildTrackModel, CameraRig, CarField, createStage, Effects, liveryLayout, loadCar, RaceCar } from 'race-manager-3d-engine/render';
import { buildCameraSpots, LiveDirector, trackWorld } from 'race-manager-3d-engine/director';
import type { DriverDef, TimelineBuffer, Track } from 'race-manager-3d-engine';

declare const canvas: HTMLCanvasElement;
declare const track: Track;
declare const buffer: TimelineBuffer;
declare const drivers: DriverDef[]; // in entry order

const stage = createStage(canvas, track);
stage.scene.add(buildTrackModel(track));
const effects = new Effects();
stage.scene.add(effects.object);

const template = await loadCar('/cars/open-wheel.glb', {
  livery: { Paint: 1, Paint2: 2 }, // material name -> team colour under the livery
  layout: liveryLayout({ length: 5.5, width: 2, height: 1.15 }),
  plates: [{ name: 'nose', center: [0, 0.56, 1.55], normal: [0, 1, 0.2], up: [0, 0, -1], width: 0.34 }],
});
const field = new CarField(stage.scene, effects, track);
field.setCars(
  await Promise.all(
    drivers.map(async (driver) => {
      const car = new RaceCar(template);
      await car.applyLivery({ image: `/liveries/${driver.team}.png`, paint: '#d8232a', paint2: '#f4f4f1' });
      car.setNumber(driver.number);
      return car;
    }),
  ),
);

const spots = buildCameraSpots(track, trackWorld(track));
const rig = new CameraRig(stage, track, spots, effects);
const director = new LiveDirector(buffer, track, spots);
let shown = director.shot;
rig.cutTo(shown.cam, shown.spot);

export function draw(t: number, dt: number) {
  const shot = director.update(t, dt);
  if (shot !== shown) rig.cutTo(shot.cam, shot.spot);
  shown = shot;
  stage.resize();
  field.update(buffer, t, dt);
  rig.update(buffer, t, shot.car, dt);
  stage.renderer.render(stage.scene, stage.camera);
}
```

**The car model** must follow these conventions. `loadCar` throws and lists what is missing.

- Nodes `Body`, `Wheel_FL`, `Wheel_FR`, `Wheel_RL` and `Wheel_RR`, all inside one parent. Wheels roll on their local X.
- Metres, +Y up, front faces +Z, origin on the ground under the car's centre. The car's own left is +X.
- `Body` and its meshes have no offset or rotation of their own, because the livery is projected in the mesh's space.
- Plainly named materials. UVs aren't needed.

`CarSpec` also takes `lamps` (materials that light up at night, see `setLamps`), `engine` (where smoke comes out) and `prepare(root)`, for changes to one particular model at load time.

**Liveries** are images painted on a 2048 x 1024 template with five panels: left, right, top, front and rear. `liveryLayout(box)` places them for a car of that size. **Decide the box once: changing it moves the panels under every livery already painted.** `carToTemplate(layout, panel, point)` tells you where a point on the car is on the image, for drawing a template. Without an `image`, the car gets a two-colour design. `RALLY_CAR_LAYOUT` is RallyX's and is the default.

**Your own scene.** `CameraRig` only needs a `RigStage`: `camera`, `groundAt(x, z)`, `heightPx()` and optionally `shadowAt(focus, size)`. Pass it instead of a `Stage`.

**Effects.** `effects.dust = '#c77a45'` sets the dust colour and `effects.light` dims smoke at night. `field.wetness` is `'dry'`, `'damp'` or `'wet'`. After a jump in playback call `rig.snap()` and `field.preroll(view, t)`.

`AdaptiveResolution` lowers the resolution on slow machines: call `frame(ms)` once per frame.

## The driver market

`race-manager-3d-engine/market` decides who drives where. It needs nothing else from the engine. Everything goes in and comes out as plain JSON, and nothing you pass in is changed: store the state you get back. The same state, decisions and settings always give the same result. [MARKET.md](MARKET.md) has the reasons behind the rules.

```ts
import { afterRound, crashesFrom, DEFAULT_MARKET, entryEffects, startOffSeason, stepOffSeason, type MarketConfig, type MarketState } from 'race-manager-3d-engine/market';

const config: MarketConfig = { ...DEFAULT_MARKET, midSeason: { ...DEFAULT_MARKET.midSeason, behind: { min: 0.2, max: 0.4 }, injury: { speed: 17, perRound: 3 } } };

// Before each race, for each car:
const { pace, engineRisk, fuelBurn } = entryEffects(state, seatId, config);

// After each round:
const after = afterRound(state, { round, rounds, races }, decisions, config);

// After the last round, with `standings` filled in:
let off = startOffSeason(after.state, config);
while (off.offSeason) off = stepOffSeason(off, decisionsForThisStep, config).state;
```

Every step returns `{ state, news, rejected }`. `rejected` lists the decisions that weren't possible, each with a reason. Whatever players don't decide, the AI does. The market doesn't know who may decide for which team: check that before you pass a decision on.

`marketProblems(state)` and `partnerProblems(state, config)` list what is wrong with a state. Use them on a new game's data.

### Ids and ratings

Drivers, teams, seats, manufacturers and partners are ids. Names, colours and languages stay in the game. A driver's `overall` can be on any scale, because only the order counts.

### Before a race: `entryEffects(state, seatId, config)`

Returns `{ pace, engineRisk, fuelBurn }`, each a multiplier around 1. `pace` stays between 0.995 and 1.003. It covers the oil partner, how well the team knows its car, and a driver who joined during the season and is still adapting (0.3% slower at first, gone after 3 races). What `config.effects` switches off is exactly 1. Pass `engineRisk` on as `CarSetup.engineRisk`; the other two are for the game's rules plug-in.

Whoever races for a seat is `seat.cover ?? seat.driver`.

### After a round: `afterRound(state, report, decisions, config)`

```ts
{
  round: 5, rounds: 8,            // from 1
  races: [{                       // one for each championship that raced
    results: [{ seat, driver, points, retired: 'not-their-fault' }, ...],   // in finishing order
    crashes: crashesFrom(events, driverIds),   // the race's events, and driver ids in entry order
    teamOrders: [{ favoured, over }],          // optional
  }],
}
```

Give each team's round once. A round that can't be right (a driver who doesn't have that seat, a team that has raced this round already) throws.

Drivers move for one of five reasons, and never without one: `results`, `money`, `injury`, `fallout` or `poached`. The move is in `state.moves` with the facts behind it. For the first, second and fourth, a seat goes from `rumour` to `warning` to `final-chance` and only then to a decision. A good result takes it one step back.

| Decision | What it does |
|---|---|
| `{ type: 'replace', seat, driver }` | Replace the seat's driver. Only while there is a reason, and only between the first quarter and last eighth of the season. |
| `{ type: 'approach', seat, driver }` | Ask a driver of another team in the same championship. `replace` can bring them in after the next round. |
| `{ type: 'answer', driver, seat }` | The driver who has been asked says yes, or no with `seat: null`. No answer is a yes. |
| `{ type: 'keep', seat }` | This time the driver stays, whatever has happened. |
| `{ type: 'cover', seat, driver }` | Choose the free agent who stands in for an injured driver. Send it with the round of the crash. |

**Set `config.midSeason.injury` for your own game.** `speed` (m/s) is where a crash rules a driver out, for 1 round and another for every `perRound` more, up to 4. Pick it so that it happens once or twice a season. In December 2026 that was about 30 in Parc Fermé and 17 in RallyX, so the default is 30. Measure again when crashes change.

`config.midSeason.behind` says how far behind a driver has to be. Where all cars are equal and seasons are short, as in RallyX, results say less about a driver: `{ min: 0.2, max: 0.4 }` suits it better than the default.

### The off-season: `startOffSeason` and `stepOffSeason`

Fill in `state.standings` (one list of team ids for each championship, best first) and call `startOffSeason`. Then call `stepOffSeason` until `state.offSeason` is `null`. `state.offSeason.phase` says what is being decided:

| Phase | Decisions |
|---|---|
| `manufacturers` | `manufacturer` |
| `partners` | `partner` |
| `place`, `retain`, `bid` | `offer`, `no-offer` |
| `place-answers`, `retain-answers`, `answers` | `answer` |
| `fill` | none: the last seats are filled |

### News

Each item has an id, season, round (`null` in the off-season), type, the drivers and teams it is about, facts, and an importance from 0 to 100. The game writes the text. For an injury, say only that the driver is ruled out.

## Determinism

The same engine version, track, rules, setup and command log give the same race, bit for bit, in Node and in every browser. The engine keeps its side of that. In your rules:

- Take random numbers from `race.rng`, never `Math.random`. Drawing one more or one fewer changes the rest of the race.
- Use `dmath` instead of `Math.sin`, `cos`, `atan2`, `exp` and `hypot`, and don't use `Math.pow`, `**` or `Math.log`. Those differ between browsers. `+ - * /`, `Math.sqrt`, `min`, `max`, `abs`, `floor` and `round` are safe.
- Load tracks from JSON files. Points worked out at run time with `Math.sin` differ between browsers, and then so does the race.
- Don't read the clock, and don't look at anything outside `race` and `car`.
- Keep state in `car.ext` and `race.state`, as plain JSON data. The plug-in object is shared between races.

## Versions

- The tag, the version in `package.json` and `ENGINE_VERSION` are always the same.
- Until 1.0: a new **minor** version may change this API or how a race comes out, and the release notes say which. A new **patch** version changes neither.
- A saved record needs the engine version that made it. Before updating the engine in a game, let running races finish. Keep a finished race as its results and, if you want to show it again, its timeline.
- **Releasing:** raise the version in `package.json` and `ENGINE_VERSION` in a PR. When it lands on `main`, the release workflow tests it, builds it and pushes the tag. The tag points at a commit beside `main` that also has `dist/`. Never move a tag.

## Not in this version

- Safety car bunching, qualifying sessions and formation laps. Rules can slow the field and stop passing, but there is no car for it to queue behind.
- Changing drivers or adding cars after the start.
- A car model, tracks, scenery, sound and on-screen graphics. Those belong to each game.
