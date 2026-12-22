/**
 * The whole engine on one page: a live race that takes orders, watched the way a
 * game would, 1.5 s behind, through the director. ?race=rallycross shows
 * RallyX's rules on one of its tracks instead of the open-wheel test circuit.
 *
 * "Server" is what would run in Node; everything after it only sees JSON and frames.
 */
import { buildCameraSpots, DIRECTOR, LiveDirector, trackWorld, type DirectorConfig } from '../src/director.ts';
import { createRace, createRaceContext, initPhysics, raceResults, standingsAt, step, TICK, TimelineBuffer, Track, writeFrame, type Command, type RaceSetup, type RulesPlugin, type TrackDef } from '../src/index.ts';
import { AdaptiveResolution, buildTrackModel, CameraRig, CarField, createStage, Effects, prepareCar, RaceCar } from '../src/render.ts';
import { RALLYCROSS_DIRECTOR, rallycross } from '../src/rules/rallycross/index.ts';
import golden from '../test/rallyx/golden.json' with { type: 'json' };
import rallyTrack from '../test/rallyx/track-01.json' with { type: 'json' };
import { pitRules } from '../test/fixtures/pitRules.ts';
import { pitSetup } from '../test/fixtures/entries.ts';
import { pitTrack } from '../test/fixtures/pitTrack.ts';
import { BOX_CAR, buildBoxCar } from './boxCar.ts';

const DELAY = 1.5;
/** Ticks between the frames it sends: 15 frames a second. */
const SEND_EVERY = 4;
const COLOURS = [['#d8232a', '#f4f4f1'], ['#2f6fb0', '#f2b705'], ['#0f7b6c', '#e8f0ee'], ['#f28c28', '#1f2328'], ['#6a2c91', '#d6c9e0']];

interface Demo {
  rules: RulesPlugin;
  track: TrackDef;
  setup: RaceSetup;
  director: DirectorConfig;
  orders: [label: string, order: Omit<Command, 'car'>, forRace?: boolean][];
}

const query = new URLSearchParams(location.search);
const seed = Number(query.get('seed') ?? 7);
const demo: Demo =
  query.get('race') === 'rallycross'
    ? {
        rules: rallycross(),
        track: rallyTrack as unknown as TrackDef,
        setup: { ...(golden.races.find((r) => r.track === 'track-01')!.setup as RaceSetup), seed },
        director: RALLYCROSS_DIRECTOR,
        orders: [['Take the joker', { type: 'joker', value: 'take' }], ['Drive clean', { type: 'aggression', value: 'clean' }], ['Elbows out', { type: 'aggression', value: 'elbows-out' }]],
      }
    : {
        rules: pitRules,
        track: pitTrack,
        setup: pitSetup(seed, 12),
        director: {
          ...DIRECTOR,
          moments: { ...DIRECTOR.moments, 'pit-stop': { score: 7, lead: 1, tail: 5, cams: { pit: 1, heli: 0.6 } } },
          events: { 'pit-in': (e, add) => add('pit-stop', e.t, e.cars[0]) },
        },
        orders: [
          ['Push', { type: 'mode', value: 'push' }],
          ['Balanced', { type: 'mode', value: 'balanced' }],
          ['Save', { type: 'mode', value: 'save' }],
          ['Box this lap', { type: 'box' }],
          ['Safety car out', { type: 'safety-car', value: true }, true],
          ['Safety car in', { type: 'safety-car', value: false }, true],
        ],
      };

await initPhysics();
const track = new Track(demo.track);

// ---- Server: runs the race and sends frames and events.
const race = createRace(createRaceContext(track, demo.rules), demo.setup, { frames: 'latest' });
const buffer = new TimelineBuffer(JSON.parse(JSON.stringify(race.info())), SEND_EVERY);
buffer.addFrame(0, writeFrame(race));
let inbox: Command[] = [];
function serverTick() {
  const { events, rejected } = step(race, inbox);
  inbox = [];
  buffer.addEvents(events);
  for (const r of rejected) say(`Refused: ${r.reason}`);
  if (race.tick % SEND_EVERY === 0) buffer.addFrame(race.tick, writeFrame(race));
  if (race.finished) buffer.finish(raceResults(race));
}

// ---- Viewer.
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const stage = createStage(canvas, track);
stage.scene.add(buildTrackModel(track));
const effects = new Effects();
stage.scene.add(effects.object);
const template = prepareCar(buildBoxCar(), BOX_CAR);
const cars = await Promise.all(
  demo.setup.entries.map(async ({ driver }, i) => {
    const car = new RaceCar(template);
    const [paint, paint2] = coloursOf(i);
    await car.applyLivery({ paint, paint2 });
    car.setNumber(driver.number);
    return car;
  }),
);
const field = new CarField(stage.scene, effects, track);
field.setCars(cars);
const spots = buildCameraSpots(track, trackWorld(track));
const rig = new CameraRig(stage, track, spots, effects);
const director = new LiveDirector(buffer, track, spots, [], demo.director);
const resolution = new AdaptiveResolution(stage.renderer);

