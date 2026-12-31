/** The keys and entries of a `LineBook`: what a line depends on as a short code, and the search's moves as bytes. */
import type { LineModel, Road } from './racingLine.ts';
/**
 * A code of 16 hex digits for everything the search for a line looks at. Two different roads or cars get the same
 * one about once in 10^19. It is worked out from the exact bits, so it is the same in every browser.
 */
export declare function roadKey({ vehicle, surfaces, lines }: LineModel, road: Road): string;
/** Each move is 0 (leave it), 1 (to the right) or 2 (to the left): five to a byte. */
export declare function packMoves(moves: number[]): Uint8Array;
export declare function unpackMoves(bytes: Uint8Array): number[];
