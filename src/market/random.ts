/**
 * Random numbers for the off-season, and only there. Every number has a name, so one change doesn't
 * reshuffle everything else.
 */
export function namedRandom(seed: number, season: number, name: string): number {
  // FNV-1a over the name, then a final mix so that nearby seeds don't give nearby numbers.
  let h = (0x811c9dc5 ^ seed) >>> 0;
  const text = `${season}/${name}`;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
