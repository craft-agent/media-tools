import { describe, expect, test } from "bun:test"
import { ToolError } from "./errors"
import { abortError } from "./exec"
import {
  DEFAULT_LIMIT,
  MAX_EXCERPT_LENGTH,
  MAX_LIMIT,
  capped,
  fitResult,
  limitArgument,
  messagesOf,
  programNotRun,
  ranOutOfTime,
  reportedDetails,
  startTimeLimit,
  type Cut,
} from "./result"

/** The bytes of JSON a result takes. */
const bytesOf = (result: unknown) => new TextEncoder().encode(JSON.stringify(result)).length

describe("the lines a program printed", () => {
  test("are carried one by one, trimmed, without the empty ones", () => {
    expect(messagesOf("  first line \r\n\n\tsecond line\n")).toEqual(["first line", "second line"])
    expect(messagesOf("")).toEqual([])
  })

  test("hold no address, which is another one on every run", () => {
    const printed = "[mov,mp4,m4a,3gp,3g2,mj2 @ 0x55d0c8a3e2c0] moov atom not found\n[h264 @ 0x7F00AB] error at 0x10"
    expect(messagesOf(printed)).toEqual([
      "[mov,mp4,m4a,3gp,3g2,mj2 @ 0x*] moov atom not found",
      "[h264 @ 0x*] error at 0x*",
    ])
  })

  test("leave out a line that repeats the one before it, once its address is gone", () => {
    const printed = "[h264 @ 0x1] no frame!\n[h264 @ 0x2] no frame!\nother\n[h264 @ 0x3] no frame!"
    expect(messagesOf(printed)).toEqual(["[h264 @ 0x*] no frame!", "other", "[h264 @ 0x*] no frame!"])
  })

  test("are each cut to an excerpt", () => {
    const [line] = messagesOf("a".repeat(500))
    expect(line).toBe(`${"a".repeat(MAX_EXCERPT_LENGTH - 1)}…`)
  })
})

describe("the limit of a list", () => {
  test("is 1 to 200 entries, and left out by default", () => {
    const limit = limitArgument(["streams"])
    expect([DEFAULT_LIMIT, MAX_LIMIT]).toEqual([50, 200])
    for (const given of [1, 50, 200, undefined]) expect(limit.safeParse(given).success).toBe(true)
    for (const given of [0, 201, 1.5, "50", null]) expect(limit.safeParse(given).success).toBe(false)
  })

  test("names the lists it caps, and no other", () => {
    expect(limitArgument(["streams"]).description).toBe(
      "The most entries `streams` holds, 1 to 200; 50 by default. What is left out is counted under `cut`.",
    )
    expect(limitArgument(["streams", "images", "reported"]).description).toBe(
      "The most entries each of `streams`, `images` and `reported` holds, 1 to 200; 50 by default. What is left out is counted under `cut`.",
    )
  })

  test("keeps the first entries, and counts what it leaves out", () => {
    const counts: Cut = {}
    expect(capped([1, 2, 3, 4, 5], 2, "streams", counts)).toEqual([1, 2])
    expect(capped([1, 2], 2, "images", counts)).toEqual([1, 2])
    expect(counts).toEqual({ streams: 3 })
  })
})

