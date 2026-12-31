import { describe, expect, test } from "bun:test"
import { failureOf, soundOf } from "./edit.testing"
import { kernelAt } from "./kernel"
import { pitched, rated } from "./resample"

/** A sound of so many frames of silence. */
const silence = (frames: number, channels = 1) => soundOf(channels, new Float64Array(frames * channels))

/** The pauses of a change of a sound. */
async function pausesOf(change: (pause: () => void) => Promise<unknown>): Promise<number> {
  let pauses = 0
  await change(() => {
    pauses++
  })
  return pauses
}

describe("the pieces a sound is resampled in", () => {
  // A piece of one channel is 131,072 new frames where the kernel is not stretched, and one of two channels half that.
  test.each<[said: string, frames: number, channels: number, pauses: number]>([
    ["one piece", 65_536, 1, 0],
    ["a frame more than one", 65_537, 1, 1],
    ["three pieces", 150_000, 1, 2],
    ["two channels", 65_537, 2, 2],
  ])("have a pause between two and none before the first: %s", async (_, frames, channels, pauses) => {
    expect(await pausesOf((pause) => rated(silence(frames, channels), 96_000, pause))).toBe(pauses)
  })

  test("have a pause between two in a change of pitch", async () => {
    expect(await pausesOf((pause) => pitched(silence(70_000), -12, pause))).toBe(1)
  })

  test("make of the first frame of a piece what they make of any other", async () => {
    const sound = silence(70_000)
    sound.samples[65_536] = 1
    const made = await rated(sound, 96_000, () => {})
    expect(made.samples[131_072]).toBe(kernelAt(0))
  })

  test.each(["throws", "rejects with"])("are stopped by what a pause %s, which passes as it is", async (how) => {
    const thrown = new Error("Stop here.")
    let pauses = 0
    const stop = () => {
      pauses++
      throw thrown
    }
    const pause = how === "throws" ? stop : async () => stop()
    expect(await failureOf(rated(silence(150_000), 96_000, pause))).toBe(thrown)
    expect(pauses).toBe(1)
  })
})
