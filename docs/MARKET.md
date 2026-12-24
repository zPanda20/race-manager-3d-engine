# The market: drivers, manufacturers and partners

Spec for `race-manager-3d-engine`, to be used by Parc Fermé, RallyX Manager and the GT games planned after them. Save it as `docs/MARKET.md` in the engine repo.

Written against engine v0.4.0 and the `main` branches of `parc-ferme` and `RallyX-manager` on 24 December 2026.

**How to read it:** **Decided** means Luke has settled it, so ask before changing it. **Default** means a suggested answer to build with, which Luke can overrule. All tuning numbers are untested starting values.

## Decided

| Topic | Decision |
|---|---|
| Free agency | Every game has it. Drivers have contracts and move between teams. |
| Manufacturers | Any team that isn't a factory team can swap manufacturer. Off-season only. |
| Parc Fermé | Its manufacturers are **engine suppliers**. |
| Oil partners | Oil sponsors are partners that can help with power, fuel efficiency, reliability, or a mix. |
| Oil brands | **Real brands in games with real manufacturers, fictional ones in games without.** So real in RallyX, fictional in Parc Fermé. |
| RallyX regions | Drivers can move between the three regions, **in the off-season only**. |
| RallyX pace | For now all cars stay equal on pace. The market changes only reliability there. |
| Parc Fermé failures | `failureRate` stays at 0.01. Don't raise it to make oil partners matter. |
| Liveries | Belong to the team's seat, never to a driver. |
| Helmets | In open-wheel games the helmet design belongs to the driver and goes with them to a new team. |
| Tyres | A rule per series: single supplier or open war. Build the switch now, the war later. |
| Off-season order | Manufacturers, then oil and tyre partners, then drivers. |
| Mid-season driver changes | Allowed, but **rare**, and **only for a reason that happened in the game**. Never a random event. |

## Not in this spec

- The tyre war itself (section 6 only reserves the place for it).
- Manufacturers joining or leaving a series.
- Multiclass racing. The engine has one `vehicle` per race today.
- Staff, upgrades and full team finances.

## 1. Where it lives

- New folder `src/market/`, exported as `race-manager-3d-engine/market`.
- It must not import the simulation, Rapier, three.js, the DOM or Node. RallyX can then use the market while it still runs its own copy of the sim.
- Plain JSON in, plain JSON out. Each game stores the state its own way: Parc Fermé in SQLite, RallyX in localStorage.
- Same rules as the sim: no `Math.random`, no clock. The same state and the same decisions always give the same result.
- **Random numbers are allowed only in the off-season**, for small differences in taste between bidders. Seed them by name (season seed + phase + team or driver id), as RallyX does in `src/series/seeds.ts`, so one change doesn't reshuffle everything else.
- **The mid-season code gets no random number generator at all.** That makes "never random" something the types enforce.

```ts
startOffSeason(state, config): MarketState
stepOffSeason(state, decisions, config): { state: MarketState; news: MarketNews[] }
afterRound(state, report, decisions, config): { state: MarketState; news: MarketNews[] }
```

`decisions` are the choices made by players. Any choice nobody made is made by the AI, so a missing player never holds things up. Refuse invalid decisions with a reason, as the engine does with race commands.

## 2. Data

```ts
interface MarketDriver {
  id: string;                 // never contains a team
  overall: number;            // 0-100, worked out by the game from its own ratings
  age: number;
  region: string;
  loyalty: number;            // 0-100
  ambition: number;           // 0-100
  brandTies: Record<string, number>; // manufacturer id -> 0-100
  backing: number;            // money brought to a team each season, usually 0
  helmet?: HelmetDesign;      // open-wheel games only, see section 9
  outUntilRound?: number;     // injured
}

interface MarketTeam {
  id: string;
  kind: 'factory' | 'customer';
  manufacturer: string;
  manufacturerUntil: number;  // last season of the deal
  setupKnowledge: number;     // 0-1, with this manufacturer
  oil: { partner: string; until: number };
  tyre: string;
  money: number;
  region: string;
  boss: { patience: number; loyalty: number }; // 0-100
  seats: Seat[];
}

interface Seat {
  id: string;                 // e.g. "veyra-motorsport/1"; liveries are tied to this
  driver: string;
  cover?: string;             // injury stand-in
}

interface Contract {
  driver: string;
  holder: { type: 'team' | 'manufacturer'; id: string };
  placedAt?: string;          // a factory driver's customer team
  from: number;
  until: number;              // last season
  salary: number;
  buyout: number;
  status: 'lead' | 'equal' | 'support';
}

interface Manufacturer {
  id: string;
  carLevel: number;           // 0-100, for deciding, not a race multiplier
  price: number;
  support: number;            // 0-100, what customers get
  customerSlots: number;      // teams, not cars
}
```

