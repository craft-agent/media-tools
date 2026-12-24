import { describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { constants, deflateSync, inflateSync } from "node:zlib"
import { isAbortError } from "../../errors"
import { failure } from "../../output/output.testing"
import { fastest, strongest } from "./compress"

/** The most bytes the compressor is handed at a time. */
const PIECE_BYTES = 1_048_576

/** Bytes that count the pieces taken of them, and tell of each as it is taken. */
class Counted extends Uint8Array {
  pieces = 0
  onPiece?: (pieces: number) => void

  override subarray(begin?: number, end?: number) {
    this.pieces++
    this.onPiece?.(this.pieces)
    return super.subarray(begin, end)
  }
}

/** Bytes no compressor makes fewer of, the same on every run: the upper byte of a generator of 32 bits. */
function noise(length: number): Counted {
  const bytes = new Counted(length)
  let state = 7
  for (let index = 0; index < length; index++) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0
    bytes[index] = state >>> 24
  }
  return bytes
}

/** A moment in which a compressor that was not stopped would go on taking pieces. */
const moment = () => new Promise((resolve) => setTimeout(resolve, 50))

describe("the compression of a PNG's rows", () => {
  test("is the stream zlib gives of them at once at its strongest level, whatever pieces they came in", async () => {
    const rows = noise(2 * PIECE_BYTES + 5)
    const stream = await strongest(rows)
    expect(rows.pieces).toBe(3)
    // Rows that do not compress give a stream as long as they are, which comes in many parts.
    expect(stream.length).toBeGreaterThan(rows.length)
    expect(Buffer.compare(stream, deflateSync(rows, { level: constants.Z_BEST_COMPRESSION }))).toBe(0)
    expect(Buffer.compare(inflateSync(stream), rows)).toBe(0)
  })

  test("is of rows that take less than one piece", async () => {
    expect([...inflateSync(await strongest(Uint8Array.from([1, 2, 3])))]).toEqual([1, 2, 3])
  })

  test("is stopped between two pieces where the call is cancelled, and takes none of the rest", async () => {
    const rows = new Counted(24 * PIECE_BYTES)
    const controller = new AbortController()
    // The second piece is taken once the first is compressed, so the call is cancelled in the midst of its rows.
    rows.onPiece = (pieces) => {
      if (pieces === 2) controller.abort()
    }
    expect(isAbortError(await failure(strongest(rows, controller.signal)))).toBe(true)
    expect(rows.pieces).toBe(2)
    await moment()
    expect(rows.pieces).toBe(2)
  })

  test("gives a call that was cancelled before it its cancellation", async () => {
    expect(isAbortError(await failure(strongest(new Uint8Array(3), AbortSignal.abort())))).toBe(true)
  })

  test("is at the level of best speed for a file nobody keeps, of the same rows", async () => {
    const rows = new Uint8Array(100_000).map((_, index) => (index * index) >> 7)
    const [quick, small] = [await fastest(rows), await strongest(rows)]
    expect(Buffer.compare(inflateSync(quick), rows)).toBe(0)
    expect(Buffer.compare(inflateSync(small), rows)).toBe(0)
    // A stream's first two bytes name its level: those of best speed, and of none, which would not shorten rows.
    expect([...quick.subarray(0, 2)]).toEqual([0x78, 0x01])
    expect([...small.subarray(0, 2)]).toEqual([0x78, 0xda])
    expect(quick.length).toBeLessThan(rows.length)
  })
})
