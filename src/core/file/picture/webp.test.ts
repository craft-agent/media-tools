import { describe, expect, test } from "bun:test"
import { bytesOf, fixture, le } from "../file.testing"
import { sourceOfBytes } from "../source"
import { unfitOf } from "./picture.testing"
import { readWebp } from "./webp"

const read = (bytes: Uint8Array) => readWebp(bytes, sourceOfBytes(bytes))

type Part = number | string | ArrayLike<number>

/** A chunk: its four letters, the length of what it holds, and a byte after it when that length is odd. */
const chunk = (type: string, ...held: readonly Part[]) => {
  const payload = bytesOf(...held)
  return bytesOf(type, le(payload.length, 4), payload, payload.length % 2 === 1 ? [0] : [])
}

/** A WebP of these chunks, whose RIFF length covers them all. */
const webp = (...chunks: readonly Part[]) => {
  const body = bytesOf("WEBP", ...chunks)
  return bytesOf("RIFF", le(body.length, 4), body)
}

/** Lossy data of a key frame, and lossless data, each of the sides given. */
const lossy = (width: number, height: number) =>
  chunk("VP8 ", 0x10, 0, 0, 0x9d, 0x01, 0x2a, le(width, 2), le(height, 2), new Uint8Array(21))
const lossless = (width: number, height: number, alpha = false) =>
  chunk("VP8L", 0x2f, le((alpha ? 2 ** 28 : 0) + (height - 1) * 2 ** 14 + (width - 1), 4), new Uint8Array(9))

const ANIMATED = 0x02
const ALPHA = 0x10
const extended = (flags: number, width = 20, height = 12) =>
  chunk("VP8X", flags, 0, 0, 0, le(width - 1, 3), le(height - 1, 3))
const loops = (count: number) => chunk("ANIM", le(0, 4), le(count, 2))

/** A frame of an animation, shown for `duration` thousandths of a second, with the chunks of its data. */
const frame = (duration: number, ...data: readonly Part[]) =>
  chunk("ANMF", le(0, 6), le(19, 3), le(11, 3), le(duration, 3), 0, ...data)
const TRANSPARENCY = chunk("ALPH", 0, 1, 2, 3)

