import { describe, expect, test } from "bun:test"
import { failureOf, fullSound, soundOf } from "./edit.testing"
import type { Sound } from "./sound"
import { sped } from "./speed"

/** A sound at 8,000 samples a second. */
const at8000 = (channels: number, samples: ArrayLike<number>): Sound => ({ ...soundOf(channels, samples), rate: 8000 })

/** A second of a tone of 440 Hz at half of full scale, at 8,000 samples a second. */
const tone = () =>
  at8000(
    1,
    Array.from({ length: 8000 }, (_, n) => 0.5 * Math.sin((2 * Math.PI * 440 * n) / 8000)),
  )

/** Samples that repeat nowhere, none of them 0. */
const pattern = (length: number) => Array.from({ length }, (_, n) => (((n * 7919) % 1009) - 504.5) / 1024)

describe("a change of speed", () => {
  test("by a factor of 1 gives the sound itself", async () => {
    const sound = tone()
    expect(await sped(sound, 1)).toBe(sound)
  })

  test.each([
    [4000, 0.5, 8000],
    [4000, 2, 2000],
    [4000, 0.75, 5333],
    [4000, 1.25, 3200],
    [1, 2, 1],
    [50, 0.5, 100],
  ])("of %d frames by %d gives %d", async (frames, factor, count) => {
    const made = await sped(at8000(1, pattern(frames)), factor)
    expect(made.samples).toHaveLength(count)
    expect(made).toMatchObject({ rate: 8000, channels: 1 })
  })

  test.each([0.5, 0.8, 1.25, 2])("by %d keeps the pitch and the level of a tone", async (factor) => {
    const { samples } = await sped(tone(), factor)
    const inner = samples.subarray(400, samples.length - 400)
    expect(Math.abs(inner.reduce((most, x) => Math.max(most, Math.abs(x)), 0) - 0.5)).toBeLessThan(1e-3)
    const upward = inner.reduce((count, x, n) => (n > 0 && inner[n - 1]! < 0 && x >= 0 ? count + 1 : count), 0)
    expect(Math.abs((upward * 8000) / inner.length / 440 - 1)).toBeLessThan(0.01)
  })

  test("of a silent sound is silent", async () => {
    const { samples } = await sped(at8000(1, new Float64Array(4000)), 0.8)
    expect(samples).toEqual(new Float64Array(5000))
  })

  test("moves every channel alike", async () => {
    const base = pattern(3000)
    const made = await sped(
      at8000(
        3,
        base.flatMap((x) => [x, -x, 0.5 * x]),
      ),
      1.3,
    )
    // The sum of the channels is the pattern times 0.5, and halving every sample of the line quarters every sum of
    // products, which leaves their order: the places are those of the pattern alone.
    const alone = Array.from((await sped(at8000(1, base), 1.3)).samples)
    const channel = (c: number) => Array.from({ length: alone.length }, (_, j) => made.samples[3 * j + c]! + 0)
    expect(made.samples).toHaveLength(3 * alone.length)
    expect(channel(0)).toEqual(alone.map((x) => x + 0))
    expect(channel(1)).toEqual(alone.map((x) => -x + 0))
    expect(channel(2)).toEqual(alone.map((x) => 0.5 * x + 0))
  })

  test.each([0.5, 0.77, 1.3, 2])("by %d starts with the sound's first sample", async (factor) => {
    const made = await sped(at8000(1, pattern(1000)), factor)
    expect(Object.is(made.samples[0], pattern(1)[0])).toBe(true)
  })

  test("leaves the sound handed in as it was", async () => {
    const sound = at8000(2, pattern(2000))
    await sped(sound, 1.5)
    expect(sound.samples).toEqual(Float64Array.from(pattern(2000)))
  })

  test("by a factor outside its range is a tool's mistake", async () => {
    for (const factor of [0.49, 2.01, Number.NaN]) {
      expect(await failureOf(sped(tone(), factor))).toMatchObject({
        code: "internal_error",
        message: "A change of speed is by a factor from 0.5 to 2.",
      })
    }
  })

  test("is refused before anything is made where the result is more than a tool writes", async () => {
    expect(await failureOf(sped(fullSound(), 0.5))).toMatchObject({
      code: "invalid_argument",
      details: { limit_samples: 400_000_000 },
    })
  })
})
