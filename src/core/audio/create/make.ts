import { ToolError } from "../../errors"
import { sourceOfBytes } from "../../file/source"
import { tellKind } from "../../file/tell"
import { notDoneOf, writeRecorded, type Recording } from "../../output/record"
import { createPrograms } from "../../programs/call"
import type { SourceRef } from "../../record/form"
import {
  CALL_TIMEOUT_MS,
  DEFAULT_LIMIT,
  REPORT_VERSION,
  capped,
  fitResult,
  ranOutOfTime,
  startTimeLimit,
  type Cut,
  type TimeLimit,
} from "../../result"
import { writtenWav } from "../../samples/wav/write"
import type { ToolContext } from "../../tool"
import { refuseCutOff } from "../cutoff"
import type { Sound } from "../edit/sound"
import { toldOfWav, type OpenedSound } from "../hear"
import { maskOfChannels } from "../layouts"
import { metersOf, type Metered } from "../meters"
import { isSound, type AudioKind, type AudioStream } from "../schemas"
import { applied } from "./apply"
import { goOn, goOnAfterTurn, outOfTime } from "./call-time"
import { encodingOf, storeOf, type Encoding } from "./encoding"
import { factsOf, recordedFacts, type FileFacts } from "./measured"
import { operationsOf, type Operation } from "./operations"
import {
  CREATE_ID,
  DEFAULT_NAME,
  EXTENSIONS,
  FILE_FULL_SCALE,
  OPERATIONS_SEAMS,
  SOURCES_REPORTED,
  noteOf,
  type AudioCreateInput,
  type AudioCreateOutput,
} from "./schemas"
import { askedSounds, heldSound, refusedOf, withAudioSources, type AskedSound, type SourceSaid } from "./sources"

/** What a call is carried out by: its arguments, what it asks for as executed, its context and its time. */
type Call = {
  args: AudioCreateInput
  asked: AskedSound[]
  operations: Operation[]
  encoding: Encoding
  ctx: ToolContext
  time: TimeLimit
}

/** A WAV that was read back: its bytes for the file, what a result gives of it, and what the meters gave. */
type MadeFile = { content: AsyncIterable<Uint8Array>; facts: FileFacts; metered: Metered }

/** What a written WAV is, told from the bytes before its samples, which its content gives first. */
async function kindOf(content: AsyncIterable<Uint8Array>): Promise<AudioKind> {
  for await (const start of content) {
    const kind = await tellKind(sourceOfBytes(start))
    if (isSound(kind)) return kind
    break
  }
  throw new ToolError("internal_error", "A WAV the package wrote is not told as a sound from its first bytes.")
}

/** The WAV of a sound, with what was taken of it from the samples as they were read back. */
async function wavFile(sound: Sound, encoding: Encoding, time: TimeLimit): Promise<MadeFile> {
  const { rate, channels, names, samples } = sound
  let back: { stream: AudioStream; meters: ReturnType<typeof metersOf> } | undefined
  const { content } = await writtenWav(
    { rate, channels, mask: maskOfChannels(names), samples },
    storeOf(encoding),
    time.signal,
    (header) => {
      const { told, stream } = toldOfWav(header)
      const meters = metersOf(told, { args: {}, limit: DEFAULT_LIMIT, store: told.store, weights: told.weights })
      back = { stream, meters }
      return meters.take
    },
  )
  // A WAV that was read back had its header read, on which the meters were made.
  const { stream, meters } = back!
  const metered = meters.done()
  return { content, facts: factsOf(await kindOf(content), stream, encoding, metered), metered }
}

/** The operations as a record states them: as executed, with each `append`'s source in the place of its path. */
function statedOperations(operations: readonly Operation[], sources: readonly Readonly<SourceRef>[]) {
  let joined = 0
  return operations.map((operation) =>
    operation.op === "append" ? { ...operation, path: sources[++joined]! } : operation,
  )
}

