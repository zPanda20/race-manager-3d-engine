/**
 * The race simulation. Fixed 60 Hz ticks, deterministic from the seed, the
 * entries and the commands with their ticks: the only randomness is the seeded
 * RNG, drawn in a fixed order.
 *
 * - The scripted layer decides pace and racecraft. Each car lives on a route
 *   (start spur, lap or a branch) at centreline distance s and lateral offset d
 *   (m, right of the centreline). It follows the racing line at a speed from the
 *   line's cap, its pace and a per-lap variation, and leaves the line to follow,
 *   pass, defend, take a branch or after a mistake.
 * - The physics layer (Rapier, plan view) carries every car as a box body. The
 *   scripted layer steers each body by setting its velocity; Rapier resolves
 *   contact. Each tick the body's pose is read back into (s, d), so a shove
 *   stays a shove.
 * - The rules plug-in (rules.ts) brings everything that belongs to one game:
 *   what a branch is for, jumps, pit stops, tyres, weather, penalties.
 */
import * as D from '../math/dmath.js';
import { createRng } from '../math/rng.js';
import { roadLift } from '../track/track.js';
import { barrierKindsOf, barriersOf } from '../track/runoff.js';
import { CommandQueue } from './commands.js';
import { defaultBarrier, defaultContact, defaultFailures } from './incidents.js';
import { PhysicsWorld } from './physics.js';
import { buildLines, withGrip, EDGE_MARGIN, REJOIN_LENGTH } from './racingLine.js';
import { G, bankAt, sidePull, tyreLoad } from './slopes.js';
import { defaultSlip } from './rules.js';
import { BASE_STRIDE, FLAG, slip, } from './types.js';
/** Simulation ticks per second, and the length of one (s). */
export const TICK_RATE = 60;
export const TICK = 1 / TICK_RATE;
/** A frame is made every this many ticks (30 Hz). */
export const FRAME_TICKS = 2;
const SPLIT_STEP = 10;
/** Cars closer than their length plus this (centre to centre, m) go through Rapier this step. */
const NEAR = 1.75;
/** With less than this share of the dry grip, any surface can throw a car into a spin as a loose one does. */
const SLIPPERY = 0.8;
/** A snap: the tail steps out for SNAP_OUT s, then swings a little the other way for SNAP_BACK s as the driver catches it. */
const SNAP_OUT = 0.9;
const SNAP_BACK = 0.6;
/** The biggest angle (rad) a car slides at without spinning. */
const MAX_DRIFT = 0.95;
/** How fast a car may close on the edge of the road: this much per metre left to it (1/s). */
const EDGE_CARE = 2;
/** With `lines.commit`: a car this far (m) to the edge's side of where it is going closes on the edge with that care again. */
const COMMIT_SLACK = 0.25;
/** The tow works where the road bends less than this (1/m), and carries a car that is this near its top speed. */
const TOW_STRAIGHT = 1 / 250;
const TOW_FLAT_OUT = 0.985;
/** Off the road, a car moves across with this share of the usual quickness. */
const LOOSE_STEERING = 0.6;
/** Car.waitT: not coming back from a spin, and on the way from where it waited to the road. */
const NOT_WAITING = -1;
const RETURNING = -2;
/** A car still sliding after this long (s) is being pushed. */
const LONG_SPIN = 8;
/** Share of its speed into a barrier that a car comes back with, and that it loses along it. */
const BARRIER_BOUNCE = 0.2;
const BARRIER_SCRUB = 0.4;
/** A soft barrier lets a car this slow along it (m/s) move freely, so that it can drive out. */
const SOFT_CRAWL = 4;
/** A car comes out of a soft barrier this fast (m/s) once it has stood there long enough. */
const SOFT_BACK_OUT = 1.2;
/** A wreck this far off the ground (m) passes over other cars. */
const OVER_CARS = 1.1;
/** A wreck loses this much speed a second in the air, and this many times the surface's `spinDrag` on the ground. */
/** How tall a wreck's box is for the picture, in metres. */
const WRECK_HEIGHT = 1.05;
const WRECK_AIR_DRAG = 1.5;
const WRECK_GROUND_DRAG = 1.2;
/** A huge crash that is due waits this long (s) for a contact or a barrier, then looks for two cars racing closely; and after this share of the race distance something breaks on a car. */
const CRASH_WAIT = 4;
const CRASH_LAST_RESORT = 0.12;
/** Racing lines are the slow part of setup (about half a second per km): build a context once per track and rules, and reuse it. Or give it a `book` with the lines worked out before. */
export function createRaceContext(track, rules, book) {
    return { track, rules, ...buildLines(rules, track, book), slower: new Map() };
}
function linesFor(ctx, grip) {
    const names = Object.keys(ctx.rules.surfaces);
    if (names.every((n) => (grip[n] ?? 1) === 1))
        return ctx;
    const key = names.map((n) => grip[n] ?? 1).join('/');
    let lines = ctx.slower.get(key);
    if (!lines)
        ctx.slower.set(key, (lines = withGrip(ctx.rules, ctx.track, ctx, grip)));
    return lines;
}
/**
 * Separating-axis test for two car footprints (boxes) grown by `pad`:
 * true if no axis separates them, so they could be touching.
 */
