import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Tree } from "../paths"
import { holdDir, type HeldDir } from "./held"
import { makeHoldingPlace, put, said, told, type HoldingPlace } from "./held.testing"
import { modeOf, namesIn } from "./output.testing"

let place: HoldingPlace
let root: string
let out: string
let elsewhere: string

beforeEach(() => {
  place = makeHoldingPlace()
  ;({ root, out, elsewhere } = place)
})

afterEach(async () => {
  mock.restore()
  await place.remove()
})

const tree = (dir: string): Promise<Tree> => place.tree(dir)
const hold = (dir: string, kept: Tree[] = []): Promise<HeldDir> => place.hold(dir, kept)
const enter = (dir: HeldDir, name: string): Promise<HeldDir> => place.enter(dir, name)

describe("a held directory", () => {
  test("is the directory that was judged, by its real path and by what it is", async () => {
    const dir = await hold(out)
    expect(dir.path).toBe(out)
    expect(dir.info.isDirectory()).toBe(true)
  })

  test("makes a directory of mode 700 in it, and none where the name is taken, whatever has it", async () => {
    const dir = await hold(out)
    await dir.makeDir("still")
    expect(modeOf(join(out, "still"))).toBe("700")
    writeFileSync(join(out, "a-file"), "kept")
    symlinkSync(elsewhere, join(out, "a-link"))
    symlinkSync(join(root, "nothing"), join(out, "to-nothing"))
    for (const name of ["still", "a-file", "a-link", "to-nothing"]) {
      expect(await said(dir.makeDir(name))).toBe("EEXIST")
    }
    expect(namesIn(elsewhere)).toEqual([])
    expect(existsSync(join(root, "nothing"))).toBe(false)
  })

  test("holds a directory of it, with its path, and makes what is made there in that one", async () => {
    const dir = await hold(out)
    await dir.makeDir("still")
    const still = await enter(dir, "still")
    expect(still.path).toBe(join(out, "still"))
    await still.makeDir("call")
    await put(await enter(still, "call"), "a.txt", "whole")
    expect(readFileSync(join(out, "still", "call", "a.txt"), "utf8")).toBe("whole")
    expect(modeOf(join(out, "still", "call", "a.txt"))).toBe("600")
    expect(namesIn(join(out, "still", "call"))).toEqual(["a.txt"])
  })

  test("gives a file a name that nothing has, and leaves what has it as it is", async () => {
    const dir = await hold(out)
    writeFileSync(join(out, "taken.txt"), "old")
    symlinkSync(join(elsewhere, "target"), join(out, "linked.txt"))
    mkdirSync(join(out, "folder.txt"))
    for (const name of ["taken.txt", "linked.txt", "folder.txt"]) {
      expect(await said(put(dir, name, "new"))).toBe("EEXIST")
    }
    expect(readFileSync(join(out, "taken.txt"), "utf8")).toBe("old")
    expect(namesIn(elsewhere)).toEqual([])
    expect(namesIn(out)).toEqual(["folder.txt", "linked.txt", "taken.txt"])
  })

  test("creates no file under a name that is taken", async () => {
    const dir = await hold(out)
    writeFileSync(join(out, "taken"), "old")
    symlinkSync(join(elsewhere, "target"), join(out, "linked"))
    for (const name of ["taken", "linked"]) expect(await said(dir.create(name))).toBe("EEXIST")
    expect(namesIn(elsewhere)).toEqual([])
  })

  test("takes an empty directory away, and none that holds something", async () => {
    const dir = await hold(out)
    await dir.makeDir("empty")
    await dir.makeDir("full")
    writeFileSync(join(out, "full", "inside"), "")
    await dir.removeDir("empty", told(join(out, "empty")))
    expect(["ENOTEMPTY", "EEXIST"]).toContain(await said(dir.removeDir("full", told(join(out, "full")))))
    expect(namesIn(out)).toEqual(["full"])
  })

  test("takes away what it was told to and nothing else: a name that came to hold another thing stays", async () => {
    const dir = await hold(out)
    await dir.makeDir("made")
    writeFileSync(join(out, "written"), "the call's")
    const [made, written] = [told(join(out, "made")), told(join(out, "written"))]
    // Each is moved aside, and something else takes its name.
    renameSync(join(out, "made"), join(out, "made-aside"))
    renameSync(join(out, "written"), join(out, "written-aside"))
    mkdirSync(join(out, "made"))
    writeFileSync(join(out, "written"), "someone else's")
    symlinkSync(join(out, "written-aside"), join(out, "linked"))
    await dir.removeDir("made", made)
    await dir.remove("written", written)
    await dir.remove("linked", written)
    await dir.remove("absent", written)
    expect(namesIn(out)).toEqual(["linked", "made", "made-aside", "written", "written-aside"])
    await dir.remove("written-aside", written)
    await dir.removeDir("made-aside", made)
    expect(namesIn(out)).toEqual(["linked", "made", "written"])
  })
})

