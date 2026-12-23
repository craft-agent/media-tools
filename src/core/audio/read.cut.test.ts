import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { makePlace, type Place } from "../programs/programs.testing"
import { MAX_EXCERPT_LENGTH, MAX_RESULT_BYTES } from "../result"
import { fakeFfmpeg, fakeProbe, putFlac, putWav, read, soundSection, writes } from "./read.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => place.remove())

/** 120 samples at full scale, each with a silent sample after it: 120 runs, and 119 stretches between them. */
const COMB = Array.from({ length: 240 }, (_, at) => (at % 2 === 0 ? 1 : 0))

describe("a limit", () => {
  test("caps the runs and the stretches, and counts what it left out", async () => {
    const result = await read(place, { path: putWav(place, COMB), min_silence: 0.0001, limit: 3 })
    expect(result.full_scale).toMatchObject({ samples: 120, runs: 120 })
    expect(result.full_scale!.list.map((run) => run.start)).toEqual([0, 2, 4])
    expect(result.silence!.inside).toMatchObject({ count: 119 })
    expect(result.silence!.inside!.list.map((stretch) => stretch.start)).toEqual([1, 3, 5])
    expect(result.cut).toEqual({ "full_scale.list": 117, "silence.inside.list": 116 })
  })

  test("is 50 where the call gives none", async () => {
    const result = await read(place, { path: putWav(place, COMB), min_silence: 0.0001 })
    expect([result.full_scale!.list.length, result.silence!.inside!.list.length]).toEqual([50, 50])
    expect(result.cut).toEqual({ "full_scale.list": 70, "silence.inside.list": 69 })
  })

  test("leaves no cut where everything is listed", async () => {
    const result = await read(place, { path: putWav(place, COMB), min_silence: 0.0001, limit: 200 })
    expect([result.full_scale!.list.length, result.silence!.inside!.list.length]).toEqual([120, 119])
    expect(result.cut).toBeUndefined()
  })

  test("caps what the programs said", async () => {
    fakeProbe(place)
    const says = 'echo "one" >&2; echo "two" >&2; echo "three" >&2'
    fakeFfmpeg(place, `${writes(place, [0.5], { rate: 8000, channels: 1 })}; ${says}`)
    const result = await read(place, { path: putFlac(place), limit: 2 })
    expect([result.reported, result.cut]).toEqual([["one", "two"], { reported: 1 }])
  })

  test("counts under one name what the limit and the bytes of a result each left out", async () => {
    // 240 lines of two bytes a character: 40 are past the limit, and 200 are more than a result holds.
    const line = "é".repeat(MAX_EXCERPT_LENGTH - 4)
    const lines = `i=0; while [ $i -lt 240 ]; do echo "\${i}${line}" >&2; i=$((i+1)); done`
    fakeProbe(place)
    fakeFfmpeg(place, `${writes(place, [0.5], { rate: 8000, channels: 1 })}; ${lines}`)
    const result = await read(place, { path: putFlac(place), limit: 200 })
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(MAX_RESULT_BYTES)
    expect(result.reported.length).toBeLessThan(200)
    expect(result.cut).toEqual({ reported: 240 - result.reported.length })
  })

  test("caps what was said of a sound that was not read", async () => {
    fakeProbe(place)
    fakeFfmpeg(place, 'echo "one" >&2; echo "two" >&2; exit 1')
    const result = await read(place, { path: putFlac(place), limit: 1 })
    expect([result.reported, result.cut]).toEqual([["one"], { reported: 1 }])
  })
})

test("a result over its bytes loses what the programs said first", async () => {
  // Of two bytes each, so that 200 lines and both lists are more than a result holds.
  const line = "é".repeat(MAX_EXCERPT_LENGTH - 4)
  const lines = `i=0; while [ $i -lt 200 ]; do echo "\${i}${line}" >&2; i=$((i+1)); done`
  const many = Array.from({ length: 1000 }, (_, at) => (at % 2 === 0 ? 1 : 0))
  const eight = many.flatMap((sample) => new Array<number>(8).fill(sample))
  fakeProbe(place, [soundSection(0, { channels: 8, channel_layout: "7.1" })])
  fakeFfmpeg(place, `${writes(place, eight, { rate: 8000, channels: 8 })}; ${lines}`)
  const result = await read(place, { path: putFlac(place), min_silence: 0.0001, limit: 200 })
  expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(MAX_RESULT_BYTES)
  expect([result.full_scale!.list.length, result.silence!.inside!.list.length]).toEqual([200, 200])
  expect(result.reported.length).toBeLessThan(200)
  expect(result.cut!.reported).toBe(200 - result.reported.length)
})
