import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makePlace, type Place } from "../programs/programs.testing"
import { putWav, read, refusal } from "./read.testing"
import type { AudioReadOutput } from "./schemas"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** Six seconds of one channel at 8,000 samples a second: a tone, with runs at full scale and silences in it. */
const SOUND = Array.from({ length: 48_000 }, (_, at) => {
  if ((at >= 6000 && at < 7000) || (at >= 30_000 && at < 30_900)) return 0
  if ((at >= 5000 && at < 5004) || (at >= 25_000 && at < 25_002) || (at >= 100 && at < 120)) return 1
  const loud = at < 20_000 ? 3000 : 12_000
  return (((at * 37) % (2 * loud)) - loud) / 32_768
})

/** What a result holds of a window that a file of the window's samples gives too. */
function ofWindow(result: AudioReadOutput, from: number) {
  const { path: _path, size_bytes: _size, samples, full_scale, silence, ...rest } = result
  return {
    ...rest,
    samples: { measured: samples!.measured, seconds: samples!.seconds },
    full_scale: { ...full_scale!, list: full_scale!.list.map((run) => ({ ...run, start: run.start - from })) },
    silence: {
      ...silence!,
      inside: {
        ...silence!.inside!,
        list: silence!.inside!.list.map((stretch) => ({ ...stretch, start: stretch.start - from })),
      },
    },
  }
}

describe("a window", () => {
  test("gives what the same samples give as a file of their own, from the sound's first sample", async () => {
    const args = { min_silence: 0.05, max_true_peak: 0, target_loudness: -10 }
    const whole = putWav(place, SOUND, {}, "whole.wav")
    const own = putWav(place, SOUND.slice(4000, 36_000), {}, "own.wav")
    const windowed = await read(place, { path: whole, start: 0.5, end: 4.5, ...args })
    const alone = await read(place, { path: own, ...args })
    expect(windowed.samples).toEqual({ decoded: 48_000, start: 4000, measured: 32_000, seconds: 4 })
    expect(ofWindow(windowed, 4000)).toEqual(ofWindow(alone, 0))
    expect(windowed.full_scale?.list.map((run) => run.start)).toEqual([5000, 25_000])
    expect(windowed.silence?.inside?.list.map((stretch) => stretch.start)).toEqual([6000, 30_000])
    expect(alone.loudness_range?.range).toBeDefined()
  })

  test.each([
    [6, undefined],
    [7, true],
  ])("that ends at %p seconds is cut to the sound, and says so where it was", async (end, cut) => {
    const result = await read(place, { path: putWav(place, SOUND), start: 5, end })
    expect(result.samples).toEqual({
      decoded: 48_000,
      start: 40_000,
      measured: 8000,
      seconds: 1,
      ...(cut === undefined ? {} : { end_cut: true }),
    })
  })

  test.each([6, 100])("that starts at %p seconds, past the last sample, is refused", async (start) => {
    expect(await refusal(place, { path: putWav(place, SOUND), start })).toMatchObject({
      code: "invalid_argument",
      message: `The window starts at sample ${(start * 8000).toLocaleString("en-US")}, and the sound holds 48,000.`,
    })
  })

  test("of no sample is refused before the file is opened", async () => {
    expect(await refusal(place, { path: "no-such-file.wav", start: 1, end: 1 })).toMatchObject({
      code: "invalid_argument",
      message: "The window's `end`, 1, is not after its `start`, 1: each is in seconds from the first sample.",
    })
  })

  test("takes a time of half a sample to the later sample", async () => {
    const path = putWav(place, [0.5, -0.25, 0.125, -0.5])
    const result = await read(place, { path, start: 0.0000625, end: 0.0003125 })
    expect(result.samples).toMatchObject({ start: 1, measured: 2 })
    expect(result.channels![0]).toMatchObject({ first: -0.25, last: 0.125 })
  })
})
