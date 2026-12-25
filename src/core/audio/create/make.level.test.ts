import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { performance } from "node:perf_hooks"
import { isAbortError } from "../../errors"
import * as gain from "../edit/gain"
import * as level from "../edit/level"
import { putWav } from "../read.testing"
import {
  create,
  folders,
  jumpingClock,
  makeCreatePlace,
  onceCalled,
  outOfTime,
  refusal,
  type CreatePlace,
} from "./create.testing"

/** The place a test runs in, with no program on its `PATH`. */
let place: CreatePlace

beforeEach(() => {
  place = makeCreatePlace()
})

afterEach(() => {
  mock.restore()
  place.remove()
})

/** Samples 32-bit floating point holds exactly, a tenth of a second of them at 8,000 a second. */
const SAMPLES = Array.from({ length: 800 }, (_, index) => (index - 400) / 1024)

/** A level to the sample peak. */
const TO_PEAK = { op: "level", measure: "peak", target: -1 } as const

describe("a level through the tool", () => {
  test("to a peak writes a file whose peak is the one the operation said", async () => {
    const path = putWav(place, SAMPLES, { floating: true })
    const result = await create(place, { path, operations: [TO_PEAK] })
    expect(result.operations[0]).toMatchObject({ measure_after: -1, reached: true })
    expect(result.files[0]!.peak.level).toBe(result.operations[0]!.measure_after!)
  })

  test("to a loudness under a ceiling that binds writes a file of the measures the operation said", async () => {
    // A second of a square wave with one sample far over it, so that its peak lies far over its loudness.
    const samples: number[] = Array.from({ length: 8000 }, (_, index) => (index % 4 < 2 ? 0.125 : -0.125))
    samples[4000] = 0.75
    const path = putWav(place, samples, { floating: true })
    const operations = [{ op: "level", measure: "loudness", target: -6, max_true_peak: -1 }]
    const result = await create(place, { path, operations })
    const ran = result.operations[0]!
    expect(ran).toMatchObject({ reached: false, limited_by: "max_true_peak" })
    expect(result.files[0]!.loudness.integrated).toBe(ran.measure_after!)
    expect(result.files[0]!.true_peak.level).toBe(ran.true_peak_after!)
    expect(ran.true_peak_after!).toBeLessThanOrEqual(-1)
  })

  test("is said in the note to give the sound of its step, which a call with none does not say", async () => {
    const path = putWav(place, SAMPLES, { floating: true })
    const said = "What a `level` gives of itself is of the sound as it was held at that step"
    const last = await create(place, { path, operations: [{ op: "reverse" }, TO_PEAK] })
    expect(last.note).toContain(said)
    const followed = await create(place, { path, operations: [TO_PEAK, { op: "reverse" }] })
    expect(followed.note).toContain(said)
    const reversed = await create(place, { path, operations: [{ op: "reverse" }] })
    expect(reversed.note).not.toContain(said)
  })
})

describe("a level of a sound of more than one piece", () => {
  const put = () => putWav(place, new Array<number>(300_000).fill(0.5), { floating: true })

  test("stops where the call's time passes inside it, and writes nothing", async () => {
    const path = put()
    const real = level.leveled
    const clock = jumpingClock()
    spyOn(performance, "now").mockImplementation(clock.now)
    spyOn(level, "leveled").mockImplementation((...args) => {
      clock.jump()
      return real(...args)
    })
    const gained = spyOn(gain, "gained")
    expect(await refusal(place, { path, operations: [TO_PEAK] })).toMatchObject(outOfTime(300))
    expect(level.leveled).toHaveBeenCalledTimes(1)
    expect(gained).not.toHaveBeenCalled()
    expect(folders(place)).toEqual([])
  })

  test("stops where the call is cancelled inside it, gives its cancellation and writes nothing", async () => {
    const path = put()
    const cancelled = new AbortController()
    const leveled = spyOn(level, "leveled")
    const gained = spyOn(gain, "gained")
    const run = refusal(place, { path, operations: [TO_PEAK] }, place.ctx({ signal: cancelled.signal }))
    onceCalled(leveled, run, () => cancelled.abort())
    expect(isAbortError(await run)).toBe(true)
    expect(leveled).toHaveBeenCalledTimes(1)
    expect(gained).not.toHaveBeenCalled()
    expect(folders(place)).toEqual([])
  })
})
