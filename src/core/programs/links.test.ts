import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { leadsOutside } from "./links"
import { makePlace, type Place } from "./programs.testing"

let place: Place

beforeEach(() => {
  place = makePlace()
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
    expect(await leadsOutside(real, place.cwd)).toBe(real)
    expect(await leadsOutside(`${place.root}//cellar/./../cellar/ffmpeg`, place.cwd)).toBe(real)
  })

  test("takes a `..` from where a link led, not from the path as it is written", async () => {
    const real = file("store", "pack", "ffmpeg")
    file("store", "ffmpeg-beside")
    file("ffmpeg-beside")
    link(join(place.root, "store", "pack"), "current")
    // Written, `current/..` is the root of the place; followed, it is `store`.
    expect(await leadsOutside(`${place.root}/current/../pack/ffmpeg`, place.cwd)).toBe(real)
    expect(await leadsOutside(`${place.root}/current/../ffmpeg-beside`, place.cwd)).toBe(
      join(place.root, "store", "ffmpeg-beside"),
    )
  })

  test("is nowhere when a `..` after a link leads into the tree", async () => {
    mkdirSync(join(place.cwd, "sub"))
    file("work", "ffmpeg")
    link(join(place.cwd, "sub"), "aside")
    // Written, `aside/../ffmpeg` is a file of the place's root, which is not there; followed, it is the tree's.
    expect(await leadsOutside(`${place.root}/aside/../ffmpeg`, place.cwd)).toBeUndefined()
  })

  test("is nowhere where a file is read as a directory, as the system has it", async () => {
    const note = file("cellar", "note")
    mkdirSync(join(place.root, "cellar", "bin"))
    for (const after of ["/", "/.", "/..", "/../bin", "/x"]) {
      expect(await leadsOutside(`${note}${after}`, place.cwd)).toBeUndefined()
    }
    // Through a link the same holds for the file the link leads to.
    const linked = link(note, "bin", "note")
    expect(await leadsOutside(linked, place.cwd)).toBe(note)
    expect(await leadsOutside(`${linked}/../bin`, place.cwd)).toBeUndefined()
  })

  test("is nowhere for a relative path", async () => {
    expect(await leadsOutside("bin/ffmpeg", place.cwd)).toBeUndefined()
    expect(await leadsOutside("", place.cwd)).toBeUndefined()
  })

  test("is the end of a chain of links outside the tree, absolute or relative", async () => {
    const real = file("cellar", "8.1", "bin", "ffmpeg")
    link(join("..", "cellar", "8.1", "bin", "ffmpeg"), "opt", "ffmpeg")
    link(join(place.root, "opt", "ffmpeg"), "alternatives", "ffmpeg")
    const first = link(join("..", "alternatives", "ffmpeg"), "bin", "ffmpeg")
    expect(await leadsOutside(first, place.cwd)).toBe(real)
  })

  test("goes through a directory that is a link outside the tree", async () => {
    const real = file("store", "abc", "bin", "ffmpeg")
    link(join(place.root, "store", "abc"), "profile")
    expect(await leadsOutside(join(place.root, "profile", "bin", "ffmpeg"), place.cwd)).toBe(real)
  })

  test("is nowhere when the end is inside the tree", async () => {
    const carried = file("work", "tools", "ffmpeg")
    expect(await leadsOutside(carried, place.cwd)).toBeUndefined()
    expect(await leadsOutside(link(carried, "bin", "ffmpeg"), place.cwd)).toBeUndefined()
    expect(await leadsOutside(link(join(place.cwd, "tools"), "bin", "tools"), place.cwd)).toBeUndefined()
  })

  test("is nowhere when a link of the tree is on the way, though the end is outside it", async () => {
    const real = file("cellar", "ffmpeg")
    link(real, "work", "hop")
    expect(await leadsOutside(link(join(place.cwd, "hop"), "bin", "ffmpeg"), place.cwd)).toBeUndefined()
    link(join(place.root, "cellar"), "work", "dir")
    expect(await leadsOutside(link(join(place.cwd, "dir", "ffmpeg"), "bin", "ffprobe"), place.cwd)).toBeUndefined()
    expect(await leadsOutside(join(place.cwd, "dir"), place.cwd)).toBeUndefined()
  })

  test("is nowhere for a link to nothing, a loop of links and a path that is not there", async () => {
    expect(await leadsOutside(link(join(place.root, "absent"), "bin", "dangling"), place.cwd)).toBeUndefined()
    link(join(place.root, "bin", "b"), "bin", "a")
    link(join(place.root, "bin", "a"), "bin", "b")
    expect(await leadsOutside(join(place.root, "bin", "a"), place.cwd)).toBeUndefined()
    expect(await leadsOutside(join(place.root, "none", "ffmpeg"), place.cwd)).toBeUndefined()
  })

  test("tells a link of the tree by the directory it lies in, however that is spelled", async () => {
    const shouted = place.cwd.toUpperCase()
    if (shouted === place.cwd || !existsSync(shouted)) return
    const real = file("cellar", "ffmpeg")
    link(real, "work", "hop")
    expect(await leadsOutside(link(join(shouted, "hop"), "bin", "ffmpeg"), place.cwd)).toBeUndefined()
  })
})
