import { setImmediate } from "node:timers/promises"
import { ToolError } from "../../errors"
import { KIND_NAMES, listKinds, type Kind } from "../../file/kinds"
import { sourceOf, sourceOfBytes, type ByteSource } from "../../file/source"
import { readHead, tellKind } from "../../file/tell"
import { openJudged, type JudgedFile } from "../../judged"
import { writeRecorded, type Recording } from "../../output/record"
import type { WrittenFile } from "../../output/writer"
import { refuseLargeFile } from "../../pixels/limits"
import type { WrittenColor } from "../../pixels/png/layout"
import type { Rgba } from "../../pixels/rgba"
import { writePng, type WrittenPng } from "../../pixels/write"
import { createPrograms, type Programs } from "../../programs/call"
import type { ReadableContext } from "../../readable"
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
import type { ToolContext } from "../../tool"
import { measureAlpha } from "../alpha"
import { WHY_NOT, isImageKind } from "../kinds"
import { keyColorsOf } from "../measures"
import { readImagePixels, type ImagePixelsRead } from "../pixels"
import { IMAGE_KINDS, type ImageKind, type ImagePixels } from "../schemas"
import { sizeAnswer } from "../thresholds"
import { applied } from "./apply"
import { operationsOf, type Operation } from "./operations"
import {
  CREATED_FROM_DECODER_NOTE,
  CREATED_NOTE,
  CREATE_ID,
  DEFAULT_NAME,
  FILE_KEY_PLACES,
  type ImageCreateInput,
  type ImageCreateOutput,
} from "./schemas"

/** A source that is open and told to be a picture an image is written from, before anything reads its picture. */
export type ImageSource = { file: JudgedFile; source: ByteSource; head: Uint8Array; kind: ImageKind }

/** The read of a source that gave its pixels. */
type SourceRead = ImagePixelsRead & Required<Pick<ImagePixelsRead, "size" | "pixels" | "how">>

/** What a call is carried out by: its arguments, its operations as executed, its context and its time. */
type Call = { args: ImageCreateInput; operations: Operation[]; ctx: ToolContext; time: TimeLimit }

/** What a result gives of the written file beside its name, its path, its size and its hash. */
type FileFacts = Omit<ImageCreateOutput["files"][number], keyof WrittenFile>

/** The note of a result, by what decoded the source's pixels. */
const NOTES: Readonly<Record<ImagePixels["decoded_by"], string>> = {
  package: CREATED_NOTE,
  ffmpeg: CREATED_FROM_DECODER_NOTE,
}

/** The refusal of a file of a kind no image is written from. */
function unwritable(kind: Kind): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file is ${KIND_NAMES[kind]}, and an image is written from ${listKinds(IMAGE_KINDS, "or")} alone.${WHY_NOT[kind] ?? ""}`,
    { details: { kind } },
  )
}

/**
 * Opens the source of a call, holds it to the limit on an image's bytes and tells its kind from its bytes: a kind
 * that is no one picture of pixels is refused. The file is closed when `use` has settled.
 */
export async function withImageSource<Result>(
  path: string,
  ctx: ReadableContext,
  use: (opened: ImageSource) => Promise<Result>,
): Promise<Result> {
  const file = await openJudged(path, ctx)
  try {
    refuseLargeFile(file.size)
    const source = sourceOf(file)
    const head = await readHead(source)
    const kind = await tellKind(source, head)
    if (!isImageKind(kind)) throw unwritable(kind)
    return await use({ file, source, head, kind })
  } finally {
    await file.close()
  }
}

/** The failure of a call whose time passed before its file was written. */
function outOfTime(time: TimeLimit): ToolError {
  return new ToolError(
    "upstream_error",
    `The call's time of ${time.seconds} seconds passed before the image was written, so nothing was written.`,
    { details: { reason: "time_limit", timeout_seconds: time.seconds } },
  )
}

/** Throws where the call was cancelled, or its time has passed. */
function goOn(time: TimeLimit): void {
  time.live()
  if (time.passed()) throw outOfTime(time)
}

/**
 * {@link goOn} between two operations, after one turn of the loop: an operation is arithmetic that holds the loop,
 * and a cancellation or a timer waits on it.
 */
async function goOnAfterTurn(time: TimeLimit): Promise<void> {
  await setImmediate()
  goOn(time)
}

/** The pixels of the source, with what their read gives. A read that gave none fails the call. */
async function readSource(opened: ImageSource, programs: Programs, time: TimeLimit): Promise<SourceRead> {
  const { file, kind, head, source } = opened
  const read = await readImagePixels(file, kind, head, source, { programs, time })
  if (read.pixels !== undefined) return read as SourceRead
  if (read.failed !== undefined) {
    const { reason, program, detail } = read.failed
    throw new ToolError("upstream_error", `The picture's pixels could not be read, so nothing was written. ${detail}`, {
      details: { reason, ...(program === undefined ? {} : { program }) },
    })
  }
  const { detail, reason, program, lacks } = read.notRun!
  if (reason === "time_limit") throw outOfTime(time)
  throw new ToolError("not_found", detail, {
    details: { reason, ...(program === undefined ? {} : { program }), ...(lacks === undefined ? {} : { lacks }) },
  })
}

