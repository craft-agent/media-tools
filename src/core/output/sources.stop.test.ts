import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { isAbortError } from "../errors"
import type { JudgedFile } from "../judged"
import { MAX_SOURCES } from "../record/form"
import { MISUSE, bytes, failure, makeWritingPlace, pause, type WritingPlace } from "./output.testing"
import { startSources } from "./sources"
import { named, sourceFiles, standIn, type SourceFiles } from "./sources.testing"

let place: WritingPlace
let files: SourceFiles

beforeEach(() => {
  place = makeWritingPlace()
  files = sourceFiles()
})

afterEach(async () => {
  await files.close()
  place.remove()
})

/** A file of the working directory, opened as a call may read it. */
const source = (name: string, content: string | Uint8Array, dir?: string): Promise<JudgedFile> =>
  files.open(place, name, content, dir)

describe("a source that is not taken", () => {
  test("is one whose time passed while it was hashed: it may be asked for again", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"), 4)
    const time = new AbortController()
    clip.hold()
    const taken = sources.take(clip.file, time.signal)
    await clip.asked(1)
    time.abort()
    clip.release()
    expect(isAbortError(await failure(taken))).toBe(true)
    // It was read no further than the read its time passed in.
    expect(clip.reads).toEqual([0])
    expect(await sources.take(clip.file)).toEqual({ source: 0 })
    expect((await named(sources)).map((each) => each.name)).toEqual(["clip.mp4"])
  })

  test("is taken where its time passes as its last read ends: it was hashed whole", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    const time = new AbortController()
    // The read that finds the end of the file is the one its time passes in.
    clip.hold(8)
    const taken = sources.take(clip.file, time.signal)
    await clip.asked(2)
    time.abort()
    clip.release()
    expect(await taken).toEqual({ source: 0 })
  })

  test("is one whose time had passed before it was read, which leaves no source and fails no record", async () => {
    const sources = startSources()
    const kept = standIn("kept.mp4", bytes("kept"))
    const late = standIn("late.mp4", bytes("late"))
    const time = new AbortController()
    await sources.take(kept.file, time.signal)
    time.abort()
    expect(isAbortError(await failure(sources.take(late.file, time.signal)))).toBe(true)
    expect(late.reads).toEqual([])
    expect((await named(sources)).map((each) => each.name)).toEqual(["kept.mp4"])
  })

  test("fails the record where its time passes once the record is asked for", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"), 4)
    const time = new AbortController()
    clip.hold()
    const taken = sources.take(clip.file, time.signal)
    await clip.asked(1)
    sources.seal()
    const record = failure(sources.held())
    time.abort()
    clip.release()
    // The record was asked for with a source still being taken: a tool's mistake, and no cancellation of the call.
    const stopped = await failure(taken)
    expect(stopped).toMatchObject(MISUSE)
    expect(isAbortError(stopped)).toBe(false)
    expect(await record).toBe(stopped)
  })

  test("is one that could not be read, which fails the call", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    clip.refuse("EIO")
    const failed = await failure(sources.take(clip.file))
    expect(failed).toMatchObject({ code: "not_found", message: "The file could not be read." })
    expect(await failure(named(sources))).toBe(failed)
  })

  test("is one the tool closed, which is the tool's mistake", async () => {
    const closed = await source("closed.mp4", "the clip")
    await closed.close()
    expect(await failure(startSources().take(closed))).toMatchObject(MISUSE)
    const sources = startSources()
    const clip = await source("clip.mp4", "the clip")
    await sources.take(clip)
    await clip.close()
    expect(await failure(named(sources))).toMatchObject(MISUSE)
  })

  test("is one more than a call has", async () => {
    const sources = startSources()
    for (let count = 0; count < MAX_SOURCES; count++) {
      expect(await sources.take(standIn(`${count}.bin`, bytes("")).file)).toEqual({ source: count })
    }
    const more = standIn("more.bin", bytes(""))
    const refused = await failure(sources.take(more.file))
    expect(refused).toMatchObject(MISUSE)
    expect(more.reads).toEqual([])
    // A source the call was refused is one its record would lack, so no record is made.
    expect(await failure(named(sources))).toBe(refused)
  })

  test("is one the call is refused while its sources are told for the record, which then fails as well", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    await sources.take(clip.file)
    // The record is asked for, and the look at its source waits.
    clip.holdLooks()
    sources.seal()
    const record = failure(sources.held())
    await clip.looked()
    const refused = await failure(sources.take(standIn("late.mp4", bytes("late")).file))
    clip.release()
    expect(refused).toMatchObject(MISUSE)
    expect(await record).toBe(refused)
  })

  test("is refused without a word to whoever does not wait for the refusal", async () => {
    // A refusal nobody waits for is answered where it is made: one that was not would fail the tests after this.
    const sources = startSources()
    sources.seal()
    void sources.take(standIn("late.mp4", bytes("late")).file)
    await pause(10)
    expect(await failure(sources.held())).toMatchObject(MISUSE)
  })

  test("is one asked for after the record, or after the call ended; one that was taken is still given", async () => {
    const sealed = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    await sealed.take(clip.file)
    sealed.seal()
    const refused = await failure(sealed.take(standIn("late.mp4", bytes("late")).file))
    expect(refused).toMatchObject(MISUSE)
    expect(await sealed.take(clip.file)).toEqual({ source: 0 })
    expect(await failure(sealed.held())).toBe(refused)
    const ended = startSources()
    await ended.end()
    expect(await failure(ended.take(standIn("late.mp4", bytes("late")).file))).toMatchObject(MISUSE)
  })
})

