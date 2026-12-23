import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { ToolError, isAbortError } from "../errors"
import { openJudged } from "../judged"
import { system } from "./held"
import {
  AT,
  MISUSE,
  STAMP,
  bytes,
  failure,
  makeWritingPlace,
  namesIn,
  systemError,
  type WritingPlace,
} from "./output.testing"
import { writeRecorded, type Recording } from "./record"
import { standIn } from "./sources.testing"

let place: WritingPlace

beforeEach(() => {
  place = makeWritingPlace()
})

afterEach(() => {
  mock.restore()
  place.remove()
})

const TOOL = "media_still_create"
/** Runs the writing of a call that starts at the time every test's call starts at. */
const call = <Result>(write: (recording: Recording) => Promise<Result>, signal?: AbortSignal): Promise<Result> =>
  writeRecorded(TOOL, place.ctx({ signal }), write, () => AT)
/** The folder of a call that starts at `AT`. */
const folder = (): string => join(place.out, "still", STAMP)
/** What the failure of a call says where it left files and no record of them was confirmed. */
const LEFT = "What the call had written stays in its folder, and no record of it was confirmed there."

describe("a call that writes", () => {
  test("gives what its writing makes, and ends the writing", async () => {
    let kept: Recording | undefined
    const result = await call(async (recording) => {
      kept = recording
      await recording.write("a.png", bytes("one"))
      const made = await recording.finish({ arguments: { format: "png" }, programs: [] })
      return { report_version: 1, ...made }
    })
    expect(result).toMatchObject({ report_version: 1, folder: folder(), record: join(folder(), "record.json") })
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
    // The writing has ended: nothing more is written, and ending it again does nothing.
    expect(await failure(kept!.write("b.png", bytes("late")))).toMatchObject(MISUSE)
    await kept!.close()
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
  })

  test("fails as it failed where it wrote no file, and leaves no folder", async () => {
    const refused = new ToolError("invalid_argument", "The time is past the end of the video.")
    expect(await failure(call(() => Promise.reject(refused)))).toBe(refused)
    const broke = new Error("the content broke")
    const failed = call(async (recording) => {
      await recording.write("a.png", {
        async *[Symbol.asyncIterator]() {
          yield bytes("a part")
          throw broke
        },
      })
    })
    expect(await failure(failed)).toBe(broke)
    expect(existsSync(folder())).toBe(false)
  })

  test("names its folder in its failure once a file of it is written, and leaves the files with no record", async () => {
    const refused = new ToolError("upstream_error", "ffmpeg ended with exit 1.", { details: { program: "ffmpeg" } })
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        throw refused
      }),
    )
    expect(error).toBeInstanceOf(ToolError)
    expect(error).toMatchObject({
      code: "upstream_error",
      message: `ffmpeg ended with exit 1. ${LEFT}`,
      details: { program: "ffmpeg", folder: folder() },
      cause: refused,
    })
    expect(namesIn(folder())).toEqual(["a.png"])
  })

  test("leaves a failure nobody told of as it is, for the entry point to treat as a mistake", async () => {
    const broke = new TypeError("undefined is not a function")
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        throw broke
      }),
    )
    expect(error).toBe(broke)
    expect(namesIn(folder())).toEqual(["a.png"])
  })

  test("fails where it wrote a file and ended without its record, which nothing presents as made", async () => {
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        return { report_version: 1, files: recording.files }
      }),
    )
    expect(error).toMatchObject({ ...MISUSE, details: { folder: folder() } })
    expect((error as Error).message).toEndWith(LEFT)
    expect(namesIn(folder())).toEqual(["a.png"])
    // A call that wrote nothing has nothing to record, and gives what it made of that.
    expect(await call(async () => ({ report_version: 1 }))).toEqual({ report_version: 1 })
  })

  test("says that the record is there where it fails once the record is written", async () => {
    const refused = new ToolError("internal_error", "The result could not be made.")
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        await recording.finish({ arguments: {}, programs: [] })
        throw refused
      }),
    )
    expect(error).toMatchObject({
      ...MISUSE,
      message: "The result could not be made. What the call wrote stays in its folder, with its record.",
      details: { folder: folder() },
    })
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
  })

  test("says no more than that no record was confirmed where one was given its name and could not be told", async () => {
    const real = system.open
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        spyOn(system, "open").mockImplementation((path, flags, mode) =>
          path.endsWith("/record.json") ? Promise.reject(systemError("EMFILE")) : real(path, flags, mode),
        )
        return recording.finish({ arguments: {}, programs: [] })
      }),
    )
    mock.restore()
    expect(error).toMatchObject({ code: "upstream_error", details: { folder: folder(), system: "EMFILE" } })
    expect((error as Error).message).toEndWith(LEFT)
    // The record may be there, and here it is: a later read of the folder says what it holds.
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
  })

  test("takes the passing of a source's time for no cancellation of the call", async () => {
    const time = new AbortController()
    const slow = standIn("slow.bin", bytes("slow, and long"), 4)
    slow.hold()
    const error = await failure(
      call(async (recording) => {
        // The tool asks for its record with a source still being taken, whose time then passes.
        const taken = recording.source(slow.file, time.signal)
        await recording.write("a.png", bytes("one"))
        const record = recording.finish({ arguments: {}, programs: [] })
        await slow.asked(1)
        time.abort()
        slow.release()
        await failure(taken)
        return record
      }),
    )
    expect(isAbortError(error)).toBe(false)
    expect(error).toMatchObject({ ...MISUSE, details: { folder: folder() } })
    expect(namesIn(folder())).toEqual(["a.png"])
  })

  test("fails as stale, with its folder, where a source changed before the record was made", async () => {
    writeFileSync(join(place.work, "clip.mp4"), "the clip")
    const file = await openJudged("clip.mp4", place.ctx())
    try {
      const error = await failure(
        call(async (recording) => {
          const clip = await recording.source(file)
          await recording.write("a.png", bytes("one"))
          appendFileSync(join(place.work, "clip.mp4"), " and more")
          return recording.finish({ arguments: { path: clip }, programs: [] })
        }),
      )
      expect(error).toMatchObject({ code: "stale", details: { folder: folder() } })
      expect(namesIn(folder())).toEqual(["a.png"])
    } finally {
      await file.close()
    }
  })

  test("is given its cancellation where it was cancelled, whatever failed in the same moment", async () => {
    const cancelled = new AbortController()
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        cancelled.abort()
        throw new ToolError("upstream_error", "ffmpeg ended with exit 255.")
      }, cancelled.signal),
    )
    expect(isAbortError(error)).toBe(true)
    expect(error).not.toBeInstanceOf(ToolError)
  })

  test("gives no result where it was cancelled, also once its record is written and nothing failed", async () => {
    const cancelled = new AbortController()
    const recorded = call(async (recording) => {
      await recording.write("a.png", bytes("one"))
      const made = await recording.finish({ arguments: {}, programs: [] })
      cancelled.abort()
      return made
    }, cancelled.signal)
    expect(isAbortError(await failure(recorded))).toBe(true)
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
    // And where it had written nothing.
    const nothing = call(async () => ({ report_version: 1 }), cancelled.signal)
    expect(isAbortError(await failure(nothing))).toBe(true)
  })

  test("starts no writing where it was cancelled before, and gives its cancellation whatever else is amiss", async () => {
    const cancelled = new AbortController()
    cancelled.abort()
    let entered = false
    const never = async (): Promise<void> => void (entered = true)
    expect(isAbortError(await failure(call(never, cancelled.signal)))).toBe(true)
    // Also where the call could not have started for another reason: it has no version to name in a record.
    const runtime = { cli: "tools-cli", env: {} }
    const unstarted = writeRecorded(TOOL, place.ctx({ signal: cancelled.signal, runtime }), never)
    expect(isAbortError(await failure(unstarted))).toBe(true)
    expect(entered).toBe(false)
  })

  test("takes a stop that is not its cancellation for a tool's mistake, which no entry point reads as cancelled", async () => {
    const time = new AbortController()
    time.abort()
    const stopped = Object.assign(new Error("The operation was aborted"), { name: "AbortError" })
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        throw stopped
      }),
    )
    expect(isAbortError(error)).toBe(false)
    expect(error).toMatchObject({ ...MISUSE, details: { folder: folder() }, cause: stopped })
    expect((error as Error).message).toEndWith(LEFT)
    // The same where the call had written nothing: it names no folder, and is no cancellation either.
    const early = await failure(call(() => Promise.reject(stopped)))
    expect(early).toMatchObject(MISUSE)
    expect((early as ToolError).details).toBeUndefined()
  })

  test("is given no more than its cancellation where it was cancelled, whatever it had written", async () => {
    const cancelled = new AbortController()
    const error = await failure(
      call(async (recording) => {
        await recording.write("a.png", bytes("one"))
        cancelled.abort()
        return recording.finish({ arguments: {}, programs: [] })
      }, cancelled.signal),
    )
    expect(isAbortError(error)).toBe(true)
    expect(error).not.toBeInstanceOf(ToolError)
    // The file that had its name stays, with no record: the folder of a call that did not finish.
    expect(namesIn(folder())).toEqual(["a.png"])
    expect(readFileSync(join(folder(), "a.png"), "utf8")).toBe("one")
  })
})
