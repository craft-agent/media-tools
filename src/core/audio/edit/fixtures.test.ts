import { describe, expect, test } from "bun:test"
import { Buffer } from "node:buffer"
import { readFileSync } from "node:fs"
import { sha256 } from "../../output/output.testing"
import type { ChannelName } from "../layouts"
import type { Curve } from "./curves"
import { faded } from "./fade"
import { gained } from "./gain"
import { looped, type Loop, type Seam } from "./loop"
import { matrixed, type Matrix } from "./matrices"
import { appended, padded, ranged, reversed } from "./moves"
import { pitched, rated } from "./resample"
import { framesOf, meanSquareOf, type Sound } from "./sound"
import { sped } from "./speed"

/** A sound of `fixtures/sounds/`, as `fixtures/cases.json` describes it. */
type KeptSound = { rate: number; channels: number; names?: ChannelName[]; frames: number }

/** An operation of a case, with its arguments in frames. */
type KeptStep = {
  op: "range" | "pad" | "fade" | "gain" | "reverse" | "matrix" | "append" | "rate" | "pitch" | "speed" | "loop"
  args: Record<string, unknown>
}

/** A case of `fixtures/cases.json`: an operation on a kept sound, or several in their order, and what it must give. */
type KeptCase = {
  name: string
  op: KeptStep["op"] | "chain"
  source: string
  /** The arguments of the operation; for `chain`, its `steps`. */
  args: Record<string, unknown>
  channels: number
  names?: ChannelName[]
  frames: number
  /** The rate the sound is left at, where that is not its source's. */
  rate?: number
  /** How far a sample may lie from the kept one, in parts in two to the power of 52 of it; 0 where it is that number. */
  within: number
  /** For a change of channels: the mean of the squares of the sound before it and after it. */
  mean_squares?: [number, number]
  /** The SHA-256 of the result's samples as they would be kept, where they are not. */
  sha256?: string
  /** For a loop: how many seams it has, the largest step across any, and each of them. */
  seams?: { count: number; largest_step?: number; list: Seam[] }
}

/** One part in two to the power of 52. */
const PART = 2.220446049250313e-16

/** The bytes a kept sample takes. */
const SAMPLE_BYTES = Float64Array.BYTES_PER_ELEMENT

/** Where the kept sounds and cases are. */
const FIXTURES = new URL("./fixtures/", import.meta.url)

/** The sounds and the cases, as the script wrote them. */
const kept: { sounds: Record<string, KeptSound>; cases: KeptCase[] } = JSON.parse(
  readFileSync(new URL("cases.json", FIXTURES), "utf8"),
)

/** The samples of a kept file: 64-bit floats with the smallest byte first. */
function keptFloats(path: string): Float64Array {
  const bytes = new Uint8Array(readFileSync(new URL(path, FIXTURES)))
  const view = new DataView(bytes.buffer)
  return Float64Array.from({ length: bytes.length / SAMPLE_BYTES }, (_, index) =>
    view.getFloat64(index * SAMPLE_BYTES, true),
  )
}

/** A kept sound, read anew each time: an operation may use up the one it is handed. */
function keptSound(name: string): Sound {
  const { rate, channels, names } = kept.sounds[name]!
  return { rate, channels, ...(names ? { names } : {}), samples: keptFloats(`sounds/${name}.f64`) }
}

/** What one operation gives of a sound. */
function change(sound: Sound, { op, args }: KeptStep): Sound | Promise<Sound> {
  switch (op) {
    case "range":
      return ranged(sound, args as { start: number; end?: number })
    case "pad":
      return padded(sound, args as { before: number; after: number })
    case "fade":
      return faded(sound, args as { direction: "in" | "out"; frames: number; curve: Curve })
    case "gain":
      return gained(sound, args.decibels as number)
    case "reverse":
      return reversed(sound)
    case "matrix":
      return matrixed(sound, args.matrix as Matrix)
    case "append":
      return appended(sound, keptSound(args.next as string), args.gap as number)
    case "rate":
      return rated(sound, args.sample_rate as number)
    case "pitch":
      return pitched(sound, args.semitones as number)
    case "speed":
      return sped(sound, args.factor as number)
    case "loop":
      return looped(sound, args as Loop, Infinity).sound
  }
}

