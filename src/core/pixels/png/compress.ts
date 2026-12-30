import { Buffer } from "node:buffer"
import { pipeline } from "node:stream/promises"
import { constants, createDeflate } from "node:zlib"

/**
 * A compressor of a PNG's rows: it gives one `zlib` stream of them, and stops where the call is cancelled
 * meanwhile.
 */
export type Compress = (rows: Uint8Array, signal?: AbortSignal) => Promise<Uint8Array>

/** The most bytes the compressor is handed at a time: between two such pieces a call that was cancelled stops it. */
const PIECE_BYTES = 1_048_576

/** These bytes in pieces of at most that length, each a view of them. */
function* piecesOf(bytes: Uint8Array): Generator<Uint8Array> {
  for (let at = 0; at < bytes.length; at += PIECE_BYTES) yield bytes.subarray(at, at + PIECE_BYTES)
}

/**
 * The runtime's `zlib` at a level. The rows are handed to it piece by piece and compressed off the runtime's loop:
 * those of a large picture take its strongest level tens of seconds, and a call that is cancelled, or whose time
 * has passed, stops it between two pieces and waits for none of the rest.
 */
function atLevel(level: number): Compress {
  return async (rows, signal) => {
    const parts: Uint8Array[] = []
    await pipeline(
      piecesOf(rows),
      createDeflate({ level }),
      async (compressed: AsyncIterable<Uint8Array>) => {
        for await (const part of compressed) parts.push(part)
      },
      { signal },
    )
    return Buffer.concat(parts)
  }
}

/** The runtime's `zlib` at its strongest level, for a file that is kept. */
export const strongest: Compress = atLevel(constants.Z_BEST_COMPRESSION)

/** The runtime's `zlib` at its level of best speed, for a file that nobody keeps. */
export const fastest: Compress = atLevel(constants.Z_BEST_SPEED)
