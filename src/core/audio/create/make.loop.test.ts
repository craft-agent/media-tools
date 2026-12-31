import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { putWav } from "../read.testing"
import { looped } from "../edit/loop"
import { create, makeCreatePlace, samplesAt, type CreatePlace } from "./create.testing"
import { OPERATIONS_SEAMS } from "./schemas"

/** The place a test runs in, with no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => place.remove())

/** Samples 32-bit floating point holds exactly, a tenth of a second of them at 8,000 a second. */
const SAMPLES = Array.from({ length: 800 }, (_, index) => (index - 400) / 1024)

/** Writes a WAV of floating point into the working directory, and gives its path. */
const put = (samples: number[] = SAMPLES) => putWav(place, samples, { floating: true })

describe("a loop through the tool", () => {
  test("writes what `looped` gives, and says its seams", async () => {
    const operations = [{ op: "loop", unit: "samples", length: 2000, crossfade: 80, curve: "half_cosine" }]
    const result = await create(place, { path: put(), operations })
    const sound = { rate: 8000, channels: 1, samples: Float64Array.from(SAMPLES) }
    const made = looped(sound, { frames: 2000, crossfade: 80, curve: "half_cosine" }, 50)
    expect(await samplesAt(result.files[0]!.path)).toEqual(Array.from(made.sound.samples, Math.fround))
    expect(result.operations[0]!.seams).toEqual({
      count: 2,
      largest_step: made.largest_step!,
      list: made.list.map(({ start, end, largest_step }) => ({ start_sample: start, end_sample: end, largest_step })),
    })
    expect(result.cut).toBeUndefined()
  })

  test("counts in `cut` the seams past the limit, of every loop", async () => {
    const operations = [
      { op: "loop", unit: "samples", length: 240 },
      { op: "range", unit: "samples", end: 4 },
      { op: "loop", unit: "samples", length: 220 },
    ]
    const result = await create(place, { path: put([0.5, -0.5, 0.25, -0.25]), operations })
    expect([0, 2].map((at) => result.operations[at]!.seams)).toMatchObject([{ count: 59 }, { count: 54 }])
    expect([0, 2].map((at) => result.operations[at]!.seams!.list.length)).toEqual([50, 50])
    expect(result.cut).toEqual({ [OPERATIONS_SEAMS]: 13 })
  })
})

/** So many loops of a sound of two samples, each crossfaded by half of what it takes, to a sample past 51 periods. */
function farLoops(count: number) {
  let frames = 2
  return Array.from({ length: count }, () => {
    const crossfade = Math.floor(frames / 2)
    frames = 51 * (frames - crossfade) + 1
    return { op: "loop", unit: "samples", length: frames, crossfade, curve: "half_cosine" }
  })
}

/** A loop that cuts a sound back to two samples, and has no seam. */
const BACK = { op: "loop", unit: "samples", length: 2 }

describe("the seams of sixteen loops", () => {
  test("are listed up to the limit for each, with what was left out counted", async () => {
    // A sixth loop in a row of this kind would pass what a tool writes, so the sound is cut back between them.
    const operations = [...farLoops(5), BACK, ...farLoops(5), BACK, ...farLoops(4)]
    const result = await create(place, { path: put([0.1, -0.2]), operations })
    const seams = result.operations.map((ran) => ran.seams!)
    expect(seams.map(({ count }) => count)).toEqual(operations.map((loop) => (loop === BACK ? 0 : 51)))
    expect(seams.map(({ list }) => list.length)).toEqual(operations.map((loop) => (loop === BACK ? 0 : 50)))
    expect(result.cut).toEqual({ [OPERATIONS_SEAMS]: 14 })
  })
})

describe("a change of speed through the tool", () => {
  test("halves the samples of the file with a factor of 2", async () => {
    const result = await create(place, { path: put(), operations: [{ op: "speed", factor: 2 }] })
    expect(result.files[0]!.stream.sample_rate).toBe(8000)
    expect(result.files[0]!.samples.decoded).toBe(400)
    expect(result.operations[0]).toMatchObject({ method: "wsola", samples: 400 })
  })
})
