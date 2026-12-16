import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { treeOf, type Tree } from "../paths"
import { leadsOutside } from "./links"
import { makePlace, type Place } from "./programs.testing"

let place: Place
/** The working directory of the place, as the tree it is. */
let tree: Tree

beforeEach(async () => {
  place = makePlace()
  tree = (await treeOf(place.cwd))!
})

afterEach(() => {
  place.remove()
})

/** Makes a file at `path`, with its directories, and gives the path. */
function file(...parts: string[]): string {
  const path = join(place.root, ...parts)
  mkdirSync(join(path, ".."), { recursive: true })
  writeFileSync(path, "")
  return path
}

/** Makes a link at `<root>/<at>` to `target`, as written, and gives the link's path. */
function link(target: string, ...at: string[]): string {
  const path = join(place.root, ...at)
  mkdirSync(join(path, ".."), { recursive: true })
  symlinkSync(target, path)
  return path
}

describe("where a path leads", () => {
  test("is the path itself when no link is on the way", async () => {
    const real = file("cellar", "ffmpeg")
    expect(await leadsOutside(real, tree)).toBe(real)
    expect(await leadsOutside(`${place.root}//cellar/./../cellar/ffmpeg`, tree)).toBe(real)
  })

  test("takes a `..` from where a link led, not from the path as it is written", async () => {
    const real = file("store", "pack", "ffmpeg")
    file("store", "ffmpeg-beside")
    file("ffmpeg-beside")
    link(join(place.root, "store", "pack"), "current")
    // Written, `current/..` is the root of the place; followed, it is `store`.
    expect(await leadsOutside(`${place.root}/current/../pack/ffmpeg`, tree)).toBe(real)
    expect(await leadsOutside(`${place.root}/current/../ffmpeg-beside`, tree)).toBe(
      join(place.root, "store", "ffmpeg-beside"),
    )
  })

  test("is nowhere when a `..` after a link leads into the tree", async () => {
    mkdirSync(join(place.cwd, "sub"))
    file("work", "ffmpeg")
    link(join(place.cwd, "sub"), "aside")
    // Written, `aside/../ffmpeg` is a file of the place's root, which is not there; followed, it is the tree's.
    expect(await leadsOutside(`${place.root}/aside/../ffmpeg`, tree)).toBeUndefined()
  })

  test("is nowhere where a file is read as a directory, as the system has it", async () => {
    const note = file("cellar", "note")
    mkdirSync(join(place.root, "cellar", "bin"))
    for (const after of ["/", "/.", "/..", "/../bin", "/x"]) {
      expect(await leadsOutside(`${note}${after}`, tree)).toBeUndefined()
    }
    // Through a link the same holds for the file the link leads to.
    const linked = link(note, "bin", "note")
    expect(await leadsOutside(linked, tree)).toBe(note)
    expect(await leadsOutside(`${linked}/../bin`, tree)).toBeUndefined()
  })

  test("is nowhere for a relative path", async () => {
    expect(await leadsOutside("bin/ffmpeg", tree)).toBeUndefined()
    expect(await leadsOutside("", tree)).toBeUndefined()
  })

  test("is the end of a chain of links outside the tree, absolute or relative", async () => {
    const real = file("cellar", "8.1", "bin", "ffmpeg")
    link(join("..", "cellar", "8.1", "bin", "ffmpeg"), "opt", "ffmpeg")
    link(join(place.root, "opt", "ffmpeg"), "alternatives", "ffmpeg")
    const first = link(join("..", "alternatives", "ffmpeg"), "bin", "ffmpeg")
    expect(await leadsOutside(first, tree)).toBe(real)
  })

  test("goes through a directory that is a link outside the tree", async () => {
    const real = file("store", "abc", "bin", "ffmpeg")
    link(join(place.root, "store", "abc"), "profile")
    expect(await leadsOutside(join(place.root, "profile", "bin", "ffmpeg"), tree)).toBe(real)
  })

  test("is nowhere when the end is inside the tree", async () => {
    const carried = file("work", "tools", "ffmpeg")
    expect(await leadsOutside(carried, tree)).toBeUndefined()
    expect(await leadsOutside(link(carried, "bin", "ffmpeg"), tree)).toBeUndefined()
    expect(await leadsOutside(link(join(place.cwd, "tools"), "bin", "tools"), tree)).toBeUndefined()
  })

  test("is nowhere when a link of the tree is on the way, though the end is outside it", async () => {
    const real = file("cellar", "ffmpeg")
    link(real, "work", "hop")
    expect(await leadsOutside(link(join(place.cwd, "hop"), "bin", "ffmpeg"), tree)).toBeUndefined()
    link(join(place.root, "cellar"), "work", "dir")
    expect(await leadsOutside(link(join(place.cwd, "dir", "ffmpeg"), "bin", "ffprobe"), tree)).toBeUndefined()
    expect(await leadsOutside(join(place.cwd, "dir"), tree)).toBeUndefined()
  })

  test("is nowhere for a link to nothing, a loop of links and a path that is not there", async () => {
    expect(await leadsOutside(link(join(place.root, "absent"), "bin", "dangling"), tree)).toBeUndefined()
    link(join(place.root, "bin", "b"), "bin", "a")
    link(join(place.root, "bin", "a"), "bin", "b")
    expect(await leadsOutside(join(place.root, "bin", "a"), tree)).toBeUndefined()
    expect(await leadsOutside(join(place.root, "none", "ffmpeg"), tree)).toBeUndefined()
  })

  test("is nowhere under another name of the tree, which its real path does not show", async () => {
    const carried = file("work", "tools", "ffmpeg")
    const real = file("cellar", "ffmpeg")
    link(real, "work", "hop")
    // The same directory, as if it were known by a path that is not the one its files resolve to.
    const renamed: Tree = { ...tree, path: join(place.root, "another-name") }
    expect(await leadsOutside(carried, renamed)).toBeUndefined()
    expect(await leadsOutside(link(join(place.cwd, "hop"), "bin", "ffmpeg"), renamed)).toBeUndefined()
    expect(await leadsOutside(real, renamed)).toBe(real)
  })

  test("is nowhere through a firmlink's other name of the tree, where the system has one", async () => {
    const carried = file("work", "tools", "ffmpeg")
    const other = join("/System/Volumes/Data", carried)
    if (!existsSync(other)) return
    expect(await leadsOutside(other, tree)).toBeUndefined()
    expect(await leadsOutside(join("/System/Volumes/Data", file("cellar", "ffmpeg")), tree)).toBeDefined()
  })

  test("tells a link of the tree by the directory it lies in, however that is spelled", async () => {
    const shouted = place.cwd.toUpperCase()
    if (shouted === place.cwd || !existsSync(shouted)) return
    const real = file("cellar", "ffmpeg")
    link(real, "work", "hop")
    expect(await leadsOutside(link(join(shouted, "hop"), "bin", "ffmpeg"), tree)).toBeUndefined()
  })
})
