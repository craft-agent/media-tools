import { rmSync } from "node:fs"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { isAbsolute, join } from "node:path"
import { ToolError } from "./errors"
import { openJudged, type JudgedFile } from "./judged"
import { DIRECTORY_MODE, FILE_MODE, codeOf } from "./output/held"
import type { ToolContext } from "./tool"

/** The scratch of one call: a private directory, removed when the call ends. */
export type Scratch = {
  /** Writes `bytes` as a new file of the scratch and gives it open, as a file a program may be handed. */
  put(bytes: Uint8Array): Promise<JudgedFile>
}

/** The temporary directory of a call whose environment names none by an absolute path. */
const SYSTEM_TEMPORARY = "/tmp"

/** What the name of a call's scratch directory starts with. */
const SCRATCH_PREFIX = "scratch-"

/** The directories of the scratches that are live. */
const liveScratches = new Set<string>()
/** Whether this process's exit is listened for yet; one listener serves every call. */
let watchingExit = false

/** Removes the directory of a scratch at once; one the system does not let go of stays. */
function removeNow(dir: string): void {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    // A process that is ending has no later moment to remove it.
  }
}

/**
 * Has the scratch removed if this process exits while its call still runs: a process that is ending has no later
 * moment to remove it. A process that ends without running its listeners, killed outright or by a signal it does
 * not handle, removes nothing.
 */
function watch(dir: string): void {
  liveScratches.add(dir)
  if (watchingExit) return
  watchingExit = true
  process.on("exit", () => {
    for (const each of liveScratches) removeNow(each)
  })
}

/** The failure of a directory or a file of the scratch the system did not give, with the system's word for it. */
function refused(cause: unknown): ToolError {
  const system = codeOf(cause)
  return new ToolError(
    "upstream_error",
    "The system gave the call no scratch in its temporary directory. A person sets TMPDIR to a directory that can be written to.",
    { cause, details: system === undefined ? {} : { system } },
  )
}

/** A file put into a scratch that has ended, which is the mistake of the tool that put it. */
function endedAlready(): ToolError {
  return new ToolError("internal_error", "A scratch that has ended takes no further file.")
}

/** The temporary directory of the call's environment. */
function temporaryOf({ runtime }: Pick<ToolContext, "runtime">): string {
  const named = runtime?.env.TMPDIR
  return named !== undefined && isAbsolute(named) ? named : SYSTEM_TEMPORARY
}

/** Writes a file the scratch does not hold yet, and opens it as any file a program is handed is opened. */
async function written(dir: string, name: string, bytes: Uint8Array): Promise<JudgedFile> {
  const path = join(dir, name)
  await writeFile(path, bytes, { flag: "wx", mode: FILE_MODE })
    // The mode a file is made with is cut by the process's mask.
    .then(() => chmod(path, FILE_MODE))
    .catch((error: unknown) => {
      throw refused(error)
    })
  return openJudged(path, { cwd: dir })
}

/** Makes the scratch of a call, hands it to `use`, and removes it once `use` has settled, however it did. */
export async function withScratch<Result>(
  ctx: Pick<ToolContext, "runtime">,
  use: (scratch: Scratch) => Promise<Result>,
): Promise<Result> {
  const dir = await mkdtemp(join(temporaryOf(ctx), SCRATCH_PREFIX)).catch((error: unknown) => {
    throw refused(error)
  })
  watch(dir)
  const files: Promise<JudgedFile>[] = []
  let ended = false
  try {
    // The mode a directory is made with is cut by the process's mask.
    await chmod(dir, DIRECTORY_MODE).catch((error: unknown) => {
      throw refused(error)
    })
    return await use({
      put(bytes) {
        if (ended) return Promise.reject(endedAlready())
        const file = written(dir, String(files.length), bytes)
        files.push(file)
        return file
      },
    })
  } finally {
    ended = true
    for (const file of await Promise.allSettled(files)) {
      if (file.status === "fulfilled") await file.value.close().catch(() => undefined)
    }
    await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    liveScratches.delete(dir)
  }
}