/** The pixels of a read, which holds them no longer: a picture an operation has replaced can then be let go. */
function taken(read: { pixels?: Rgba }): Rgba {
  const { pixels } = read
  delete read.pixels
  return pixels!
}

/** Each color and tolerance the removals of a call name, in the call's order and each pair once. */
function removedColors(operations: readonly Operation[]): { hex: string; tolerance: number }[] {
  const pairs = operations.flatMap((operation) =>
    operation.op === "remove" ? [{ hex: operation.color, tolerance: operation.tolerance }] : [],
  )
  return [...new Map(pairs.map((pair) => [`${pair.hex} ${pair.tolerance}`, pair])).values()]
}

/**
 * What was taken of the written file: its kind from its bytes, and the rest from its pixels as read back, with what
 * is left of each color a removal named. What is left out of the places of those is counted into `counts`.
 */
async function factsOf(
  { bytes, pixels }: WrittenPng,
  operations: readonly Operation[],
  counts: Cut,
): Promise<FileFacts> {
  const { width, height, stored } = pixels
  const named = removedColors(operations)
  return {
    kind: (await tellKind(sourceOfBytes(bytes))) as ImageKind,
    width,
    height,
    stored: { color: stored.color as WrittenColor, bits: stored.bits },
    pixels: { count: width * height, decoded_by: "package", frame: "still" },
    alpha: measureAlpha(pixels),
    ...(named.length === 0 ? {} : { key_colors: keyColorsOf(pixels, named, DEFAULT_LIMIT, counts, FILE_KEY_PLACES) }),
  }
}

/** What the record holds of the written file: its facts, each color without its places and without `absent`. */
function recordedFacts({ key_colors, ...facts }: FileFacts) {
  if (key_colors === undefined) return facts
  return { ...facts, key_colors: key_colors.map(({ first: _first, absent: _absent, ...left }) => left) }
}

/** Reads the source, applies the operations, writes the file and its record, and gives the result. */
async function writeImage(
  recording: Recording,
  opened: ImageSource,
  { args, operations, ctx, time }: Call,
): Promise<ImageCreateOutput> {
  const path = await recording.source(opened.file, time.signal)
  const programs = createPrograms({ ...ctx, signal: time.signal })
  const read = await readSource(opened, programs, time)
  const made = await applied(taken(read), operations, read.orientation, () => goOnAfterTurn(time))
  const written = await writePng(made.pixels, time.signal)
  const counts: Cut = {}
  const facts = await factsOf(written, operations, counts)
  goOn(time)
  const { format, max_size_bytes } = args
  const name = args.name ?? DEFAULT_NAME
  const fileName = `${name}.${format}`
  await recording.write(fileName, written.bytes)
  const { files, ...recorded } = await recording.finish({
    arguments: { path, operations, format, name, ...(max_size_bytes === undefined ? {} : { max_size_bytes }) },
    programs: programs.used(),
    measures: { [fileName]: recordedFacts(facts) },
  })
  const reported = capped(read.reported, DEFAULT_LIMIT, "source.reported", counts)
  const result: ImageCreateOutput = {
    report_version: REPORT_VERSION,
    source: {
      path: opened.file.path,
      kind: opened.kind,
      size_bytes: opened.file.size,
      ...read.size,
      ...(read.orientation === undefined ? {} : { orientation: read.orientation }),
      pixels: read.how,
      reported,
    },
    operations: made.ran,
    written_as: read.orientation !== undefined && operations.some(({ op }) => op === "turn") ? "shown" : "stored",
    ...recorded,
    files: files.map((file) => ({ ...file, ...facts })),
    ...(max_size_bytes === undefined ? {} : { thresholds: [sizeAnswer(max_size_bytes, files[0]!.size_bytes)] }),
    programs: programs.used(),
    failed: [],
    not_run: [],
    cut: counts,
    note: NOTES[read.how.decoded_by],
  }
  const places = (facts.key_colors ?? []).map(({ first }) => ({ name: FILE_KEY_PLACES, entries: first }))
  fitResult(result, [{ name: "source.reported", entries: reported, excerpts: true }, ...places], counts)
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * Writes one new image from one. Operations that cannot be executed are refused before anything is opened. The
 * call's time runs from before the source is opened, and a call whose time passes before its file is written fails
 * and writes nothing. A call that was cancelled gives its cancellation.
 */
export async function createImage(
  args: ImageCreateInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<ImageCreateOutput> {
  const operations = operationsOf(args.operations)
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    return await withImageSource(args.path, ctx, (opened) =>
      writeRecorded(CREATE_ID, ctx, async (recording) => {
        try {
          return await writeImage(recording, opened, { args, operations, ctx, time })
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
