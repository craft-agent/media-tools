import { ToolError, isToolError } from "../errors"
import { abortError } from "../exec"
import { openJudged, reachJudged, type JudgedFile } from "../judged"
import type { ReachedFolder } from "../reach-folder"
import { CALL_TIMEOUT_MS, DEFAULT_LIMIT, REPORT_VERSION, fitResult, startTimeLimit } from "../result"
import type { ToolContext } from "../tool"
import { compareFiles, compareSources, listUnnamed, readTheRecord, type How } from "./compare"
import { VERIFY_NOTE, type NotHeld, type RecordReadInput, type RecordReadOutput, type RecordSaid } from "./schemas"

/**
 * `verify`: a folder a tool wrote, held against the record in it. The call reaches the folder, judges the files
 * a caller names, holds each part against the record within the call's time, and gives no result where it was
 * cancelled.
 */

/** What a failure to tidy up is answered with: it fails no call. */
function noop(): void {}

/** Why a folder is not held against its record, by what its record was found to be; none where it is. */
const NOT_HELD: Record<RecordSaid["state"], NotHeld | undefined> = {
  well_formed: undefined,
  malformed: "record_malformed",
  absent: "no_record",
  not_a_file: "no_record",
  unread: "record_unread",
  not_reached: "record_unread",
}

/** The failure of a call one of whose `sources` cannot be read, which says which one. */
function ofSource(error: unknown, index: number): unknown {
  if (!isToolError(error)) return error
  return new ToolError(error.code, error.message, {
    cause: error,
    details: { ...error.details, argument: "sources", index },
  })
}

/** `verify`, on a folder that was reached and the files a caller named, which are open. */
async function verified(
  folder: ReachedFolder,
  given: readonly JudgedFile[],
  args: RecordReadInput,
  how: How,
): Promise<RecordReadOutput> {
  const { said, record } = await readTheRecord(folder, args.record_sha256, how)
  const why = NOT_HELD[said.state]
  const held =
    record === undefined
      ? {}
      : {
          ...(await compareFiles(folder, record, how)),
          ...(await listUnnamed(folder, record, how)),
          ...(given.length === 0 ? {} : await compareSources(given, record, how)),
        }
  const result: RecordReadOutput = {
    report_version: REPORT_VERSION,
    method: args.method,
    path: folder.path,
    record: said,
    ...held,
    ...(why === undefined
      ? {}
      : { absent: { files: why, unnamed: why, ...(given.length === 0 ? {} : { sources: why }) } }),
    programs: [],
    failed: how.failed,
    not_run: how.notRun,
    cut: how.counts,
    note: VERIFY_NOTE,
  }
  fitResult(
    result,
    [
      { name: "problems", entries: said.problems ?? [], excerpts: true },
      { name: "unnamed", entries: result.unnamed ?? [] },
      { name: "files", entries: result.files ?? [] },
      { name: "sources", entries: result.sources ?? [] },
      { name: "given", entries: result.given ?? [] },
    ],
    how.counts,
  )
  if (Object.keys(how.counts).length === 0) delete result.cut
  return result
}

/**
 * `verify`: holds the folder at `args.path` against the record in it. The folder is reached as a call may read
 * one, by names alone, and so are the record and each file it names; the files a caller names against the
 * record's sources are judged as any file a call reads. The call's time runs from before the folder is reached,
 * and what it did not reach is listed as not run. A test gives the call less time, and stands in for the folder
 * by `reach`.
 */
export async function verifyFolder(
  args: RecordReadInput,
  ctx: ToolContext,
  timeoutMs = CALL_TIMEOUT_MS,
  reach: typeof reachJudged = reachJudged,
): Promise<RecordReadOutput> {
  const time = startTimeLimit(timeoutMs, ctx.signal)
  const given: JudgedFile[] = []
  let folder: ReachedFolder | undefined
  let result: RecordReadOutput
  /** Throws where the call was cancelled, whatever its time did first: a call that was cancelled gives no result. */
  const live = (): void => {
    if (ctx.signal?.aborted) throw abortError(ctx.signal)
  }
  try {
    live()
    folder = await reach(args.path, ctx)
    for (const [index, path] of (args.sources ?? []).entries()) {
      given.push(
        await openJudged(path, ctx).catch((error: unknown) => {
          throw ofSource(error, index)
        }),
      )
    }
    const how: How = {
      limit: args.limit ?? DEFAULT_LIMIT,
      counts: {},
      seconds: time.seconds,
      late() {
        live()
        return time.passed()
      },
      failed: [],
      notRun: [],
      found: new Map(),
    }
    result = await verified(folder, given, args, how)
  } finally {
    await Promise.all(given.map((file) => file.close().catch(noop)))
    await folder?.close().catch(noop)
    time.end()
  }
  // Asked once more when everything is let go of: nothing comes between this and the result.
  live()
  return result
}