describe("a call that is cancelled, or ends", () => {
  test("takes no source: not before a read, not between two, and not as the last one ends", async () => {
    const cancelled = new AbortController()
    cancelled.abort()
    const untouched = standIn("clip.mp4", bytes("the clip"))
    expect(isAbortError(await failure(startSources(cancelled.signal).take(untouched.file)))).toBe(true)
    expect(untouched.reads).toEqual([])
    // Between two reads, and in the read that finds the end of the file.
    for (const from of [0, 8]) {
      const cancel = new AbortController()
      const sources = startSources(cancel.signal)
      const clip = standIn("clip.mp4", bytes("the clip"), 4)
      clip.hold(from)
      const taken = sources.take(clip.file)
      await clip.asked(from === 0 ? 1 : 3)
      cancel.abort()
      clip.release()
      expect([from, isAbortError(await failure(taken))]).toEqual([from, true])
      expect(clip.reads).toEqual(from === 0 ? [0] : [0, 4, 8])
      expect(isAbortError(await failure(named(sources)))).toBe(true)
    }
  })

  test("gives its cancellation, whatever a read fails with in the same moment", async () => {
    for (const from of [0, 8]) {
      const cancel = new AbortController()
      const sources = startSources(cancel.signal)
      const clip = standIn("clip.mp4", bytes("the clip"))
      clip.hold(from)
      const taken = sources.take(clip.file)
      await clip.asked(from === 0 ? 1 : 2)
      // The read that waits fails as the call is cancelled.
      clip.refuse("EIO")
      cancel.abort()
      clip.release()
      expect([from, isAbortError(await failure(taken))]).toEqual([from, true])
      expect(isAbortError(await failure(named(sources)))).toBe(true)
    }
  })

  test("gives its cancellation, whatever the look after the last read fails with or finds", async () => {
    for (const refuse of [true, false]) {
      const cancel = new AbortController()
      const sources = startSources(cancel.signal)
      const clip = standIn("clip.mp4", bytes("the clip"))
      // Every byte is read, and the look that follows waits while the call is cancelled.
      clip.holdLooks()
      const taken = sources.take(clip.file)
      await clip.looked()
      if (refuse) clip.refuse("EIO")
      cancel.abort()
      clip.release()
      expect([refuse, isAbortError(await failure(taken))]).toEqual([refuse, true])
      expect(isAbortError(await failure(named(sources)))).toBe(true)
    }
  })

  test("gives its cancellation where the sources are told for the record as it is cancelled", async () => {
    for (const change of ["refused", "changed", "neither"]) {
      const cancel = new AbortController()
      const sources = startSources(cancel.signal)
      const clip = standIn("clip.mp4", bytes("the clip"))
      await sources.take(clip.file)
      // The record is asked for, and the look at its source waits while the call is cancelled.
      clip.holdLooks()
      const record = failure(named(sources))
      await clip.looked()
      if (change === "refused") clip.refuse("EIO")
      if (change === "changed") clip.now.mtimeNs += 1n
      cancel.abort()
      clip.release()
      expect([change, isAbortError(await record)]).toEqual([change, true])
    }
  })

  test("is cancelled by the time it was given where that is the call's own signal", async () => {
    const cancel = new AbortController()
    const sources = startSources(cancel.signal)
    const clip = standIn("clip.mp4", bytes("the clip"), 4)
    clip.hold()
    const taken = sources.take(clip.file, cancel.signal)
    await clip.asked(1)
    cancel.abort()
    clip.release()
    expect(isAbortError(await failure(taken))).toBe(true)
    // The call was cancelled, so the source is none that may be asked for again, and no record is made.
    expect(isAbortError(await failure(sources.take(clip.file)))).toBe(true)
    expect(isAbortError(await failure(named(sources)))).toBe(true)
  })

  test("stops what is being taken when it ends, and waits for it", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"), 4)
    clip.hold()
    const taken = sources.take(clip.file)
    await clip.asked(1)
    let ended = false
    const end = sources.end().then(() => void (ended = true))
    await pause()
    expect(ended).toBe(false)
    clip.release()
    await end
    expect(await failure(taken)).toMatchObject(MISUSE)
    expect(clip.reads).toEqual([0])
  })
})