function boxesClose(A, B, size, pad) {
    const hl = size.length / 2 + pad / 2;
    const hw = size.width / 2 + pad / 2;
    const dx = B.x - A.x;
    const dz = B.z - A.z;
    const af = [D.sin(A.yaw), D.cos(A.yaw)];
    const bf = [D.sin(B.yaw), D.cos(B.yaw)];
    const axes = [af, [af[1], -af[0]], bf, [bf[1], -bf[0]]];
    for (const [ax, az] of axes) {
        const dist = Math.abs(dx * ax + dz * az);
        const ra = hl * Math.abs(af[0] * ax + af[1] * az) + hw * Math.abs(af[1] * ax - af[0] * az);
        const rb = hl * Math.abs(bf[0] * ax + bf[1] * az) + hw * Math.abs(bf[1] * ax - bf[0] * az);
        if (dist > ra + rb)
            return false;
    }
    return true;
}
const angDiff = (a, b) => {
    let d = a - b;
    while (d > Math.PI)
        d -= 2 * Math.PI;
    while (d < -Math.PI)
        d += 2 * Math.PI;
    return d;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Follow the branch away from the junction until its road is clear of the lap's. */
function mouthOf(main, branch, end) {
    const road = branch.path;
    const junction = branch[end].mainS;
    let hint = junction;
    for (let j = 0; j < road.count; j++) {
        const i = end === 'out' ? j : road.count - 1 - j;
        const p = main.project(road.xs[i], road.zs[i], hint, 8);
        hint = p.s;
        if (p.dist < main.halfAt(p.s) + road.halves[i])
            continue;
        const L = main.length;
        const len = end === 'out' ? p.s - junction : junction - p.s;
        return { len: ((len % L) + L) % L, side: Math.sign(p.lateral) };
    }
    return { len: 0, side: 1 };
}
/**
 * A race in progress. Make one with createRace() and move it on with step().
 * Rules get it in every hook; the public methods are for them.
 */
export class Race {
    ctx;
    track;
    rules;
    setup;
    /** The race's only source of random numbers. */
    rng;
    /** In entry order. */
    cars = [];
    /** The rules' own state. */
    state;
    /** How strongly lost grip counts. Rules may replace it when the weather turns. */
    slip;
    /** Race time (s) and ticks run so far. Lights out is at `startTime`. */
    t = 0;
    tick = 0;
    /** Everyone is home (or out) and the last few seconds have run. */
    finished = false;
    startTime;
    /** The commands that were applied, in order. */
    log = [];
    events = [];
    /** Car indices from first to last. */
    order = [];
    lapLength;
    phys;
    queue = new CommandQueue();
    show;
    kept = [];
    ways;
    /** Where the lap's barriers stand, for rules with run-off. */
    barriers;
    /** What they are made of, where the rules say. */
    kinds;
    kindDefs = [];
    /** Huge crashes have random numbers of their own, so a race without one is not changed by the chance of one. */
    crashRng;
    /** The shares of the race distance from which a huge crash is due, the next one first. */
    crashesDue = [];
    /** Since when the next one has been due (race time, -1: it isn't), and how far the leader had come then. */
    crashDueT = -1;
    crashDueAt = 0;
    /** How many huge crashes there have been (a chain of wrecks counts once). */
    bigCrashes = 0;
    firstReach;
    bestLap = Infinity;
    doneAt = -1;
    pendingPasses = [];
    /** Confirmed order per pair (key lo*64+hi): true if the lower index is ahead. */
    pairAhead = new Map();
    contactCooldown = new Map();
    leaderIdx = 0;
    leadCandidate = 0;
    leadSince = 0;
    aim = { v: 0, d: 0, follow: true, lean: null };
    constructor(ctx, setup, opts = {}) {
        const { track } = ctx;
        const rules = ctx.rules;
        const { knobs, vehicle } = rules;
        this.ctx = ctx;
        this.track = track;
        this.rules = rules;
        this.setup = JSON.parse(JSON.stringify(setup));
        this.show = opts.frames ?? 'all';
        this.rng = createRng(setup.seed);
        this.startTime = knobs.startHold;
        const { main } = track.paths;
        this.lapLength = main.length;
        this.ways = track.branches
            .filter((b) => rules.branches?.[b.id])
            .map((branch) => {
            const at = branch.path.pointAt(0, ctx.lines[branch.id].d[0]);
            return {
                id: branch.id,
                branch,
                rules: rules.branches[branch.id],
                lineUp: main.project(at[0], at[1], branch.out.mainS, 20).lateral,
                mouths: { out: mouthOf(main, branch, 'out'), in: mouthOf(main, branch, 'in') },
            };
        });
        this.barriers = rules.runoff ? barriersOf(track, rules.runoff.width) : null;
        this.kinds = rules.runoff?.barrier ? barrierKindsOf(track, rules.runoff.barrier) : null;
        for (const name of this.kinds?.names ?? []) {
            const def = rules.runoff.barriers?.[name];
            if (!def)
                throw new Error(`runoff.barriers has no "${name}"`);
            this.kindDefs.push(def);
        }
        this.crashRng = createRng((setup.seed ^ 0x5bd1e995) >>> 0);
        if (rules.bigCrashes && rules.bigCrashes.perRace > 0) {
            // Poisson: how many, and from where on each is due.
            const limit = D.exp(-rules.bigCrashes.perRace);
            for (let p = this.crashRng(); p > limit && this.crashesDue.length < 3; p *= this.crashRng())
                this.crashesDue.push(0.04 + 0.86 * this.crashRng());
            this.crashesDue.sort((a, b) => a - b);
        }
        const { entries } = this.setup;
        const slots = track.gridSlots();
        if (entries.length < 1 || entries.length > slots.length)
            throw new Error(`${track.def.id} takes 1 to ${slots.length} cars, not ${entries.length}`);
        this.phys = new PhysicsWorld(TICK, vehicle);
        this.slip = rules.slip?.(this.setup) ?? defaultSlip(rules.surfaces);
        this.state = rules.createState?.({ track, setup: this.setup, rng: this.rng });
        const gridPath = track.def.grid.path;
        entries.forEach((entry, idx) => {
            const slot = slots[idx];
            const p = track.paths[gridPath].project(slot.x, slot.z);
            const own = rules.setupCar({ track, setup: this.setup, entry, index: idx, rng: this.rng });
            for (const name of Object.keys(rules.surfaces)) {
                if (!(own.pace[name] > 0) || !(own.grip[name] > 0))
                    throw new Error(`setupCar must give a pace and a grip for "${name}"`);
            }
            const engineRisk = own.engineRisk ?? 1;
            const aero = own.aero ?? 1;
            if (!(aero > 0 && aero < Infinity))
                throw new Error(`setupCar must give an aero above 0, not ${aero}`);
            if (rules.fuel) {
                const load = own.fuel?.load ?? rules.fuel.load;
                const burn = own.fuel?.burn ?? 1;
                if (!(load >= 0 && load < Infinity && burn >= 0 && burn < Infinity))
                    throw new Error(`A car's fuel load and burn must be 0 or more, not ${load} and ${burn}`);
            }
            if (!(engineRisk >= 0 && engineRisk < Infinity))
                throw new Error(`setupCar must give an engineRisk of 0 or more, not ${engineRisk}`);
            const car = {
                idx,
                entry,
                ext: own.ext,
                parked: false,
                grip: own.grip,
                lines: linesFor(ctx, own.grip),
                state: 'drive',
                stateT: 0,
                path: gridPath,
                s: p.s,
                d: p.lateral,
                dDot: 0,
                v: 0,
                lap: 0,
                backCross: false,
                lapStart: 0,
                lapTimes: [],
                finished: false,
                finishTime: 0,
                penalty: 0,
                lapsDown: 0,
                branch: null,
                branchLap: -1,
                branchDecided: {},
                branchChangeT: -99,
                lastBranch: null,
                overLine: false,
                reaction: own.start.reaction,
                launch: own.start.launch,
                jumpStart: own.start.jumpStart,
                stalled: own.start.stalled,
                wheelspinT: own.start.wheelspin ? 1.8 : 0,
                pace: own.pace,
                lapFactor: 1,
                aero,
                tow: 0,
                fuel: rules.fuel ? (own.fuel?.load ?? rules.fuel.load) : 0,
                burn: own.fuel?.burn ?? 1,
                aggr: own.aggression,
                style: own.style,
                passSide: 0,
                passTarget: -1,
                passTimer: 0,
                defendSide: 0,
                defendTimer: 0,
                defendCooldown: 0,
                mistakeTimer: 0,
                mistakeDir: 0,
                mistakeLoss: 0,
                mistakeWide: 0,
                stuckTimer: 0,
                leanOn: -1,
                damage: 0,
                puncture: false,
                engine: false,
                engineRisk,
                unsettleT: 0,
                spinRate: 0,
                vT: 0,
                dT: 0,
                ffT: 0,
                ff: 0,
                follow: true,
                company: false,
                ffW: 0,
                boxed: false,
                x: slot.x,
                z: slot.z,
                yaw: D.atan2(slot.tx, slot.tz),
                yawRate: 0,
                vx: 0,
                vz: 0,
                cvx: 0,
                cvz: 0,
                cw: 0,
                rejoining: null,
                ghost: false,
                jamT: 0,
                phaseT: 0,
                tx: slot.tx,
                tz: slot.tz,
                i: 0,
                cx: slot.x,
                cz: slot.z,
                drift: 0,
                snapT: 0,
                snapAngle: 0,
                slide: 0,
                steer: 0,
                scrapeT: 0,
                onWall: false,
                off: 0,
                offSince: 0,
                wayX: slot.tx,
                wayZ: slot.tz,
                offTold: false,
                holdT: 0,
                waitT: NOT_WAITING,
                y: 0,
                vy: 0,
                air: false,
                airT: 0,
                pitch: 0,
                roll: 0,
                comp: 0,
                compV: 0,
                landedT: 0,
                wrecked: false,
                restT: 0,
                rollRate: 0,
                pitchRate: 0,
                height: 0,
                bounces: 0,
                progress: 0,
                nextSplit: 0,
            };
            car.lapFactor = this.newLapFactor(car);
            this.phys.addCar(slot.x, slot.z, car.yaw);
            this.cars.push(car);
        });
        this.order = this.cars.map((c) => c.idx);
        const marks = Math.ceil((setup.laps * this.lapLength) / SPLIT_STEP) + 2;
        this.firstReach = new Array(marks).fill(Infinity);
        for (const c of this.cars)
            this.readBack(c, 0);
        if (this.show !== 'none')
            this.record(0);
    }
    /** Give back the physics engine's memory. A race that runs to its end does this by itself. */
    dispose() {
        if (this.disposed)
            return;
        this.disposed = true;
        this.phys.free();
    }
    disposed = false;
    // --- One fixed step --------------------------------------------------------------
    /** Run one tick. Use step(), which wraps this. */
    advance(commands) {
        const rejected = [];
        for (const command of commands) {
            const reason = this.finished ? 'the race is over' : this.queue.add(command, this.tick + 1, this.cars.length);
            if (reason)
                rejected.push({ command, reason });
        }
        if (this.finished)
            return rejected;
        if (this.disposed)
            throw new Error('this race has been disposed of');
        const dt = TICK;
        this.t += dt;
        this.tick++;
        for (const command of this.queue.take(this.tick)) {
            const answer = this.rules.command ? this.rules.command(this, command.car < 0 ? null : this.cars[command.car], command) : 'these rules take no commands';
            if (answer === false || typeof answer === 'string')
                rejected.push({ command, reason: answer || 'refused' });
            else
                this.log.push({ ...command, tick: this.tick });
        }
        this.rules.beforeTick?.(this, dt);
        if (this.tick === Math.round(this.startTime / dt))
            this.lightsOut();
        if (this.tick % TICK_RATE === 0)
            (this.rules.failures ?? defaultFailures)(this);
        for (const c of this.cars) {
            if (c.state === 'drive')
                this.decide(c, dt);
            else
                c.leanOn = -1;
        }
        for (const c of this.cars)
            this.control(c, dt);
        const contacts = this.physicsStep(dt);
        for (const c of this.cars)
            this.readBack(c, dt);
        for (const p of contacts)
            this.contact(this.cars[p.a], this.cars[p.b]);
        this.updateOrder();
        if (this.crashesDue.length > 0)
            this.dueCrash();
        this.rules.afterTick?.(this, dt);
        if (this.show !== 'none' && this.tick % FRAME_TICKS === 0)
            this.record();
        if (this.doneAt < 0 && this.cars.every((c) => c.finished || c.state === 'retired'))
            this.doneAt = this.t;
        const maxT = this.startTime + this.setup.laps * (this.rules.maxLapSeconds ?? 120) + 60;
        if ((this.doneAt >= 0 && this.t > this.doneAt + 4) || this.t >= maxT) {
            this.finished = true;
            this.dispose();
        }
        return rejected;
    }
    lightsOut() {
        this.event('lights-out', []);
        for (const c of this.cars) {
            if (c.jumpStart) {
                c.penalty += this.rules.knobs.jumpStartPenalty;
                this.events.push({ t: this.t + 0.4, tick: this.tick, type: 'jump-start', cars: [c.idx], value: this.rules.knobs.jumpStartPenalty });
            }
            if (c.stalled)
                this.events.push({ t: this.t + 0.8, tick: this.tick, type: 'stall', cars: [c.idx], value: c.reaction });
        }
    }
    /**
     * Move every car by its commanded velocity. Cars close to another car go
     * through Rapier (which resolves contact); the rest are integrated here,
     * the same way Rapier would, which is much cheaper.
     */
    physicsStep(dt) {
        const n = this.cars.length;
        const { vehicle } = this.rules;
        const reach = vehicle.length + NEAR;
        const near = new Array(n).fill(false);
        let any = false;
        for (let a = 0; a < n; a++) {
            const A = this.cars[a];
            if (A.ghost || A.phaseT > 0 || A.height > OVER_CARS)
                continue;
            for (let b = a + 1; b < n; b++) {
                const B = this.cars[b];
                if (B.ghost || B.phaseT > 0 || B.height > OVER_CARS || this.apart(A, B))
                    continue;
                const dx = A.x - B.x;
                const dz = A.z - B.z;
                if (dx * dx + dz * dz > reach * reach)
                    continue;
                // Could they touch this step? Box gap test, padded by how fast they close.
                const pad = 0.25 + D.hypot(A.cvx - B.cvx, A.cvz - B.cvz) * dt * 2;
                if (boxesClose(A, B, vehicle, pad)) {
                    near[a] = near[b] = true;
                    any = true;
                }
            }
        }
        let contacts = [];
        if (any) {
            for (const c of this.cars) {
                this.phys.setEnabled(c.idx, near[c.idx]);
                if (near[c.idx] && this.track.crossing)
                    this.phys.setLevel(c.idx, this.track.levelOf(c.path, c.s));
                if (near[c.idx])
                    this.phys.setState(c.idx, c.x, c.z, c.yaw, c.cvx, c.cvz, c.cw);
            }
            contacts = this.phys.step();
        }
        for (const c of this.cars) {
            if (near[c.idx]) {
                const p = this.phys.pose(c.idx);
                c.x = p.x;
                c.z = p.z;
                c.yaw = p.yaw;
                c.vx = p.vx;
                c.vz = p.vz;
                c.yawRate = p.yawRate;
            }
            else {
                c.x += c.cvx * dt;
                c.z += c.cvz * dt;
                c.yaw += c.cw * dt;
                c.vx = c.cvx;
                c.vz = c.cvz;
                c.yawRate = c.cw;
            }
        }
        return contacts;
    }
    /** Is one car on a bridge and the other on the road below it? */
    apart(a, b) {
        const { track } = this;
        return track.crossing !== null && track.levelOf(a.path, a.s) * track.levelOf(b.path, b.s) < 0;
    }
    command(c, vx, vz, yawRate) {
        c.cvx = vx;
        c.cvz = vz;
        c.cw = yawRate;
    }
    ghost(c) {
        c.ghost = true;
        this.phys.setEnabled(c.idx, false);
    }
    /** The racing line it is on now. */
    line(c) {
        return c.rejoining !== null ? c.lines.rejoin[c.rejoining] : c.lines.lines[c.path];
    }
    /** The route it is on. */
    pathOf(c) {
        return this.track.paths[c.path];
    }
    /** The route's centreline at s, running on straight past the end of an open route. */
    routeSample(path, s) {
        const p = path.sample(Math.min(s, path.closed ? s : path.length), this.scratch);
        if (!path.closed && s > path.length) {
            p.x += p.tx * (s - path.length);
            p.z += p.tz * (s - path.length);
        }
        return p;
    }
    scratch = { x: 0, z: 0, tx: 1, tz: 0, k: 0 };
    /** Off the lap, on a branch. */
    onBranch(c) {
        return c.path !== 'main' && c.path !== 'start';
    }
    /** Still in the race: not finished, not out. */
    racing(c) {
        return !c.finished && c.state !== 'retired';
    }
    /** The surface under it, or at sample `i` of its line. */
    surface(c, i = c.i) {
        return c.off > 0 ? this.rules.runoff.surface : this.line(c).surface[i];
    }
    surfaceDef(c, i = c.i) {
        return this.rules.surfaces[this.surface(c, i)];
    }
    /** Driving through a ford. */
    inWater(c) {
        return this.track.def.fords?.some((f) => f.path === c.path && c.s >= f.from && c.s <= f.to) ?? false;
    }
    /** Pace multiplier from damage and failures. */
    healthFactor(c) {
        let f = 1 - Math.min(0.03, c.damage * 0.004);
        if (c.puncture)
            f *= 0.84;
        if (c.engine)
            f *= 0.94;
        return f;
    }
    /** With `fuel` rules: the share of its speed a car keeps here with the fuel it carries. 1 where it is flat out anyway. */
    fuelPace(c, vCap) {
        const { tyres = 0.1, effect = 1 } = this.rules.fuel;
        const { mass, downforce, maxSpeed } = this.rules.vehicle;
        const extra = c.fuel / mass;
        const pressed = downforce * vCap * vCap;
        // Grip beside weight: the downforce stays as it is while the weight grows, and tyres that carry more grip a little less.
        const keeps = Math.sqrt((1 + extra + pressed) / ((1 + extra) * (1 + pressed))) * (1 - tyres * extra);
        return 1 - effect * (1 - keeps) * clamp((1 - vCap / maxSpeed) * 10, 0, 1);
    }
    /** With `tow` rules: the car's tow from the cars ahead, and its target speed with it. */
    towed(c, line, vT, dt) {
        const { strength, speedPower = 2, reach = 2, knee = reach / 2, atKnee = 0.5, width = 3, fade = 2.5 } = this.rules.tow;
        const { length, maxSpeed, accel } = this.rules.vehicle;
        const { k, vCap, path } = line;
        const onRoad = (o) => o.path === 'main' && o.state === 'drive' && !o.finished && o.off === 0;
        const braking = vCap[path.indexAt(c.s + 25)] < vCap[c.i] * 0.98;
        if (!onRoad(c) || braking || Math.abs(k[c.i]) >= TOW_STRAIGHT) {
            c.tow = 0;
            return vT;
        }
        const full = strength * c.aero;
        // Out of the hole, the tow dies away: that is what carries a car past.
        let tow = Math.max(0, c.tow - (full * dt) / fade);
        for (const o of this.cars) {
            if (o === c || !onRoad(o))
                continue;
            const along = (o.s - c.s + path.length) % path.length;
            if (along <= length / 2 || along > path.length / 2)
                continue;
            const across = (o.d - c.d) / width;
            const overlap = 1 - across * across;
            if (overlap <= 0)
                continue;
            const behind = (along - length) / Math.max(1, c.v);
            if (behind >= reach)
                continue;
            const left = behind <= knee ? 1 - ((1 - atKnee) * Math.max(0, behind)) / knee : atKnee * D.sqr((reach - behind) / (reach - knee));
            let share = overlap * left * o.aero;
            for (let n = 0; n < speedPower; n++)
                share *= Math.min(1, o.v / maxSpeed);
            tow = Math.max(tow, full * share);
        }
        c.tow = tow;
        vT *= 1 + tow;
        // Faster than it can go by itself, flat out with no bend coming: the air slows it down, not the brakes.
        if (c.v > vT && c.mistakeTimer <= 0) {
            const top = maxSpeed * (c.pace[this.surface(c)] ?? 1) * this.healthFactor(c);
            if (c.v > top * TOW_FLAT_OUT && Math.min(vCap[c.i], vCap[path.indexAt(c.s + 60)]) >= maxSpeed * TOW_FLAT_OUT) {
                const ratio = c.v / top;
                vT = Math.max(vT, c.v - Math.max(0.1, accel * (ratio * ratio - 1)) * dt);
            }
        }
        return vT;
    }
    /** Free-running target speed at the car's place: the line's cap and the driver's pace. */
    baseSpeed(c) {
        const line = this.line(c);
        const i = c.i;
        const surface = this.surface(c);
        let v = line.vCap[i] * (c.pace[surface] ?? 1) * c.lapFactor * this.healthFactor(c);
        // Off the ideal line in a corner costs speed; less so on the outside on dirt.
        const off = c.d - line.d[i];
        const cornerness = Math.min(1, Math.abs(line.k[i]) * 30);
        if (cornerness > 0.05 && Math.abs(off) > 0.3) {
            const inside = Math.sign(off) === Math.sign(line.k[i]);
            const coef = inside ? this.rules.knobs.offLinePenaltyInside : this.rules.knobs.offLinePenaltyOutside * this.rules.surfaces[surface].outsideLoss;
            v *= 1 - coef * cornerness * Math.min(2.5, Math.abs(off) / 3);
        }
        if (line.slopes?.lanes)
            v *= this.laneFactor(c, line);
        if (c.finished)
            v *= 0.5;
        if (c.off > 0) {
            const { surfaces, runoff } = this.rules;
            v = Math.min(v * Math.sqrt((surfaces[surface].grip * (c.grip[surface] ?? 1)) / surfaces[line.surface[i]].grip), runoff.speed);
        }
        return v;
    }
    /** On progressive banking: how much faster or slower than on the line the car's own part of the road lets it corner. 1 on the line. */
    laneFactor(c, line) {
        const { i } = c;
        const slopes = line.slopes;
        const k = line.k[i];
        // Flat out, or on a straight, it makes no difference.
        if (line.vCap[i] >= slopes.top[i] || Math.abs(k) < 1e-4)
            return 1;
        const surface = this.surface(c);
        const mu = this.rules.surfaces[surface].grip * (c.grip[surface] ?? 1);
        /** Speed² a bend can be taken at with this banking, but for its radius. */
        const hold = (d) => {
            const help = Math.max(0.05 - mu, Math.sign(k) * bankAt(slopes, i, d));
            return (mu + help) / Math.max(0.1, 1 - mu * help);
        };
        // It grows from nothing as the road starts to bend.
        const factor = 1 + (Math.sqrt(hold(c.d) / hold(line.d[i])) - 1) * Math.min(1, Math.abs(k) * 500);
        return Math.min(factor, slopes.top[i] / line.vCap[i]);
    }
    decide(c, dt) {
        const line = this.line(c);
        const path = this.pathOf(c);
        const hw = path.halfAt(c.s) - 1.1;
        let vT = this.baseSpeed(c);
        if (this.rules.fuel)
            vT *= this.fuelPace(c, line.vCap[c.i]);
        if (this.rules.tow)
            vT = this.towed(c, line, vT, dt);
        // Default: on the line, moving across the road with it.
        let dTarget = line.d[c.i];
        let follow = true;
        // Branches: decide on the approach, then line up for the branch's own line before the split.
        if (c.path === 'main' && !c.finished && c.lap >= 1) {
            for (const way of this.ways) {
                if (!this.mayTake(c, way.id))
                    continue;
                const toSplit = this.toSplit(c, way);
                if (toSplit < way.rules.decideAt && c.branchDecided[way.id] !== c.lap) {
                    c.branchDecided[way.id] = c.lap;
                    this.planBranch(c, this.rules.takeBranch?.(this, c, way.id) ? way.id : null, way.id);
                }
                if (this.plans(c, way.id) && toSplit < way.rules.lineUpAt) {
                    dTarget = clamp(way.lineUp, -hw, hw);
                    follow = false;
                }
            }
        }
        if (this.rules.drive) {
            const { aim } = this;
            aim.v = vT;
            aim.d = dTarget;
            aim.follow = follow;
            aim.lean = null;
            this.rules.drive(this, c, aim);
            vT = aim.v;
            dTarget = aim.d;
            follow = aim.follow;
        }
        const lean = this.aim.lean;
        c.leanOn = lean?.car ?? -1;
        let leanTo = null;
        // Car ahead in my lane; cars alongside.
        const elbows = c.style === 'elbows';
        const clean = c.style === 'clean';
        const { length: carLength, width: carWidth, followGap } = this.rules.vehicle;
        let ahead = null;
        let aheadAlong = Infinity;
        let aheadAcross = 0;
        let behindClose = null;
        let rightLimit = Infinity;
        let leftLimit = -Infinity;
        let company = false;
        for (const o of this.cars) {
            if (o === c || !this.racing(o) || c.finished || c.phaseT > 0 || this.apart(c, o))
                continue;
            const rx = o.x - c.x;
            const rz = o.z - c.z;
            if (rx * rx + rz * rz > 45 * 45)
                continue;
            const along = rx * c.tx + rz * c.tz;
            const across = rx * -c.tz + rz * c.tx;
            if (Math.abs(along) < carLength * 2.5 && Math.abs(across) < carWidth + 2.5)
                company = true;
            const blocking = o.state !== 'drive' ? carWidth + 0.9 : carWidth + 0.25;
            const pushing = (c.leanOn === o.idx || o.leanOn === c.idx) && o.path === c.path && o.state === 'drive' && c.waitT === NOT_WAITING && o.waitT === NOT_WAITING && Math.abs(along) < carLength && Math.abs(across) >= carWidth - 0.3;
            if (along > 0 && along < aheadAlong && Math.abs(across) < blocking && !pushing) {
                ahead = o;
                aheadAlong = along;
                aheadAcross = across;
            }
            if (along < 0 && along > -12 && Math.abs(across) < 3 && o.passSide !== 0 && o.passTarget === c.idx)
                behindClose = o;
            // Alongside: don't steer into them (elbows-out drivers squeeze a little).
            const margin = elbows ? -0.15 : clean ? 0.6 : 0.3;
            if (pushing && lean && c.leanOn === o.idx) {
                leanTo = c.d + across - Math.sign(across) * (carWidth - lean.by);
                continue;
            }
            if (Math.abs(along) < carLength + 1.2 && Math.abs(across) >= carWidth - 0.2 && Math.abs(across) < 5) {
                if (across > 0)
                    rightLimit = Math.min(rightLimit, c.d + across - carWidth - margin);
                else
                    leftLimit = Math.max(leftLimit, c.d + across + carWidth + margin);
            }
        }
        // A spun or slow car ahead: go round it, now.
        if (ahead && ahead.state !== 'drive' && aheadAlong < 40 && c.passTarget !== ahead.idx) {
            const side = aheadAcross > 0 ? -1 : 1;
            const room = (sd) => (sd > 0 ? hw - (c.d + aheadAcross) : c.d + aheadAcross + hw);
            const pick = room(side) >= 2.6 ? side : room(-side) >= 2.6 ? -side : 0;
            if (pick !== 0) {
                c.passSide = pick;
                c.passTarget = ahead.idx;
                c.passTimer = 3;
            }
        }
        // Passing.
        if (c.passSide !== 0) {
            c.passTimer -= dt;
            const tgt = this.cars[c.passTarget];
            const rx = tgt.x - c.x;
            const rz = tgt.z - c.z;
            const along = rx * c.tx + rz * c.tz;
            const across = rx * -c.tz + rz * c.tx;
            const width = tgt.state !== 'drive' ? 3.4 : 2.7;
            if (along < -carLength - 1 || along > 45 || c.passTimer <= 0 || !this.racing(tgt)) {
                c.passSide = 0;
                c.passTarget = -1;
            }
            else {
                const want = c.d + across + c.passSide * width;
                if (Math.abs(want) > hw + 0.2) {
                    // Squeezed out (the other car covered that side): give up for now.
                    c.passSide = 0;
                    c.passTarget = -1;
                }
                else {
                    dTarget = clamp(want, -hw, hw);
                    follow = false;
                }
            }
        }
        else if (ahead && aheadAlong < 20 && !c.finished && this.t > this.startTime + 1.5) {
            const r = c.entry.driver.ratings;
            const faster = vT > ahead.v + 0.4 || aheadAlong < 8;
            const p = this.rules.knobs.overtakeAttemptPerSecond * dt * (0.4 + r.racecraft / 100) * (0.5 + c.aggr / 100);
            if (faster && (this.rules.mayPass?.(this, c, ahead) ?? true) && this.rng() < p) {
                const side = this.chooseSide(c, aheadAcross, hw);
                if (side !== 0) {
                    c.passSide = side;
                    c.passTarget = ahead.idx;
                    c.passTimer = 6;
                }
            }
        }
        // Defending: cover the side the attacker is going for.
        c.defendCooldown -= dt;
        if (c.defendTimer > 0) {
            c.defendTimer -= dt;
            dTarget = clamp(line.d[c.i] + c.defendSide * 2.4, -hw, hw);
        }
        else if (behindClose && c.defendCooldown <= 0) {
            c.defendCooldown = 4;
            const r = c.entry.driver.ratings;
            if (this.rng() < this.rules.knobs.defendChance * (0.5 + r.racecraft / 100) * (0.6 + c.aggr / 125)) {
                c.defendSide = behindClose.passSide;
                c.defendTimer = 1.6;
            }
        }
        // Mistake: runs wide.
        if (c.mistakeTimer > 0) {
            c.mistakeTimer -= dt;
            if (c.mistakeWide > 0 && this.barriers && c.path === 'main') {
                dTarget = c.mistakeDir * (path.halfAt(c.s) + c.mistakeWide);
                follow = false;
            }
            else
                dTarget = clamp(dTarget + c.mistakeDir * 3.5, -hw, hw);
            vT *= 1 - c.mistakeLoss;
            if (c.mistakeTimer <= 0)
                c.mistakeWide = 0;
        }
        // Following and slipstream.
        if (ahead) {
            const inLane = Math.abs(aheadAcross) < carWidth + 0.1;
            const straight = Math.abs(line.k[c.i]) < 1 / 200;
            if (straight && aheadAlong < 22 && aheadAlong > 4 && ahead.state === 'drive')
                vT *= 1 + this.rules.knobs.slipstream;
            if (inLane && c.passSide === 0) {
                const gap = followGap + 0.12 * c.v + (elbows ? -0.9 : clean ? 0.7 : 0);
                vT = Math.min(vT, ahead.v + 0.7 * (aheadAlong - gap));
                c.stuckTimer = aheadAlong < 18 ? c.stuckTimer + dt : 0;
            }
            else if (inLane) {
                // Moving across to pass: don't drive into the back of them meanwhile
                // (elbows-out drivers leave less room, and sometimes make contact).
                vT = Math.min(vT, ahead.v + 0.9 * (aheadAlong - carLength - (elbows ? 0.1 : 0.8)));
            }
        }
        else
            c.stuckTimer = Math.max(0, c.stuckTimer - dt);
        // Back from a spin beside the road: along the edge, slowly, until there is a gap.
        if (c.waitT !== NOT_WAITING) {
            const { gap, waitSpeed, maxWait, returnSpeed } = this.rules.recovery;
            if (c.off <= 0)
                c.waitT = NOT_WAITING;
            else if (c.waitT === RETURNING || c.waitT > maxWait || !this.trafficDue(c, gap)) {
                // Then back by the shortest way, so that it rejoins about where it stopped.
                c.waitT = RETURNING;
                vT = Math.min(vT, returnSpeed);
            }
            else {
                c.waitT += dt;
                vT = Math.min(vT, waitSpeed);
                dTarget = Math.sign(c.d) * Math.max(Math.abs(c.d), this.offRoadAt(c) + 1.5);
                follow = false;
            }
        }
        if (leanTo !== null) {
            dTarget = clamp(leanTo, -hw, hw);
            follow = false;
        }
        c.boxed = leanTo !== null || leftLimit > -Infinity || rightLimit < Infinity;
        if (leftLimit <= rightLimit) {
            const free = dTarget;
            dTarget = clamp(dTarget, leftLimit, rightLimit);
            if (dTarget !== free)
                follow = false;
        }
        // Beside another car a driver leaves the kerbs alone: the road is as wide as it was without them.
        const kerbs = this.rules.lines?.kerbs;
        if (company && kerbs && leanTo === null) {
            const usual = Math.max(0, path.halves[c.i] - (this.rules.lines?.edgeMargin ?? EDGE_MARGIN));
            const free = dTarget;
            // A car already out on a kerb stays there rather than squeeze the car inside it.
            dTarget = clamp(dTarget, Math.min(-usual, c.d), Math.max(usual, c.d));
            if (dTarget !== free)
                follow = false;
        }
        c.vT = Math.max(0, vT);
        c.dT = dTarget;
        c.ffT = (line.slope[c.i] * c.v) / Math.max(0.3, 1 - path.ks[c.i] * c.d);
        c.follow = follow;
        c.company = company;
    }
    /** Will a car come past this place on the lap within `seconds`? */
    trafficDue(c, seconds) {
        for (const o of this.cars) {
            if (o === c || !this.racing(o) || o.path !== 'main' || o.off > 0 || o.v < 5)
                continue;
            const behind = (((c.s - o.s) % this.lapLength) + this.lapLength) % this.lapLength;
            if (behind < o.v * seconds + this.rules.vehicle.length || this.lapLength - behind < this.rules.vehicle.length * 2)
                return true;
        }
        return false;
    }
    chooseSide(c, across, hw) {
        const line = this.line(c);
        const room = (side) => (side > 0 ? hw - (c.d + across) : c.d + across + hw);
        let side = 0;
        const corner = line.corners.find((k) => {
            const dist = (((k.entry - c.s) % line.path.length) + line.path.length) % line.path.length;
            return dist < 110;
        });
        const r = c.entry.driver.ratings;
        if (corner) {
            const insideBias = this.surfaceDef(c, line.path.indexAt(corner.apex)).insidePass * (0.6 + r.racecraft / 250);
            side = this.rng() < insideBias ? corner.dir : -corner.dir;
        }
        else
            side = room(1) > room(-1) ? 1 : -1;
        if (room(side) < 2.7)
            side = -side;
        if (room(side) < 2.7)
            return 0;
        return side;
    }
    // --- Branches --------------------------------------------------------------------
    /** Distance to a branch's split along the lap (m). */
    toSplit(c, way) {
        return (((way.branch.out.mainS - c.s) % this.lapLength) + this.lapLength) % this.lapLength;
    }
    mayTake(c, id) {
        return this.rules.canTakeBranch?.(this, c, id) ?? true;
    }
    /** Does it mean to take this branch this lap? */
    plans(c, id) {
        return c.branch === id && c.branchLap === c.lap;
    }
    /**
     * Send a car down a branch this lap, or (null) keep it on the lap. For rules
     * that let players change their mind after `takeBranch` was asked. `instead`:
     * only drop the plan if it was for this branch.
     */
    planBranch(c, id, instead) {
        if (id !== null) {
            c.branch = id;
            c.branchLap = c.lap;
            c.branchDecided[id] = c.lap;
        }
        else if (instead === undefined || c.branch === instead) {
            c.branch = null;
            c.branchLap = -1;
        }
    }
    /** The speed from which a car can brake to `end` (m/s) in this distance (m). For stops and speed limits. */
    brakingSpeed(c, distance, end = 0) {
        const name = this.surface(c);
        return Math.sqrt(end * end + 2 * this.rules.surfaces[name].brake * (c.grip[name] ?? 1) * 0.8 * Math.max(0, distance));
    }
    /** Change the grip a car finds (new tyres, rain). Quick for a grip used before; avoid new values every tick: use `drive` for gradual wear. */
    setGrip(c, grip) {
        c.grip = grip;
        c.lines = linesFor(this.ctx, grip);
    }
    // --- Driving the bodies ----------------------------------------------------------
    /** Set this step's body velocity from the car's state. */
    control(c, dt) {
        c.stateT += dt;
        c.unsettleT = Math.max(0, c.unsettleT - dt);
        c.scrapeT = Math.max(0, c.scrapeT - dt);
        c.landedT = Math.max(0, c.landedT - dt);
        if (c.state === 'spin')
            return this.controlSpin(c, dt);
        if (c.state === 'recover')
            return this.controlRecover(c, dt);
        if (c.state === 'wreck')
            return this.controlWreck(c, dt);
        if (c.state === 'retired')
            return this.controlRetired(c, dt);
        const path = this.pathOf(c);
        const surface = this.surface(c);
        const def = this.rules.surfaces[surface];
        const { vehicle, fuel } = this.rules;
        const grip = c.grip[surface] ?? 1;
        const { vT, dT } = c;
        const { slopes } = this.line(c);
        /** Gravity along the road (m/s²): it holds the car back uphill and pulls it on downhill. */
        const pull = slopes ? G * slopes.climb[c.i] : 0;
        // Longitudinal (no drive or brakes in the air).
        const held = this.t < this.startTime + c.reaction;
        if (held) {
            c.v = 0;
            c.dDot = 0;
        }
        else if (c.air) {
            // Keep the speed.
        }
        else if (c.v < vT) {
            const top = vehicle.maxSpeed * (c.pace[surface] ?? 1) * this.healthFactor(c) * (1 + c.tow);
            // Past its top speed, on a descent or just after one, drag slows the car down.
            const drag = slopes ? D.sqr(c.v / top) : Math.min(1, D.sqr(c.v / top));
            let a = vehicle.accel * (1 - drag) * def.accel * (1 - 0.7 * (1 - grip));
            if (fuel) {
                a /= 1 + ((fuel.effect ?? 1) * c.fuel) / vehicle.mass;
                c.fuel = Math.max(0, c.fuel - fuel.burn * c.burn * dt);
            }
            if (this.t < this.startTime + 4)
                a *= c.launch;
            if (c.wheelspinT > 0 && this.t > this.startTime)
                c.wheelspinT -= dt;
            c.v = clamp(c.v + (a - pull) * dt, 0, vT);
        }
        else {
            // Holding its speed takes as much throttle as the air takes away. Slowing down takes none.
            if (fuel && c.v - vT < 0.05) {
                const top = vehicle.maxSpeed * (c.pace[surface] ?? 1) * this.healthFactor(c) * (1 + c.tow);
                c.fuel = Math.max(0, c.fuel - fuel.burn * c.burn * Math.min(1, D.sqr(c.v / top)) * dt);
            }
            c.v = Math.max(vT, c.v - def.brake * grip * 1.15 * dt * tyreLoad(vehicle, c.v * c.v, slopes, c.i) - pull * dt);
        }
        // Lateral.
        if (!c.air && !held) {
            c.ffW = c.follow ? Math.min(1, c.ffW + 2.5 * dt) : Math.max(0, c.ffW - 5 * dt);
            // The line's move across the road changes this fast at most (m/s²). With `lines.commit`, what the road's own bend
            // adds doesn't count: a car going straight on through a bend moves across the road, but it isn't steering.
            // `lines.commit` is for a car with the road to itself: beside or right behind another, a driver is as careful as ever.
            const commit = this.rules.lines?.commit === true && !c.company;
            const ffRate = (45 + (commit ? c.v * c.v * Math.abs(path.ks[c.i]) : 0)) * dt;
            const ffStep = clamp(c.ffT * c.ffW - c.ff, -ffRate, ffRate);
            c.ff += ffStep;
            // Off the road there is less grip to steer with.
            const hold = c.off > 0 ? LOOSE_STEERING : 1;
            // A slow car can point itself at the road.
            const maxLat = c.off > 0 && c.v < 15 ? Math.min(3.4, 0.28 * c.v + 0.2) : Math.min(3.4, 0.13 * c.v + 0.2) * hold;
            let want = c.ff + clamp((dT - c.d) * 1.6, -maxLat, maxLat);
            if (this.barriers && c.path === 'main') {
                // The line's own swing can carry a car that is well beside it off the road,
                // say one that held its side out of the pits. Its driver sees the edge coming.
                const edge = path.halfAt(c.s) - vehicle.width / 2;
                const side = Math.sign(want);
                // With `lines.commit`, only a car that is nearer the edge than where it is going: one on its line turns in and runs out as the line does.
                // A pass, a defence or a mistake is not the line: there the driver takes care as ever.
                const beside = !commit || !c.follow || c.mistakeTimer > 0 || side * (c.d - dT) > COMMIT_SLACK;
                if (beside && Math.abs(dT) <= edge && side * c.d > 0)
                    want = side * Math.min(Math.abs(want), Math.max(0, EDGE_CARE * (edge - Math.abs(c.d))));
            }
            if (this.rules.rolling && c.snapT > 0 && Math.abs(c.drift) > 0.01) {
                // A car that slides doesn't hold its line: part of its slip carries it towards the outside of the bend,
                // or away from the side its tail went on a straight. The driver keeps it on the road.
                const bend = path.ks[c.i];
                const out = Math.abs(bend) > 1 / 400 ? -Math.sign(bend) : Math.sign(c.drift);
                const room = this.barriers && c.path === 'main' ? path.halfAt(c.s) - vehicle.width / 2 - out * c.d : 2;
                // At most 2 m/s: half a lane in one slide, also at oval speeds.
                want += out * Math.min(2, c.v * D.sin(Math.abs(c.drift)) * (this.rules.rolling.wide ?? 0.3)) * clamp(room / 1.5, 0, 1);
            }
            // Tyres hold a shove back harder than a driver moves over.
            const maxStep = (c.dDot * (want - c.dDot) < 0 ? 10 : 7) * hold * dt + Math.abs(ffStep);
            c.dDot += clamp(want - c.dDot, -maxStep, maxStep);
            if (c.off > 0) {
                // Too fast for the bend with this grip: it slides on towards the outside.
                const bend = path.ks[c.i];
                const spare = def.grip * grip * G - c.v * c.v * Math.abs(bend);
                if (spare < 0)
                    c.dDot += Math.sign(bend) * spare * Math.min(1, c.off / 2) * dt;
            }
            c.drift += (clamp(this.driftTarget(c) + this.snap(c, dt), -MAX_DRIFT, MAX_DRIFT) - c.drift) * Math.min(1, dt / 0.22);
        }
        // World velocity: speed v along the route's direction half a step ahead
        // (which follows the arc), plus the lateral move. At an offset inside a
        // corner the same speed covers more of the route: the shorter way round.
        // The projection in readBack measures the progress.
        const k = this.pathOf(c).sample(c.s, this.scratch).k;
        const f = Math.max(0.15, 1 - k * c.d);
        const q = this.routeSample(path, c.s + (0.5 * c.v * dt) / f);
        c.wayX = q.tx;
        c.wayZ = q.tz;
        const vx = q.tx * c.v - q.tz * c.dDot;
        const vz = q.tz * c.v + q.tx * c.dDot;
        const heading = c.v > 0.5 ? D.atan2(vx, vz) : D.atan2(c.tx, c.tz);
        const { rolling } = this.rules;
        if (rolling) {
            // The rear axle trails the car's middle, as a trailer does its hitch: the body swings towards the way the
            // middle goes, faster the faster it rolls. Through a bend that leaves the nose a little outside the middle's
            // path, and the rear wheels on their own. `drift` is what the rear tyres slip on top of that.
            const rear = rolling.rear ?? this.rules.vehicle.wheelbase / 2;
            const share = 1 - D.exp((-Math.max(c.v, 0.5) * dt) / rear);
            return this.command(c, vx, vz, clamp((angDiff(heading + c.drift, c.yaw) * share) / dt, -6, 6));
        }
        const yawRate = clamp(angDiff(heading + c.drift, c.yaw) / (dt * 4), -6, 6);
        this.command(c, vx, vz, yawRate);
    }
    /**
     * The drift angle the car is aiming for: a little in fast corners (more on
     * the dirt), and a proper slide with the tail out through tight ones, most of
     * all hairpins. It starts before the turn-in, so the car is already rotating
     * when it gets there. Less with a car alongside.
     */
    driftTarget(c) {
        if (c.v < 4)
            return 0;
        const line = this.line(c);
        const i = line.path.indexAt(c.s + c.v * 0.3);
        const k = line.k[i];
        const ak = Math.abs(k);
        const surface = this.surface(c, i);
        const def = this.rules.surfaces[surface];
        const grip = c.grip[surface] ?? 1;
        const load = clamp(sidePull(c.v * c.v, k, line.slopes, i, c.d) / (def.grip * grip * G * 0.8 * tyreLoad(this.rules.vehicle, c.v * c.v, line.slopes, i)), 0, 1);
        const tight = clamp((ak - 1 / 30) / (1 / 14 - 1 / 30), 0, 1);
        const fast = def.slide * slip(this.slip.drift[surface], grip);
        const full = Math.max(fast, this.rules.knobs.hairpinDrift * def.tightSlide * (0.85 + (c.aggr / 100) * 0.3));
        // Right of travel is a smaller yaw, so a right-hander (k > 0) drifts to the negative side.
        return -Math.sign(k) * load * load * (fast + (full - fast) * tight) * (c.boxed ? 0.6 : 1);
    }
    /** The extra angle of a snap, and the speed it scrubs off. */
    snap(c, dt) {
        if (c.snapT <= 0)
            return 0;
        c.snapT = Math.max(0, c.snapT - dt);
        c.v *= 1 - 0.05 * dt;
        const most = this.rules.rolling?.catch;
        const angle = most === undefined ? c.snapAngle : clamp(c.snapAngle, -most, most);
        // A car that rolls is caught tail out and comes back to straight: no swing past it, nose to the outside.
        if (this.rules.rolling) {
            // Through a chicane the bend turns the other way under a car that still slides: the tail can't hang out
            // on the inside, so the slide is over.
            if (angle * this.pathOf(c).ks[c.i] > Math.abs(angle) / 150)
                c.snapT = Math.min(c.snapT, 0.15);
            return angle * D.sin((Math.PI * (SNAP_OUT + SNAP_BACK - c.snapT)) / (SNAP_OUT + SNAP_BACK));
        }
        return c.snapT > SNAP_BACK
            ? angle * D.sin((Math.PI * (SNAP_OUT + SNAP_BACK - c.snapT)) / SNAP_OUT)
            : -0.4 * angle * D.sin((Math.PI * (SNAP_BACK - c.snapT)) / SNAP_BACK);
    }
    controlSpin(c, dt) {
        const sp = D.hypot(c.vx, c.vz);
        const decel = this.surfaceDef(c).spinDrag * (c.grip[this.surface(c)] ?? 1) * dt;
        const f = sp > 0.01 ? Math.max(0, sp - decel) / sp : 0;
        c.spinRate *= D.exp(-dt * 1.5);
        this.command(c, c.vx * f, c.vz * f, c.spinRate);
        c.steer = clamp(-Math.sign(c.spinRate) * 0.5, -0.55, 0.55);
        c.slide = 0;
        if (this.rules.recovery) {
            // It comes to a stop, however long that takes.
            c.cw *= Math.min(1, sp / 6);
            // Somebody is pushing it along: let them through.
            if (c.stateT > LONG_SPIN && c.phaseT <= 0)
                c.phaseT = 3;
            if (sp < 1) {
                c.state = 'recover';
                c.stateT = 0;
            }
            return;
        }
        if ((c.stateT > 1.0 && sp < 5 && Math.abs(c.spinRate) < 1.3) || c.stateT > 3.5) {
            c.state = 'recover';
            c.stateT = 0;
        }
    }
    controlRecover(c, dt) {
        const slow = this.rules.recovery;
        if (slow && c.stateT < c.holdT) {
            // Finding first gear.
            const f = Math.max(0, 1 - 4 * dt);
            return this.command(c, c.vx * f, c.vz * f, c.yawRate * f);
        }
        const heading = D.atan2(c.tx, c.tz);
        const err = angDiff(heading, c.yaw);
        const turnRate = slow?.turnRate ?? 2.6;
        const yawRate = clamp(err / 0.3, -turnRate, turnRate);
        const big = Math.abs(err) > (slow ? 0.5 : 1.2);
        const vT = big ? (slow?.turnSpeed ?? 3) : Math.min(this.baseSpeed(c), slow ? slow.waitSpeed : 8 + 8 * c.stateT);
        const sp = D.hypot(c.vx, c.vz);
        const next = sp < vT ? Math.min(vT, sp + 5 * dt) : Math.max(vT, sp - 8 * dt);
        // Drive where the car points.
        const fx = D.sin(c.yaw);
        const fz = D.cos(c.yaw);
        this.command(c, fx * next, fz * next, yawRate);
        c.steer = clamp(yawRate * 0.25, -0.55, 0.55);
        c.slide *= 0.9;
        if (Math.abs(err) < 0.12 && c.stateT > 0.6) {
            c.state = 'drive';
            c.stateT = 0;
            if (slow && c.off > 0)
                c.waitT = 0;
            c.v = Math.max(0, fx * next * c.tx + fz * next * c.tz);
            c.dDot = fx * next * -c.tz + fz * next * c.tx;
            c.passSide = 0;
        }
    }
    controlRetired(c, dt) {
        if (c.wrecked) {
            // A wreck stays where it stopped, in the way. Later it is pulled to the barrier.
            if (this.t - c.restT < (this.rules.bigCrashes?.clear ?? 20))
                return this.command(c, 0, 0, 0);
            if (!c.ghost)
                this.ghost(c);
            const side = c.d >= 0 ? 1 : -1;
            const hw = this.pathOf(c).halfAt(c.s) - 1.2;
            const edge = this.barriers && c.path === 'main' ? Math.max(hw, this.barrierAt(c, side) - 1.6) : hw;
            const lat = clamp(side * edge - c.d, -1.5, 1.5);
            return this.command(c, -lat * c.tz, lat * c.tx, 0);
        }
        const sp = D.hypot(c.vx, c.vz);
        const next = Math.max(0, sp - 4 * dt);
        const hw = this.pathOf(c).halfAt(c.s) - 1.2;
        const side = c.d >= 0 ? 1 : -1;
        // Off the road altogether, where there is room.
        const edge = this.barriers && c.path === 'main' ? Math.max(hw, this.barrierAt(c, side) - 1.6) : hw;
        const lat = clamp((side * edge - c.d) * 0.8, -2, 2) * Math.min(1, sp / 4);
        const vx = next * c.tx - lat * c.tz;
        const vz = next * c.tz + lat * c.tx;
        const heading = next > 0.5 ? D.atan2(vx, vz) : c.yaw;
        this.command(c, vx, vz, clamp(angDiff(heading, c.yaw) / 0.2, -2, 2));
        c.steer *= 0.95;
        c.slide *= 0.95;
    }
    /** Send a car into a spin, turning at `rate` (rad/s, + = nose left). Add the event yourself. */
    startSpin(c, rate) {
        if (c.state === 'wreck')
            return;
        c.state = 'spin';
        c.stateT = 0;
        c.spinRate = rate;
        c.drift = 0;
        c.snapT = 0;
        c.ff = 0;
        c.ffW = 0;
        c.passSide = 0;
        c.passTarget = -1;
        c.mistakeTimer = 0;
        c.mistakeWide = 0;
        c.defendTimer = 0;
        c.waitT = NOT_WAITING;
        if (this.rules.recovery) {
            const [from, to] = this.rules.recovery.pause;
            c.holdT = from + this.rng() * (to - from);
        }
    }
    /**
     * The driver misses the corner and goes `metres` past the road's edge on that
     * side (+1 right, -1 left) before coming back. Needs `runoff` rules; without
     * them the car runs along the edge. Add the event yourself.
     */
    runWide(c, dir, metres, speedLoss = this.rules.knobs.mistakeSpeedLoss) {
        c.mistakeLoss = speedLoss;
        c.mistakeDir = Math.sign(dir) || 1;
        c.mistakeWide = Math.max(0, metres);
        // Long enough to get there from where it is on the road.
        const across = c.mistakeDir * (this.pathOf(c).halfAt(c.s) + c.mistakeWide) - c.d;
        c.mistakeTimer = Math.max(1.8, Math.abs(across) / 3 + 0.6);
        c.passSide = 0;
    }
    /** From the lap's centreline to the barrier beside the car (m). */
    barrierAt(c, side) {
        return (side > 0 ? this.barriers.right : this.barriers.left)[c.i];
    }
    /** What the barrier beside the car is made of, as an index into the kinds. -1: a plain wall. */
    kindAt(c, side) {
        return this.kinds ? (side > 0 ? this.kinds.right : this.kinds.left)[c.i] : -1;
    }
    // --- Huge crashes ----------------------------------------------------------------
    /** Is a huge crash due, for a car going this fast? */
    crashDue(speed) {
        return this.crashDueT >= 0 && speed >= this.rules.bigCrashes.minSpeed;
    }
    /** Once a tick while there are huge crashes to come: is the next one due, and has it waited long enough? */
    dueCrash() {
        const distance = this.setup.laps * this.lapLength;
        const at = this.cars[this.order[0]].progress / distance;
        if (this.crashDueT < 0) {
            if (at < this.crashesDue[0] || this.t < this.startTime)
                return;
            this.crashDueT = this.t;
            this.crashDueAt = at;
        }
        if (this.t - this.crashDueT < CRASH_WAIT || this.tick % 12 !== 0)
            return;
        const { minSpeed } = this.rules.bigCrashes;
        const { length, width } = this.rules.vehicle;
        const fast = (c) => c.state === 'drive' && c.path === 'main' && !c.finished && c.off <= 0 && c.phaseT <= 0 && c.v >= minSpeed;
        // Two cars racing closely at speed: one misjudges it.
        for (let k = 1; k < this.order.length; k++) {
            const behind = this.cars[this.order[k]];
            if (!fast(behind))
                continue;
            for (let j = 0; j < k; j++) {
                const ahead = this.cars[this.order[j]];
                if (!fast(ahead) || this.apart(ahead, behind))
                    continue;
                const gap = D.hypot(ahead.x - behind.x, ahead.z - behind.z);
                if (gap > length + 2.5)
                    continue;
                const across = Math.abs(ahead.d - behind.d);
                const beside = across < width + 0.7 && gap < width + 1.2;
                const tail = across < width * 0.7;
                if (!beside && !tail)
                    continue;
                if (this.crashRng() >= 0.3)
                    return;
                // Wheels touch side by side, or a tap from behind: the car ahead is turned round.
                return this.bigCrash(ahead, behind, 'battle');
            }
        }
        // Nothing came of it for a long time: something breaks on a car at speed.
        if (at - this.crashDueAt < CRASH_LAST_RESORT)
            return;
        const quick = this.cars.filter(fast);
        if (quick.length > 0 && this.crashRng() < 0.3)
            this.bigCrash(quick[Math.floor(this.crashRng() * quick.length)], null, 'failure');
    }
    /**
     * A huge crash: `c` is a wreck from here on, and the car it tangled with spins or is one too. Rules may call
     * this themselves. Adds the 'crash' event.
     */
    bigCrash(c, other, why) {
        if (c.state === 'wreck' || !this.racing(c))
            return;
        const rng = this.crashRng;
        if (why !== 'chain') {
            this.bigCrashes++;
            if (this.crashDueT >= 0)
                this.crashesDue.shift();
            this.crashDueT = -1;
        }
        const sp = D.hypot(c.vx, c.vz);
        this.event('crash', other ? [c.idx, other.idx] : [c.idx], sp, why);
        // Thrown away from the other car, or to either side.
        const away = other ? Math.sign((c.x - other.x) * -c.tz + (c.z - other.z) * c.tx) || 1 : rng() < 0.5 ? -1 : 1;
        this.wreck(c, away, why === 'barrier' ? 0 : 3 + rng() * 5);
        if (!other || other.state === 'wreck' || !this.racing(other))
            return;
        if (rng() < 0.45) {
            this.event('crash', [other.idx, c.idx], D.hypot(other.vx, other.vz), 'chain');
            this.wreck(other, -away, 2 + rng() * 3);
        }
        else {
            other.damage += 6;
            other.unsettleT = 1.5;
            if (other.state === 'drive') {
                this.startSpin(other, -away * (3 + rng() * 2.5));
                this.event('spin', [other.idx, c.idx], other.lap);
            }
        }
    }
    /** Make a car a wreck, thrown to one side (+1 right, -1 left) at `kick` m/s. */
    wreck(c, side, kick) {
        const rng = this.crashRng;
        this.startSpin(c, -side * (3 + rng() * 4) * (rng() < 0.8 ? 1 : -1));
        c.state = 'wreck';
        c.wrecked = true;
        c.damage += 20;
        c.engine = true;
        c.bounces = 0;
        // The height above the ground is the race's own: `y` is only for the picture, and differs with how frames are recorded.
        c.height = 0;
        c.air = false;
        c.vx += -c.tz * side * kick;
        c.vz += c.tx * side * kick;
        this.command(c, c.vx, c.vz, c.spinRate);
        c.rollRate = 0;
        c.pitchRate = 0;
        if (rng() < (this.rules.bigCrashes?.fly ?? 0.4))
            this.launch(c, 4 + rng() * 4.5, side);
    }
    /** A wreck leaves the ground, going up at `vy` m/s and rolling over towards `side`. */
    launch(c, vy, side) {
        const rng = this.crashRng;
        c.air = true;
        c.airT = 0;
        c.vy = vy;
        c.rollRate = side * (2 + rng() * 5);
        c.pitchRate = (rng() - 0.5) * 3;
    }
    /**
     * How far a tumbling wreck has to be drawn above its own height, so that no corner of it is under the ground:
     * a car turns about a point on the ground under its middle. Only for the picture.
     */
    wreckLift(c) {
        const { length, width } = this.rules.vehicle;
        const sr = D.sin(c.roll), cr = D.cos(c.roll), sp = D.sin(c.pitch), cp = D.cos(c.pitch);
        let lowest = 0;
        for (const x of [-width / 2, width / 2])
            for (const y of [0, WRECK_HEIGHT])
                for (const z of [-length / 2, length / 2])
                    lowest = Math.min(lowest, (x * sr + y * cr) * cp + z * sp);
        return -lowest;
    }
    controlWreck(c, dt) {
        const sp = D.hypot(c.vx, c.vz);
        const ground = this.track.heightOn(c.path, c.s, c.x, c.z);
        let drag = WRECK_AIR_DRAG;
        if (c.air) {
            c.airT += dt;
            c.vy -= G * dt;
            c.height += c.vy * dt;
            c.roll += c.rollRate * dt;
            c.pitch += c.pitchRate * dt;
            if (c.height <= 0 && c.vy < 0) {
                // Down again: it bounces a few times and loses speed each time.
                c.height = 0;
                c.landedT = 0.4;
                c.scrapeT = 0.5;
                drag += 0.2 * sp / dt;
                if (c.vy < -3 && c.bounces < 3) {
                    c.bounces++;
                    c.vy *= -0.4;
                    c.rollRate *= 0.7;
                    c.pitchRate *= 0.5;
                    c.spinRate += (this.crashRng() - 0.5) * 4;
                }
                else {
                    c.air = false;
                    c.vy = 0;
                }
            }
        }
        else {
            c.height = 0;
            drag = this.surfaceDef(c).spinDrag * WRECK_GROUND_DRAG;
            // Onto its wheels, whichever way round is nearer.
            const turn = 2 * Math.PI;
            c.roll += (Math.round(c.roll / turn) * turn - c.roll) * Math.min(1, dt / 0.2);
            c.pitch += (Math.round(c.pitch / turn) * turn - c.pitch) * Math.min(1, dt / 0.2);
            if (sp > 8)
                c.scrapeT = 0.2;
        }
        c.y = ground + c.height;
        const f = sp > 0.01 ? Math.max(0, sp - drag * dt) / sp : 0;
        c.spinRate *= D.exp(-dt * (c.air ? 0.15 : sp > 15 ? 0.45 : 1.5));
        this.command(c, c.vx * f, c.vz * f, c.spinRate);
        c.steer = clamp(-Math.sign(c.spinRate) * 0.5, -0.55, 0.55);
        c.slide = 0;
        if (!c.air && sp < 0.8 && c.stateT > 1) {
            c.state = 'retired';
            c.stateT = 0;
            c.restT = this.t;
            c.height = 0;
            c.roll = 0;
            c.pitch = 0;
            c.passSide = 0;
            this.command(c, 0, 0, 0);
            this.event('failure', [c.idx], c.lap, 'crash');
        }
    }
    // --- Reading the bodies back -------------------------------------------------------
    readBack(c, dt) {
        const track = this.track;
        const before = this.pathOf(c);
        let path = before;
        let proj = path.project(c.x, c.z, c.s, 3);
        // Route changes.
        const way = !this.onBranch(c) ? null : this.ways.find((w) => w.id === c.path);
        if (c.path === 'start' && proj.s >= path.length - 0.3) {
            c.path = 'main';
            path = this.pathOf(c);
            proj = path.project(c.x, c.z, track.startJoin.mainS, 20);
            c.s = proj.s;
        }
        else if (way && proj.s >= path.length - 0.3) {
            if (way.branch.lineAt !== null && !c.overLine)
                this.crossLine(c);
            c.path = 'main';
            path = this.pathOf(c);
            proj = path.project(c.x, c.z, way.branch.in.mainS, 20);
            c.s = proj.s;
            c.rejoining = way.id;
            c.branch = null;
            c.branchLap = -1;
            c.branchChangeT = this.t;
            this.rules.onBranchOut?.(this, c, way.id);
        }
        else if (c.path === 'main') {
            if (c.rejoining !== null) {
                // The car can be a touch short of the merge when it changes route.
                const past = (((proj.s - track.branch(c.rejoining).in.mainS + 20) % this.lapLength) + this.lapLength) % this.lapLength;
                if (past > REJOIN_LENGTH + 20)
                    c.rejoining = null;
            }
            const prev = c.s;
            let ds = proj.s - prev;
            if (ds < -this.lapLength / 2)
                ds += this.lapLength;
            else if (ds > this.lapLength / 2)
                ds -= this.lapLength;
            c.s = proj.s;
            if (ds > 0 && prev + ds >= this.lapLength)
                this.crossLine(c);
            else if (ds < 0 && prev + ds < 0) {
                // Went back over the line (a spin): undo the lap until it comes forward again.
                if (c.lap > 0 && !c.finished) {
                    c.lap--;
                    c.backCross = true;
                }
            }
            const turnOff = ds > 0 && !c.finished && c.state === 'drive'
                ? this.ways.find((w) => this.plans(c, w.id) && prev < w.branch.out.mainS && prev + ds >= w.branch.out.mainS && this.mayTake(c, w.id))
                : undefined;
            if (turnOff) {
                proj = this.enterBranch(c, turnOff, false);
                path = this.pathOf(c);
            }
            else if (ds > 0 && c.state === 'drive') {
                // Corner entries: chance of a mistake.
                const main = this.ctx.lines.main;
                for (const nc of main.corners) {
                    if (prev < nc.entry && prev + ds >= nc.entry) {
                        this.maybeMistake(c, nc.dir, this.surface(c, track.paths.main.indexAt(nc.entry)));
                        break;
                    }
                }
            }
        }
        else {
            c.s = proj.s;
            // A branch beside the start line: the lap counts there too.
            if (way && way.branch.lineAt !== null && !c.overLine && c.s >= way.branch.lineAt) {
                c.overLine = true;
                this.crossLine(c);
            }
        }
        const caught = this.pushedOff(c, proj.lateral);
        if (caught) {
            proj = this.enterBranch(c, caught, true);
            path = this.pathOf(c);
        }
        c.d = proj.lateral;
        const p = path.sample(c.s);
        c.tx = p.tx;
        c.tz = p.tz;
        c.cx = p.x;
        c.cz = p.z;
        c.i = path.indexAt(c.s);
        if (dt > 0 && c.state === 'drive' && !(this.t < this.startTime + c.reaction)) {
            // The body's velocity is the truth: a shove stays a shove.
            // With run-off it is split up along the direction it was put together in.
            // Along the road where the car now is, every step in a bend would add a
            // little speed towards the outside (v² k dt / 2). In fast bends that is
            // more than a driver steers against, and only the walls held cars in.
            const [tx, tz] = this.barriers && path === before ? [c.wayX, c.wayZ] : [c.tx, c.tz];
            c.v = Math.max(0, c.vx * tx + c.vz * tz);
            c.dDot = c.vx * -tz + c.vz * tx;
            // Jams: where a branch and the lap run side by side at a shallow angle,
            // cars can wedge against each other (each held inside its own road), or
            // each see the other as the car ahead and wait for it. Nothing in a race
            // stops a driving car for long otherwise, so after 1.5 s nearly stopped
            // the car ignores and passes through the others for 3 s.
            if (c.v < 1 && !c.finished && !c.parked)
                c.jamT += dt;
            else
                c.jamT = 0;
            if (c.jamT > 1.5) {
                c.jamT = 0;
                c.phaseT = 3;
            }
        }
        if (c.phaseT > 0)
            c.phaseT -= dt;
        // Road edges: barriers stop the car going wider, with a scrape.
        const hwHard = path.halfAt(c.s) - 0.75;
        const mouth = Math.abs(c.d) > hwHard ? this.branchRoadAt(c) : null;
        if (this.barriers && c.path === 'main' && !mouth)
            this.runoff(c, p, hwHard, dt);
        else if (Math.abs(c.d) > hwHard && c.state !== 'retired' && !(mouth && mouth.over <= 0)) {
            // The nearest edge: this road's, or the branch's where the two overlap.
            const onBranch = mouth !== null && mouth.over < Math.abs(c.d) - hwHard;
            const e = onBranch ? mouth.path.sample(mouth.s) : p;
            const side = Math.sign(onBranch ? mouth.lateral : c.d);
            const nd = side * (onBranch ? mouth.path.halfAt(mouth.s) - 0.75 : hwHard);
            const outward = side * (c.vx * -e.tz + c.vz * e.tx);
            // Straight back towards the centreline point it is beside. Using the smoothed
            // normal instead would shift it along the route, which on the inside of a
            // hairpin can undo a whole step's progress and pin the car there.
            const back = nd / (onBranch ? mouth.lateral : c.d);
            c.x = e.x + (c.x - e.x) * back;
            c.z = e.z + (c.z - e.z) * back;
            c.d = onBranch ? (c.x - p.x) * -p.tz + (c.z - p.z) * p.tx : nd;
            if (outward > 0) {
                c.dDot = c.state === 'drive' ? -side * 0.3 : c.dDot;
                if (!c.onWall)
                    c.v *= 1 - Math.min(0.25, 0.03 * outward);
                else
                    c.v = Math.max(0, c.v - 1.5 * dt);
                c.vx -= -e.tz * side * outward;
                c.vz -= e.tx * side * outward;
                if (outward > 1.5)
                    c.scrapeT = 0.35;
                if (c.state === 'spin' && !c.onWall)
                    c.spinRate *= 0.7;
            }
            c.onWall = true;
        }
        else
            c.onWall = false;
        if (this.barriers)
            this.noteOff(c, path, mouth !== null);
        this.rules.afterMove?.(this, c, dt);
        this.updateProgress(c);
    }
    /** The barrier beside the lap, with ground to run off on before it. `p` is the centreline beside the car. */
    runoff(c, p, onRoad, dt) {
        const side = c.d >= 0 ? 1 : -1;
        if (Math.abs(c.d) <= onRoad) {
            c.onWall = false;
            return;
        }
        // Towards the barrier, and how the car lies to it: its nearest corner touches first.
        const nx = -p.tz * side;
        const nz = p.tx * side;
        const fx = D.sin(c.yaw);
        const fz = D.cos(c.yaw);
        const ahead = nx * fx + nz * fz;
        const right = nx * -fz + nz * fx;
        const { length, width } = this.rules.vehicle;
        const reach = (Math.abs(ahead) * length + Math.abs(right) * width) / 2;
        const most = Math.max(onRoad, this.barrierAt(c, side) - reach);
        const over = Math.abs(c.d) - most;
        if (over <= 0) {
            c.onWall = false;
            return;
        }
        const kind = this.kindAt(c, side);
        const def = kind < 0 ? null : this.kindDefs[kind];
        const name = kind < 0 ? null : this.kinds.names[kind];
        const depth = def?.depth ?? 0;
        const speed = c.vx * nx + c.vz * nz;
        const slide = c.vx * p.tx + c.vz * p.tz;
        const hit = !c.onWall && speed > 0.5;
        const info = () => ({ speed, along: (length / 2) * clamp(ahead * 4, -1, 1), across: (width / 2) * clamp(right * 4, -1, 1), kind: name });
        if (c.state === 'wreck') {
            if (hit && speed > 1.5)
                this.event('barrier', [c.idx], speed, name ?? undefined);
        }
        else if (hit && speed > 3 && this.racing(c) && this.crashDue(D.hypot(c.vx, c.vz) / 0.85)) {
            // The huge crash that was due.
            this.event('barrier', [c.idx], speed, name ?? undefined);
            this.bigCrash(c, null, 'barrier');
        }
        if (depth > 0) {
            // Soft: it gives way, and holds on to the car.
            const sunk = Math.min(over, depth);
            const to = (most + sunk) / Math.abs(c.d);
            c.x = p.x + (c.x - p.x) * to;
            c.z = p.z + (c.z - p.z) * to;
            c.d = side * (most + sunk);
            const deep = sunk / depth;
            const comingOut = c.state === 'recover' && (!this.rules.recovery || c.stateT >= c.holdT);
            if (comingOut) {
                // It has stood there long enough: out again, backwards if need be.
                const out = Math.max(most, Math.abs(c.d) - SOFT_BACK_OUT * dt) / Math.abs(c.d);
                c.x = p.x + (c.x - p.x) * out;
                c.z = p.z + (c.z - p.z) * out;
                c.d *= out;
                if (speed > 0) {
                    c.vx -= nx * speed;
                    c.vz -= nz * speed;
                }
            }
            else {
                // The way in uses up its speed into the barrier; what is left at the back of it comes back, a little.
                // A wreck going in fast finds the barrier behind the tyres.
                const bounce = c.state === 'wreck' ? Math.max(def.bounce, 0.3 * clamp((speed - 6) / 12, 0, 1)) : def.bounce;
                const stop = over >= depth ? speed * (1 + bounce) : Math.min(speed, (speed * speed * dt) / (2 * Math.max(0.05, depth - sunk)));
                // Along it, the tyres hold on: the more so the deeper it is in.
                const free = c.state === 'wreck' || c.state === 'spin' ? 0 : SOFT_CRAWL;
                const hold = Math.min(Math.max(0, Math.abs(slide) - free), (hit ? Math.min(def.scrub * speed, (c.state === 'wreck' ? 0.3 : 0.5) * Math.abs(slide)) : 0) + def.drag * (0.35 + 0.65 * deep) * dt);
                if (speed > 0) {
                    c.vx -= nx * stop;
                    c.vz -= nz * stop;
                }
                c.vx -= p.tx * Math.sign(slide) * hold;
                c.vz -= p.tz * Math.sign(slide) * hold;
            }
            if (c.state === 'wreck') {
                // Buried in it. A hard hit still throws it up.
                if (hit && speed > 9 && !c.air)
                    this.launch(c, 1 + 0.1 * speed, -side);
                c.spinRate *= D.exp(-dt * 6 * deep);
                c.rollRate *= D.exp(-dt * 3 * deep);
            }
            else if (c.state === 'spin') {
                c.spinRate *= D.exp(-dt * 5 * deep);
                if (hit && speed > (def.catches ?? 2) && this.rules.recovery)
                    c.holdT += this.digOut(def, c);
            }
            else if (c.state === 'drive') {
                const caught = this.racing(c) && c.phaseT <= 0 && ((hit && speed > (def.catches ?? 2)));
                if (caught) {
                    // The corner that is in the tyres is held back: the nose swings towards the barrier.
                    this.startSpin(c, -side * (Math.sign(slide) || 1) * Math.min(4.5, 1.2 + 0.05 * Math.abs(slide) + 0.2 * Math.max(0, speed)));
                    if (this.rules.recovery)
                        c.holdT += this.digOut(def, c);
                    this.event('spin', [c.idx], c.lap, `in the ${name}`);
                }
                else {
                    c.v = Math.max(0, c.vx * p.tx + c.vz * p.tz);
                    c.dDot = c.vx * -p.tz + c.vz * p.tx;
                }
            }
            if (hit && speed > 1.5 && this.racing(c) && c.state !== 'wreck') {
                this.event('barrier', [c.idx], speed, name);
                (this.rules.onBarrier ?? defaultBarrier)(this, c, info());
            }
            c.onWall = true;
            return;
        }
        const back = most / Math.abs(c.d);
        c.x = p.x + (c.x - p.x) * back;
        c.z = p.z + (c.z - p.z) * back;
        c.d = side * most;
        if (speed > 0) {
            // It bounces off a little, and scrubs along the barrier.
            const bounce = hit ? 1 + (def ? def.bounce : BARRIER_BOUNCE) : 1;
            const scrub = Math.sign(slide) * Math.min(Math.abs(slide), hit ? (def ? def.scrub : BARRIER_SCRUB) * speed : (def ? def.drag : 1.5) * dt);
            c.vx -= nx * speed * bounce + p.tx * scrub;
            c.vz -= nz * speed * bounce + p.tz * scrub;
            if (c.state === 'drive') {
                c.v = Math.max(0, c.vx * p.tx + c.vz * p.tz);
                c.dDot = c.vx * -p.tz + c.vz * p.tx;
            }
            if (speed > 1.5)
                c.scrapeT = 0.35;
            if (c.state === 'wreck') {
                // A wreck hits it hard: it loses much of its speed and may be thrown up and over.
                if (hit && speed > 3) {
                    c.vx *= 0.7;
                    c.vz *= 0.7;
                    if (speed > 7 && !c.air)
                        this.launch(c, 1.5 + 0.12 * speed, -side);
                }
            }
            else if (hit && speed > 1.5 && this.racing(c)) {
                this.event('barrier', [c.idx], speed, name ?? undefined);
                (this.rules.onBarrier ?? defaultBarrier)(this, c, info());
            }
        }
        c.onWall = true;
    }
    /** How much longer a car caught by a soft barrier stands there (s). */
    digOut(def, c) {
        const [from, to] = def.dig ?? [1.5, 5];
        return from + (to - from) * clamp(D.hypot(c.vx, c.vz) / 45, 0, 1);
    }
    /** How far from the lap's centreline a car's centre can be, on its side, before it is off the road (m): past any paved apron and the kerb. */
    offRoadAt(c) {
        const { paved, kerb } = this.rules.runoff;
        return this.track.paths.main.halfAt(c.s) + (paved ? paved(this.track, c.s, c.d >= 0 ? 1 : -1) : 0) + kerb;
    }
    /** Keep track of whether it is off the lap's road, and report it. `beside`: next to a branch's split or merge, where the two roads are one. */
    noteOff(c, path, beside) {
        const was = c.off;
        c.off = c.path === 'main' && !beside ? Math.max(0, Math.abs(c.d) - this.offRoadAt(c)) : 0;
        if (c.off > 0) {
            if (was <= 0 && !c.offTold)
                c.offSince = this.t;
            if (c.off > 0.5 && !c.offTold && this.racing(c)) {
                c.offTold = true;
                this.event('off', [c.idx], c.lap);
            }
        }
        else if (c.offTold && c.state === 'drive' && Math.abs(c.d) < path.halfAt(c.s)) {
            c.offTold = false;
            if (this.racing(c))
                this.event('rejoin', [c.idx], this.t - c.offSince);
        }
    }
    /** Put a car on a branch. forced: it was shoved there. */
    enterBranch(c, { id, branch }, forced) {
        const proj = branch.path.project(c.x, c.z, Math.max(0, c.s - branch.out.mainS), 25);
        c.path = id;
        c.s = proj.s;
        c.rejoining = null;
        c.branch = id;
        c.branchLap = c.lap;
        c.branchChangeT = this.t;
        c.lastBranch = id;
        c.overLine = false;
        if (forced)
            c.passSide = 0;
        this.rules.onBranchIn?.(this, c, id, forced);
        return proj;
    }
    /**
     * Has a car on the lap been pushed so far into a branch's entrance that it
     * can't get back? Then it has to take it. It is too far when it is a couple of
     * metres past the edge of the lap, or when the roads part before it could move
     * back across.
     */
    pushedOff(c, d) {
        if (c.path !== 'main' || c.finished || c.state === 'retired' || c.lap < 1)
            return null;
        for (const way of this.ways) {
            if (!way.rules.catches)
                continue;
            const { out } = way.mouths;
            const over = d * out.side - (this.pathOf(c).halfAt(c.s) - 0.75);
            if (over <= 0)
                continue;
            const past = c.s - way.branch.out.mainS;
            if (past < 0 || past > out.len + 2)
                continue;
            const road = way.branch.path;
            const on = road.project(c.x, c.z, past, 25);
            if (on.dist > road.halfAt(on.s) + 1)
                continue;
            if (over > 2.5 || over / 2.5 > (out.len - past) / Math.max(4, c.v))
                return way;
        }
        return null;
    }
    /**
     * For a car on the lap beside a branch's split or merge: where it is on the
     * branch's road, and how far past that road's edge (`over`, negative on the
     * road). The two roads are one there, with no barrier between them.
     */
    branchRoadAt(c) {
        if (c.path !== 'main')
            return null;
        for (const way of this.ways) {
            if (!way.rules.catches)
                continue;
            const path = way.branch.path;
            const { out, in: back } = way.mouths;
            const past = c.s - way.branch.out.mainS;
            const before = way.branch.in.mainS - c.s;
            let hint;
            if (past >= 0 && past <= out.len + 2 && c.d * out.side > 0)
                hint = past;
            else if (before >= 0 && before <= back.len + 2 && c.d * back.side > 0)
                hint = path.length - before;
            else
                continue;
            const q = path.project(c.x, c.z, hint, 25);
            return { path, s: q.s, lateral: q.lateral, over: q.dist - (path.halfAt(q.s) - 0.75) };
        }
        return null;
    }
    /**
     * Visual-only state, updated when a frame is recorded: ground height,
     * suspension bounce, pitch, roll, the slide angle and front-wheel steer.
     * None of it feeds back into the race.
     */
    visuals(c, dt) {
        const track = this.track;
        const sp = D.hypot(c.vx, c.vz);
        const ux = sp > 0.5 ? c.vx / sp : D.sin(c.yaw);
        const uz = sp > 0.5 ? c.vz / sp : D.cos(c.yaw);
        const h0 = track.heightOn(c.path, c.s, c.x, c.z);
        // Beside the road the ground is a little lower than the road's surface.
        const beside = this.barriers && c.path === 'main' ? clamp((Math.abs(c.d) - (this.offRoadAt(c) - this.rules.runoff.kerb)) / 4, 0, 1) : 0;
        // A wreck's flight and tumbling are worked out tick by tick, in controlWreck().
        if (c.state === 'wreck')
            return;
        if (!c.air)
            c.y = h0 + roadLift(c.path) * (1 - beside);
        if (dt === 0)
            return;
        const slope = (track.heightOn(c.path, c.s, c.x + ux * 1.5, c.z + uz * 1.5) - track.heightOn(c.path, c.s, c.x - ux * 1.5, c.z - uz * 1.5)) / 3;
        // Suspension: a damped spring (compression in m), in two half steps for stability.
        for (let k = 0; k < 2; k++) {
            c.compV += (-70 * c.comp - 10 * c.compV) * (dt / 2);
            c.comp = clamp(c.comp + c.compV * (dt / 2), -0.08, 0.16);
        }
        // Pitch: the ground under the car, the trajectory in the air, a dip on landing.
        const pitchT = c.air ? D.atan2(c.vy, Math.max(4, sp)) * 0.75 : D.atan(slope) - c.comp * 0.6;
        c.pitch += (pitchT - c.pitch) * Math.min(1, dt / (c.air ? 0.35 : 0.08));
        // Roll: the ground's cross slope and a little body lean in corners.
        const lx = D.cos(c.yaw);
        const lz = -D.sin(c.yaw);
        const cross = (track.heightOn(c.path, c.s, c.x + lx, c.z + lz) - track.heightOn(c.path, c.s, c.x - lx, c.z - lz)) / 2;
        const lean = clamp(sp * c.yawRate * 0.006, -0.06, 0.06);
        const rollT = c.air ? c.roll * 0.98 : D.atan(cross) + (c.state === 'drive' ? lean : 0);
        c.roll += (rollT - c.roll) * Math.min(1, dt / 0.12);
        if (c.state !== 'drive')
            return;
        // On top of the drift: understeer in a mistake, wobbles when unsettled. The
        // front wheels steer into the corner, and against the slide.
        const kl = this.line(c).k[c.i];
        let slideT = 0;
        const rolls = this.rules.rolling !== undefined;
        // A car that rolls understeers with its wheels, not its body, and a knock only makes it twitch.
        if (c.mistakeTimer > 0 && !rolls)
            slideT += c.mistakeDir * -0.25;
        if (c.unsettleT > 0)
            slideT += D.sin(this.t * 11) * (rolls ? 0.03 : 0.18) * c.unsettleT;
        if (c.puncture)
            slideT += D.sin(this.t * 7.3) * 0.04;
        c.slide += (slideT - c.slide) * Math.min(1, dt / 0.3);
        const yawFromLat = D.atan2(c.dDot, Math.max(2, c.v));
        c.steer = clamp(-D.atan(this.rules.vehicle.wheelbase * kl) - yawFromLat * 0.6 - (c.drift + c.slide) * 1.1, -0.55, 0.55);
        // Understeer: more lock than the bend asks for, and the car still runs wide.
        if (rolls && c.mistakeTimer > 0)
            c.steer = clamp(c.steer - Math.sign(kl) * 0.12 * Math.min(1, c.mistakeTimer), -0.55, 0.55);
    }
    maybeMistake(c, dir, surface) {
        if (c.finished || c.lap < 1 || c.off > 0)
            return;
        const def = this.rules.surfaces[surface];
        const grip = c.grip[surface];
        const label = def.label ?? surface;
        const r = c.entry.driver.ratings;
        const p = this.rules.knobs.mistakeRate * (1.5 - r.consistency / 100) * def.mistakes * (0.7 + (c.aggr / 100) * 0.6) * (c.passSide !== 0 ? 1.5 : 1) * slip(this.slip.mistakes, grip);
        if (this.rng() < p) {
            // On the dirt or a slippery road a mistake can become a spin.
            if ((def.loose || grip < SLIPPERY) && this.rng() < this.rules.knobs.mistakeSpinShare * (0.6 + c.aggr / 100) * slip(this.slip.spins, grip)) {
                this.startSpin(c, dir * (3 + this.rng() * 2));
                this.event('spin', [c.idx], c.lap, def.loose ? `on the ${label}` : 'on the wet road');
                return;
            }
            c.mistakeLoss = this.rules.knobs.mistakeSpeedLoss * (0.5 + this.rng() * 0.5);
            c.mistakeTimer = 1.8;
            c.mistakeDir = -dir;
            c.mistakeWide = 0;
            const wide = this.rules.runoff?.mistakes;
            if (wide && this.rng() < wide.share)
                this.runWide(c, -dir, wide.from + this.rng() * (wide.to - wide.from), c.mistakeLoss);
            c.passSide = 0;
            this.event('mistake', [c.idx], c.lap, def.loose ? `wide on the ${label}` : 'wide');
        }
        else if (this.slip.snaps > 0 && !c.boxed && this.rng() < this.slip.snaps * (1 - grip) * (0.6 + c.aggr / 125)) {
            // Very slippery: the tail steps out, and the driver catches it.
            c.snapT = SNAP_OUT + SNAP_BACK;
            c.snapAngle = -dir * (0.35 + this.rng() * 0.3);
        }
    }
    // --- Contact ---------------------------------------------------------------------
    /** Two cars started touching: work out who hit whom, where and how hard. */
    contact(A, B) {
        if (!this.racing(A) || !this.racing(B))
            return;
        const rx = B.x - A.x;
        const rz = B.z - A.z;
        const dist = D.hypot(rx, rz) || 1;
        const nx = rx / dist;
        const nz = rz / dist;
        // Velocities going into the step that made contact.
        const aToward = A.vx * nx + A.vz * nz;
        const bToward = -(B.vx * nx + B.vz * nz);
        const closing = aToward + bToward;
        const key = A.idx * 64 + B.idx;
        if ((this.contactCooldown.get(key) ?? -9) + 1.2 > this.t)
            return;
        this.contactCooldown.set(key, this.t);
        if (closing < this.rules.knobs.contactMinClosing)
            return;
        const [hitter, victim] = aToward >= bToward ? [A, B] : [B, A];
        // Where the hitter struck the victim, in the victim's frame.
        const fx = D.sin(victim.yaw);
        const fz = D.cos(victim.yaw);
        const hx = hitter.x - victim.x;
        const hz = hitter.z - victim.z;
        const along = hx * fx + hz * fz;
        const across = hx * -fz + hz * fx;
        const kind = along < -this.rules.vehicle.length * 0.45 ? 'rear' : along > this.rules.vehicle.length * 0.45 ? 'front' : 'side';
        const punt = (kind === 'rear' && Math.abs(across) > 0.5) || (kind === 'side' && along < -0.8);
        if (this.rules.bigCrashes) {
            const [wreck, other] = hitter.state === 'wreck' ? [hitter, victim] : [victim, hitter];
            if (wreck.state === 'wreck') {
                // Into a wreck at speed: it may take this car with it.
                if (other.state !== 'wreck' && closing > 12 && this.crashRng() < (this.rules.bigCrashes.chain ?? 0.5))
                    return this.bigCrash(other, wreck, 'chain');
            }
            else if (victim.state !== 'recover' && this.crashDue(Math.max(D.hypot(hitter.vx, hitter.vz), D.hypot(victim.vx, victim.vz)))) {
                // The huge crash that was due.
                this.event('contact', [hitter.idx, victim.idx], closing, punt ? 'punt' : kind);
                return this.bigCrash(victim, hitter, 'contact');
            }
        }
        (this.rules.onContact ?? defaultContact)(this, { hitter, victim, closing, kind, punt, across });
    }
    // --- Failures ----------------------------------------------------------------------
    /** Something breaks. 'retired' parks the car. */
    fail(c, kind) {
        if (kind === 'puncture')
            c.puncture = true;
        if (kind === 'engine')
            c.engine = true;
        if (kind === 'retired') {
            // A wreck is out already, once it has stopped.
            if (c.state === 'wreck' || c.wrecked)
                return;
            c.state = 'retired';
            c.stateT = 0;
            c.passSide = 0;
            this.ghost(c);
        }
        this.event('failure', [c.idx], c.lap, kind);
    }
    /** Add seconds to a car's race time. */
    addPenalty(c, seconds, note) {
        c.penalty += seconds;
        this.event('penalty', [c.idx], seconds, note);
    }
    // --- Laps --------------------------------------------------------------------------
    crossLine(c) {
        if (c.backCross) {
            c.backCross = false;
            c.lap++;
            return;
        }
        if (c.lap === 0) {
            c.lap = 1;
            c.lapStart = this.startTime;
            return;
        }
        if (c.finished)
            return;
        const lapTime = this.t - c.lapStart;
        c.lapTimes.push(lapTime);
        c.lapStart = this.t;
        if (lapTime < this.bestLap) {
            this.bestLap = lapTime;
            if (c.lap > 1)
                this.event('fastest-lap', [c.idx], lapTime);
        }
        if (this.rules.isFinished?.(this, c) ?? c.lap >= this.setup.laps) {
            c.finished = true;
            c.finishTime = this.t - this.startTime;
            c.lapsDown = Math.max(0, this.setup.laps - c.lap);
            c.passSide = 0;
            this.ghost(c);
            this.rules.onFinish?.(this, c);
            this.event('finish', [c.idx], this.positionOf(c.idx) + 1);
        }
        else {
            c.lap++;
            c.lapFactor = this.newLapFactor(c);
            if (c === this.cars[this.order[0]])
                this.event('lap', [c.idx], c.lap);
            this.rules.onLap?.(this, c, lapTime);
        }
    }
    newLapFactor(c) {
        const r = c.entry.driver.ratings;
        const sigma = this.rules.knobs.lapVariation * (0.5 + (1 - r.consistency / 100) * 1.5);
        // About normal: the sum of 12 uniforms (Irwin-Hall), no log or cos needed.
        let n = -6;
        for (let k = 0; k < 12; k++)
            n += this.rng();
        return 1 + Math.max(-3, Math.min(3, n)) * sigma;
    }
    // --- Bookkeeping -----------------------------------------------------------------
    updateProgress(c) {
        const track = this.track;
        const path = this.pathOf(c);
        let along;
        if (c.path === 'start')
            along = c.s - path.length - (this.lapLength - track.startJoin.mainS);
        else if (c.path !== 'main') {
            const b = track.branch(c.path);
            along = b.out.mainS + (c.s / path.length) * b.bypassed;
            if (c.overLine)
                along -= this.lapLength;
        }
        else
            along = c.lap === 0 ? c.s - this.lapLength : c.s;
        c.progress = c.lap === 0 ? along : (c.lap - 1) * this.lapLength + along;
        if (c.finished)
            c.progress = Math.max(c.progress, (this.setup.laps - c.lapsDown) * this.lapLength);
        while (c.progress >= c.nextSplit * SPLIT_STEP && c.nextSplit < this.firstReach.length) {
            this.firstReach[c.nextSplit] = Math.min(this.firstReach[c.nextSplit], this.t);
            c.nextSplit++;
        }
    }
    rank(c) {
        // Finished cars rank by finishing time, retired cars last; everyone else by distance.
        if (c.finished)
            return 1e9 - c.lapsDown * 1e6 - c.finishTime;
        if (c.state === 'retired')
            return -1e6 + c.progress;
        return c.progress;
    }
    /**
     * In, just out of, or lining up for a branch: position changes now come from
     * the route, not from racing, so they are not overtakes.
     */
    branching(c) {
        if (this.onBranch(c))
            return true;
        if (this.t - c.branchChangeT < 4)
            return true;
        if (c.path !== 'main')
            return false;
        return this.ways.some((w) => {
            const to = w.branch.out.mainS - c.s;
            return this.plans(c, w.id) && to >= 0 && to < 40;
        });
    }
    updateOrder() {
        const prev = this.order;
        const next = [...prev].sort((a, b) => this.rank(this.cars[b]) - this.rank(this.cars[a]) || a - b);
        if (this.t > this.startTime + 3) {
            for (let pos = 0; pos < next.length; pos++) {
                const a = next[pos];
                const prevPos = prev.indexOf(a);
                if (prevPos <= pos)
                    continue;
                // a moved up: everyone it moved past.
                for (let q = pos; q < prevPos; q++) {
                    const b = prev[q];
                    if (next.indexOf(b) <= pos)
                        continue;
                    const A = this.cars[a];
                    const B = this.cars[b];
                    if (!this.racing(A) || !this.racing(B))
                        continue;
                    if (Math.abs(A.progress - B.progress) > 25)
                        continue;
                    if (this.pendingPasses.some((p) => p.a === a && p.b === b))
                        continue;
                    this.pendingPasses.push({ a, b, t: this.t, branch: this.branching(A) || this.branching(B) });
                }
            }
        }
        this.order = next;
        // Confirm passes that held, with daylight between the cars; a pair only
        // produces another overtake when the confirmed order flips again.
        this.pendingPasses = this.pendingPasses.filter((p) => {
            const stillAhead = this.order.indexOf(p.a) < this.order.indexOf(p.b);
            if (!stillAhead)
                return false;
            const A = this.cars[p.a];
            const B = this.cars[p.b];
            if (this.t - p.t < 2.5 || A.progress - B.progress < this.rules.vehicle.length + 1)
                return this.t - p.t < 8;
            const lo = Math.min(p.a, p.b);
            const key = lo * 64 + Math.max(p.a, p.b);
            // Entry order is grid order, so at the start the lower index is ahead.
            const loAheadNow = p.a === lo;
            const loAheadBefore = this.pairAhead.get(key) ?? true;
            this.pairAhead.set(key, loAheadNow);
            if (loAheadBefore === loAheadNow)
                return false;
            // Order changed by a branch: remember the new order without an overtake.
            if (p.branch || this.branching(A) || this.branching(B))
                return false;
            this.events.push({ t: p.t, tick: this.tick, type: 'overtake', cars: [p.a, p.b], value: this.order.indexOf(p.a) + 1 });
            return false;
        });
        // Leader changes that hold for 1.5 s.
        const lead = this.order[0];
        if (this.t > this.startTime + 2 && !this.cars[this.leaderIdx].finished) {
            if (lead !== this.leaderIdx) {
                if (lead !== this.leadCandidate) {
                    this.leadCandidate = lead;
                    this.leadSince = this.t;
                }
                else if (this.t - this.leadSince >= 1.5) {
                    const A = this.cars[lead];
                    const B = this.cars[this.leaderIdx];
                    const via = [A, B].find((c) => this.onBranch(c) || Math.abs(c.branchChangeT - this.leadSince) < 5);
                    const note = via && (this.onBranch(via) ? via.path : (via.lastBranch ?? undefined));
                    this.events.push({ t: this.leadSince, tick: this.tick, type: 'lead', cars: [lead, this.leaderIdx], value: A.lap, ...(note !== undefined && { note }) });
                    this.leaderIdx = lead;
                }
            }
            else
                this.leadCandidate = lead;
        }
        else if (this.t <= this.startTime + 2) {
            this.leaderIdx = lead;
            this.leadCandidate = lead;
        }
    }
    /** Its place now, from 0. */
    positionOf(idx) {
        return this.order.indexOf(idx);
    }
    /** Add an event at this moment. */
    event(type, cars, value, note) {
        this.events.push({ t: this.t, tick: this.tick, type, cars, ...(value !== undefined && { value }), ...(note !== undefined && { note }) });
    }
    /** Bring the visual state up to date, and keep a frame if asked to. */
    record(dt = TICK * FRAME_TICKS) {
        for (const c of this.cars)
            this.visuals(c, dt);
        if (this.show === 'all')
            this.kept.push(this.writeFrame());
    }
    /** Every car's place in a frame, `stride` floats each. Poses are refreshed every FRAME_TICKS ticks. */
    writeFrame(out = new Float32Array(this.cars.length * this.stride)) {
        const { rules, track } = this;
        let o = 0;
        for (const c of this.cars) {
            const spinning = c.state === 'spin' || c.state === 'recover' || c.state === 'wreck';
            const yaw = spinning || c.state === 'retired' ? c.yaw : c.yaw + c.slide;
            let flags = rules.flags?.(this, c) ?? 0;
            if (this.onBranch(c))
                flags |= FLAG.onBranch;
            if (c.finished)
                flags |= FLAG.finished;
            if (c.mistakeTimer > 0)
                flags |= FLAG.mistake;
            if (c.air)
                flags |= FLAG.airborne;
            if (c.puncture)
                flags |= FLAG.puncture;
            if (spinning)
                flags |= FLAG.spinning;
            if (c.state === 'retired')
                flags |= FLAG.retired;
            // No dust out of water: white spray, which the tyre smoke's puffs stand in for.
            const wet = this.inWater(c);
            const dirt = this.surfaceDef(c).dust === true && !wet;
            if (dirt)
                flags |= FLAG.dirt;
            const sp = D.hypot(c.vx, c.vz);
            const slide = c.state === 'drive' ? c.drift + c.slide : c.slide;
            if ((c.wheelspinT > 0 && this.t > this.startTime && sp > 0.2) || (!dirt && sp > 6 && (Math.abs(slide) > 0.12 || wet || c.state === 'spin' || (c.state === 'wreck' && !c.air))))
                flags |= FLAG.tyreSmoke;
            if (c.scrapeT > 0)
                flags |= FLAG.scrape;
            if (c.landedT > 0)
                flags |= FLAG.landed;
            let smoke = c.damage > 2 ? Math.min(0.6, (c.damage - 2) / 8) : 0;
            if (c.engine)
                smoke = Math.max(smoke, 0.85);
            if (c.state === 'wreck')
                smoke = 1;
            // Same order as F.
            out[o++] = c.x;
            out[o++] = c.y - c.comp * 0.5 + (c.state === 'wreck' ? this.wreckLift(c) : 0);
            out[o++] = c.z;
            out[o++] = yaw;
            out[o++] = sp;
            out[o++] = c.steer;
            out[o++] = spinning ? 0 : slide;
            out[o++] = c.progress;
            out[o++] = c.lap;
            out[o++] = flags;
            out[o++] = c.pitch;
            out[o++] = c.roll;
            out[o++] = smoke;
            out[o++] = track.routes.indexOf(c.path);
            const n = rules.channels?.length ?? 0;
            if (n) {
                const extra = rules.channelValues?.(this, c) ?? [];
                for (let i = 0; i < n; i++)
                    out[o++] = extra[i] ?? 0;
            }
        }
        return out;
    }
    get stride() {
        return BASE_STRIDE + (this.rules.channels?.length ?? 0);
    }
    /** The results as they stand. Final once `finished`. */
    results() {
        const results = this.cars.map((c) => {
            const r = {
                car: c.idx,
                position: 0,
                finishTime: c.finished ? c.finishTime : null,
                penalty: c.penalty,
                totalTime: c.finished ? c.finishTime + c.penalty : null,
                lapsDown: c.lapsDown,
                lapTimes: [...c.lapTimes],
                bestLap: c.lapTimes.length ? Math.min(...c.lapTimes) : null,
                gridPosition: c.idx + 1,
                status: c.finished ? 'finished' : 'dnf',
            };
            if (c.state === 'retired')
                r.note = c.wrecked ? 'crash' : 'retired';
            const extra = this.rules.result?.(this, c);
            if (extra)
                r.extra = extra;
            return r;
        });
        results.sort((a, b) => {
            if (a.totalTime !== null && b.totalTime !== null)
                return a.lapsDown - b.lapsDown || a.totalTime - b.totalTime || a.car - b.car;
            if (a.totalTime !== null)
                return -1;
            if (b.totalTime !== null)
                return 1;
            return this.cars[b.car].progress - this.cars[a.car].progress;
        });
        results.forEach((r, i) => (r.position = i + 1));
        return results;
    }
    /** What a viewer needs before the first frame. */
    info() {
        return {
            trackId: this.track.def.id,
            rules: this.rules.id,
            seed: this.setup.seed,
            laps: this.setup.laps,
            weather: this.setup.weather ?? 'dry',
            carCount: this.cars.length,
            frameDt: TICK * FRAME_TICKS,
            frameTicks: FRAME_TICKS,
            stride: this.stride,
            channels: [...(this.rules.channels ?? [])],
            routes: [...this.track.routes],
            startTime: this.startTime,
            splitStep: SPLIT_STEP,
        };
    }
    /** The race so far as a timeline. Needs `frames: 'all'` for the pictures. */
    timeline() {
        const size = this.cars.length * this.stride;
        const frames = new Float32Array(this.kept.length * size);
        this.kept.forEach((f, i) => frames.set(f, i * size));
        return {
            ...this.info(),
            frameCount: this.kept.length,
            frames,
            // Some events are only sure a little after they happen: put them back in order.
            events: [...this.events].sort((a, b) => a.t - b.t),
            results: this.results(),
            endTime: this.doneAt >= 0 ? this.doneAt : this.t,
            firstReach: Float32Array.from(this.firstReach.map((v) => (Number.isFinite(v) ? v : -1))),
        };
    }
}
