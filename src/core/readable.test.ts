import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isToolError } from "./errors"
import { placeOf, type ReadableContext } from "./readable"

/** A place with a working directory, a directory beside it that a setting may add, and one a call may not read. */
let root: string
let work: string
let extra: string
let elsewhere: string

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "readable-")))
  work = join(root, "work")
  extra = join(root, "extra")
  elsewhere = join(root, "elsewhere")
  for (const dir of [join(work, "sub"), join(extra, "deep"), elsewhere]) mkdirSync(dir, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const ctx = (more: Partial<ReadableContext> = {}): ReadableContext => ({ cwd: work, ...more })
const refusal = async (dir: string, context = ctx()) => placeOf(dir, context).catch((e: unknown) => e)
const OUTSIDE =
  "The directory is outside those a call may read: the working directory, the output directory and the directories the input_dirs setting adds. A person adds it to that setting to allow it."
const KEPT = {
  code: "forbidden",
  message: "The directory is one the tools keep their own files in, or inside one. Name another directory.",
}

describe("a directory a call may read", () => {
  test("is the working directory and what is spelled inside it, there or not", async () => {
    expect(await placeOf(work, ctx())).toEqual({ root: work, names: [], kept: [] })
    expect(await placeOf(join(work, "sub", "absent"), ctx())).toMatchObject({ root: work, names: ["sub", "absent"] })
    expect(await placeOf(join(work, "sub", "..", "other"), ctx())).toMatchObject({ root: work, names: ["other"] })
  })

  test("is a directory the input_dirs setting adds, and what is inside it", async () => {
    const context = ctx({ options: { input_dirs: [extra] } })
    expect(await placeOf(join(extra, "deep"), context)).toMatchObject({ root: extra, names: ["deep"] })
    expect(isToolError(await refusal(extra)) && isToolError(await refusal(join(extra, "deep")))).toBe(true)
  })

  test("is spelled as the directory was given, or by the directory's real path", async () => {
    symlinkSync(work, join(root, "given"))
    const context = ctx({ cwd: join(root, "given") })
    for (const dir of [join(root, "given", "sub"), join(work, "sub")]) {
      expect(await placeOf(dir, context)).toMatchObject({ root: work, names: ["sub"] })
    }
  })

  test("is told by how its path is spelled: a link below a root is a name like any other", async () => {
    symlinkSync(elsewhere, join(work, "out"))
    symlinkSync(join(root, "nothing"), join(work, "nowhere"))
    for (const link of ["out", "nowhere"]) {
      expect(await placeOf(join(work, link, "deeper"), ctx())).toMatchObject({ root: work, names: [link, "deeper"] })
    }
  })

  test("lies in the root nearest to it", async () => {
    // The setting names a link of the working directory: by that name the directory is a root, not a link below one.
    symlinkSync(extra, join(work, "added"))
    const context = ctx({ options: { input_dirs: [join(work, "added")] } })
    expect(await placeOf(join(work, "added", "deep"), context)).toMatchObject({ root: extra, names: ["deep"] })
    expect(await placeOf(join(work, "sub"), context)).toMatchObject({ root: work, names: ["sub"] })
  })

  test("is reached by a name outside the roots that leads into one, and by names alone from there", async () => {
    symlinkSync(work, join(elsewhere, "in"))
    symlinkSync(join(work, "sub"), join(elsewhere, "deep-in"))
    symlinkSync(elsewhere, join(work, "out"))
    expect(await placeOf(join(elsewhere, "in", "sub"), ctx())).toMatchObject({ root: work, names: ["sub"] })
    expect(await placeOf(join(elsewhere, "deep-in", "below"), ctx())).toMatchObject({
      root: work,
      names: ["sub", "below"],
    })
    // Only the part that leads in is followed: a link after it is a name, as it is under a root's own spelling.
    expect(await placeOf(join(elsewhere, "in", "out", "deeper"), ctx())).toMatchObject({
      root: work,
      names: ["out", "deeper"],
    })
    // So is a link below the root that the name outside leads to, or through.
    symlinkSync(join(work, "out", "deeper"), join(elsewhere, "through-a-link"))
    renameSync(join(work, "sub"), join(work, "moved"))
    symlinkSync(elsewhere, join(work, "sub"))
    for (const [outside, names] of [
      ["through-a-link", ["out", "deeper", "below"]],
      ["deep-in", ["sub", "below"]],
    ] as const) {
      expect(await placeOf(join(elsewhere, outside, "below"), ctx())).toMatchObject({ root: work, names })
    }
  })

  test("is reached by a link out there whose target is taken as it is written, up to the first root", async () => {
    const context = ctx({ options: { input_dirs: [extra] } })
    // The targets are written out: joined as paths, their `..` would be gone before the links were made.
    // A target that goes up before it comes in.
    symlinkSync("../work/sub", join(elsewhere, "around"))
    expect(await placeOf(join(elsewhere, "around", "below"), context)).toMatchObject({
      root: work,
      names: ["sub", "below"],
    })
    // A target that stays in the root it enters, whatever it writes on the way.
    symlinkSync(`${work}/sub/../other/.`, join(elsewhere, "within"))
    expect(await placeOf(join(elsewhere, "within"), context)).toMatchObject({ root: work, names: ["other"] })
    // A target that passes through a root and out of it again leads nowhere, also when it ends in another root.
    symlinkSync(`${work}/sub/../../extra/deep`, join(elsewhere, "through"))
    expect(await refusal(join(elsewhere, "through"), context)).toMatchObject({ code: "forbidden", message: OUTSIDE })
  })

  test("is a root under another name of it, told by what it is, where the system has one", async () => {
    // A firmlink's other name on macOS, and another spelling on a volume that folds case.
    for (const other of [join("/System/Volumes/Data", work), work.toUpperCase()]) {
      if (other === work || !existsSync(other)) continue
      expect(await placeOf(join(other, "sub"), ctx())).toMatchObject({ root: work, names: ["sub"] })
    }
  })
})

describe("the output directory", () => {
  test("is a directory a call may read once it is there, with what is inside it", async () => {
    const context = ctx({ options: { output_dir: extra } })
    expect(await placeOf(extra, context)).toMatchObject({ root: extra, names: [] })
    expect(await placeOf(join(extra, "still", "absent"), context)).toMatchObject({
      root: extra,
      names: ["still", "absent"],
    })
    // The setting names it through a link: it is a root by that name and by its real path.
    symlinkSync(extra, join(root, "saved"))
    const linked = ctx({ options: { output_dir: join(root, "saved") } })
    for (const dir of [join(root, "saved", "deep"), join(extra, "deep")]) {
      expect(await placeOf(dir, linked)).toMatchObject({ root: extra, names: ["deep"] })
    }
  })

  test("adds nothing to read while it is not there", async () => {
    const later = join(root, "later")
    const context = ctx({ options: { output_dir: later } })
    for (const dir of [later, join(later, "still")]) {
      expect(await refusal(dir, context)).toMatchObject({ code: "forbidden", message: OUTSIDE })
    }
    mkdirSync(later)
    expect(await placeOf(join(later, "still"), context)).toMatchObject({ root: later, names: ["still"] })
  })

  test("is the first such directory a link outside leads into, as any other is", async () => {
    // The link's target passes through the output directory and out of it again, into the working directory.
    symlinkSync(`${extra}/deep/../../work/sub`, join(elsewhere, "through"))
    expect(await placeOf(join(elsewhere, "through"), ctx())).toMatchObject({ root: work, names: ["sub"] })
    const context = ctx({ options: { output_dir: extra } })
    expect(await refusal(join(elsewhere, "through"), context)).toMatchObject({ code: "forbidden", message: OUTSIDE })
  })

  test("adds nothing to read where it does not qualify as one", async () => {
    const runtime = { cli: "tools-cli", env: { HOME: extra } }
    for (const context of [
      // The home directory, a directory that holds what the tools keep, and one the tools keep.
      ctx({ options: { output_dir: extra }, runtime }),
      ctx({ options: { output_dir: extra }, ownDir: join(extra, "deep") }),
      ctx({ options: { output_dir: join(extra, "deep") }, ownDir: extra }),
    ]) {
      expect(await refusal(join(extra, "deep"), context)).toMatchObject({ code: "forbidden", message: OUTSIDE })
    }
  })
})

describe("a directory a call may not read", () => {
  test("is forbidden, naming the setting, in the same words whether or not it is there", async () => {
    for (const dir of [elsewhere, join(elsewhere, "absent"), join(elsewhere, "absent", "deeper"), root, "/"]) {
      const error = await refusal(dir)
      expect(isToolError(error) && error.code).toBe("forbidden")
      expect((error as Error).message).toBe(OUTSIDE)
      expect(isToolError(error) && error.details).toEqual({ setting: "input_dirs" })
    }
  })

  test("is one spelled outside through a name that leads nowhere, in a circle, or to another place outside", async () => {
    symlinkSync(join(root, "nothing"), join(elsewhere, "to-nothing"))
    symlinkSync(extra, join(elsewhere, "to-extra"))
    symlinkSync(join(elsewhere, "round"), join(elsewhere, "round"))
    for (const dir of ["to-nothing/sub", "to-extra/deep", "round/sub"]) {
      expect(await refusal(join(elsewhere, dir))).toMatchObject({ code: "forbidden", message: OUTSIDE })
    }
  })

  test("is everything when a root is where the tools keep their own files, or lies in it", async () => {
    const grants = { unattended: false, dir: work, key: undefined }
    for (const context of [ctx({ ownDir: work }), ctx({ ownDir: root }), ctx({ grants })]) {
      for (const dir of [work, join(work, "sub"), join(work, "absent")]) {
        expect(await refusal(dir, context)).toMatchObject(KEPT)
      }
    }
  })

  test("is internal_error when the path is relative, which no caller should pass", async () => {
    expect(await refusal("work/sub")).toMatchObject({ code: "internal_error" })
  })
})

describe("the directories the tools keep their own files in", () => {
  test("go with a place as what they are, for whoever opens something there; one that is not there is left out", async () => {
    const own = join(work, "node_modules", "the-tools")
    mkdirSync(own, { recursive: true })
    const context = ctx({ ownDir: own, grants: { unattended: false, dir: join(extra, "grants"), key: undefined } })
    const place = await placeOf(join(work, "sub"), context)
    expect(place.kept.map((tree) => tree.path)).toEqual([own])
    expect(place).toMatchObject({ root: work, names: ["sub"] })
  })
})
