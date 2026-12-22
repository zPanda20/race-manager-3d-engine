/**
 * npx tsx scripts/rallyx-golden.ts <path to a RallyX-manager checkout> [--all]
 *
 * Runs races with RallyX Manager's own simulation and saves what came out
 * (setups, results and hashes) in test/rallyx/, for test/rallycross.test.ts to
 * compare the engine with. RallyX's files are only read.
 *
 * --all prints a comparison for every track instead of writing the files.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { trackWorld } from '../src/director.ts';
import { Track, createRaceContext, initPhysics } from '../src/index.ts';
import { rallycross } from '../src/rules/rallycross/index.ts';
import { directorDigest, engineDigest, rallyxDigest, type Golden } from '../test/digest.ts';

const root = resolve(process.argv[2] ?? '../RallyX-manager');
const all = process.argv.includes('--all');
const load = (file: string) => import(pathToFileURL(join(root, file)).href);
const { Track: RxTrack } = await load('src/track/track.ts');
const { TRACKS } = await load('src/track/tracks.ts');
const { createSimContext, simulateRace } = await load('src/sim/raceSim.ts');
const rxPhysics = await load('src/sim/physics.ts');
const { drawGrid, DRIVERS, pickField } = await load('src/sim/field.ts');
const { KNOBS } = await load('src/sim/knobs.ts');
const { dirtShare } = await load('src/sim/weather.ts');
const reader = await load('src/sim/timelineReader.ts');
const { buildCameraSpots } = await load('src/broadcast/cameraSpots.ts');
const { Director } = await load('src/broadcast/director.ts');
const { Replays } = await load('src/broadcast/replays.ts');
await rxPhysics.initPhysics();
await initPhysics();

// The hillside start, the joker beside the lap, the ford and the ice, the bridge.
const PICKED = ['track-01', 'track-03', 'track-15', 'track-16'];
const RACES = [
  { seed: 1, cars: 10, laps: 3, weather: 'dry' },
  { seed: 7, cars: 15, laps: 4, weather: 'dry' },
  { seed: 23, cars: 12, laps: 3, weather: 'damp' },
  { seed: 42, cars: 15, laps: 3, weather: 'wet' },
];

const out: Golden[] = [];
let wrong = 0;
for (const def of TRACKS) {
  if (!all && !PICKED.includes(def.id)) continue;
  const track = new RxTrack(def);
  const ctx = createSimContext(track);
  // Bare ground for the cameras: scenery stays in RallyX.
  const spots = buildCameraSpots(track, { ...trackWorld(new Track(def)), group: { children: [] } });
  const mine = all ? createRaceContext(new Track(def), rallycross()) : null;
  for (const { seed, cars, laps, weather } of RACES) {
    const entries = drawGrid(pickField(DRIVERS, cars, seed), seed, { weather, dirt: dirtShare(track) });
    const setup = { seed, laps, entries, weather };
    const tl = simulateRace(ctx, setup, KNOBS);
    const director = new Director(tl, track, spots, [2]);
    const golden = { track: def.id, setup, ...rallyxDigest(tl, reader), director: directorDigest(spots, director, new Replays(tl, track, spots, director.moments)) };
    out.push(golden);
    if (!mine) continue;
    const got = engineDigest(mine, setup);
    const differ = (['frames', 'events', 'results', 'gaps', 'standings'] as const).filter((k) => got[k] !== golden[k]);
    if (differ.length) wrong++;
    console.log(`${def.id} seed ${seed}, ${cars} cars, ${weather}: ${differ.length ? `DIFFERENT ${differ.join(', ')}` : 'identical'} (${golden.eventCount} events)`);
  }
}
if (all) {
  console.log(wrong ? `${wrong} of ${out.length} races differ` : `all ${out.length} races identical`);
  process.exit(wrong ? 1 : 0);
}
const dir = new URL('../test/rallyx/', import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
for (const id of PICKED) copyFileSync(join(root, 'tracks', `${id}.json`), join(dir, `${id}.json`));
const commit = readFileSync(join(root, '.git/refs/heads/main'), 'utf8').trim();
writeFileSync(join(dir, 'golden.json'), JSON.stringify({ from: `zPanda20/RallyX-manager@${commit}`, races: out }) + '\n');
console.log(`${out.length} races saved`);
