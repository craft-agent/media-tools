import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { chmodSync, constants, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isAbortError } from "../errors"
import { MAX_FILES_WRITTEN, MAX_FOLDER_NUMBER, startOutput, type Output, type WritingContext } from "./folder"
import { system } from "./held"
import {
  AT,
  STAMP,
  broken,
  bytes,
  failure,
  makeWritingPlace,
  namesIn,
  systemError,
  type WritingPlace,
} from "./output.testing"

let place: WritingPlace
let outputs: Output[]

beforeEach(() => {
  place = makeWritingPlace()
  outputs = []
})

afterEach(async () => {
  mock.restore()
  await Promise.all(outputs.map((output) => output.close()))
  place.remove()
})

const start = (more: Partial<WritingContext> = {}, domain = "still"): Output => {
  const output = startOutput(domain, place.ctx(more), () => AT)
  outputs.push(output)
  return output
}
const NAMES_THE_SETTING = { details: { setting: "output_dir" } }

describe("a write that fails", () => {
  test("leaves the files written before it, and nothing under its own name", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    await expect(output.write("b.png", broken())).rejects.toThrow("the content broke")
    expect(output.files.map(({ name }) => name)).toEqual(["a.png"])
    expect(namesIn(output.folder!)).toEqual(["a.png"])
    // A write that failed wrote no file: its name is free again.
    expect(await output.write("b.png", bytes("again"))).toMatchObject({ name: "b.png", size_bytes: 5 })
    expect(namesIn(output.folder!)).toEqual(["a.png", "b.png"])
  })

  test("is cancelled by the call's signal between two parts, and leaves no file and no folder", async () => {
    const cancelled = new AbortController()
    const output = start({ signal: cancelled.signal })
    async function* slow(): AsyncIterable<Uint8Array> {
      yield bytes("a part")
      cancelled.abort()
      yield bytes("never written")
    }
    expect(isAbortError(await failure(output.write("a.png", slow())))).toBe(true)
    expect(isAbortError(await failure(output.write("b.png", bytes("after"))))).toBe(true)
    await output.close()
    expect(namesIn(join(place.out, "still"))).toEqual([])
  })

  test("fails as stale where its name was taken in the folder, and replaces nothing", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    writeFileSync(join(output.folder!, "b.png"), "someone else's")
    symlinkSync(join(place.elsewhere, "target"), join(output.folder!, "c.png"))
    for (const name of ["b.png", "c.png"]) {
      expect(await failure(output.write(name, bytes("new")))).toMatchObject({
        code: "stale",
        message: "A name in the folder of the call was taken before a file was given it. Nothing was replaced.",
      })
    }
    expect(readFileSync(join(output.folder!, "b.png"), "utf8")).toBe("someone else's")
    expect(namesIn(output.folder!)).toEqual(["a.png", "b.png", "c.png"])
    expect(namesIn(place.elsewhere)).toEqual([])
  })

  test.each(["ENOTSUP", "EPERM", "EOPNOTSUPP"])(
    "fails where the file system gives a file no second name (%s), and leaves no folder",
    async (code) => {
      spyOn(system, "link").mockImplementation(() => Promise.reject(systemError(code)))
      const output = start()
      const error = await failure(output.write("a.png", bytes("whole")))
      expect(error).toMatchObject({ code: "upstream_error", details: { setting: "output_dir", system: code } })
      expect((error as Error).message).toContain("a second name (a hard link)")
      expect((error as Error).message).not.toContain(place.root)
      await output.close()
      expect(namesIn(join(place.out, "still"))).toEqual([])
    },
  )

  test("fails where the file system takes no byte of it, and does not go on asking", async () => {
    const real = system.open
    spyOn(system, "open").mockImplementation(async (path, flags, mode) => {
      const handle = await real(path, flags, mode)
      if (path.endsWith(".part")) handle.write = (() => Promise.resolve({ bytesWritten: 0 })) as never
      return handle
    })
    const output = start()
    expect(await failure(output.write("a.png", bytes("whole")))).toMatchObject({
      code: "upstream_error",
      ...NAMES_THE_SETTING,
    })
    await output.close()
    expect(namesIn(join(place.out, "still"))).toEqual([])
  })

  test("fails where its file comes out with another mode than it asked for, and keeps the files before it", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    const real = system.open
    spyOn(system, "open").mockImplementation(async (path, flags, mode) => {
      const handle = await real(path, flags, mode)
      // The file comes out so where it is created; a later look at its name is left as it is.
      if ((flags & constants.O_CREAT) !== 0) await handle.chmod(0o640)
      return handle
    })
    const error = await failure(output.write("b.png", bytes("whole")))
    expect(error).toMatchObject({ code: "upstream_error", ...NAMES_THE_SETTING })
    expect((error as Error).message).toContain("did not come out with the permissions it was asked to be made with")
    expect((error as Error).message).toEndWith(
      "so it is not written. A person sets output_dir to a directory that can be written to.",
    )
    expect(namesIn(join(place.out, "still", STAMP))).toEqual(["a.png"])
  })

  test("fails where the file system fails it, in words that name the setting and no path", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    spyOn(system, "open").mockImplementation(() => Promise.reject(systemError("ENOSPC")))
    const error = await failure(output.write("b.png", bytes("no room")))
    expect(error).toMatchObject({ code: "upstream_error", details: { setting: "output_dir", system: "ENOSPC" } })
    expect((error as Error).message).not.toContain(place.root)
    expect(namesIn(output.folder!)).toEqual(["a.png"])
  })
})

