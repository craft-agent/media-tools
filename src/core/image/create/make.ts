import { ToolError } from "../../errors"
import { KIND_NAMES, listKinds, type Kind } from "../../file/kinds"
import { sourceOf, sourceOfBytes, type ByteSource } from "../../file/source"
import { readHead, tellKind } from "../../file/tell"
import { openJudged, type JudgedFile } from "../../judged"
import { writeRecorded, type Recording } from "../../output/record"
import { refuseLargeFile } from "../../pixels/limits"
import type { WrittenColor } from "../../pixels/png/layout"
import type { Rgba } from "../../pixels/rgba"
import { writePng } from "../../pixels/write"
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
import { WHY_NOT, isImageKind } from "../kinds"
import { readImagePixels } from "../pixels"
import { IMAGE_KINDS, type ImageKind, type ImagePixels } from "../schemas"
import { sizeAnswer } from "../thresholds"
import { applied } from "./apply"
import { goOn, goOnAfterTurn, outOfTime } from "./call-time"
import { encodedFile } from "./encoded"
import { encodingOf, type Encoding } from "./encoding"
import { given, taken, type GivenRead } from "./given-read"
import { measuredOf, type FileFacts, type Made } from "./measured"
import { operationsOf, type Operation } from "./operations"
import {
  CREATED_FROM_DECODER_NOTE,
  CREATED_NOTE,
  CREATE_ID,
  DEFAULT_NAME,
  ENCODED_FROM_DECODER_NOTE,
  ENCODED_NOTE,
  EXTENSIONS,
  FILE_KEY_PLACES,
  FILE_REPORTED,
  type ImageCreateInput,
  type ImageCreateOutput,
} from "./schemas"

/** A source that is open and told to be a picture an image is written from, before anything reads its picture. */
export type ImageSource = { file: JudgedFile; source: ByteSource; head: Uint8Array; kind: ImageKind }

/** What a call is carried out by: its arguments, what it asks for as executed, its context and its time. */
type Call = {
  args: ImageCreateInput
  operations: Operation[]
  encoding: Encoding
  ctx: ToolContext
  time: TimeLimit
}

/** The note of a result, by who wrote the file and by what decoded the source's pixels. */
const NOTES: Readonly<Record<ImagePixels["decoded_by"], Readonly<Record<ImagePixels["decoded_by"], string>>>> = {
  package: { package: CREATED_NOTE, ffmpeg: CREATED_FROM_DECODER_NOTE },
  ffmpeg: { package: ENCODED_NOTE, ffmpeg: ENCODED_FROM_DECODER_NOTE },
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

/** The pixels of the source, with what their read gives. */
async function readSource(opened: ImageSource, programs: Programs, time: TimeLimit): Promise<GivenRead> {
  const { file, kind, head, source } = opened
  const read = await readImagePixels(file, kind, head, source, { programs, time })
  return given(read, "The picture's pixels could not be read, so nothing was written.", time)
}

/** The PNG of a picture, with what was taken of it: its kind from its bytes, and the rest from its pixels. */
async function pngFile(picture: Rgba, operations: readonly Operation[], counts: Cut, time: TimeLimit): Promise<Made> {
  const { bytes, pixels } = await writePng(picture, time.signal)
  const { width, height, stored } = pixels
  const facts: FileFacts = {
    kind: (await tellKind(sourceOfBytes(bytes))) as ImageKind,
    width,
    height,
    stored: { color: stored.color as WrittenColor, bits: stored.bits },
    pixels: { count: width * height, decoded_by: "package", frame: "still" },
    ...measuredOf(pixels, operations, counts),
  }
  return { bytes, facts }
}

/**
 * What the record holds of the written file: its facts, each color without its places and without `absent`. What a
 * program printed is no measure, and is left out.
 */
function recordedFacts({ key_colors, reported: _reported, ...facts }: FileFacts) {
  if (key_colors === undefined) return facts
  return { ...facts, key_colors: key_colors.map(({ first: _first, absent: _absent, ...left }) => left) }
}

/** Reads the source, applies the operations, writes the file and its record, and gives the result. */
async function writeImage(recording: Recording, opened: ImageSource, call: Call): Promise<ImageCreateOutput> {
  const { args, operations, encoding, ctx, time } = call
  const path = await recording.source(opened.file, time.signal)
  const programs = createPrograms({ ...ctx, signal: time.signal })
  const read = await readSource(opened, programs, time)
  const made = await applied(taken(read), operations, read.orientation, () => goOnAfterTurn(time))
  const counts: Cut = {}
  const { bytes, facts } =
    encoding.format === "png"
      ? await pngFile(made.pixels, operations, counts, time)
      : await encodedFile(made.pixels, encoding, call, counts, { programs, time })
  goOn(time)
  const { max_size_bytes } = args
  const name = args.name ?? DEFAULT_NAME
  const fileName = `${name}.${EXTENSIONS[encoding.format]}`
  await recording.write(fileName, bytes)
  const { files, ...recorded } = await recording.finish({
    arguments: { path, operations, ...encoding, name, ...(max_size_bytes === undefined ? {} : { max_size_bytes }) },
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
    note: NOTES[encoding.format === "png" ? "package" : "ffmpeg"][read.how.decoded_by],
  }
  const excerpts = [
    { name: "source.reported", entries: reported },
    ...(facts.reported === undefined ? [] : [{ name: FILE_REPORTED, entries: facts.reported }]),
  ].map((list) => ({ ...list, excerpts: true as const }))
  const places = (facts.key_colors ?? []).map(({ first }) => ({ name: FILE_KEY_PLACES, entries: first }))
  fitResult(result, [...excerpts, ...places], counts)
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * Writes one new image from one. Operations and an encoding that cannot be executed are refused before anything is
 * opened. The call's time runs from before the source is opened, and a call whose time passes before its file is
 * written fails and writes nothing. A call that was cancelled gives its cancellation.
 */
export async function createImage(
  args: ImageCreateInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<ImageCreateOutput> {
  const operations = operationsOf(args.operations)
  const encoding = encodingOf(args)
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    return await withImageSource(args.path, ctx, (opened) =>
      writeRecorded(CREATE_ID, ctx, async (recording) => {
        try {
          return await writeImage(recording, opened, { args, operations, encoding, ctx, time })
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
