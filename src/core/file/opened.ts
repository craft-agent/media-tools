import { openJudged, type JudgedFile } from "../judged"
import { createPrograms, type Programs } from "../programs/call"
import {
  DEFAULT_LIMIT,
  REPORT_VERSION,
  fitResult,
  ranOutOfTime,
  startTimeLimit,
  type Cut,
  type CutList,
  type TimeLimit,
} from "../result"
import type { ToolContext } from "../tool"
import { declaredLength } from "./declared"
import { isPicture, type Kind, type PictureKind } from "./kinds"
import { readPicture, type PictureRead } from "./picture"
import type { FileNotRun, FilePicture, FileReadInput, FileReadOutput } from "./schemas"
import { sourceOf, type ByteSource } from "./source"
import { readHead, tellKind } from "./tell"

/**
 * What every method of the file read does first, with no program: the file is opened once, as a call may read it,
 * its kind is told from its bytes, the length its container declares is read, and a picture's header with it.
 */

/** What a method works within: the call's limit and context, and the time the call has. */
export type Reading = { limit: number; ctx: ToolContext; time: TimeLimit }

/** What a result gives of a picture, or why its header was not read in the call's time. */
export type Pictured = { picture?: FilePicture; notRun?: FileNotRun }

/** What every result starts with: what the file is, and what the package read of it itself. */
export type Start = Pick<
  FileReadOutput,
  "report_version" | "method" | "path" | "kind" | "size_bytes" | "declared_bytes" | "absent" | "picture"
>

/** A file that was opened and told, with what a method goes on from. */
export type Opened = {
  file: JudgedFile
  kind: Kind
  /** For a picture: its header, or why it was not read. */
  pictured?: Pictured
  start: Start
  /** How many entries were left out of each list so far. */
  counts: Cut
  /** The call's dealings with the programs, which stop when its time has passed. */
  programs: Programs
}

/**
 * What a result says of a picture: its header as its reader gives it, the root of an SVG set apart, and of an ICO
 * the images its directory counts beside the first of them.
 */
async function pictureOf(
  kind: PictureKind,
  head: Uint8Array,
  source: ByteSource,
  how: PictureRead,
  counts: Cut,
): Promise<FilePicture> {
  if (kind === "svg") return { root: await readPicture(kind, head, source, how) }
  if (kind !== "ico") return readPicture(kind, head, source, how)
  const { count, images } = await readPicture(kind, head, source, how)
  // The reader took no more headers than the limit, so what it left out is what the directory counts beyond them.
  if (count > images.length) counts.images = count - images.length
  return { image_count: count, images }
}

/**
 * Reads a picture's header, with no program. One the call has no time left for is `notRun`: a GIF and an
 * animation are walked to their end, which a file of any length makes long.
 */
async function readPictureIn(
  kind: PictureKind,
  head: Uint8Array,
  source: ByteSource,
  how: { limit: number; time: TimeLimit; counts: Cut },
): Promise<Pictured> {
  const late: Pictured = {
    notRun: {
      what: "picture",
      reason: "time_limit",
      detail: `The call's time of ${how.time.seconds} seconds passed before the picture's header was read to its end.`,
    },
  }
  how.time.live()
  if (how.time.passed()) return late
  try {
    const read = { limit: how.limit, signal: how.time.signal }
    return { picture: await pictureOf(kind, head, source, read, how.counts) }
  } catch (error) {
    if (ranOutOfTime(error, how.time)) return late
    throw error
  }
}

/** Tells an open file's kind and reads what the package reads of it itself. */
async function learn(file: JudgedFile, method: FileReadInput["method"], how: Reading): Promise<Opened> {
  const source = sourceOf(file)
  const head = await readHead(source)
  const kind = await tellKind(source, head)
  const declared = await declaredLength(kind, head, source)
  const counts: Cut = {}
  const programs = createPrograms({ ...how.ctx, signal: how.time.signal })
  const pictured = isPicture(kind)
    ? await readPictureIn(kind, head, source, { limit: how.limit, time: how.time, counts })
    : undefined
  const start: Start = {
    report_version: REPORT_VERSION,
    method,
    path: file.path,
    kind,
    size_bytes: file.size,
    ...(declared !== undefined && "bytes" in declared ? { declared_bytes: declared.bytes } : {}),
    ...(declared !== undefined && "absent" in declared ? { absent: { declared_bytes: declared.absent } } : {}),
    ...(pictured?.picture === undefined ? {} : { picture: pictured.picture }),
  }
  return { file, kind, pictured, start, counts, programs }
}

/**
 * Opens the file a call names, and gives what `read` makes of it once its kind is told. The call's time runs
 * from before the file is opened, and the file is closed when the read has settled.
 */
export async function readOpened(
  args: FileReadInput,
  ctx: ToolContext,
  timeoutMs: number,
  read: (opened: Opened, how: Reading) => Promise<FileReadOutput>,
): Promise<FileReadOutput> {
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    const file = await openJudged(args.path, ctx)
    try {
      const how: Reading = { limit: args.limit ?? DEFAULT_LIMIT, ctx, time }
      return await read(await learn(file, args.method, how), how)
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}

/**
 * Brings a result within its bytes by cutting `lists`, which it holds, and leaves out a `cut` that counts
 * nothing. `counts` is the `cut` the result holds.
 */
export function fitted(result: FileReadOutput, lists: readonly CutList[], counts: Cut): FileReadOutput {
  fitResult(result, lists, counts)
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}