/** What a case gives of its sound: its operation, or each of its steps on what the one before it left. */
async function run({ op, source, args }: KeptCase): Promise<Sound> {
  const steps = op === "chain" ? (args.steps as KeptStep[]) : [{ op, args }]
  let sound = keptSound(source)
  for (const step of steps) sound = await change(sound, step)
  return sound
}

/** The place of the first sample that is not the kept one, or not as near it as the case allows; -1 where each is. */
function firstApart(given: Float64Array, wanted: Float64Array, within: number): number {
  if (given.length !== wanted.length) return Math.min(given.length, wanted.length)
  for (let index = 0; index < wanted.length; index++) {
    const apart = Math.abs(given[index]! - wanted[index]!)
    const near =
      within === 0 ? Object.is(given[index], wanted[index]) : apart <= within * PART * Math.abs(wanted[index]!)
    if (!near) return index
  }
  return -1
}

/** The SHA-256 of samples as a file of them holds them: 64-bit floats with the smallest byte first. */
function hashOf(samples: Float64Array): string {
  const bytes = Buffer.alloc(samples.length * SAMPLE_BYTES)
  samples.forEach((sample, index) => bytes.writeDoubleLE(sample, index * SAMPLE_BYTES))
  return sha256(bytes)
}

/** Every case by its name. */
const CASES = kept.cases.map((each) => [each.name, each] as const)

describe("the operations on a sound, against a second reading of the conventions", () => {
  test("are held to 126 cases of 23 sounds", () => {
    expect([CASES.length, Object.keys(kept.sounds).length]).toEqual([126, 23])
    for (const [name, sound] of Object.entries(kept.sounds)) {
      expect([name, framesOf(keptSound(name))]).toEqual([name, sound.frames])
    }
  })

  test("are held to the kept number itself but where a gain is no whole power of ten", () => {
    const loose = kept.cases.filter((each) => each.within > 0).map((each) => each.name)
    expect(loose).toEqual([
      "gain-six",
      "gain-down-half",
      "gain-down-far",
      "gain-up",
      "gain-fine",
      "chain-one-way",
      "chain-other-way",
    ])
  })

  test.each(CASES)("give the kept sound: %s", async (_, each) => {
    const given = await run(each)
    const { rate } = kept.sounds[each.source]!
    expect([given.rate, given.channels, given.names, framesOf(given)]).toEqual([
      each.rate ?? rate,
      each.channels,
      each.names,
      each.frames,
    ])
    if (each.sha256 === undefined) {
      expect(firstApart(given.samples, keptFloats(`expected/${each.name}.f64`), each.within)).toBe(-1)
    } else expect(hashOf(given.samples)).toBe(each.sha256)
  })

  test.each(CASES.filter(([, each]) => each.seams !== undefined))("give the seams of a loop: %s", (_, each) => {
    const { seams, largest_step, list } = looped(keptSound(each.source), each.args as Loop, Infinity)
    expect({ count: seams, ...(largest_step === undefined ? {} : { largest_step }), list }).toStrictEqual(each.seams!)
  })

  test.each(CASES.filter(([, each]) => each.mean_squares !== undefined))(
    "give the mean of the squares before and after: %s",
    async (_, each) => {
      const given = [meanSquareOf(keptSound(each.source)), meanSquareOf(await run(each))]
      expect(given.map((value, index) => Object.is(value, each.mean_squares![index]))).toEqual([true, true])
    },
  )

  test("are held to two sounds of one length for the same operations in two orders", () => {
    const [one, other] = ["chain-one-way", "chain-other-way"].map((name) => {
      const steps = kept.cases.find((each) => each.name === name)!.args.steps as KeptStep[]
      return { steps: steps.map((step) => JSON.stringify(step)), samples: keptFloats(`expected/${name}.f64`) }
    })
    expect(other!.steps).not.toEqual(one!.steps)
    expect([...other!.steps].sort()).toEqual([...one!.steps].sort())
    expect(other!.samples).toHaveLength(one!.samples.length)
    expect(firstApart(one!.samples, other!.samples, 0)).toBeGreaterThanOrEqual(0)
  })
})
