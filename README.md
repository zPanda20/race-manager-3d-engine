# race-manager-3d-engine

The shared engine for Luke's 3D browser racing games:
- **Parc Fermé** (`zPanda20/parc-ferme`): multiplayer open-wheel motorsport game, live race nights plus async roles.
- **RallyX Manager** (`zPanda20/RallyX-manager`): rallycross series manager. It will switch to this engine later.

## What is in here

Extracted and generalised from RallyX Manager (copied, never moved):
- the deterministic race simulation, with **live stepping**: `step(race, commands, dt)` and a command log. The same seed plus the same log gives the same race.
- the track format and centreline maths
- race timelines, and a buffer for watching a race that is still running
- the AI TV director, replays and camera rig
- the car loader, livery projection, number plates and effects

New here: the **driver market**, `race-manager-3d-engine/market`. In the off-season: manufacturers, factory drivers, oil partners, contracts and free agency. During a season: injuries, pressure and the rare change of driver. [docs/MARKET.md](docs/MARKET.md) is its spec and [docs/API.md](docs/API.md#the-driver-market) says how to use it.

Game rules are **plug-ins**:
- `rules/rallycross`: RallyX's joker lap, mixed surfaces and jumps. The tests check that it gives RallyX's own races, bit for bit.
- Parc Fermé's open-wheel rules live in its own repository. `test/fixtures/pitRules.ts` is a small version with pit stops, tyres, modes and a safety car.

## Using it

```json
"race-manager-3d-engine": "github:zPanda20/race-manager-3d-engine#v0.10.0"
```

**[docs/API.md](docs/API.md) is the contract games code against.** It runs in Node (game servers) and in the browser.

## Working on it

```
npm ci
npm test
npm run market-check   # 200 made-up series of 20 seasons, in a few minutes
npm run demo        # a live race that takes orders; add ?race=rallycross for RallyX's rules
```

`npx tsx scripts/rallyx-golden.ts <path to RallyX-manager>` makes the saved RallyX races the tests compare with again.

To release, raise the version in `package.json` and `ENGINE_VERSION` in a pull request. The release workflow tags it when it lands on `main`.
