import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Tree } from "../paths"
import { GivenUnsure, holdDir, system, type HeldDir } from "./held"
import { makeHoldingPlace, put, said, told, type HoldingPlace } from "./held.testing"
import { namesIn, systemError } from "./output.testing"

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

describe("what keeps a write to its names", () => {
  test.if(process.platform === "linux")(
    "on Linux, is the held directory: what is made lands in it after it moved",
    async () => {
      const dir = await hold(out)
      renameSync(out, join(root, "moved"))
      symlinkSync(elsewhere, out)
      await dir.makeDir("late")
      await put(dir, "a.txt", "whole")
      expect(namesIn(join(root, "moved"))).toEqual(["a.txt", "late"])
      expect(namesIn(elsewhere)).toEqual([])
    },
  )

  test.if(process.platform === "linux")(
    "on Linux, is refused where the system's names of open files lead elsewhere",
    async () => {
      // Numbered links stand where the system keeps those names, one for each directory as it is opened.
      const names = join(root, "fd")
      mkdirSync(names)
      const real = system.open
      const leadTo = (target: string): void => {
        spyOn(system, "open").mockImplementation(async (path, flags, mode) => {
          const handle = await real(path, flags, mode)
          rmSync(join(names, String(handle.fd)), { force: true })
          symlinkSync(target, join(names, String(handle.fd)))
          return handle
        })
      }
      const judged = await tree(out)
      const refused = { code: "upstream_error" }
      // They lead to another place, and then to nowhere.
      leadTo(elsewhere)
      expect(await holdDir(judged, [], names).catch((error: unknown) => error)).toMatchObject(refused)
      mock.restore()
      expect(await holdDir(judged, [], join(root, "absent")).catch((error: unknown) => error)).toMatchObject(refused)
      // They lead to the held directory: right for it, and wrong for one entered from it.
      mkdirSync(join(out, "still"))
      leadTo(out)
      const dir = await place.hold(out, [], names)
      expect(await dir.enter("still").catch((error: unknown) => error)).toMatchObject(refused)
      expect(namesIn(elsewhere)).toEqual([])
    },
  )

  test.if(process.platform === "darwin")(
    "on macOS, is a look before each call: a link put on the way makes nothing",
    async () => {
      const dir = await hold(out)
      await dir.makeDir("still")
      const still = await enter(dir, "still")
      renameSync(join(out, "still"), join(root, "moved"))
      symlinkSync(elsewhere, join(out, "still"))
      const info = told(elsewhere)
      const calls = [
        () => still.create("a.txt"),
        () => still.makeDir("deeper"),
        () => still.enter("deeper"),
        () => still.name("a", "b", info),
        () => still.remove("a", info),
        () => still.removeDir("a", info),
      ]
      for (const call of calls) {
        expect(await call().catch((error: unknown) => error)).toMatchObject({ code: "forbidden" })
      }
      expect(namesIn(elsewhere)).toEqual([])
    },
  )

  test.if(process.platform === "darwin")(
    "on macOS, fails as stale where another directory took the held one's name",
    async () => {
      const dir = await hold(out)
      await dir.makeDir("still")
      const still = await enter(dir, "still")
      renameSync(join(out, "still"), join(root, "moved"))
      mkdirSync(join(out, "still"))
      expect(await said(still.create("a.txt"))).toBe("stale")
      expect(await said(still.makeDir("deeper"))).toBe("stale")
      expect(namesIn(join(out, "still"))).toEqual([])
    },
  )

  test("is a name told again once it is given: another file under it fails", async () => {
    const dir = await hold(out)
    const file = await dir.create(".temporary")
    const info = await file.stat({ bigint: true })
    await file.writeFile("whole")
    await file.close()
    // The link is made, and before the name is looked at again another file has taken it.
    const real = system.link
    spyOn(system, "link").mockImplementation(async (existing, name) => {
      await real(existing, name)
      unlinkSync(name)
      writeFileSync(name, "another")
    })
    const failure = await dir.name(".temporary", "a.txt", info).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(GivenUnsure)
    expect((failure as GivenUnsure).reason).toMatchObject({ code: "stale" })
    expect(readFileSync(join(out, "a.txt"), "utf8")).toBe("another")
  })

  test("says so where a name that was given cannot be looked at again", async () => {
    const dir = await hold(out)
    const file = await dir.create(".temporary")
    const info = await file.stat({ bigint: true })
    await file.close()
    const real = system.open
    spyOn(system, "open").mockImplementation((path, flags, mode) =>
      path.endsWith("/a.txt") ? Promise.reject(systemError("EMFILE")) : real(path, flags, mode),
    )
    const failure = await dir.name(".temporary", "a.txt", info).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(GivenUnsure)
    expect((failure as GivenUnsure).reason).toMatchObject({
      code: "upstream_error",
      details: { setting: "output_dir" },
    })
    expect((failure as Error).message).toStartWith("A file was given its name")
    expect(namesIn(out)).toEqual([".temporary", "a.txt"])
  })
})
