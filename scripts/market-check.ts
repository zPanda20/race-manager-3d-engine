/**
 * npm run market-check [series] [seasons]
 *
 * Plays 200 made-up series of 20 seasons, checks what must always hold and compares how the market
 * behaves with the targets in docs/MARKET.md. Half of the series have players who decide at random.
 */
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { add, auditSeries, noCounts, type Counts } from '../test/fixtures/marketAudit.ts';
import type { OilType } from '../src/market.ts';
import { SHAPES } from '../test/fixtures/marketSeries.ts';

const [series = 200, seasons = 20, part, parts = 1] = process.argv.slice(2).map(Number);
const pct = (a: number, b: number) => `${((100 * a) / Math.max(1, b)).toFixed(1)}%`;
const row = (cells: string[]) => console.log(cells.map((c, i) => (i ? c.padStart(13) : c.padEnd(22))).join(''));
/** Drivers changing team in an off-season. */
const TARGET = [0.2, 0.35] as const;
/** Customer teams changing manufacturer in an off-season. */
const SWAPS = [0.1, 0.2] as const;
/** Changes of driver during a season on a grid of 30 cars, without injuries. */
const CHANGES = [1, 3] as const;
/** Seats that get a warning and keep their driver. */
const SAVED = 0.5;
/** Titles won by teams with one type of oil partner. With only two types one always has half, so it doesn't count there. */
const TITLES = 0.5;

const types = (c: Counts) => (Object.keys(c.raced) as OilType[]).filter((type) => c.raced[type]);
const sum = (of: Record<OilType, number>) => Object.values(of).reduce((a, b) => a + b, 0);
const changes = (c: Counts) => (30 * c.changes) / c.cars;
const saved = (c: Counts) => (c.warned - c.lost) / Math.max(1, c.warned);
const mostTitles = (c: Counts) => Math.max(...Object.values(c.titles)) / sum(c.titles);

/** Play every series whose number belongs to this part. */
function play(own: number): [string, Counts][] {
  const totals = new Map<string, Counts>();
  for (let i = 0; i < series; i++) {
    const eight = Math.floor(i / 8);
    if ((i + eight) % parts !== own) continue;
    // One in eight is rallycross: it has nine times the drivers of the others and takes that much longer.
    const shape = SHAPES[i % 8 === 0 ? 1 : i % 2 === 0 ? 0 : 2]!;
    const players = eight % 2 === 1;
    const key = `${shape.name}${players ? ' + players' : ''}`;
    if (!totals.has(key)) totals.set(key, noCounts());
    add(totals.get(key)!, auditSeries(shape, 1000 + i, seasons, players));
  }
  return [...totals];
}

/** The same script again, in a process of its own. Fails if that one does. */
const inProcess = (own: number, of: number) =>
  new Promise<[string, Counts][]>((resolve, reject) => {
    let result: [string, Counts][] | undefined;
    fork(import.meta.filename, [series, seasons, own, of].map(String))
      .on('message', (m) => (result = m as [string, Counts][]))
      .on('error', reject)
      .on('exit', (code) => (code === 0 && result ? resolve(result) : reject(new Error(`Part ${own + 1} of ${of} failed.`))));
  });

if (part !== undefined) {
  process.send?.(play(part));
  process.disconnect?.();
} else await report();

async function report(): Promise<void> {
  const started = Date.now();
  const processes = Math.max(1, Math.min(4, availableParallelism() - 1));
  const totals = new Map<string, Counts>();
  for (const list of await Promise.all(Array.from({ length: processes }, (_, i) => inProcess(i, processes))))
    for (const [key, c] of list) {
      if (!totals.has(key)) totals.set(key, noCounts());
      add(totals.get(key)!, c);
    }

  row(['', 'off-seasons', 'changed team', 'lost seat', 'seats open', 'filled last', 'teams broke']);
  let missed = 0;
  for (const [name, c] of totals) {
    const share = c.changedTeam / c.drivers;
    const swaps = c.swaps / c.customers;
    const ok = share >= TARGET[0] && share <= TARGET[1] && swaps >= SWAPS[0] && swaps <= SWAPS[1] && changes(c) >= CHANGES[0] && changes(c) <= CHANGES[1] && saved(c) > SAVED && (types(c).length < 3 || mostTitles(c) <= TITLES);
    // Players who decide at random don't say anything about the tuning.
    if (!ok && !name.endsWith('players')) missed++;
    row([name, `${c.offSeasons}`, pct(c.changedTeam, c.drivers), pct(c.lostSeat, c.drivers), `${(c.open / c.offSeasons).toFixed(1)}`, pct(c.filled, c.open), pct(c.broke, c.teams)]);
    if (c.rejected + c.accepted) console.log(`  decisions: ${c.accepted} counted, ${c.rejected} turned down`);
  }
  console.log();
  row(['', 'deals ended', 'swapped', 'placed', 'called back', 'found a seat']);
  for (const [name, c] of totals) row([name, pct(c.deals, c.customers), pct(c.swaps, c.customers), (c.placed / c.offSeasons).toFixed(1), (c.recalled / c.offSeasons).toFixed(2), pct(c.rescued, c.recalled)]);
  console.log('\nDuring a season, for every 30 cars');
  row(['', 'changes', 'results', 'money', 'fallout', 'poached', 'warned', 'saved', 'injuries']);
  for (const [name, c] of totals) row([name, ...[c.changes, c.results, c.money, c.fallout, c.poached, c.warned].map((n) => ((30 * n) / c.cars).toFixed(2)), pct(c.warned - c.lost, c.warned), ((30 * c.injuries) / c.cars).toFixed(2)]);
  console.log('\nTitles won with each type of oil partner (and its share of the teams)');
  for (const [name, c] of totals) console.log(`  ${name}: ${types(c).map((type) => `${type} ${pct(c.titles[type], sum(c.titles))} (${pct(c.raced[type], sum(c.raced))})`).join(', ')}`);
  console.log(`\nEverything that must hold does, in ${series} series of ${seasons} seasons (${((Date.now() - started) / 1000).toFixed(0)} s).`);
  console.log(`Targets: ${TARGET[0] * 100} to ${TARGET[1] * 100}% of drivers change team, ${SWAPS[0] * 100} to ${SWAPS[1] * 100}% of customer teams change manufacturer, ${CHANGES.join(' to ')} drivers change during a season for every 30 cars, over ${SAVED * 100}% of warned drivers stay, and no type of oil partner wins over ${TITLES * 100}% of titles where there are more than two. ${missed ? `${missed} kind(s) of series miss one.` : 'Every kind of series meets them.'} Series with players don't count for this: they decide at random.`);
  if (missed) process.exitCode = 1;
}