let picked: number | null = null;
let time = 0;
let shot = director.shot;
rig.cutTo(shot.cam, shot.spot);

/** Move the server and the viewer on by dt seconds. */
function advance(dt: number, draw = true) {
  const target = time + dt;
  while (!race.finished && race.tick * TICK < target + DELAY) serverTick();
  time = Math.min(target, buffer.endTime);
  const now = director.update(time, dt, picked);
  if (now !== shot) {
    shot = now;
    rig.cutTo(forced || shot.cam, forced ? null : shot.spot);
  }
  if (!draw) return;
  field.update(buffer, time, dt);
  rig.update(buffer, time, picked ?? shot.car, dt);
}
let forced = query.get('cam') ?? '';
if (forced) rig.setMode(forced);

// ---- Page.
const tower = document.querySelector<HTMLElement>('#tower')!;
const title = tower.appendChild(document.createElement('h1'));
const rows = cars.map(() => {
  const b = tower.appendChild(document.createElement('button'));
  b.append(...['span', 'i', 'span', 'span'].map((t) => document.createElement(t)));
  b.onclick = () => (picked = picked === Number(b.dataset.car) ? null : Number(b.dataset.car));
  return b;
});
const orders = document.querySelector<HTMLElement>('#orders')!;
for (const [label, order, forRace] of demo.orders) {
  const b = orders.appendChild(document.createElement('button'));
  b.textContent = label;
  b.onclick = () => {
    if (!forRace && picked === null) return say('Pick a car in the list first');
    inbox.push({ car: forRace ? -1 : picked!, ...order });
    say(`${forRace ? 'Race' : codeOf(picked!)}: ${label}`);
  };
}
const select = orders.appendChild(document.createElement('select'));
select.setAttribute('aria-label', 'Camera');
for (const cam of ['', 'chase', 'rear', 'roof', 'heli', 'top', 'trackside']) select.add(new Option(cam ? `Camera: ${cam}` : 'Camera: director', cam, false, cam === forced));
select.onchange = () => {
  forced = select.value;
  rig.cutTo(forced || shot.cam, forced ? null : shot.spot);
};
const news = orders.appendChild(Object.assign(document.createElement('span'), { id: 'news' }));

function say(text: string) {
  news.textContent = text;
}
function coloursOf(car: number) {
  return COLOURS[(car >> 1) % COLOURS.length];
}
function codeOf(car: number) {
  return demo.setup.entries[car].driver.code;
}
function showTower() {
  const list = standingsAt(buffer, time);
  title.textContent = `Lap ${Math.min(buffer.laps, Math.max(1, list[0].lap))} of ${buffer.laps}`;
  list.forEach((s, i) => {
    const [place, bar, name, gap] = rows[i].children as unknown as HTMLElement[];
    rows[i].dataset.car = String(s.car);
    rows[i].setAttribute('aria-pressed', String(s.car === picked));
    place.textContent = String(s.position);
    bar.style.background = coloursOf(s.car)[0];
    name.textContent = codeOf(s.car);
    gap.textContent = s.retired ? 'Out' : s.onBranch ? (demo.rules === pitRules ? 'Pit' : 'Joker') : s.gap === null ? '' : `+${s.gap.toFixed(1)}`;
  });
}

function draw() {
  stage.resize();
  stage.renderer.render(stage.scene, stage.camera);
  showTower();
}

let last = performance.now();
let paused = false;
function frame(now: number) {
  requestAnimationFrame(frame);
  if (paused) return;
  const ms = now - last;
  last = now;
  resolution.frame(ms);
  stage.resize();
  advance(Math.min(0.1, ms / 1000));
  draw();
}
requestAnimationFrame(frame);

/** For screenshots: stop the clock and go to a time. */
Object.assign(window, {
  demo: {
    goTo(t: number) {
      paused = true;
      while (time < t - 2) advance(1 / 20, false);
      stage.resize();
      while (time < t) advance(1 / 30);
      draw();
      return { cam: shot.cam, moment: shot.moment.kind, spot: shot.spot?.id ?? null, triangles: stage.renderer.info.render.triangles, calls: stage.renderer.info.render.calls };
    },
    pick: (car: number | null) => void (picked = car),
    camera(cam: string) {
      forced = cam;
      rig.cutTo(forced || shot.cam, forced ? null : shot.spot);
    },
  },
});
