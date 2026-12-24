import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import type { JudgedFile } from "../judged"
import { bytes, failure, makeWritingPlace, pause, sha256, type WritingPlace } from "./output.testing"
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
/** What a call fails with where a source is no longer what it was. */
const STALE = { code: "stale" }

describe("a source of a call", () => {
  test("is named by the file's own name, with the size and the hash of all its bytes", async () => {
    const large = new Uint8Array(2_500_000).map((_, at) => at % 251)
    const sources = startSources()
    expect(await sources.take(await source("large one.BIN", large))).toEqual({ source: 0 })
    expect(await sources.take(await source("empty.bin", ""))).toEqual({ source: 1 })
    expect(await named(sources)).toEqual([
      { name: "large one.BIN", size_bytes: large.length, sha256: sha256(large) },
      { name: "empty.bin", size_bytes: 0, sha256: sha256("") },
    ])
  })

  test("has one place, however often and through however many opens it is taken", async () => {
    const sources = startSources()
    const first = await source("clip.mp4", "one")
    const again = await files.again(place, join(place.work, "clip.mp4"))
    // Two files of one name lie in two directories, and are two sources.
    const other = await source("clip.mp4", "another", join(place.work, "other"))
    const places = await Promise.all([first, other, again, first, other].map((file) => sources.take(file)))
    expect(places).toEqual([{ source: 0 }, { source: 1 }, { source: 0 }, { source: 0 }, { source: 1 }])
    expect((await named(sources)).map((each) => each.name)).toEqual(["clip.mp4", "clip.mp4"])
  })

  test("is taken after the one asked for before it, so the sources stand in the order they were asked for", async () => {
    const sources = startSources()
    const slow = standIn("slow.bin", bytes("slow"))
    const fast = standIn("fast.bin", bytes(""))
    slow.hold()
    const places = [sources.take(slow.file), sources.take(fast.file)]
    await slow.asked(1)
    await pause()
    // The second is not read while the first is.
    expect(fast.reads).toEqual([])
    slow.release()
    expect(await Promise.all(places)).toEqual([{ source: 0 }, { source: 1 }])
    expect((await named(sources)).map((each) => each.name)).toEqual(["slow.bin", "fast.bin"])
  })

  test("is one asking while it is taken, and gets a place nobody can change", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    const other = standIn("other.mp4", bytes("another"))
    clip.hold()
    const first = sources.take(clip.file)
    // Asked for again while it is taken, it is the same asking.
    expect(sources.take(clip.file)).toBe(first)
    clip.release()
    const given = await first
    await sources.take(other.file)
    expect(Object.isFrozen(given)).toBe(true)
    expect(() => ((given as { source: number }).source = 1)).toThrow()
    expect(await sources.take(clip.file)).toEqual({ source: 0 })
  })

  test("is hashed part by part, whatever a read gives", async () => {
    const content = bytes("a source read in parts")
    const sources = startSources()
    const parted = standIn("parts.bin", content, 5)
    await sources.take(parted.file)
    expect(parted.reads).toEqual([0, 5, 10, 15, 20, 22])
    expect(await named(sources)).toEqual([{ name: "parts.bin", size_bytes: 22, sha256: sha256(content) }])
  })
})

describe("a source that changed", () => {
  test("since the tool opened it fails as stale", async () => {
    const sources = startSources()
    const clip = await source("clip.mp4", "the clip")
    appendFileSync(join(place.work, "clip.mp4"), " and more")
    expect(await failure(sources.take(clip))).toMatchObject(STALE)
  })

  test("while it was hashed fails as stale, also where it is as long as it was", async () => {
    for (const change of [{ mtimeNs: 2_000n }, { ctimeNs: 2_000n }, { size: 9n }]) {
      const sources = startSources()
      const clip = standIn("clip.mp4", bytes("the clip"))
      clip.hold()
      const taken = sources.take(clip.file)
      await clip.asked(1)
      Object.assign(clip.now, change)
      clip.release()
      expect([change, await failure(taken)]).toEqual([change, expect.objectContaining(STALE)])
    }
  })

  test("by growing fails as stale at the first byte past its length, and is read no further", async () => {
    const sources = startSources()
    // The file had 8 bytes when it was opened, and has more by the time it is hashed.
    const clip = standIn("clip.mp4", bytes("the clip, and more that came since"), 4)
    Object.assign(clip.file.info, { size: 8n })
    expect(await failure(sources.take(clip.file))).toMatchObject(STALE)
    expect(clip.reads).toEqual([0, 4, 8])
  })

  test("before the record is made fails the record as stale", async () => {
    const sources = startSources()
    const clip = await source("clip.mp4", "the clip")
    expect(await sources.take(clip)).toEqual({ source: 0 })
    appendFileSync(join(place.work, "clip.mp4"), " and more")
    expect(await failure(named(sources))).toMatchObject(STALE)
  })

  test("is the call's failure from then on: asked for again it fails the same, and no record is made", async () => {
    const sources = startSources()
    const clip = standIn("clip.mp4", bytes("the clip"))
    const other = standIn("other.mp4", bytes("another"))
    clip.now.mtimeNs = 2_000n
    const failed = await failure(sources.take(clip.file))
    expect(failed).toMatchObject(STALE)
    expect(await failure(sources.take(clip.file))).toBe(failed)
    // A source asked for after it is still taken, and the record still fails with the first failure.
    expect(await sources.take(other.file)).toEqual({ source: 0 })
    expect(await failure(named(sources))).toBe(failed)
  })
})