describe("a folder that is not made", () => {
  test("is one whose output directory does not qualify: nothing is made at all", async () => {
    const home = start({ options: { output_dir: place.home } })
    expect(await failure(home.write("a.png", bytes("a")))).toMatchObject({
      code: "forbidden",
      details: { setting: "output_dir", reason: "home" },
    })
    const kept = start({ ownDir: join(place.home, "Downloads") })
    mkdirSync(join(place.home, "Downloads"))
    expect(await failure(kept.write("a.png", bytes("a")))).toMatchObject({
      code: "forbidden",
      details: { setting: "output_dir", reason: "kept" },
    })
    expect(namesIn(place.home)).toEqual(["Downloads"])
    expect(namesIn(join(place.home, "Downloads"))).toEqual([])
  })

  test("is one whose domain's folder is a link, wherever the link leads", async () => {
    mkdirSync(place.out, { recursive: true })
    symlinkSync(place.elsewhere, join(place.out, "still"))
    symlinkSync(join(place.root, "nothing"), join(place.out, "clip"))
    for (const domain of ["still", "clip"]) {
      const error = await failure(start({}, domain).write("a.png", bytes("a")))
      expect(error).toMatchObject({ code: "forbidden", ...NAMES_THE_SETTING })
      expect((error as Error).message).toStartWith("A name on the way to a call's folder is a link")
    }
    expect(namesIn(place.elsewhere)).toEqual([])
    expect(existsSync(join(place.root, "nothing"))).toBe(false)
  })

  test("is one whose domain's folder is taken by a file", async () => {
    mkdirSync(place.out, { recursive: true })
    writeFileSync(join(place.out, "still"), "a file")
    const error = await failure(start().write("a.png", bytes("a")))
    expect(error).toMatchObject({ code: "forbidden", ...NAMES_THE_SETTING })
    expect((error as Error).message).toStartWith(
      "A name on the way to a call's folder is taken by what is no directory",
    )
    expect(readFileSync(join(place.out, "still"), "utf8")).toBe("a file")
  })

  test.each(["755", "750", "300"])("is one that comes out with another mode than it asked for (%s)", async (mode) => {
    // The mode is set once the folder is made, as a file system that keeps none of its own would have it.
    const make = system.mkdir
    spyOn(system, "mkdir").mockImplementation(async (path, options) => {
      await make(path, options)
      if (path.endsWith(STAMP)) chmodSync(path, Number.parseInt(mode, 8))
    })
    const output = start()
    const error = await failure(output.write("a.png", bytes("a")))
    expect(error).toMatchObject({ code: "upstream_error", ...NAMES_THE_SETTING })
    expect((error as Error).message).toContain("did not come out with the permissions it was asked to be made with")
    expect(namesIn(join(place.out, "still"))).toEqual([])
  })

  test("is one for which no name is free", async () => {
    const still = join(place.out, "still")
    mkdirSync(join(still, STAMP), { recursive: true })
    for (let number = 2; number <= MAX_FOLDER_NUMBER; number++) mkdirSync(join(still, `${STAMP}-${number}`))
    const error = await failure(start().write("a.png", bytes("a")))
    expect(error).toMatchObject({ code: "upstream_error" })
    expect((error as Error).message).toStartWith("No name was free for the folder of the call.")
    expect(namesIn(still)).toHaveLength(MAX_FOLDER_NUMBER)
  })

  test("is one the file system does not let be made", async () => {
    spyOn(system, "mkdir").mockImplementation(() => Promise.reject(systemError("EROFS")))
    const error = await failure(start().write("a.png", bytes("a")))
    expect(error).toMatchObject({ code: "upstream_error", details: { setting: "output_dir", system: "EROFS" } })
    expect(existsSync(place.out)).toBe(false)
  })
})

describe("a mistake of the tool that writes", () => {
  test("is a name no file of a call has", async () => {
    const output = start()
    const names = ["", "A.png", "a b.png", "sub/a.png", "../a.png", ".hidden", "-a.png", "a\u0000.png", "record.json"]
    for (const name of [...names, `${"a".repeat(97)}.png`]) {
      expect([name, await failure(output.write(name, bytes("a")))]).toEqual([
        name,
        expect.objectContaining({ code: "internal_error" }),
      ])
    }
    await output.write(`${"a".repeat(96)}.png`, bytes("a"))
    expect(namesIn(output.folder!)).toHaveLength(1)
  })

  test("is a name given to two files, more files than a call writes, and a write after the end", async () => {
    const output = start()
    await output.write("a.png", bytes("a"))
    expect(await failure(output.write("a.png", bytes("again")))).toMatchObject({ code: "internal_error" })
    for (let number = 2; number <= MAX_FILES_WRITTEN; number++) await output.write(`f-${number}.png`, bytes("a"))
    expect(await failure(output.write("one-more.png", bytes("a")))).toMatchObject({
      code: "internal_error",
      message: "A call writes at most 100 files.",
    })
    expect(namesIn(output.folder!)).toHaveLength(MAX_FILES_WRITTEN)
    await output.close()
    expect(await failure(output.write("late.png", bytes("a")))).toMatchObject({ code: "internal_error" })
  })

  test("is a domain that no tool's ID has", () => {
    for (const domain of ["", "Still", "still/..", "..", "a-b", "_a", "1a"]) {
      expect(() => startOutput(domain, place.ctx())).toThrow("A folder is named by a tool's domain.")
    }
  })
})
