import { describe, expect, test } from "bun:test"
import { soundOf } from "../edit/edit.testing"
import { faded } from "../edit/fade"
import { gained } from "../edit/gain"
import { matrixed } from "../edit/matrices"
import { appended, padded, ranged, reversed } from "../edit/moves"
import { ramp, run, type Given } from "./create.testing"

/** A sound of one channel, 96 frames long: 0.002 seconds. */
const mono = () => soundOf(1, ramp(96), ["FC"])

describe("operations applied in their order", () => {
  const source = () => soundOf(1, [0.125, 0.25, 0.375, 0.5])
  const pad = { op: "pad", unit: "samples", before: 1 } as const

  test.each<[given: Given, samples: number[]]>([
    [
      [{ op: "reverse" }, pad],
      [0, 0.5, 0.375, 0.25, 0.125],
    ],
    [
      [pad, { op: "reverse" }],
      [0.5, 0.375, 0.25, 0.125, 0],
    ],
  ])("give the sound that order says: %j", async (given, samples) => {
    const made = await run(source(), given)
    expect([...made.sound.samples]).toEqual(samples)
  })

  test("give the sound the edits give when called one after another", async () => {
    const stereo = () => soundOf(2, ramp(40), ["FL", "FR"])
    const next = () => soundOf(1, ramp(6))
    const made = await run(
      stereo(),
      [
        { op: "range", unit: "samples", start: 2, end: 18 },
        { op: "pad", unit: "samples", before: 3, after: 1 },
        { op: "fade", unit: "samples", direction: "in", length: 8, curve: "quarter_sine" },
        { op: "gain", decibels: -3 },
        { op: "reverse" },
        { op: "channels", matrix: "mean" },
        { op: "append", path: "b.wav", unit: "samples", gap: 2 },
      ],
      { joined: () => ({ sound: next(), source: 1 }) },
    )
    const cut = padded(ranged(stereo(), { start: 2, end: 18 }), { before: 3, after: 1 })
    const loud = gained(faded(cut, { direction: "in", frames: 8, curve: "quarter_sine" }), -3)
    expect(made.sound).toEqual(appended(matrixed(reversed(loud), "mean"), next(), 2))
  })
})

describe("a joining", () => {
  test("is asked for once with its place, when its turn comes, and names the source it was given", async () => {
    const events: string[] = []
    const made = await run(
      mono(),
      [{ op: "reverse" }, { op: "append", path: "b.wav" }, { op: "append", path: "c.wav" }],
      {
        before: async (place) => {
          events.push(`before ${place}`)
        },
        joined: async (place) => {
          events.push(`joined ${place}`)
          return { sound: soundOf(1, [0.5]), source: place + 3 }
        },
      },
    )
    expect(events).toEqual(["before 1", "before 2", "joined 2", "before 3", "joined 3"])
    expect(made.ran.map(({ source }) => source)).toEqual([undefined, 5, 6])
  })
})
