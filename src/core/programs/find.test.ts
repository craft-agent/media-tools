import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isToolError } from "../errors"
import { treeOf } from "../paths"
import { findProgram, planSearch, toldName } from "./find"
import { contextOf, fakeProgram, makePlace, type Place } from "./programs.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
})

afterEach(() => {
  place.remove()
})

/** A further directory of programs in the place, outside the working directory. */
function another(name: string): string {
  const dir = join(place.root, name)
  mkdirSync(dir)
  return dir
}

const searched = async (directories: string[]) => (await planSearch(contextOf(place, directories))).directories

describe("the directories of PATH that are searched", () => {
  test("are the absolute ones that exist, in order and each once", async () => {
    const second = another("second")
    const absent = join(place.root, "absent")
    expect(await searched([place.bin, second, place.bin, "", "relative/bin", ".", absent])).toEqual([place.bin, second])
  })

  test("leave out the working directory and what is inside it", async () => {
    const inside = join(place.cwd, "node_modules", ".bin")
    mkdirSync(inside, { recursive: true })
    expect(await searched([inside, place.cwd, place.bin])).toEqual([place.bin])
  })

  test("are told by where they lead, through a link or a `..`", async () => {
    const inside = join(place.cwd, "tools")
    mkdirSync(inside)
    symlinkSync(inside, join(place.root, "in"))
    const second = another("second")
    symlinkSync(second, join(place.root, "out"))
    const listed = [join(place.root, "in"), join(place.root, "out"), `${place.bin}/../second`, place.bin]
    expect(await searched(listed)).toEqual([second, place.bin])
    // Written, `in/..` is the place's root; followed, it is the working directory.
    mkdirSync(join(place.root, "tools"))
    expect(await searched([`${place.root}/in/../tools`])).toEqual([])
  })

  test("are the same directory however its name is spelled, where the volume folds case", async () => {
    const shouted = place.cwd.toUpperCase()
    if (shouted === place.cwd || !existsSync(shouted)) return
    mkdirSync(join(place.cwd, "bin"))
    expect(await searched([join(shouted, "bin"), place.bin.toUpperCase()])).toEqual([place.bin])
  })

  test("leave out the working directory under a firmlink's other name, where the system has one", async () => {
    const inside = join(place.cwd, "bin")
    mkdirSync(inside)
    const other = join("/System/Volumes/Data", inside)
    if (!existsSync(other)) return
    expect(await searched([other, place.bin])).toEqual([place.bin])
  })

  test("are directories: a file listed in PATH is not one", async () => {
    const listed = join(place.root, "a-file")
    writeFileSync(listed, "")
    expect(await searched([listed, `${listed}/`, place.bin])).toEqual([place.bin])
  })

  test("are not those whose real name holds the separator of the list", async () => {
    const odd = join(place.root, "odd:relative")
    mkdirSync(odd)
    symlinkSync(odd, join(place.root, "plain"))
    expect(await searched([join(place.root, "plain"), place.bin])).toEqual([place.bin])
  })

  test("are told against the real working directory when a call names it by a link", async () => {
    const inside = join(place.cwd, "bin")
    mkdirSync(inside)
    const alias = join(place.root, "alias")
    symlinkSync(place.cwd, alias)
    const ctx = { ...contextOf(place, [join(alias, "bin"), inside, place.bin]), cwd: alias }
    expect((await planSearch(ctx)).directories).toEqual([place.bin])
  })

  test("are none when the working directory is the root, which holds every directory", async () => {
    const ctx = { ...contextOf(place), cwd: "/" }
    expect((await planSearch(ctx)).directories).toEqual([])
    fakeProgram(place.bin, "ffmpeg")
    expect(await findProgram("ffmpeg", ctx)).toEqual({ name: "ffmpeg", missing: "path" })
  })

  test("are none when the working directory cannot be resolved", async () => {
    const ctx = contextOf(place)
    rmSync(place.cwd, { recursive: true })
    expect(await planSearch(ctx)).toEqual({ cwd: undefined, directories: [], unsearched: [] })
  })

  test("are none without an environment", async () => {
    expect((await planSearch({ cwd: place.cwd })).directories).toEqual([])
  })
})

