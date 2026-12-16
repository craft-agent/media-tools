import { CALL_TIMEOUT_MS, capped } from "../result"
import type { ToolContext } from "../tool"
import { readContainer } from "./container/read"
import { isPicture } from "./kinds"
import { fitted, readOpened, type Opened, type Reading } from "./opened"
import { CONTAINER_NOTE, PICTURE_NOTE, type FileReadInput, type FileReadOutput } from "./schemas"

/** What `probe` gives of a file that was opened, within the call's time. */
async function probeOpened(opened: Opened, { limit, time }: Reading): Promise<FileReadOutput> {
  const { file, kind, pictured, counts, programs } = opened
  const read = isPicture(kind) ? undefined : await readContainer(file, kind, { limit, time, programs })
  const reported = capped(read?.reported ?? [], limit, "reported", counts)
  const streams = read?.header?.streams
  if (read?.header !== undefined && read.header.stream_count > read.header.streams.length) {
    counts.streams = read.header.stream_count - read.header.streams.length
  }
  const notRun = pictured?.notRun ?? read?.notRun
  const result: FileReadOutput = {
    ...opened.start,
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
  return fitted(
    result,
    [
      { name: "reported", entries: reported, excerpts: true },
      { name: "streams", entries: streams ?? [] },
      { name: "images", entries: pictured?.picture?.images ?? [] },
    ],
    counts,
  )
}

/**
 * `probe`: what a file's header says it holds. The file is opened once, as a call may read it, and its kind told
 * from its bytes. A picture's header is read by the package; a video's or a sound's by ffprobe, and where that
 * cannot run, the result still gives the kind, the size and the length the container declares. The call's time
 * runs from before the file is opened.
 */
export function probeFile(args: FileReadInput, ctx: ToolContext, timeoutMs = CALL_TIMEOUT_MS): Promise<FileReadOutput> {
  return readOpened(args, ctx, timeoutMs, probeOpened)
}