Money is in abstract credits. Neither game has a budget yet, so this is the smallest version that lets prices and buyouts mean something.

Every move is kept for good, with its reason:

```ts
interface Move {
  season: number;
  round: number | null;       // null: off-season
  driver: string;
  from: string | null;
  to: string | null;
  reason: MoveReason;
  facts: Record<string, string | number>; // e.g. { races: 6, points: 0 }
}
```

The broadcast writes its line from `reason` and `facts` ("replaced after six races without a point"). It must never make up a reason of its own.

## 3. The off-season

Phases run in this order. Each one finishes before the next starts, so drivers know what they would be racing.

1. **Close the season:** contracts and deals end, drivers age, prize money is paid.
2. **Manufacturers**
3. **Oil and tyre partners**
4. **Drivers:** factory drivers are placed first, then teams re-sign their own drivers, then open free agency.
5. **Fill the gaps:** every seat gets a driver, then the new season starts.

### Free agency

- Contracts last 1 to 3 seasons.
- A driver scores each offer. **Default** weights: car 30%, status 20%, salary 20%, loyalty to the current team 15%, brand ties 10%, home region 5%. Ambition moves weight from loyalty to car.
- Teams bid within their money, in rounds. Each driver takes the best offer above their own minimum. Stop after 6 rounds, then fill what's left with the best available free agent.
- Equal offers are settled by the driver's current team first, then by id.

### Factory drivers

- Their contract is with the manufacturer, which places them at its factory team or at a customer team.
- **If a customer team changes manufacturer, it loses its placed drivers.** They go back to the manufacturer, which finds them another seat or releases them. This should be top news.

### Manufacturers

- Deals last 2 or 3 seasons. A customer team decides only when its deal ends.
- It weighs car level, price, support and brand history.
- A manufacturer has a limited number of customer slots. If too many teams want in, it picks the ones with the best results and money.
- After a swap `setupKnowledge` drops to 0.4 and grows by 0.3 a season, up to 1.
- A **factory team can never swap**, not even by a player's decision.

## 4. What reaches the race

The market gives each entry one small object. The game's own rules plug-in applies it.

```ts
interface EntryEffects {
  pace: number;        // multiplies pace, around 1
  engineRisk: number;  // multiplies the chance of an engine failure, around 1
  fuelBurn: number;    // multiplies fuel use, around 1. See docs/RACING.md
}
```

- `pace` is the oil partner's effect times the cost of low setup knowledge: at most 0.3% slower at 0.4 knowledge, nothing at 1.
- **All market effects together stay between 0.995 and 1.003.** Clamp it and test it.
- Differences between the manufacturers' cars are each game's own business and aren't in here.

Each series sets which effects count: `effects: { pace: boolean; reliability: boolean; fuel: boolean }`. **RallyX has `pace: false` and `fuel: false`**, so both are always exactly 1 there. Its teams then choose a manufacturer on price, support and brand history, not car level.

In `rules/openwheel`, `pace` belongs in `ownPace` in `setupCar`. Overtaking already multiplies the slipstream from that value, so it carries through. Raise the plug-in's `version`.

### Engine change needed: failures per car

`defaultFailures()` uses one `failureRate` for the whole field. Add an optional `engineRisk` to `CarSetup` (default 1) that scales engine failures and retirements but **not punctures**.

- Keep drawing the same number of random numbers.
- At exactly 1, run today's sums unchanged. RallyX's golden races must still match bit for bit.

## 5. Oil partners

One per team, on a deal of 1 to 3 seasons. Every partner is a trade-off. A partner may be good at one thing or fairly good at two, but never the best at everything:

| Type | Pace | Fuel burn | Engine risk | Cash |
|---|---|---|---|---|
| Power | +0.15% | none | × 1.25 | × 0.8 |
| Efficiency | none | −3% | × 1.0 | × 0.9 |
| Endurance | −0.05% | none | × 0.6 | × 1.0 |
| Power + efficiency | +0.08% | −1.5% | × 1.15 | × 0.75 |
| Efficiency + endurance | none | −1.5% | × 0.8 | × 0.85 |
| Budget | none | none | × 1.0 | × 1.6 |

- Efficiency works through fuel weight: less fuel to carry, or fewer laps of saving. It has no effect in a game without fuel.
- **RallyX has only Endurance and Budget.** Its cars are equal on pace and it has no fuel, so the other types would do nothing or only harm there.
- Several brands per type, with different cash, so two teams on the same type don't look the same. Add at least one brand per 6 teams.
- Each game keeps its own brand list as data (`data/oil.json`), so the engine holds no brand names. Real in RallyX, fictional in Parc Fermé. A test checks that each game uses only its own list.
- For real brands, the types are made up for the game. Write them as different strengths, never as one brand being bad.
- Teams near trouble lean to Budget, teams with fragile results to Endurance, and title contenders to Power.

