import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { putBytes } from "../../file/file.testing"
import { PNG_START } from "../../file/picture/picture.testing"
import { ToolError } from "../../errors"
import * as judged from "../../judged"
import { contextOf, makePlace, type Place } from "../../programs/programs.testing"
import { MAX_WRITTEN_SAMPLES } from "../../samples/limits"
import { thrownBy } from "../edit/edit.testing"
import { putWav } from "../read.testing"
import { operationsOf } from "./operations"
import { askedSounds, collectorOf, refusedOf, withAudioSources, type AskedSound } from "./sources"

/** What a sound of more samples than a tool holds is refused with. */
const TOO_LONG = { code: "invalid_argument", details: { limit_samples: MAX_WRITTEN_SAMPLES } }

/**
 * Runs `use` in a runtime that makes a `Float64Array` of so many samples by `make`, and gives what `use` threw with
 * the length of each array it asked for.
 */
function inRuntime(make: (length: number) => object, use: () => unknown): { thrown: unknown; asked: number[] } {
  const real = globalThis.Float64Array
  const asked: number[] = []
  globalThis.Float64Array = class {
    constructor(length: number) {
      asked.push(length)
      return make(length)
    }
  } as unknown as Float64ArrayConstructor
  try {
    return { thrown: thrownBy(use), asked }
  } finally {
    globalThis.Float64Array = real
  }
}

/** What `use` throws in a runtime that gives no memory for a `Float64Array`. */
function thrownWithoutRoom(use: () => unknown): unknown {
  const refuse = () => {
    throw new RangeError("Out of memory")
  }
  return inRuntime(refuse, use).thrown
}

/** The failure of a call the runtime gave no room of so many samples. */
const noRoomFor = (samples: number) => ({ code: "upstream_error", details: { samples, bytes: samples * 8 } })

/** A piece that says it holds so many samples, and holds none. */
const claimed = (length: number) => ({ length }) as Float64Array

describe("the sounds a call asks for", () => {
  test("are its own, then the one each `append` joins, with the place of that operation", () => {
    const operations = operationsOf([
      { op: "append", path: "b.wav", stream: 0 },
      { op: "reverse" },
      { op: "append", path: "a" },
    ])
    expect(askedSounds("c.wav", 2, operations)).toStrictEqual([
      { path: "c.wav", stream: 2 },
      { path: "b.wav", stream: 0, place: 1 },
      { path: "a", place: 3 },
    ])
    expect(askedSounds("c.wav", undefined, [])).toStrictEqual([{ path: "c.wav" }])
  })
})

describe("what is thrown for a sound a call asks for", () => {
  const joined: AskedSound = { path: "b.wav", place: 3 }
  const refusal = new ToolError("forbidden", "No.", { details: { reason: "outside" } })

  test("says of a refusal of an appended sound which operation joins it, and keeps its code and details", () => {
    expect(refusedOf(joined, refusal)).toMatchObject({
      code: "forbidden",
      message: "Operation 3 (append): No.",
      details: { operation: 3, reason: "outside" },
      cause: refusal,
    })
  })

  test("is the refusal as it is for the call's own sound", () => {
    expect(refusedOf({ path: "a.wav" }, refusal)).toBe(refusal)
  })

  test.each([new ToolError("internal_error", "A mistake."), new Error("Something else.")])(
    "is what was thrown where it is no refusal: %s",
    (thrown) => {
      expect(refusedOf(joined, thrown)).toBe(thrown)
    },
  )
})

describe("the files of the sources", () => {
  /** The place a test runs in. */
  let place: Place

  beforeEach(() => {
    place = makePlace()
  })

  afterEach(() => {
    mock.restore()
    place.remove()
  })

  /** Has every file a call opens say when it is closed, and gives whether each was, in the order they were opened. */
  function watchOpened(): { closed: boolean }[] {
    const open = judged.openJudged
    const opened: { closed: boolean }[] = []
    spyOn(judged, "openJudged").mockImplementation(async (...args) => {
      const file = await open(...args)
      const one = { closed: false }
      opened.push(one)
      return {
        ...file,
        async close() {
          one.closed = true
          await file.close()
        },
      }
    })
    return opened
  }

  test.each<[said: string, last: () => string, files: number]>([
    ["all are used", () => putWav(place, [0.5], {}, "last.wav"), 2],
    ["one holds no sound", () => putBytes(place, "last.wav", PNG_START), 2],
    ["one is not there", () => "none.wav", 1],
  ])("are each closed where %s", async (_, last, files) => {
    const asked = [{ path: putWav(place, [0.5]) }, { path: last(), place: 1 }]
    const opened = watchOpened()
    await withAudioSources(asked, contextOf(place), async () => {}).catch(() => {})
    expect(opened).toEqual(Array.from({ length: files }, () => ({ closed: true })))
  })

  test("that fail to open an appended sound by a mistake of the tool throw it as it is", async () => {
    const mistake = new ToolError("internal_error", "A mistake.")
    const open = judged.openJudged
    spyOn(judged, "openJudged").mockImplementation(async (path, ctx) => {
      if (path === "b.wav") throw mistake
      return open(path, ctx)
    })
    const asked = [{ path: putWav(place, [0.5]) }, { path: "b.wav", place: 1 }]
    const thrown = await withAudioSources(asked, contextOf(place), async () => {}).catch((error: unknown) => error)
    expect(thrown).toBe(mistake)
  })
})

