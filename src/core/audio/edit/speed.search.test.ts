import { describe, expect, test } from "bun:test"
import { curveAt } from "./curves"
import { failureOf, soundOf } from "./edit.testing"
import { sped } from "./speed"

/** The hop at 8,000 samples a second, where the first pass of the search looks at every sample. */
const HOP = 200

/** The change of speed of one channel at 8,000 samples a second, with every offset of every frame tried. */
function searchedEverywhere(samples: Float64Array, factor: number): Float64Array {
  const at = (n: number) => (n >= 0 && n < samples.length ? samples[n]! : 0)
  const made = new Float64Array(Math.round(samples.length / factor))
  let place = 0
  for (let m = 0; m * HOP < made.length; m++) {
    const nominal = Math.round((m + 1) * HOP * factor)
    let best = { sum: -Infinity, offset: 0 }
    for (let offset = -HOP; offset <= HOP; offset++) {
      let sum = 0
      for (let r = 0; r < 2 * HOP; r++) sum += at(place + r) * at(nominal + offset - HOP + r)
      // In rising order, so of two as near 0 the one under 0 is there first and stays.
      if (sum > best.sum || (sum === best.sum && Math.abs(offset) < Math.abs(best.offset))) best = { sum, offset }
    }
    const next = nominal + best.offset
    for (let t = 0; t < HOP && m * HOP + t < made.length; t++) {
      const a = at(place + t)
      made[m * HOP + t] = a + curveAt("half_cosine", t / HOP) * (at(next + t - HOP) - a)
    }
    place = next
  }
  return made
}

/** A silent sound of so many frames at 40 samples a second, where a hop is one frame. */
const hopPerFrame = (frames: number) => ({ ...soundOf(1, new Float64Array(frames)), rate: 40 })

/** The pauses of a change of a sound of so many frames at 40 samples a second, where a hop is one frame. */
async function pausesOf(frames: number, factor: number): Promise<number> {
  let pauses = 0
  await sped(hopPerFrame(frames), factor, () => {
    pauses++
  })
  return pauses
}

describe("the search for the place of a frame", () => {
  test.each([0.75, 1.6])("finds by %d what trying every place finds, where a block is one sample", async (factor) => {
    const samples = Array.from(
      { length: 2000 },
      (_, n) => 0.4 * Math.sin(n / 7) + 0.2 * Math.sin(n / 2.3) + (((n * 7919) % 101) - 50) / 512,
    )
    const made = await sped({ ...soundOf(1, samples), rate: 8000 }, factor)
    expect(made.samples).toEqual(searchedEverywhere(Float64Array.from(samples), factor))
  })
})

describe("the pieces a change of speed is made in", () => {
  // A piece is 32 hops, of the search and then of the new samples, so each has one pause less than it has pieces.
  test.each([
    [64, 0],
    [66, 2],
    [130, 4],
  ])("of %d frames halved have %d pauses, and none before the first", async (frames, pauses) => {
    expect(await pausesOf(frames, 2)).toBe(pauses)
  })

  test.each([
    ["throws", 1],
    ["rejects with", 1],
    ["throws", 2],
    ["rejects with", 2],
  ])("are stopped by what a pause %s at pause %d, which passes as it is", async (how, at) => {
    const thrown = new Error("Stop here.")
    let pauses = 0
    const stop = () => {
      if (++pauses === at) throw thrown
    }
    const pause = how === "throws" ? stop : async () => stop()
    expect(await failureOf(sped(hopPerFrame(66), 2, pause))).toBe(thrown)
    expect(pauses).toBe(at)
  })
})