/** Reads the sources, applies the operations, writes the file and its record, and gives the result. */
async function writeSound(recording: Recording, opened: OpenedSound[], call: Call): Promise<AudioCreateOutput> {
  const { args, asked, operations, encoding, ctx, time } = call
  const programs = createPrograms({ ...ctx, signal: time.signal })
  /** What the recording and the result say of each source, at its place among the sources of the call. */
  const refs: Readonly<SourceRef>[] = []
  const said: SourceSaid[] = []

  /**
   * Takes the source at `index` among the sources of the call, and reads it whole. What that throws of a sound an
   * `append` joins says which operation it is of.
   */
  const take = async (index: number): Promise<Sound> => {
    const one = opened[index]!
    const sound = asked[index]!
    try {
      refs[index] = await recording.source(one.file, time.signal)
      const held = await heldSound(one, { stream: sound.stream, time, programs })
      said[index] = held.said
      return held.sound
    } catch (error) {
      throw refusedOf(sound, error)
    }
  }

  const joined = async (place: number) => {
    const source = asked.findIndex((one) => one.place === place)
    return { sound: await take(source), source }
  }

  const { sound, ran, left } = await applied(await take(0), operations, {
    joined,
    before: () => goOnAfterTurn(time),
    pause: () => goOnAfterTurn(time),
    limit: DEFAULT_LIMIT,
  })
  goOn(time)
  if (encoding.stored === "whole") refuseCutOff(sound.samples, encoding.bits)
  const { content, facts, metered } = await wavFile(sound, encoding, time)

  goOn(time)
  const name = args.name ?? DEFAULT_NAME
  const fileName = `${name}.${EXTENSIONS[encoding.format]}`
  await recording.write(fileName, content)
  const { files, ...recorded } = await recording.finish({
    arguments: {
      path: refs[0]!,
      ...(args.stream === undefined ? {} : { stream: args.stream }),
      operations: statedOperations(operations, refs),
      ...encoding,
      name,
    },
    programs: programs.used(),
    measures: { [fileName]: recordedFacts(facts) },
    not_run: metered.notRun.map(notDoneOf),
  })

  const counts: Cut = {}
  const sources = said.map((source) => ({
    ...source,
    reported: capped(source.reported, DEFAULT_LIMIT, SOURCES_REPORTED, counts),
  }))
  const runs = metered.left["full_scale.list"]
  if (runs !== undefined) counts[FILE_FULL_SCALE] = runs
  if (left > 0) counts[OPERATIONS_SEAMS] = left
  const result: AudioCreateOutput = {
    report_version: REPORT_VERSION,
    sources,
    operations: ran,
    ...recorded,
    files: files.map((file) => ({ ...file, ...facts })),
    programs: programs.used(),
    failed: [],
    not_run: metered.notRun,
    cut: counts,
    note: noteOf(
      encoding.stored,
      sources.some(({ stream }) => stream.decoded_by === "ffmpeg"),
      ran.some(({ op }) => op === "level"),
    ),
  }
  fitResult(
    result,
    [
      ...sources.map(({ reported }) => ({ name: SOURCES_REPORTED, entries: reported, excerpts: true as const })),
      { name: FILE_FULL_SCALE, entries: facts.full_scale.list },
      ...ran.flatMap(({ seams }) => (seams === undefined ? [] : [{ name: OPERATIONS_SEAMS, entries: seams.list }])),
    ],
    counts,
  )
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * Writes one new sound from one or several. Operations and an encoding that cannot be executed are refused before
 * anything is opened. The call's time runs from before a source is opened, and a call whose time passes before its
 * file is written fails and writes nothing. A call that was cancelled gives its cancellation.
 */
export async function createAudio(
  args: AudioCreateInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<AudioCreateOutput> {
  const operations = operationsOf(args.operations)
  const encoding = encodingOf(args)
  const asked = askedSounds(args.path, args.stream, operations)
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    return await withAudioSources(asked, ctx, (opened) =>
      writeRecorded(CREATE_ID, ctx, async (recording) => {
        try {
          return await writeSound(recording, opened, { args, asked, operations, encoding, ctx, time })
        } catch (error) {
          // A stop by the time's own signal is no cancellation of the call, and never leaves the writing as one.
          throw ranOutOfTime(error, time) ? outOfTime(time) : error
        }
      }),
    )
  } finally {
    time.end()
  }
}
