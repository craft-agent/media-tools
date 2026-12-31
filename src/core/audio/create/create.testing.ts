import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { performance } from "node:perf_hooks"
import { makeWritingPlace, namesIn } from "../../output/output.testing"
import { contextOf, makePlace, type Place } from "../../programs/programs.testing"
import { DEFAULT_LIMIT } from "../../result"
import { samplesOfWav } from "../../samples/samples.testing"
import { invoke, type ToolContext } from "../../tool"
import { audioCreate } from "../create"
import { soundOf, thrownBy } from "../edit/edit.testing"
import type { Sound } from "../edit/sound"
import { applied, type ApplyHow } from "./apply"
import { operationsOf } from "./operations"
import type { AudioCreateInput, AudioCreateOutput } from "./schemas"

/** The operations as a call lists them. */
export type Given = NonNullable<AudioCreateInput["operations"]>

/**
 * How the tests of `applied` have it run where a test says nothing else: no sound to join, and as many seams listed
 * as a result lists where a call gives no cap.
 */
export const NONE: ApplyHow = {
  joined: () => {
    throw new Error("Nothing is joined here.")
  },
  limit: DEFAULT_LIMIT,
}

/** A sound of one channel, 96 frames long: 0.002 seconds. */
export const mono = () => soundOf(1, new Float64Array(96).fill(0.25), ["FC"])

/** So many samples that rise from 0, each a number of its own. */
export const ramp = (length: number) => Array.from({ length }, (_, index) => index / 1024)

/** A fade with every field it needs. */
export const FADE = { op: "fade", unit: "samples", direction: "in", length: 4, curve: "linear" } as const

/** What `operationsOf` refuses operations with. */
export const refused = (given: Given) => thrownBy(() => operationsOf(given))

/** A call's operations applied to a sound. */
export const run = (sound: Sound, given: Given, how: Partial<ApplyHow> = {}) =>
  applied(sound, operationsOf(given), { ...NONE, ...how })

/** Samples of a call's own sound and of one that is joined to it, which floating point holds exactly. */
export const FIRST = [0.5, -0.5, 0.25, -0.25]
export const SECOND = [0.125, -0.125]

/** Where a test of the audio write runs: a working directory, its programs and an output directory. */
export type CreatePlace = Place & {
  /** The output directory, which is not there until a call makes it. */
  out: string
  /** The context of a call here, with what a test sets otherwise. */
  ctx(more?: Partial<ToolContext>): ToolContext
}

/** A place for a test of the audio write: a working directory with its programs, and an output directory. */
export function makeCreatePlace(): CreatePlace {
  const place = makePlace()
  const writing = makeWritingPlace()
  return {
    ...place,
    out: writing.out,
    ctx(more = {}) {
      const { options, runtime } = writing.ctx()
      const base = contextOf(place, [place.bin], options)
      return { ...base, runtime: { ...base.runtime!, version: runtime!.version }, ...more }
    },
    remove() {
      place.remove()
      writing.remove()
    },
  }
}

/** Calls the tool as an entry point does, for a WAV of floating point unless a test says otherwise. */
export function create(
  place: CreatePlace,
  args: Record<string, unknown>,
  ctx: ToolContext = place.ctx(),
): Promise<AudioCreateOutput> {
  return invoke(audioCreate, { format: "wav", stored: "floating", ...args }, ctx)
}

/** What the tool refuses or fails a call with. */
export function refusal(place: CreatePlace, args: Record<string, unknown>, ctx?: ToolContext): Promise<unknown> {
  return create(place, args, ctx).catch((error: unknown) => error)
}

/** What a call whose time passed before its file was written fails with. */
export const outOfTime = (seconds: number) => ({
  code: "upstream_error",
  message: `The call's time of ${seconds} seconds passed before the sound was written, so nothing was written.`,
  details: { reason: "time_limit", timeout_seconds: seconds },
})

/** A jump of the clock, in milliseconds, past any time a call has. */
const PAST_ANY_TIME_MS = 3_600_000

/** A clock that runs as the real one does until it is made to jump past any time a call has. */
export function jumpingClock(): { now: () => number; jump: () => void } {
  const real = performance.now.bind(performance)
  let skipped = 0
  return {
    now: () => real() + skipped,
    jump: () => {
      skipped = PAST_ANY_TIME_MS
    },
  }
}

/** Does `act` on the first turn of the loop that finds a spied function called, while a call is still running. */
export function onceCalled(spy: { mock: { calls: unknown[] } }, run: Promise<unknown>, act: () => void): void {
  let settled = false
  void run.finally(() => (settled = true))
  const look = () => {
    if (spy.mock.calls.length > 0) act()
    else if (!settled) setImmediate(look)
  }
  setImmediate(look)
}

/** The samples of a WAV file, as the package reads them. */
export function samplesAt(path: string): Promise<number[]> {
  return samplesOfWav(new Uint8Array(readFileSync(path)))
}

/** The folders of calls the output directory holds. */
export function folders(place: CreatePlace): string[] {
  const domain = join(place.out, "audio")
  return existsSync(domain) ? namesIn(domain) : []
}