describe("the entries of PATH that are not searched", () => {
  test("are those that are relative, and those that are there and lie in the working directory, each once", async () => {
    const inside = join(place.cwd, "node_modules", ".bin")
    mkdirSync(inside, { recursive: true })
    symlinkSync(inside, join(place.root, "in"))
    const listed = ["node_modules/.bin", inside, place.bin, ".", "", join(place.root, "in"), inside, "."]
    expect((await planSearch(contextOf(place, listed))).unsearched).toEqual([
      { listed: "node_modules/.bin", why: "relative" },
      { listed: inside, why: "working_directory" },
      { listed: ".", why: "relative" },
      { listed: "", why: "relative" },
      { listed: join(place.root, "in"), why: "working_directory" },
    ])
  })

  test("are not those that lead nowhere, or are no directory, or come twice: nothing was passed over there", async () => {
    for (const dir of [place.root, place.cwd]) writeFileSync(join(dir, "a-file"), "")
    const absent = [join(place.root, "absent"), join(place.cwd, "absent")]
    const files = [join(place.root, "a-file"), join(place.cwd, "a-file")]
    const listed = [...absent, ...files, place.bin, place.bin]
    expect(await planSearch(contextOf(place, listed))).toMatchObject({ directories: [place.bin], unsearched: [] })
  })

  test("hold the empty entry an empty PATH is, which stands for the current directory", async () => {
    const empty = { directories: [], unsearched: [{ listed: "", why: "relative" }] }
    for (const listed of [[], ["", ""]]) expect(await planSearch(contextOf(place, listed))).toMatchObject(empty)
  })
})

describe("a program on PATH", () => {
  test("is found in the first directory that holds it", async () => {
    const second = another("second")
    fakeProgram(second, "ffmpeg")
    const first = fakeProgram(place.bin, "ffmpeg")
    expect(await findProgram("ffmpeg", contextOf(place, [place.bin, second]))).toEqual({
      name: "ffmpeg",
      path: first,
      file: first,
      from: "path",
    })
  })

  test("is missing when no searched directory holds it", async () => {
    fakeProgram(place.bin, "ffprobe")
    expect(await findProgram("ffmpeg", contextOf(place))).toEqual({ name: "ffmpeg", missing: "path" })
  })

  test("is not one inside the working directory, whatever PATH says", async () => {
    fakeProgram(place.cwd, "ffmpeg")
    const ctx = contextOf(place, [place.cwd, ".", place.bin])
    expect(await findProgram("ffmpeg", ctx)).toEqual({ name: "ffmpeg", missing: "path" })
  })

  test("is not looked for at all when the working directory cannot be resolved", async () => {
    fakeProgram(place.bin, "ffmpeg")
    const ctx = contextOf(place)
    rmSync(place.cwd, { recursive: true })
    expect(await findProgram("ffmpeg", ctx)).toEqual({ name: "ffmpeg", missing: "path" })
  })

  test("is not a link that leads into the working directory", async () => {
    const carried = fakeProgram(place.cwd, "carried")
    symlinkSync(carried, join(place.bin, "ffmpeg"))
    const second = another("second")
    const real = fakeProgram(second, "ffmpeg")
    expect(await findProgram("ffmpeg", contextOf(place, [place.bin, second]))).toEqual({
      name: "ffmpeg",
      path: real,
      file: real,
      from: "path",
    })
  })

  test("is started as the file its link leads to", async () => {
    const real = fakeProgram(another("cellar"), "ffmpeg-8")
    const link = join(place.bin, "ffmpeg")
    symlinkSync(join("..", "cellar", "ffmpeg-8"), link)
    expect(await findProgram("ffmpeg", contextOf(place))).toEqual({
      name: "ffmpeg",
      path: link,
      file: real,
      from: "path",
    })
  })

  test("is not a link that passes through a link of the working directory, wherever that ends", async () => {
    const real = fakeProgram(another("cellar"), "ffmpeg-8")
    const hop = join(place.cwd, "hop")
    symlinkSync(real, hop)
    symlinkSync(hop, join(place.bin, "ffmpeg"))
    expect(await findProgram("ffmpeg", contextOf(place))).toEqual({ name: "ffmpeg", missing: "path" })
  })

  test("is neither a file the user may not execute, nor a directory, nor a link to nothing", async () => {
    const [second, third, fourth] = [another("second"), another("third"), another("fourth")]
    writeFileSync(join(place.bin, "ffmpeg"), "#!/bin/sh\n")
    chmodSync(join(place.bin, "ffmpeg"), 0o644)
    mkdirSync(join(second, "ffmpeg"))
    symlinkSync(join(place.root, "absent"), join(third, "ffmpeg"))
    const real = fakeProgram(fourth, "ffmpeg")
    expect(await findProgram("ffmpeg", contextOf(place, [place.bin, second, third, fourth]))).toMatchObject({
      path: real,
      from: "path",
    })
  })

  test("is looked for in the directories a call's search gave, when it is handed them", async () => {
    const second = another("second")
    const real = fakeProgram(second, "ffmpeg")
    fakeProgram(place.bin, "ffmpeg")
    const search = { cwd: await treeOf(place.cwd), directories: [second], unsearched: [] }
    expect(await findProgram("ffmpeg", contextOf(place), search)).toMatchObject({ path: real })
  })
})

