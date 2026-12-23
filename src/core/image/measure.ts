import { ToolError } from "../errors"
import { KIND_NAMES, listKinds, type Kind } from "../file/kinds"
import { sourceOf } from "../file/source"
import { readHead, tellKind } from "../file/tell"
import { openJudged, type JudgedFile } from "../judged"
import { refuseLargeFile } from "../pixels/limits"
import { createPrograms } from "../programs/call"
import {
  CALL_TIMEOUT_MS,
  DEFAULT_LIMIT,
  REPORT_VERSION,
  capped,
  fitResult,
  startTimeLimit,
  type Cut,
  type TimeLimit,
} from "../result"
import type { ToolContext } from "../tool"
import { measureAlpha } from "./alpha"
import { colorLists, measureColors } from "./measures"
import { readImagePixels } from "./pixels"
import {
  DECODER_NOTE,
  IMAGE_KINDS,
  NO_PIXELS_NOTE,
  PACKAGE_NOTE,
  type ImageKind,
  type ImagePixels,
  type ImageReadInput,
  type ImageReadOutput,
} from "./schemas"

/** The note of a result, by what decoded the pixels it measured. */
const NOTES: Readonly<Record<ImagePixels["decoded_by"], string>> = { package: PACKAGE_NOTE, ffmpeg: DECODER_NOTE }

/** What the refusal of a kind adds, where why it is not measured is the kind's own. */
const WHY_NOT: Readonly<Partial<Record<Kind, string>>> = {
  ico: " An ICO holds a set of images, and the read measures a file that is one picture.",
  svg: " An SVG has no pixels until it is drawn.",
}

/** Whether the read measures the pixels of a kind. */
function isImageKind(kind: Kind): kind is ImageKind {
  return (IMAGE_KINDS as readonly Kind[]).includes(kind)
}

/** The refusal of a file of a kind the read does not measure. */
function unmeasured(kind: Kind): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file is ${KIND_NAMES[kind]}, and the read measures ${listKinds(IMAGE_KINDS, "or")} alone.${WHY_NOT[kind] ?? ""}`,
    { details: { kind } },
  )
}

/** What the read gives of a file that was opened, within the call's time. */
async function measureOpened(
  file: JudgedFile,
  args: ImageReadInput,
  ctx: ToolContext,
  time: TimeLimit,
): Promise<ImageReadOutput> {
  // Before anything of the file is read: one past the limit is refused whatever it holds.
  refuseLargeFile(file.size)
  const source = sourceOf(file)
  const head = await readHead(source)
  const kind = await tellKind(source, head)
  if (!isImageKind(kind)) throw unmeasured(kind)
  const programs = createPrograms({ ...ctx, signal: time.signal })
  const read = await readImagePixels(file, kind, head, source, { programs, time })
  const { pixels, how, failed, notRun } = read
  const counts: Cut = {}
  const limit = args.limit ?? DEFAULT_LIMIT
  const reported = capped(read.reported, limit, "reported", counts)
  const result: ImageReadOutput = {
    report_version: REPORT_VERSION,
    method: args.method,
    path: file.path,
    kind,
    size_bytes: file.size,
    ...read.size,
    ...(pixels === undefined || how === undefined
      ? {}
      : {
          pixels: how,
          alpha: measureAlpha(pixels, args.alpha_at_least),
          ...measureColors(pixels, args, limit, counts),
        }),
    reported,
    programs: programs.used(),
    failed: failed === undefined ? [] : [{ what: "pixels", ...failed }],
    not_run: notRun === undefined ? [] : [{ what: "pixels", ...notRun }],
    cut: counts,
    note: how === undefined ? NO_PIXELS_NOTE : NOTES[how.decoded_by],
  }
  fitResult(result, [{ name: "reported", entries: reported, excerpts: true }, ...colorLists(result)], counts)
  if (Object.keys(counts).length === 0) delete result.cut
  return result
}

/**
 * `measure`: what the pixels of one picture count. The file is opened once, as a call may read it, and one past
 * the limit on an image's bytes is refused before any of it is read. Its kind is told from its bytes, and a kind
 * that is no one picture of pixels is refused. The call's time runs from before the file is opened, and the file is
 * closed when the read has settled.
 */
export async function measureImage(
  args: ImageReadInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<ImageReadOutput> {
  const time = startTimeLimit(timeoutMs, ctx.signal)
  try {
    const file = await openJudged(args.path, ctx)
    try {
      return await measureOpened(file, args, ctx, time)
    } finally {
      await file.close()
    }
  } finally {
    time.end()
  }
}