**In Parc Fermé, cash, pace and fuel carry the choice.** At its failure rate a two-car team has about one failure in six 8-race seasons, so a partner's engine risk is rarely seen. That is why Power pays less. If `market-check` still shows Power winning too often, change the cash or the pace, not the failure rate.

## 6. Tyres

```ts
tyres: { rule: 'single'; supplier: string } | { rule: 'open'; suppliers: string[] }
```

- Part of each series' config. **Default:** tyre brands follow the same real-or-fictional rule as oil. Only `'single'` works for now. Refuse `'open'` with a clear error until the war is built.
- When it is: each supplier likes certain conditions (heat, cold, rain, long stints), so the order shifts from track to track. No supplier may be best everywhere.
- **Default** once built: open for Super Super GT and LMP900 + GT1, single for GT4.

## 7. Mid-season driver changes

### The five reasons

| Reason | What must have happened |
|---|---|
| `results` | Over the last W rounds the driver is well behind their best teammate **and** below what the car should deliver. Retirements that weren't their fault don't count. |
| `money` | The team's money has run out, or a paying driver's backing has stopped. |
| `injury` | A crash in the race was hard enough to rule the driver out. |
| `fallout` | At least 2 collisions between teammates in 5 rounds, or a promised status was broken. |
| `poached` | A seat opened at a better team, which pays the buyout, and the driver says yes. |

No reason, no change. This holds for players as well: a human team principal can replace a driver only while one of these is true.

Backing stops only for a cause in the game, such as the driver scoring nothing for W rounds.

### Pressure

For `results`, `money` and `fallout`, a seat moves through **rumour → warning → final chance → decision**.

- It moves one step per round at most, and only while the reason still holds.
- A good result moves it one step back. Most drivers should save their seat.
- Each step is news, so players see it coming.
- The boss's patience sets how bad it must get. Their loyalty can turn a decision into "stays".
- A decision also needs a better replacement who is free or affordable. Otherwise the driver stays.

`injury` skips the steps. `poached` needs one round of rumour first.

### Limits

These scale with the length of the season, because Parc Fermé runs 8 races by default and a RallyX region has 6.

| Limit | Rule | 6 rounds | 8 rounds | 16 rounds |
|---|---|---|---|---|
| W, rounds judged | 5 from 12 rounds up, otherwise 3 | 3 | 3 | 5 |
| No sackings in the first | quarter, rounded up | 2 | 2 | 4 |
| Moves close for the last | eighth, rounded up | 1 | 1 | 2 |

- In seasons under 8 rounds, warning and final chance are one step. There isn't time for both.
- Under 5 rounds there are no changes except injury cover.
- **Most changes per season, without injuries:** one per 10 cars on the grid, rounded up. This is a backstop. The thresholds should normally keep it lower.
- One poaching move can set off a chain of **3 seats at most**, counted in that limit.
- A new driver needs 3 races to adapt, starting 0.3% slower and improving evenly.
- Injury cover is always allowed, whatever the date or limits.
- In RallyX, every mid-season replacement, injury cover included, comes from the same region or from the free agents.

### Injuries

- Worked out from the crash itself: the speed into the barrier or the closing speed, both already in the engine's events. Over the threshold, the driver misses 1 to 4 rounds, more for a harder hit. There is no dice roll.
- Set the threshold from real race data, so that it happens about once or twice a season across the grid.
- Say only that the driver is "ruled out". No medical detail.
- A reserve takes the seat. When the driver returns, the reserve keeps it only if they did clearly better and the boss isn't the loyal type. That counts as a `results` change.

## 8. News

`MarketNews` has an id, season, round, type, the ids involved, facts and an importance from 0 to 100. Types: `rumour`, `warning`, `final-chance`, `saved-seat`, `sacked`, `signed`, `poached`, `injured`, `returned`, `manufacturer-swap`, `factory-recall`, `partner-signed`.

The TV director can use the move history to pick stories, such as a driver racing the team that sacked them.

## 9. Drivers, liveries and helmets

A driver is a person. A livery is a team's paint. Nothing may link the two directly.

| Goes with the driver | Stays with the team |
|---|---|
| Name, code, race number, ratings, portrait, **helmet** | Livery, colours, logo, **overalls** |

If a newcomer's race number is already used in the team, the newcomer changes.

### Liveries, both games

Today liveries name drivers: 27 of the 55 in Parc Fermé and 223 of the 307 in RallyX. The code looks for the driver's own livery before the team's, so a driver who moved would still wear their old team's paint.