describe("what a WebP's chunks say", () => {
  test("is its sides and how it is coded, for a picture of lossy and of lossless data", async () => {
    const still = { width: 20, height: 12, frames: 1 }
    expect(await read(fixture("still.webp"))).toEqual({ ...still, coding: "lossy", transparency: "none" })
    expect(await read(fixture("lossless.webp"))).toEqual({ ...still, coding: "lossless", transparency: "none" })
    expect(await read(webp(lossy(16_383, 1)))).toMatchObject({ width: 16_383, height: 1 })
    expect(await read(webp(lossless(1, 16_384)))).toMatchObject({ width: 1, height: 16_384 })
  })

  test("is whether it can hold transparency, by its lossless data or its extended header", async () => {
    expect(await read(fixture("alpha.webp"))).toMatchObject({ coding: "lossless", transparency: "alpha_channel" })
    expect(await read(fixture("alpha-lossy.webp"))).toMatchObject({ coding: "lossy", transparency: "alpha_channel" })
    expect(await read(webp(lossless(20, 12, true)))).toMatchObject({ transparency: "alpha_channel" })
    expect(await read(webp(extended(0), lossy(20, 12)))).toMatchObject({ transparency: "none" })
  })

  test("takes a still's canvas from its extended header, past the chunks before its data", async () => {
    const bytes = webp(extended(ALPHA, 300, 200), chunk("ICCP", new Uint8Array(7)), TRANSPARENCY, lossy(300, 200))
    expect(await read(bytes)).toEqual({
      width: 300,
      height: 200,
      coding: "lossy",
      transparency: "alpha_channel",
      frames: 1,
    })
    expect(await read(webp(extended(0), lossless(20, 12)))).toMatchObject({ coding: "lossless" })
  })

  test("is the frames of an animation, their durations and its loops", async () => {
    expect(await read(fixture("animated.webp"))).toEqual({
      width: 20,
      height: 12,
      coding: "lossy",
      transparency: "alpha_channel",
      frames: 5,
      animation: { loop_count: 0, seconds: 1, shortest_frame_seconds: 0.2, longest_frame_seconds: 0.2 },
    })
    expect(await read(fixture("animated-lossless.webp"))).toMatchObject({
      coding: "lossless",
      frames: 3,
      animation: { loop_count: 3, seconds: 0.6 },
    })
    expect(await read(fixture("animated-alpha.webp"))).toMatchObject({
      coding: "lossy",
      frames: 2,
      animation: { loop_count: 1, seconds: 0.4 },
    })
  })

  test("says an animation is mixed where its frames are coded both ways", async () => {
    const bytes = webp(
      extended(ANIMATED),
      loops(2),
      frame(40, lossy(20, 12)),
      frame(1000, TRANSPARENCY, lossy(20, 12)),
      frame(15, lossless(20, 12)),
    )
    expect(await read(bytes)).toEqual({
      width: 20,
      height: 12,
      coding: "mixed",
      transparency: "none",
      frames: 3,
      animation: { loop_count: 2, seconds: 1.055, shortest_frame_seconds: 0.015, longest_frame_seconds: 1 },
    })
  })

  test("gives no count of loops where an animation has no chunk that holds one", async () => {
    const header = await read(webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12))))
    expect(header.animation).toEqual({ seconds: 0.08, shortest_frame_seconds: 0.04, longest_frame_seconds: 0.04 })
  })

  test("is read whole where the byte that evens its last chunk out is left off", async () => {
    // The data of `lossy` is of an odd length, so a byte follows it.
    expect(await read(webp(lossy(20, 12)).subarray(0, -1))).toMatchObject({ width: 20, height: 12, frames: 1 })
    const frames = webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12), 0xaa))
    expect(await read(frames.subarray(0, -1))).toMatchObject({ frames: 2 })
    expect(await unfitOf(read(frames.subarray(0, -2)))).toBe("The file ends inside frame 2.")
  })

  test("is not read past what its RIFF length covers", async () => {
    const two = webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12)))
    expect(await read(bytesOf(two, frame(40, lossy(20, 12))))).toMatchObject({ frames: 2 })
  })

  test("passes what a frame holds after its picture data", async () => {
    const more = frame(40, TRANSPARENCY, lossy(20, 12), chunk("EXIF", 1, 2, 3))
    expect(await read(webp(extended(ANIMATED), more, frame(40, lossless(20, 12))))).toMatchObject({
      frames: 2,
      coding: "mixed",
    })
  })
})

/** The same file with another length in its first bytes. */
function relength(bytes: Uint8Array, length: number): Uint8Array {
  const changed = bytes.slice()
  changed.set(le(length, 4), 4)
  return changed
}

describe("a WebP whose first bytes give another length than its chunks have", () => {
  test("is refused where a chunk runs past the end they give", async () => {
    const past = "A chunk says it runs past the end of what holds it."
    const still = webp(lossy(20, 12))
    expect(await unfitOf(read(relength(still, 4)))).toBe(past)
    expect(await unfitOf(read(relength(still, still.length - 8 - 2)))).toBe(past)
    const frames = webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12)))
    expect(await unfitOf(read(relength(frames, frames.length - 8 - 2)))).toBe(past)
  })

  test("is refused where the file ends before the end they give, also between two chunks", async () => {
    const short = "The file ends before the end its first bytes give, between two chunks."
    const frames = webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12)))
    const one = webp(extended(ANIMATED), frame(40, lossy(20, 12)))
    // The second frame is gone whole, and the length still counts it.
    expect(await unfitOf(read(relength(one, frames.length - 8)))).toBe(short)
    expect(await unfitOf(read(relength(webp(lossy(20, 12)), 5000)))).toBe(short)
  })
})

