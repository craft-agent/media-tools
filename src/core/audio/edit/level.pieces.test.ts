import { describe, expect, test } from "bun:test"
import { metersOf } from "../meters"
import { failureOf, soundOf } from "./edit.testing"
import { gained } from "./gain"
import { leveled, type Level } from "./level"
import type { Sound } from "./sound"

/** The frames of one piece the sound is measured in. */
const PIECE_FRAMES = 262_144

describe("the pieces a sound is measured in", () => {
  /** Three pieces of one channel, louder from each to the next, with one sample far over the rest in the last. */
  const uneven = () => {
    const samples = Float64Array.from({ length: 600_000 }, (_, index) => {
      return (((index % 97) - 48) / 960) * (1 + Math.floor(index / PIECE_FRAMES))
    })
    samples[590_000] = 0.75
    return soundOf(1, samples)
  }

  /**
   * Three pieces of two channels that are unlike, with the largest sample in the right channel, in the second half of
   * the first piece.
   */
  const stereo = () => {
    const samples = Float64Array.from({ length: 1_200_000 }, (_, index) => {
      const frame = Math.floor(index / 2)
      const [period, divisor] = index % 2 === 0 ? [97, 960] : [61, 1200]
      return (((frame % period) - (period - 1) / 2) / divisor) * (1 + Math.floor(frame / PIECE_FRAMES))
    })
    samples[2 * 200_000 + 1] = 0.75
    return soundOf(2, samples)
  }

  const PEAK: Level = { measure: "peak", target: -3, ceiling: 0 }
  const LOUDNESS: Level = { measure: "loudness", target: -23, ceiling: 0 }

  test.each<[said: string, sound: () => Sound, level: Level]>([
    ["peak of one channel", uneven, PEAK],
    ["loudness of one channel", uneven, LOUDNESS],
    ["peak of two channels", stereo, PEAK],
    ["loudness of two channels", stereo, LOUDNESS],
  ])("give of the %s what a read gives of the sound in one", async (_, sound, level) => {
    const made = await leveled(sound(), level)
    const copy = gained(sound(), made.decibels)
    const weights = new Array<number>(copy.channels).fill(1)
    const meters = metersOf(copy, { args: {}, limit: 1, weights })
    meters.take(copy.samples)
    const { peak, true_peak, loudness } = meters.done().parts
    expect(made.after).toBe(level.measure === "peak" ? peak.level! : loudness.integrated!)
    expect(made.truePeak!.after).toBe(true_peak.level!)
    expect(made.sound.samples).toEqual(copy.samples)
  })

  /** Nine pieces of one channel, silent but for one sample in the last. */
  const long = () => {
    const sound = soundOf(1, new Float64Array(2_100_000))
    sound.samples[2_099_000] = 0.5
    return sound
  }
  const LEVEL: Level = { measure: "peak", target: -1, ceiling: 0 }

  test("have a pause between two, before the gain and after it", async () => {
    let pauses = 0
    const made = await leveled(long(), LEVEL, () => {
      pauses++
    })
    // Eight before the second to the ninth piece of each going through: one of the sound as it is, and one of it as
    // the gain leaves it.
    expect(pauses).toBe(16)
    expect(made).toMatchObject({ before: -6.02, after: -1 })
  })

  test("have none before the first", async () => {
    let pauses = 0
    await leveled(soundOf(1, new Float64Array(PIECE_FRAMES).fill(0.5)), LEVEL, () => {
      pauses++
    })
    expect(pauses).toBe(0)
  })

  test.each([
    ["throws", 1],
    ["throws", 9],
    ["rejects with", 1],
    ["rejects with", 9],
  ] as const)("are stopped by what a pause %s, at pause %d, which passes as it is", async (how, last) => {
    const thrown = new Error("Stop here.")
    const sound = long()
    let pauses = 0
    const stop = () => {
      if (++pauses === last) throw thrown
    }
    const pause = how === "throws" ? stop : async () => stop()
    expect(await failureOf(leveled(sound, LEVEL, pause))).toBe(thrown)
    expect(pauses).toBe(last)
    expect(sound.samples[2_099_000]).toBe(0.5)
  })
})