describe("a sound that is collected", () => {
  test("is put together from its pieces where its frames are told", () => {
    const collector = collectorOf({ rate: 8000, channels: 2, frames: 3 })
    collector.take(Float64Array.of(1, 2))
    collector.take(Float64Array.of(3, 4, 5, 6))
    expect(collector.done()).toStrictEqual({ rate: 8000, channels: 2, samples: Float64Array.of(1, 2, 3, 4, 5, 6) })
  })

  test("is put together where its frames are not told, of a copy of each piece", () => {
    const collector = collectorOf({ rate: 8000, channels: 1 })
    const piece = Float64Array.of(1, 2)
    collector.take(piece)
    piece.set([3, 4])
    collector.take(piece)
    collector.take(Float64Array.of(5))
    expect(collector.done().samples).toEqual(Float64Array.of(1, 2, 3, 4, 5))
  })

  test.each([3, undefined])("keeps the names it was told (frames: %p)", (frames) => {
    const told = { rate: 8000, channels: 1, ...(frames === undefined ? {} : { frames: 1 }) }
    const named = collectorOf({ ...told, names: ["FC"] })
    const unnamed = collectorOf(told)
    named.take(Float64Array.of(1))
    unnamed.take(Float64Array.of(1))
    expect(named.done()).toStrictEqual({ rate: 8000, channels: 1, names: ["FC"], samples: Float64Array.of(1) })
    expect(unnamed.done()).toStrictEqual({ rate: 8000, channels: 1, samples: Float64Array.of(1) })
  })

  test("of a told length past the most a tool holds is refused before any room is asked for", () => {
    const told = { rate: 8000, channels: 2, frames: MAX_WRITTEN_SAMPLES / 2 + 1 }
    const { thrown, asked } = inRuntime(
      () => ({}),
      () => collectorOf(told),
    )
    expect(thrown).toMatchObject(TOO_LONG)
    expect(asked).toEqual([])
  })

  test("is refused at the piece that passes the most a tool holds, which is not copied", () => {
    const collector = collectorOf({ rate: 8000, channels: 1 })
    // Arrays that take no room, so that the most a tool holds can be handed on.
    const { thrown, asked } = inRuntime(
      () => ({ set() {} }),
      () => {
        collector.take(claimed(MAX_WRITTEN_SAMPLES))
        collector.take(claimed(1))
      },
    )
    expect(thrown).toMatchObject(TOO_LONG)
    expect(asked).toEqual([MAX_WRITTEN_SAMPLES])
  })

  test("of a told length takes its room through `roomFor`, at once", () => {
    const told = { rate: 8000, channels: 2, frames: 3 }
    expect(thrownWithoutRoom(() => collectorOf(told))).toMatchObject(noRoomFor(6))
  })

  test("takes the room for a copy of a piece through `roomFor`", () => {
    const collector = collectorOf({ rate: 8000, channels: 1 })
    const piece = Float64Array.of(1, 2)
    expect(thrownWithoutRoom(() => collector.take(piece))).toMatchObject(noRoomFor(2))
  })

  test("takes the room for its pieces put together through `roomFor`", () => {
    const collector = collectorOf({ rate: 8000, channels: 1 })
    collector.take(Float64Array.of(1, 2))
    collector.take(Float64Array.of(3))
    expect(thrownWithoutRoom(() => collector.done())).toMatchObject(noRoomFor(3))
  })

  test.each([0, undefined])("of no sample is refused (frames: %p)", (frames) => {
    const collector = collectorOf({ rate: 8000, channels: 1, ...(frames === undefined ? {} : { frames }) })
    expect(thrownBy(() => collector.done())).toMatchObject({
      code: "invalid_argument",
      message: "The sound holds no sample, so there is nothing to write.",
    })
  })
})