describe("a frame of an animated WebP", () => {
  test("is no frame without picture data of its own, after its transparency where it has any", async () => {
    const empty = "Frame 1 holds no picture data."
    const animated = (...data: readonly Part[]) => webp(extended(ANIMATED), loops(0), frame(40, ...data))
    expect(await unfitOf(read(animated(chunk("JUNK"))))).toBe(empty)
    expect(await unfitOf(read(animated(TRANSPARENCY)))).toBe(empty)
    expect(await unfitOf(read(animated(TRANSPARENCY, chunk("JUNK", 1, 2))))).toBe(empty)
    expect(await unfitOf(read(animated()))).toBe(empty)
  })

  test("is no frame when its picture data says it runs past the frame", async () => {
    const data = lossy(20, 12)
    const longer = bytesOf(data.subarray(0, 4), le(500, 4), data.subarray(8))
    expect(await unfitOf(read(webp(extended(ANIMATED), frame(40, longer))))).toBe(
      "A chunk says it runs past the end of what holds it.",
    )
  })
})

describe("a WebP whose chunks do not fit its file", () => {
  test("says what the file ends inside", async () => {
    expect(await unfitOf(read(webp()))).toBe("The file ends inside its first chunk.")
    expect(await unfitOf(read(webp(lossy(20, 12)).subarray(0, -5)))).toBe("The file ends inside its picture data.")
    expect(await unfitOf(read(webp(extended(0)).subarray(0, -4)))).toBe("The file ends inside its extended header.")
    const still = webp(extended(0), lossy(20, 12))
    expect(await unfitOf(read(still.subarray(0, -8)))).toBe("The file ends inside its picture data.")
    const frames = webp(extended(ANIMATED), frame(40, lossy(20, 12)), frame(40, lossy(20, 12)))
    expect(await unfitOf(read(frames.subarray(0, -10)))).toBe("The file ends inside frame 2.")
  })

  test("says that it holds no picture data, or no frame", async () => {
    expect(await unfitOf(read(webp(extended(0), TRANSPARENCY)))).toBe("It holds no picture data.")
    expect(await unfitOf(read(webp(extended(ANIMATED), loops(0))))).toBe(
      "Its header says it is animated, and it holds no frame.",
    )
    expect(await unfitOf(read(webp(extended(ANIMATED), chunk("ANMF", new Uint8Array(16)))))).toBe(
      "Frame 1 holds no picture data.",
    )
  })

  test("says what its first chunk or its data has wrong", async () => {
    const first = "Its first chunk is neither picture data nor the extended header a WebP starts with."
    expect(await unfitOf(read(webp(TRANSPARENCY, lossy(20, 12))))).toBe(first)
    expect(await unfitOf(read(webp(chunk("VP8X", 0, 0, 0, 0))))).toBe(first)
    const sideless = "Its lossy picture data gives a side of no pixels."
    expect(await unfitOf(read(webp(lossy(0, 12))))).toBe(sideless)
    expect(await unfitOf(read(webp(lossy(20, 0))))).toBe(sideless)
    const frameTag = "Its lossy picture data does not start as a key frame does."
    expect(await unfitOf(read(webp(chunk("VP8 ", 0x11, 0, 0, 0x9d, 0x01, 0x2a, le(20, 2), le(12, 2)))))).toBe(frameTag)
    expect(await unfitOf(read(webp(chunk("VP8 ", 0x10, 0, 0, 0x9d, 0x01, 0x2b, le(20, 2), le(12, 2)))))).toBe(frameTag)
    expect(await unfitOf(read(webp(chunk("VP8 ", 0x10, 0, 0))))).toBe(frameTag)
    expect(await unfitOf(read(webp(chunk("VP8L", 0x2e, le(0, 4)))))).toBe(
      "Its lossless picture data does not start as such data does.",
    )
    expect(await unfitOf(read(webp(chunk("VP8L", 0x2f, le(2 ** 29, 4)))))).toBe(
      "Its lossless picture data is of a version that is not read.",
    )
  })
})
