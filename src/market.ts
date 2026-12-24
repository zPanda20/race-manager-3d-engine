/**
 * The driver market: manufacturers, contracts and free agency in the off-season. The spec is docs/MARKET.md.
 * Plain JSON in, plain JSON out, and it needs nothing else from the engine, so a game can use it
 * without the simulation.
 *
 *   state.standings = [teamIds];              // how the season ended, best first
 *   state = startOffSeason(state, config);
 *   while (state.offSeason) {
 *     // Show state.offSeason to the players: the phase, the deals, the open seats and the offers.
 *     const step = stepOffSeason(state, decisions, config);
 *     state = step.state;                     // step.news and step.rejected are for the players
 *   }
 *   // state.season is the next season, and every seat has a driver.
 */
export * from './market/types.ts';
export { DEFAULT_MARKET } from './market/config.ts';
export { marketProblems } from './market/check.ts';
export { makerScore, offerScore, usualSalary } from './market/value.ts';
export { startOffSeason, stepOffSeason, type OffSeasonStep } from './market/offSeason.ts';