describe("the name a found program is told", () => {
  test("is the name it was found by, when the file that is started is another", async () => {
    fakeProgram(another("cellar"), "launcher")
    symlinkSync(join("..", "cellar", "launcher"), join(place.bin, "ffmpeg"))
    const found = await findProgram("ffmpeg", contextOf(place))
    expect("file" in found && found.file).toBe(join(place.root, "cellar", "launcher"))
    expect("file" in found && toldName(found)).toBe("ffmpeg")
  })

  test("is left to the system when the program is started by the path it was found under", async () => {
    fakeProgram(place.bin, "ffmpeg")
    const found = await findProgram("ffmpeg", contextOf(place))
    expect("file" in found && toldName(found)).toBeUndefined()
  })
})

describe("a program a setting names", () => {
  test("is used before PATH is read, and started as it is named", async () => {
    fakeProgram(place.bin, "rsvg-convert")
    const real = fakeProgram(another("opt"), "rsvg-convert-2")
    const named = join(place.bin, "named")
    symlinkSync(real, named)
    const ctx = contextOf(place, [place.bin], { rsvg_convert_path: named })
    expect(await findProgram("rsvg-convert", ctx)).toEqual({
      name: "rsvg-convert",
      path: named,
      file: named,
      from: "setting",
    })
  })

  test("may be inside the working directory, since a person named it", async () => {
    const named = fakeProgram(place.cwd, "ffprobe")
    const ctx = contextOf(place, [], { ffprobe_path: named })
    expect(await findProgram("ffprobe", ctx)).toMatchObject({ file: named, from: "setting" })
  })

  test("is found also when the working directory cannot be resolved", async () => {
    const named = fakeProgram(another("opt"), "ffmpeg")
    const ctx = contextOf(place, [], { ffmpeg_path: named })
    rmSync(place.cwd, { recursive: true })
    expect(await findProgram("ffmpeg", ctx)).toMatchObject({ file: named, from: "setting" })
  })

  test("is not made up for from PATH when it cannot be run", async () => {
    fakeProgram(place.bin, "ffmpeg")
    const ctx = contextOf(place, [place.bin], { ffmpeg_path: join(place.root, "absent", "ffmpeg") })
    expect(await findProgram("ffmpeg", ctx)).toEqual({ name: "ffmpeg", missing: "setting" })
  })

  test("is one setting for each program", async () => {
    const named = fakeProgram(another("opt"), "ffmpeg")
    const ctx = contextOf(place, [], { ffmpeg_path: named })
    expect(await findProgram("ffprobe", ctx)).toEqual({ name: "ffprobe", missing: "path" })
  })

  test("must be one absolute path", async () => {
    for (const value of ["bin/ffmpeg", ["/usr/bin/ffmpeg"], true]) {
      const error = await findProgram("ffmpeg", contextOf(place, [], { ffmpeg_path: value })).catch((e: unknown) => e)
      expect(isToolError(error) && error.code).toBe("invalid_argument")
      expect((error as Error).message).toBe("The ffmpeg_path setting must be one absolute path.")
      expect(isToolError(error) && error.details).toEqual({ setting: "ffmpeg_path" })
    }
  })
})