describe("what an error carries of the lines a program said", () => {
  /** This many lines, each with its number. */
  const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index}`)

  test("is nothing where the program said nothing", () => {
    expect(reportedDetails([])).toEqual({})
  })

  test("is every line, with nothing counted, where they are within the limit of a list", () => {
    expect(reportedDetails(lines(2))).toStrictEqual({ reported: ["line 0", "line 1"] })
    expect(reportedDetails(lines(50))).toStrictEqual({ reported: lines(50) })
  })

  test("is the first lines of a list, with those left out counted", () => {
    expect(reportedDetails(lines(60))).toStrictEqual({ reported: lines(50), cut: { reported: 10 } })
  })
})

describe("a result that is too large", () => {
  const entry = { text: "x".repeat(90) }

  test("is left as it is where it fits", () => {
    const counts: Cut = {}
    const result = { streams: [entry, entry], reported: ["a line"], cut: counts }
    const lists = [
      { name: "reported", entries: result.reported, excerpts: true as const },
      { name: "streams", entries: result.streams },
    ]
    expect(fitResult(result, lists, counts, 1000)).toBe(result)
    expect(result).toEqual({ streams: [entry, entry], reported: ["a line"], cut: {} })
  })

  test("loses its excerpts first, the last of them first, and counts each", () => {
    const counts: Cut = {}
    const result = { streams: [entry, entry], reported: ["one", "two", "three".repeat(40)], cut: counts }
    const lists = [
      { name: "streams", entries: result.streams },
      { name: "reported", entries: result.reported, excerpts: true as const },
    ]
    fitResult(result, lists, counts, 300)
    expect(result).toEqual({ streams: [entry, entry], reported: ["one", "two"], cut: { reported: 1 } })
    expect(bytesOf(result)).toBeLessThanOrEqual(300)
  })

  test("then loses the last entries of its longest list, and still counts them all", () => {
    const counts: Cut = {}
    const streams = Array.from({ length: 30 }, (_, index) => ({ index, ...entry }))
    const images = Array.from({ length: 4 }, (_, index) => ({ index, ...entry }))
    const result = { streams, images, reported: ["a line"], cut: counts }
    const lists = [
      { name: "reported", entries: result.reported, excerpts: true as const },
      { name: "streams", entries: streams },
      { name: "images", entries: images },
    ]
    fitResult(result, lists, counts, 1200)
    expect(bytesOf(result)).toBeLessThanOrEqual(1200)
    expect(result.reported).toEqual([])
    expect(result.images.length + (counts.images ?? 0)).toBe(4)
    expect(result.streams.length + counts.streams!).toBe(30)
    // The longest list is cut down to the others before any of them loses an entry.
    expect(result.streams.length).toBeGreaterThanOrEqual(result.images.length)
    expect(result.streams.map(({ index }) => index)).toEqual(result.streams.map((_, index) => index))
    expect(counts.reported).toBe(1)
  })

  test("is a bug of its tool where nothing is left to cut", () => {
    const result = { note: "x".repeat(500), streams: [] as unknown[] }
    const fitting = () => fitResult(result, [{ name: "streams", entries: result.streams }], {}, 100)
    expect(fitting).toThrow(new ToolError("internal_error", "A result is over 100 bytes with nothing left to cut."))
  })

  test("is measured in bytes, not in characters", () => {
    const counts: Cut = {}
    const result = { reported: ["日本語の行".repeat(10), "second"], cut: counts }
    fitResult(result, [{ name: "reported", entries: result.reported, excerpts: true }], counts, 120)
    expect(bytesOf(result)).toBeLessThanOrEqual(120)
    expect(result.reported).toEqual([])
  })
})

/** Waits until a signal aborts. */
const aborted = (signal: AbortSignal) =>
  new Promise((resolve) => (signal.aborted ? resolve(undefined) : signal.addEventListener("abort", resolve)))

describe("the time a call has", () => {
  test("has not passed while the call runs, and counts down", () => {
    const limit = startTimeLimit(60_000)
    try {
      expect([limit.passed(), limit.stopped(), limit.signal.aborted, limit.seconds]).toEqual([
        false,
        undefined,
        false,
        60,
      ])
      expect(limit.left()).toBeGreaterThan(59_000)
      expect(limit.left()).toBeLessThanOrEqual(60_000)
      expect(() => limit.live()).not.toThrow()
    } finally {
      limit.end()
    }
  })

  test("has passed from the start for a call that has none, and then stops what goes by its signal", async () => {
    const limit = startTimeLimit(0)
    try {
      expect([limit.passed(), limit.left()]).toEqual([true, 0])
      await aborted(limit.signal)
      expect(limit.stopped()).toBe("time")
      // A call whose time passed was not cancelled.
      expect(() => limit.live()).not.toThrow()
    } finally {
      limit.end()
    }
  })

  test("stops what goes by its signal when the call is cancelled, with the call's own reason", () => {
    const call = new AbortController()
    const limit = startTimeLimit(60_000, call.signal)
    try {
      expect(limit.signal.aborted).toBe(false)
      const reason = abortError(AbortSignal.abort())
      call.abort(reason)
      expect([limit.signal.aborted, limit.stopped(), limit.passed()]).toEqual([true, "cancelled", false])
      expect(limit.signal.reason).toBe(reason)
      expect(() => limit.live()).toThrow(reason)
    } finally {
      limit.end()
    }
    const gone = new AbortController()
    gone.abort()
    const late = startTimeLimit(60_000, gone.signal)
    expect([late.signal.aborted, late.stopped()]).toEqual([true, "cancelled"])
    late.end()
  })

  test("keeps what stopped the call first, whatever happens after it", async () => {
    const call = new AbortController()
    const timed = startTimeLimit(0, call.signal)
    await aborted(timed.signal)
    call.abort()
    expect(timed.stopped()).toBe("time")
    timed.end()

    const cancelled = startTimeLimit(20, call.signal)
    expect(cancelled.stopped()).toBe("cancelled")
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect([cancelled.stopped(), cancelled.passed()]).toEqual(["cancelled", true])
    cancelled.end()
  })

  test("is watched no longer once the call has ended", async () => {
    const limit = startTimeLimit(5)
    limit.end()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect([limit.signal.aborted, limit.stopped(), limit.passed()]).toEqual([false, undefined, true])
  })
})

describe("a step that was stopped", () => {
  const slow = new ToolError("upstream_error", "ffprobe did not finish within 300 s.", {
    details: { program: "ffprobe", timeout_seconds: 300 },
  })

  test("ran out of time when the limit stopped it, or its program did not finish in time", async () => {
    const limit = startTimeLimit(0)
    await aborted(limit.signal)
    limit.end()
    expect(ranOutOfTime(abortError(limit.signal), limit)).toBe(true)
    expect(ranOutOfTime(slow, limit)).toBe(true)
    // The program's own time can end a moment before the limit's does.
    const running = startTimeLimit(60_000)
    running.end()
    expect(ranOutOfTime(slow, running)).toBe(true)
  })

  test("ran out of nothing when the call was cancelled first, also once its time has passed as well", async () => {
    const call = new AbortController()
    call.abort()
    const limit = startTimeLimit(0, call.signal)
    await new Promise((resolve) => setTimeout(resolve, 20))
    limit.end()
    expect(limit.passed()).toBe(true)
    expect(ranOutOfTime(abortError(limit.signal), limit)).toBe(false)
    expect(ranOutOfTime(slow, limit)).toBe(false)
  })

  test("ran out of nothing when something else stopped it, or it failed another way", () => {
    const limit = startTimeLimit(60_000)
    limit.end()
    expect(ranOutOfTime(abortError(AbortSignal.abort()), limit)).toBe(false)
    expect(ranOutOfTime(new ToolError("upstream_error", "ffprobe printed more than 8 MiB."), limit)).toBe(false)
    expect(ranOutOfTime(new ToolError("not_found", "ffprobe was not found."), limit)).toBe(false)
    expect(ranOutOfTime(new Error("a bug"), limit)).toBe(false)
  })
})

describe("what needed a program that is not ready", () => {
  test("is listed with the program, the reason and a sentence for a person", () => {
    expect(
      programNotRun("container", { ready: false, reason: "program_missing", program: "ffprobe", missing: "path" }),
    ).toEqual({
      what: "container",
      reason: "program_missing",
      program: "ffprobe",
      detail:
        "ffprobe is in no directory of PATH that is searched. A person installs it, or names it with the ffprobe_path setting.",
    })
    const lacking = {
      ready: false,
      reason: "build_lacks",
      program: "ffprobe",
      version: "7.1.6",
      lacks: ["demuxer mp3"],
    }
    expect(programNotRun("container", lacking as never)).toEqual({
      what: "container",
      reason: "build_lacks",
      program: "ffprobe",
      lacks: ["demuxer mp3"],
      detail: "This build of ffprobe (7.1.6) lacks demuxer mp3.",
    })
  })
})
