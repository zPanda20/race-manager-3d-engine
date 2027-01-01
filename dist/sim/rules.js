/** A wall of tyres, two rows deep, in front of a barrier. Good numbers to start from. */
export const TYRE_WALL = { bounce: 0.04, scrub: 4, drag: 26, depth: 0.9, catches: 3.5, dig: [1.5, 5], damage: 0.6 };
/** Slip factors that suit most rules: twice the mistakes with no grip left, and so on. */
export function defaultSlip(surfaces) {
    return { mistakes: 2, spins: 1.5, wheelspin: 3, drift: Object.fromEntries(Object.keys(surfaces).map((s) => [s, 2])), snaps: 0 };
}
/**
 * Draw a standing start from a driver's `starts` rating and how hard they go for
 * it. Always draws the same number of random numbers, so the stream stays in step.
 *
 * @param slippery multiplies the chance of wheelspin
 */
export function drawStart(knobs, rng, starts, launchCall = 'normal', slippery = 1) {
    const u1 = rng();
    const u2 = rng();
    const u3 = rng();
    const u4 = rng();
    const u5 = rng();
    const u6 = rng();
    const call = launchCall;
    const startSkill = 1 - starts / 100;
    let reaction = knobs.reactionBase + startSkill * knobs.reactionSpread + u1 * knobs.reactionSpread * 0.6 + (call === 'big' ? -0.04 : call === 'safe' ? 0.05 : 0);
    let launch = 1 - knobs.launchSpread * startSkill - u2 * knobs.launchSpread * 0.5 + (call === 'big' ? 0.04 : call === 'safe' ? -0.04 : 0);
    const jumpStart = u3 < knobs.jumpStartChance * (call === 'big' ? 2.5 : call === 'safe' ? 0.3 : 1) * (0.5 + startSkill * 2);
    const stalled = !jumpStart && u4 < knobs.stallChance * (call === 'big' ? 1.5 : call === 'safe' ? 0.6 : 1) * (0.5 + startSkill * 2.5);
    const wheelspin = !stalled && u5 < knobs.wheelspinChance * slippery * (call === 'big' ? 2 : call === 'safe' ? 0.35 : 1) * (0.5 + startSkill * 2);
    if (jumpStart)
        reaction = -0.08 - u6 * 0.15;
    if (stalled)
        reaction += 1.2 + u6 * 1.6;
    if (wheelspin)
        launch *= 0.72;
    return { reaction, launch, jumpStart, stalled, wheelspin };
}
