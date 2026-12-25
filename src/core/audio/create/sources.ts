import { ToolError, isToolError } from "../../errors"
import { KIND_NAMES, listKinds, type Kind } from "../../file/kinds"
import { sourceOf } from "../../file/source"
import { readHead, tellKind } from "../../file/tell"
import { openJudged, type JudgedFile } from "../../judged"
import type { ReadableContext } from "../../readable"
import { reportedDetails, type TimeLimit } from "../../result"
import { refuseLongWritten } from "../../samples/limits"
import { readWavHeader } from "../../samples/wav"
import { framesOf, roomFor, type Sound } from "../edit/sound"
import { hearSound, type HearHow, type Heard, type OpenedSound, type Taker, type Told } from "../hear"
import { AUDIO_KINDS, isSound } from "../schemas"
import { secondsOf } from "../shaped"
import { pickStream } from "../stream"
import { atOperation } from "./apply"
import { outOfTime } from "./call-time"
import type { Operation } from "./operations"
import type { AudioCreateOutput } from "./schemas"

/** A read of a sound that gave no stream. */
type Unheard = Extract<Heard<Taker>, { stream?: undefined }>

/**
 * A sound a call reads: its path, the stream the call asks of it, and for one an `append` joins the place of that
 * operation, counted from 1.
 */
export type AskedSound = { path: string; stream?: number; place?: number }

/** The sounds a call reads, in the order the result gives them: the call's own, then the one each `append` joins. */
export function askedSounds(path: string, stream: number | undefined, operations: readonly Operation[]): AskedSound[] {
  const asked = (path: string, stream: number | undefined): AskedSound => ({
    path,
    ...(stream === undefined ? {} : { stream }),
  })
  return [
    asked(path, stream),
    ...operations.flatMap((operation, index) =>
      operation.op === "append" ? [{ ...asked(operation.path, operation.stream), place: index + 1 }] : [],
    ),
  ]
}

/**
 * What is thrown for a sound a call asks for, of what was thrown of it: for one an `append` joins, a refusal is said
 * with the place and the name of that operation. A mistake of the tool, and what is no refusal, stay as they are.
 */
export function refusedOf({ place }: AskedSound, error: unknown): unknown {
  if (place === undefined || !isToolError(error) || error.code === "internal_error") return error
  return atOperation(place, "append", error)
}

/** The refusal of a file of a kind no sound is written from. */
function unwritable(kind: Kind): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file is ${KIND_NAMES[kind]}, and a sound is written from ${listKinds(AUDIO_KINDS, "or")} alone.`,
    { details: { kind } },
  )
}

/**
 * Opens the sources of a call, each as a call may read it, and tells each one's kind from its bytes: a file that
 * holds no sound is refused, and a refusal of a sound an `append` joins says which operation it is of. Every file is
 * closed when `use` has settled.
 */
export async function withAudioSources<Result>(
  asked: readonly AskedSound[],
  ctx: ReadableContext,
  use: (opened: OpenedSound[]) => Promise<Result>,
): Promise<Result> {
  const files: JudgedFile[] = []
  try {
    const opened: OpenedSound[] = []
    for (const sound of asked) {
      try {
        const file = await openJudged(sound.path, ctx)
        files.push(file)
        const source = sourceOf(file)
        const kind = await tellKind(source, await readHead(source))
        if (!isSound(kind)) throw unwritable(kind)
        opened.push({ file, source, kind })
      } catch (error) {
        throw refusedOf(sound, error)
      }
    }
    return await use(opened)
  } finally {
    await Promise.all(files.map((file) => file.close()))
  }
}

/** The refusal of a sound of no sample. */
function noSample(): ToolError {
  return new ToolError("invalid_argument", "The sound holds no sample, so there is nothing to write.")
}

/**
 * Whether reading a source takes the programs: false for a WAV the package reads itself. Such a WAV is refused by
 * its header, before any of its samples is read, where `stream`, the one the call asks of it, is not its one sound
 * stream, where it holds no sample and where it holds more samples than a tool holds.
 */
export async function needsDecoder(
  opened: OpenedSound,
  stream: number | undefined,
  signal?: AbortSignal,
): Promise<boolean> {
  if (opened.kind !== "wav") return true
  const header = await readWavHeader(opened.source, signal)
  if ("coding" in header) return true
  pickStream([{ index: 0, type: "audio" }], stream)
  if (header.frames === 0) throw noSample()
  refuseLongWritten(header.frames * header.channels)
  return false
}

/** What takes the samples of a sound as they are read and gives the sound a tool holds. */
export function collectorOf(told: Told): Taker & { done(): Sound } {
  const { rate, channels, names, frames } = told
  const soundOf = (samples: Float64Array): Sound => {
    if (samples.length === 0) throw noSample()
    return { rate, channels, ...(names === undefined ? {} : { names }), samples }
  }

  if (frames !== undefined) {
    refuseLongWritten(frames * channels)
    const samples = roomFor(frames * channels)
    let at = 0
    return {
      take(piece) {
        samples.set(piece, at)
        at += piece.length
      },
      done: () => soundOf(samples),
    }
  }

  const pieces: Float64Array[] = []
  let count = 0
  return {
    take(piece) {
      refuseLongWritten(count + piece.length)
      // A reader writes its piece again for the next one.
      const kept = roomFor(piece.length)
      kept.set(piece)
      pieces.push(kept)
      count += piece.length
    },
    done() {
      const samples = roomFor(count)
      let at = 0
      // Taken from the end of the list turned around, so that each piece is let go once it is copied.
      pieces.reverse()
      for (let piece = pieces.pop(); piece !== undefined; piece = pieces.pop()) {
        samples.set(piece, at)
        at += piece.length
      }
      return soundOf(samples)
    },
  }
}

/** What a result says of a source. */
export type SourceSaid = AudioCreateOutput["sources"][number]

/** The failure of a call one of whose sounds gave no samples, as the read of it says why. */
function unheard({ failed, notRun, reported }: Unheard, time: TimeLimit): ToolError {
  const unread = "The sound's samples could not be read, so nothing was written."
  const [tried] = failed
  if (tried !== undefined) {
    const { reason, program, detail } = tried
    return new ToolError("upstream_error", `${unread} ${detail}`, {
      details: { reason, ...(program === undefined ? {} : { program }), ...reportedDetails(reported) },
    })
  }
  // A read that gave no stream and was not tried and failed says what was not run.
  const { detail, reason, program, lacks } = notRun[0]!
  if (reason === "time_limit") return outOfTime(time)
  return new ToolError("not_found", `${unread} ${detail}`, {
    details: { reason, ...(program === undefined ? {} : { program }), ...(lacks === undefined ? {} : { lacks }) },
  })
}

/**
 * Reads a source whole into a sound a tool holds, with what a result says of it. One that could not be read fails
 * the call.
 */
export async function heldSound(opened: OpenedSound, how: HearHow): Promise<{ sound: Sound; said: SourceSaid }> {
  const heard = await hearSound(opened, how, collectorOf)
  if (heard.stream === undefined) throw unheard(heard, how.time)
  const sound = heard.taker.done()
  const samples = framesOf(sound)
  const { file, kind } = opened
  const said: SourceSaid = {
    path: file.path,
    kind,
    size_bytes: file.size,
    stream: heard.stream,
    samples,
    seconds: secondsOf(samples, sound.rate),
    reported: heard.reported,
  }
  return { sound, said }
}