- In `liveries.json`, replace `driver` with `seat` (a number from 1). Keep `team`. An entry without a seat is the team's standard livery.
- Look up by team and seat, then team, then the team's colours: `findLivery()` in Parc Fermé, `resolveLivery()` in RallyX. Remove the driver lookup.
- RallyX's one-off liveries stay as they are, on their team's cars only.
- Convert with a script, not by hand. **Every car must look exactly the same before and after.** A test compares the livery each driver wears.
- No PNG has to be repainted.

### Helmets, Parc Fermé

The car model already has a `Helmet` material, but it covers the overalls too, and the helmet's top band uses the team's `Paint2`. So it can't belong to the driver yet.

- In `assets/cars/build/openWheel.ts`, split it: `Helmet` (shell), `HelmetBand` and `HelmetTop` for the driver, and `Suit` for the overalls in the team's colours. The visor stays `Trim`.
- The shape and triangle count don't change, and no livery panel moves.
- Set the colours at runtime, per car, as race numbers are. Two cars must never share a helmet material.

```ts
interface HelmetDesign { shell: string; band: string; top: string }
```

- Stored with the driver in `data/teams.json`. A driver without one gets colours worked out from their id, never from their team.
- Teammates should be easy to tell apart from above, so `market-check` or a data test should flag teammates with near-identical helmets.
- **Default:** colours only at first. Painted helmet images can come later.
- Update the materials table in `assets/cars/README.md`. The far-distance model needs only the shell and top.
- Future open-wheel games use the same type. Closed cars such as RallyX and the GT games don't need it.

## 10. Before any of this works

1. **Spare drivers.** Parc Fermé has 54 drivers for 54 seats and RallyX 288 for 288. **Luke is adding these.** About 8 and 44 gives a healthy pool. They have no team, so `team` must be allowed to be empty.
2. **Driver ids contain their team** (`veyra-motorsport-1`, `veyra-driver-1`). Give drivers ids of their own (`marek-oduya`). Keep a map from old to new for saved seasons.
3. **Liveries and helmets** separated as in section 9.
4. **Ratings differ:** 1 to 20 skills in Parc Fermé, 0 to 100 in RallyX. Each game turns its own into `overall`.
5. **Only 12 of Parc Fermé's 27 teams race.** **Default:** the other 15 are outside the market, and their drivers can be signed as free agents.
6. **Seasons don't carry over yet.** A new season has to start from the last one's market state, not from `data/teams.json`.

RallyX's `CLAUDE.md` says "No budget, upgrades or contracts in v1". Free agency replaces the contracts part. Only Luke edits that file.

## 11. Checks

`npm run market-check` runs 200 made-up series of 20 seasons each, with race results drawn from driver and car strength. Tests must confirm:

- the same state and decisions give exactly the same result
- every seat always has one driver, and nobody has two seats (cover aside)
- no factory team ever swaps, and no manufacturer goes over its customer slots
- every mid-season move has a reason, and its facts are true in the data
- no move breaks the season limits in section 7
- the phases run in order
- no driver changes region during a season
- `EntryEffects.pace` stays within its limits, and `pace` and `fuelBurn` are exactly 1 for a series that switches them off
- after any move, the livery stays with the seat and the helmet goes with the driver

Targets, to tune toward:

| Measure | Target |
|---|---|
| Mid-season changes per season on 30 cars, without injuries | 1 to 3 on average |
| Seats that reach "warning" and are saved | over half |
| Drivers changing team in an off-season | 20 to 35% |
| Customer teams swapping manufacturer in an off-season | 10 to 20% |
| Titles won by teams with one type of oil partner | no type over 50% |

## 12. Build order

One small PR each.

1. **Both games:** team-free driver ids, and liveries tied to seats. No visible change.
2. **Parc Fermé:** driver helmets.
3. **Both games:** Luke's spare drivers.
4. **Engine:** `src/market/` with the data, contracts, free agency and `market-check`.
5. **Engine:** manufacturers and factory drivers.
6. **Engine:** oil partners, the tyre rule, and `engineRisk` in the sim.
7. **Engine:** mid-season changes, injuries and news. Release as v0.5.0, with the new export in `package.json` and `docs/API.md` updated.
8. **Parc Fermé:** store the market (a new migration, never an edit to an old one), carry seasons over, then the screens for principals and drivers.
9. **RallyX:** the off-season between regional championships, with a new save version. It still runs its own copy of the sim, so add `engineRisk` there too.
10. **Later:** the tyre war, with the first GT game.

In both games, follow `docs/OWNERSHIP.md`: file a request for anything in another lane's files.