describe("a held directory refuses", () => {
  const FORBIDDEN = { code: "forbidden", details: { setting: "output_dir" } }

  test("to enter a link, in the same words whatever the link leads to", async () => {
    const dir = await hold(out)
    symlinkSync(elsewhere, join(out, "to-a-directory"))
    symlinkSync(join(elsewhere, "absent"), join(out, "to-nothing"))
    writeFileSync(join(elsewhere, "a-file"), "")
    symlinkSync(join(elsewhere, "a-file"), join(out, "to-a-file"))
    const refusals = []
    for (const name of ["to-a-directory", "to-nothing", "to-a-file"]) {
      refusals.push(await dir.enter(name).catch((error: unknown) => error))
    }
    for (const refusal of refusals) {
      expect(refusal).toMatchObject(FORBIDDEN)
      expect((refusal as Error).message).toBe((refusals[0] as Error).message)
      expect((refusal as Error).message).toContain("is a link")
    }
  })

  test("to enter what is no directory, and what is not there", async () => {
    const dir = await hold(out)
    writeFileSync(join(out, "a-file"), "")
    expect(await dir.enter("a-file").catch((error: unknown) => error)).toMatchObject(FORBIDDEN)
    expect(await said(dir.enter("absent"))).toBe("ENOENT")
  })

  test("to enter a directory the tools keep their own files in", async () => {
    mkdirSync(join(out, "kept"))
    const dir = await hold(out, [await tree(join(out, "kept"))])
    expect(await dir.enter("kept").catch((error: unknown) => error)).toMatchObject({
      code: "forbidden",
      details: { setting: "output_dir", reason: "kept" },
    })
  })

  test("what is no single name: a path, a way up, and nothing", async () => {
    const dir = await hold(out)
    mkdirSync(join(out, "sub"))
    writeFileSync(join(out, "sub", "inside"), "kept")
    const inside = told(join(out, "sub", "inside"))
    for (const name of ["", ".", "..", "sub/new", "../sibling", "a\u0000b"]) {
      const tried = [
        dir.makeDir(name),
        dir.enter(name),
        dir.create(name),
        dir.name("sub", name, inside),
        dir.name(name, "new", inside),
        dir.remove(name, inside),
        dir.removeDir(name, inside),
      ].map(said)
      expect([name, await Promise.all(tried)]).toEqual([name, Array(tried.length).fill("internal_error")])
    }
    await expect(dir.remove("sub/inside", inside)).rejects.toMatchObject({ code: "internal_error" })
    expect(namesIn(root)).toEqual(["elsewhere", "out"])
    expect(namesIn(join(out, "sub"))).toEqual(["inside"])
  })

  test("a directory that is no longer the one that was judged, or is gone", async () => {
    const judged = await tree(out)
    renameSync(out, join(root, "moved"))
    expect(await holdDir(judged, []).catch((error: unknown) => error)).toMatchObject({ code: "stale" })
    mkdirSync(out)
    expect(await holdDir(judged, []).catch((error: unknown) => error)).toMatchObject({ code: "stale" })
  })
})
