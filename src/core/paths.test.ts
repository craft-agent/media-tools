import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { folded, isInTree, isWithin, treeOf } from "./paths"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "paths-"))
  mkdirSync(join(root, "inside", "deeper"), { recursive: true })
  mkdirSync(join(root, "outside"))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("isWithin", () => {
  test("a directory is within itself and within a parent", async () => {
    expect(await isWithin(join(root, "inside"), join(root, "inside"))).toBe(true)
    expect(await isWithin(join(root, "inside", "deeper"), join(root, "inside"))).toBe(true)
  })

  test("a sibling, a parent and a name that merely starts alike are not within", async () => {
    expect(await isWithin(join(root, "outside"), join(root, "inside"))).toBe(false)
    expect(await isWithin(root, join(root, "inside"))).toBe(false)
    mkdirSync(join(root, "inside-2"))
    expect(await isWithin(join(root, "inside-2"), join(root, "inside"))).toBe(false)
  })

  test("is compared by real path, so a link into the root is within it", async () => {
    symlinkSync(join(root, "inside"), join(root, "link"))
    expect(await isWithin(join(root, "link", "deeper"), join(root, "inside"))).toBe(true)
    symlinkSync(join(root, "outside"), join(root, "inside", "escape"))
    expect(await isWithin(join(root, "inside", "escape"), join(root, "inside"))).toBe(false)
  })

  test("a path that cannot be resolved is not within", async () => {
    expect(await isWithin(join(root, "missing"), join(root, "inside"))).toBe(false)
    expect(await isWithin(join(root, "inside"), join(root, "missing"))).toBe(false)
  })
})

describe("a tree", () => {
  test("is a directory by its real path, whatever name led to it", async () => {
    const inside = realpathSync.native(join(root, "inside"))
    symlinkSync(join(root, "inside"), join(root, "link"))
    expect((await treeOf(join(root, "inside")))?.path).toBe(inside)
    expect(await treeOf(join(root, "link"))).toEqual((await treeOf(inside))!)
  })

  test.skipIf(process.platform !== "linux")(
    "is none when its real path, read as text, is another directory's",
    async () => {
      // A name that is no text reads with a stand-in for what it could not, and a directory has that very name.
      const real = Buffer.concat([Buffer.from(`${realpathSync(root)}/`), Buffer.from([0xff])])
      mkdirSync(real)
      mkdirSync(join(root, "\ufffd"))
      symlinkSync(real, join(root, "to-it"))
      expect(await treeOf(join(root, "to-it"))).toBeUndefined()
      expect(await treeOf(join(root, "\ufffd"))).toMatchObject({ path: join(realpathSync(root), "\ufffd") })
    },
  )

  test("is nothing that is no directory", async () => {
    writeFileSync(join(root, "file"), "")
    expect(await treeOf(join(root, "file"))).toBeUndefined()
    expect(await treeOf(join(root, "absent"))).toBeUndefined()
  })

  test("holds itself and what is inside it, and nothing beside or above it", async () => {
    const tree = (await treeOf(join(root, "inside")))!
    const real = realpathSync.native(root)
    expect(await isInTree(join(real, "inside"), tree)).toBe(true)
    expect(await isInTree(join(real, "inside", "deeper"), tree)).toBe(true)
    expect(await isInTree(join(real, "outside"), tree)).toBe(false)
    expect(await isInTree(real, tree)).toBe(false)
  })

  test("holds what is inside it under another name of it, which the real path does not show", async () => {
    const tree = (await treeOf(join(root, "inside")))!
    const real = realpathSync.native(root)
    // The same directory, as if it were known by a path its files do not resolve to.
    const renamed = { ...tree, path: join(real, "another-name") }
    expect(await isInTree(join(real, "inside", "deeper"), renamed)).toBe(true)
    expect(await isInTree(join(real, "outside"), renamed)).toBe(false)
  })
})

describe("folded", () => {
  test("takes for one the names a volume that folds case and form takes for one", () => {
    // Each pair was found to be one file on such a volume: a name stored as the first is opened by the second.
    for (const [stored, asked] of [
      ["STILL.PNG", "still.png"],
      ["e\u0301.png", "\u00e9.png"],
      ["\u017ftill.png", "still.png"],
      ["\ufb06ill.png", "still.png"],
      ["\u00dfa.png", "ssa.png"],
      ["\u1e9ea.png", "ssa.png"],
      ["\u212aeep.png", "keep.png"],
      ["\u0130.png", "i\u0307.png"],
      ["\u03a3.png", "\u03c2.png"],
    ] as const) {
      expect([stored, folded(stored) === folded(asked)]).toEqual([stored, true])
    }
    expect(folded("still-0001.png")).toBe("still-0001.png")
    expect(folded("still-0001.png")).not.toBe(folded("still-0002.png"))
  })

  test("is the same for a character in each of its cases and forms, whichever character it is", () => {
    const open: string[] = []
    for (let point = 0; point <= 0x10ffff; point++) {
      // Half of a pair is no character.
      if (point >= 0xd800 && point <= 0xdfff) continue
      const one = String.fromCodePoint(point)
      const others = [one.toUpperCase(), one.toLowerCase(), one.normalize("NFD"), one.normalize("NFC")]
      if (others.every((other) => other === one)) continue
      // Alone, between two letters and at the end of a word, where a letter can take another form.
      for (const word of [(text: string) => text, (text: string) => `a${text}b`, (text: string) => `a${text}`]) {
        const cased = [word(one).toUpperCase(), word(one).toLowerCase(), ...others.map(word)]
        if (cased.some((other) => folded(other) !== folded(word(one)))) open.push(point.toString(16))
      }
    }
    expect(open).toEqual([])
  })
})
