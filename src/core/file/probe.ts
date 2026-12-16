import { openJudged, type JudgedFile } from "../judged"
import { createPrograms } from "../programs/call"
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
} from "../result"
import type { ToolContext } from "../tool"
import { readContainer } from "./container/read"
import { declaredLength } from "./declared"
import { isPicture, type PictureKind } from "./kinds"
import { readPicture, type PictureRead } from "./picture"
import {
  CONTAINER_NOTE,
  PICTURE_NOTE,
  type FileNotRun,
  type FilePicture,
  type FileReadInput,
  type FileReadOutput,
} from "./schemas"
import { sourceOf, type ByteSource } from "./source"
import { readHead, tellKind } from "./tell"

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

/** What a result gives of a picture, or why its header was not read in the call's time. */
type Pictured = { picture?: FilePicture; notRun?: FileNotRun }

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

/** What `probe` gives of a file that was opened, within the call's time. */
async function probeOpened(
  file: JudgedFile,
  limit: number,
  ctx: ToolContext,
  time: TimeLimit,
): Promise<FileReadOutput> {
  const source = sourceOf(file)
  const head = await readHead(source)
  const kind = await tellKind(source, head)
  const declared = await declaredLength(kind, head, source)
  const counts: Cut = {}
  const programs = createPrograms({ ...ctx, signal: time.signal })
  const pictured = isPicture(kind) ? await readPictureIn(kind, head, source, { limit, time, counts }) : undefined
  const read = isPicture(kind) ? undefined : await readContainer(file, kind, { limit, time, programs })
  const reported = capped(read?.reported ?? [], limit, "reported", counts)
  const streams = read?.header?.streams
  if (read?.header !== undefined && read.header.stream_count > read.header.streams.length) {
    counts.streams = read.header.stream_count - read.header.streams.length
  }
  const notRun = pictured?.notRun ?? read?.notRun
  const result: FileReadOutput = {
    report_version: REPORT_VERSION,
    method: "probe",
    path: file.path,
    kind,
    size_bytes: file.size,
    ...(declared !== undefined && "bytes" in declared ? { declared_bytes: declared.bytes } : {}),
    ...(declared !== undefined && "absent" in declared ? { absent: { declared_bytes: declared.absent } } : {}),
    ...(pictured?.picture === undefined ? {} : { picture: pictured.picture }),
    ...(read?.header === undefined
      ? {}
      : { container: read.header.container, stream_count: read.header.stream_count, streams }),
    reported,
    programs: programs.used(),
    failed: read?.failed === undefined ? [] : [read.failed],
    not_run: notRun === undefined ? [] : [notRun],
    cut: counts,
    note: isPicture(kind) ? PICTURE_NOTE : CONTAINER_NOTE,
  }
  fitResult(
    result,
    [
      { name: "reported", entries: reported, excerpts: true },
      { name: "streams", entries: streams ?? [] },
      { name: "images", entries: pictured?.picture?.images ?? [] },
    ],
    counts,
  )
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * `probe`: what a file's header says it holds. The file is opened once, as a call may read it, and its kind told
 * from its bytes. A picture's header is read by the package; a video's or a sound's by ffprobe, and where that
 * cannot run, the result still gives the kind, the size and the length the container declares. The call's time
 * runs from before the file is opened.
 */
export async function probeFile(
  args: FileReadInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<FileReadOutput> {
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    const file = await openJudged(args.path, ctx)
    try {
      return await probeOpened(file, args.limit ?? DEFAULT_LIMIT, ctx, time)
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}
