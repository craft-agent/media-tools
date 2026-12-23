import { describe, expect, test } from "bun:test"
import { be, bytesOf } from "../file/file.testing"
import { soundSink } from "./sink"
import type { Geometry } from "./sound"
import { MAX_SAMPLE_MAGNITUDE } from "./limits"
import { auOf, collector, floatBytes, keptSamples } from "./samples.testing"

/** A geometry of two channels, and the bytes of its header as `auOf` writes it. */
const STEREO: Geometry = { rate: 48_000, channels: 2 }
const HEADER_BYTES = 32

/** An AU stream of these numbers, of two channels unless told otherwise. */
const au = (samples: readonly number[], geometry = STEREO) => auOf(geometry, floatBytes(samples))

/** An AU stream of two frames with the number of 32 bits at `at` of its header replaced. */
function withNumber(at: number, value: number): Uint8Array {
  const bytes = au([0, 0, 0, 0])
  bytes.set(be(value, 4), at)
  return bytes
}

/** An AU stream whose header says it takes `length` bytes, with bytes that are no number after those it has. */
function withHeaderOf(length: number, samples: readonly number[]): Uint8Array {
  const bytes = au(samples)
  const further = new Uint8Array(Math.max(0, length - HEADER_BYTES)).fill(0xff)
  const header = bytesOf(bytes.subarray(0, 4), be(length, 4), bytes.subarray(8, HEADER_BYTES), further)
  return bytesOf(header.subarray(0, length), bytes.subarray(HEADER_BYTES))
}

/** What a sink gives of bytes handed to it in chunks of `size`, with what its taker was started with. */
function fed(bytes: Uint8Array, size = bytes.length, maxSamples?: number) {
  const taken = collector()
  const started: { geometry: Geometry; pieces: number }[] = []
  const sound = soundSink((geometry) => {
    started.push({ geometry, pieces: taken.pieces.length })
    return taken.take
  }, maxSamples)
  for (let at = 0; at < bytes.length; at += size) void sound.sink.take(bytes.subarray(at, at + size))
  return { ...taken, started, geometry: sound.geometry(), frames: sound.frames(), whole: sound.whole() }
}

/** What a call throws. */
function thrownBy(call: () => void): unknown {
  try {
    call()
  } catch (error) {
    return error
  }
}

describe("the sink of a decoded sound", () => {
  test.each([1, 7, 8, 13, 23, 24, 31, 32, 33, 47])(
    "gives the same frames from chunks of %i bytes as from one",
    (size) => {
      const geometry = { rate: 48_000, channels: 6 }
      const bytes = auOf(geometry, keptSamples("six.wav"))
      const one = fed(bytes)
      const split = fed(bytes, size)
      expect([split.geometry, split.frames, split.whole]).toEqual([geometry, 16, true])
      expect(floatBytes(one.samples())).toEqual(keptSamples("six.wav"))
      expect(floatBytes(split.samples())).toEqual(keptSamples("six.wav"))
      expect(split.pieces.every((piece) => piece.length % 6 === 0)).toBe(true)
    },
  )

  test("is started once, with the rate and the channels of the header, before any sample is taken", () => {
    expect(fed(au([0.5, -0.5, 1, -1]), 8).started).toEqual([{ geometry: STEREO, pieces: 0 }])
  })

  test.each([24, 40, 4096])("passes over the further bytes of a header of %i", (length) => {
    const samples = [0.5, -0.5, 0.25, -0.25]
    const read = fed(withHeaderOf(length, samples), 5)
    expect([read.samples(), read.frames, read.whole]).toEqual([samples, 2, true])
  })

  test.each([
    ["another name", withNumber(0, 0)],
    ["a length under 24", withNumber(4, 23)],
    ["a length over 4,096", withNumber(4, 4097)],
    ["another encoding", withNumber(12, 6)],
    ["no rate", withNumber(16, 0)],
    ["no channel", withNumber(20, 0)],
  ])("throws on a header of %s", (_, bytes) => {
    const taken = collector()
    let started = false
    const sound = soundSink(() => {
      started = true
      return taken.take
    })
    const thrown = thrownBy(() => void sound.sink.take(bytes)) as Error
    expect([thrown.constructor.name, started, sound.geometry()]).toEqual(["NoHeader", false, undefined])
  })

  test.each([
    [{ rate: 48_000, channels: 9 }, { limit_channels: 8 }],
    [{ rate: 192_001, channels: 2 }, { limit_sample_rate: 192_000 }],
  ])("refuses %o before it is started", (geometry, details) => {
    let started = false
    const sound = soundSink(() => {
      started = true
      return () => {}
    })
    const thrown = thrownBy(() => void sound.sink.take(au([], geometry)))
    expect(thrown).toMatchObject({ code: "invalid_argument", details })
    expect(started).toBe(false)
  })

  test("is whole, with no frames, of a header alone", () => {
    const read = fed(au([]))
    expect([read.geometry, read.frames, read.whole, read.pieces]).toEqual([STEREO, 0, true, []])
    expect(read.started).toHaveLength(1)
  })

  test("is not whole of part of a header, nor of nothing", () => {
    for (const length of [31, 20, 0]) {
      const read = fed(au([]).subarray(0, length))
      expect([length, read.geometry, read.frames, read.whole]).toEqual([length, undefined, 0, false])
    }
  })

  test("hands a chunk longer than a piece on as more than one, each of whole frames", () => {
    const geometry = { rate: 48_000, channels: 3 }
    const samples = Array.from({ length: 3 * 20_000 }, (_, index) => index / 65_536)
    const read = fed(au(samples, geometry))
    expect(read.pieces.map((piece) => piece.length)).toEqual([3 * 8192, 3 * 8192, 3 * 3616])
    expect(read.samples()).toEqual(samples)
  })

  test("is not whole where bytes are left that are no frame", () => {
    for (const bytes of [au([0.5, -0.5, 1]), au([0.5, -0.5]).subarray(0, HEADER_BYTES + 15)]) {
      expect(fed(bytes).whole).toBe(false)
    }
  })

  test("takes the most samples it is given and no more", () => {
    const bytes = au([0, 0, 0, 0, 0, 0])
    expect(fed(bytes, 16, 6).frames).toBe(3)
    expect(() => fed(bytes, 16, 5)).toThrow()
  })

  test.each([1e39, -1e39])("throws on %p, with the frame and the channel it stands at", (value) => {
    const sound = soundSink(() => collector().take)
    void sound.sink.take(au([0, 0, 0, 0]))
    const further = au([0, value]).subarray(HEADER_BYTES)
    expect(() => sound.sink.take(further)).toThrow(expect.objectContaining({ frame: 2, channel: 1 }))
    expect(sound.frames()).toBe(2)
  })

  test("hands the largest magnitude a read holds on as it is", () => {
    const samples = [MAX_SAMPLE_MAGNITUDE, -MAX_SAMPLE_MAGNITUDE]
    expect(fed(au(samples)).samples()).toEqual(samples)
  })

  test.each([NaN, Infinity, -Infinity])("throws on %p, and hands nothing of its piece on", (value) => {
    const taken = collector()
    const sound = soundSink(() => taken.take)
    expect(() => sound.sink.take(au([0.5, value]))).toThrow()
    expect([taken.pieces, sound.frames()]).toEqual([[], 0])
  })
})
