# race-manager-3d-engine

The shared engine for Luke's 3D browser racing games:
- **Parc Fermé** (`zPanda20/parc-ferme`): multiplayer open-wheel motorsport game, live race nights plus async roles.
- **RallyX Manager** (`zPanda20/RallyX-manager`): rallycross series manager. It will switch to this engine later.

## What goes in here

Extracted and generalised from RallyX Manager (copied, never moved):
- the deterministic race sim core and seeded RNG
- **live stepping:** `step(state, commands, dt)` with a command log. The same seed plus the same log gives the same race.
- the track format and centreline maths
- the race timeline and playback reader
- the camera rig and AI TV director
- the livery projection shader and runtime number plates
- effects
- the car loader (node-name conventions)

Game-specific rules are **plug-ins**:
- `rallycross`: joker lap, mixed surfaces, jumps
- `openwheel` (Parc Fermé): pits, tyres, fuel/energy, safety car

## How games use it

As a Git dependency pinned to a tag:

```json
"race-manager-3d-engine": "github:zPanda20/race-manager-3d-engine#v0.1.0"
```

It runs in both Node (game servers) and the browser.

## Status

Milestone 0 (extraction) is starting. See the "Architecture" section of the Parc Fermé spec (`zPanda20/parc-ferme`, CLAUDE.md) for the plan. `docs/API.md` will be the contract games code against.
