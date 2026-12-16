import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isAbortError } from "../errors"
import { startOutput, type Output, type WritingContext } from "./folder"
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

const start = (more: Partial<WritingContext> = {}): Output => {
  const output = startOutput("still", place.ctx(more), () => AT)
  outputs.push(output)
  return output
}
const still = (): string => join(place.out, "still")
const folder = (): string => join(still(), STAMP)
/** Lets what is ready to run go on for a while, so that what would wrongly start has the time to. */
const turns = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 30))
/** Waits for what a test set going to come true. */
const until = async (done: () => boolean): Promise<void> => {
  for (let waited = 0; !done() && waited < 200; waited++) await new Promise((resolve) => setTimeout(resolve, 5))
}

describe("a call that is cancelled", () => {
  test("names no file whose content ended as the call was cancelled", async () => {
    const cancelled = new AbortController()
    const output = start({ signal: cancelled.signal })
    // The content is whole, and the call is cancelled before the file has its name.
    async function* whole(): AsyncIterable<Uint8Array> {
      yield bytes("whole")
      cancelled.abort()
    }
    expect(isAbortError(await failure(output.write("a.png", whole())))).toBe(true)
    expect(namesIn(folder())).toEqual([])
    expect(output.folder).toBeUndefined()
    await output.close()
    expect(namesIn(still())).toEqual([])
  })

  test("creates no file where it was cancelled while its folder was made", async () => {
    const cancelled = new AbortController()
    const make = system.mkdir
    spyOn(system, "mkdir").mockImplementation((path, options) => {
      cancelled.abort()
      return make(path, options)
    })
    const opened = spyOn(system, "open")
    const output = start({ signal: cancelled.signal })
    expect(isAbortError(await failure(output.write("a.png", bytes("whole"))))).toBe(true)
    expect(opened.mock.calls.filter(([path]) => path.endsWith(".part"))).toEqual([])
    await output.close()
    expect(namesIn(still())).toEqual([])
  })
})

describe("the end of a call's writing", () => {
  test("takes the call's folder away where it holds no file, once: a second end is the first", async () => {
    const output = start()
    await expect(output.write("a.png", broken())).rejects.toThrow("the content broke")
    const ended = output.close()
    await ended
    expect(namesIn(still())).toEqual([])
    // Another call makes a folder under the name that is free again, and has written nothing yet.
    mkdirSync(folder())
    expect(output.close()).toBe(ended)
    await output.close()
    expect(namesIn(still())).toEqual([STAMP])
  })

  test("takes away only the folder the call made: one that came under its name stays", async () => {
    const output = start()
    await expect(output.write("a.png", broken())).rejects.toThrow("the content broke")
    renameSync(folder(), join(still(), "aside"))
    mkdirSync(folder())
    await output.close()
    expect(namesIn(still())).toEqual([STAMP, "aside"])
  })

  test("keeps a folder with what was written, and lets no file be written after it", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    await output.close()
    expect(namesIn(folder())).toEqual(["a.png"])
    expect(await failure(output.write("b.png", bytes("late")))).toMatchObject({ code: "internal_error" })
  })

  test("waits for the file that is being written", async () => {
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    async function* slow(): AsyncIterable<Uint8Array> {
      yield bytes("first ")
      await held
      yield bytes("then")
    }
    const output = start()
    const written = output.write("a.png", slow())
    let ended = false
    const end = output.close().then(() => (ended = true))
    try {
      await turns()
      expect(ended).toBe(false)
    } finally {
      release()
    }
    await Promise.all([written, end])
    expect(readFileSync(join(folder(), "a.png"), "utf8")).toBe("first then")
  })
})

describe("the files of a call", () => {
  test("are written one at a time: the next one starts when the one before it has its name", async () => {
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const started: string[] = []
    async function* content(name: string, wait?: Promise<void>): AsyncIterable<Uint8Array> {
      started.push(name)
      await wait
      yield bytes(name)
    }
    const output = start()
    const both = [output.write("a.png", content("a.png", held)), output.write("b.png", content("b.png"))]
    try {
      await until(() => started.length > 0)
      await turns()
      expect(started).toEqual(["a.png"])
      expect(namesIn(folder()).filter((name) => !name.startsWith("."))).toEqual([])
    } finally {
      release()
    }
    await Promise.all(both)
    expect(started).toEqual(["a.png", "b.png"])
    expect(output.files.map(({ name }) => name)).toEqual(["a.png", "b.png"])
  })

  test("keep a name that was given and could not be told again: its file may be there", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    const real = system.open
    spyOn(system, "open").mockImplementation((path, flags, mode) =>
      path.endsWith("/b.png") ? Promise.reject(systemError("EMFILE")) : real(path, flags, mode),
    )
    expect(await failure(output.write("b.png", bytes("unsure")))).toMatchObject({
      code: "upstream_error",
      details: { setting: "output_dir", system: "EMFILE" },
    })
    mock.restore()
    // The file may be there, so it is no file of the call, its name is given to no other, and the folder stays.
    expect(output.files.map(({ name }) => name)).toEqual(["a.png"])
    expect(await failure(output.write("b.png", bytes("again")))).toMatchObject({ code: "internal_error" })
    await output.close()
    expect(namesIn(folder())).toEqual(["a.png", "b.png"])
  })

  test("keep a name that came to hold another file than the one that was written", async () => {
    const output = start()
    // Another file takes the temporary name while the content comes, so the link names that one.
    async function* swapped(): AsyncIterable<Uint8Array> {
      yield bytes("the call's")
      const [temporary] = namesIn(folder())
      renameSync(join(folder(), temporary!), join(folder(), "aside"))
      writeFileSync(join(folder(), temporary!), "another's")
    }
    expect(await failure(output.write("a.png", swapped()))).toMatchObject({ code: "stale" })
    expect(output.files).toEqual([])
    expect(output.folder).toBe(folder())
    expect(readFileSync(join(folder(), "a.png"), "utf8")).toBe("another's")
    await output.close()
    // What the call did not write stays: the other file under both of its names, beside the call's own.
    expect(namesIn(folder()).filter((name) => !name.startsWith("."))).toEqual(["a.png", "aside"])
    expect(namesIn(folder())).toHaveLength(3)
  })

  test("keep the folder of a file that was given its name and is gone when it is looked at again", async () => {
    const real = system.link
    spyOn(system, "link").mockImplementation(async (existing, name) => {
      await real(existing, name)
      unlinkSync(join(folder(), "a.png"))
    })
    const output = start()
    expect(await failure(output.write("a.png", bytes("gone")))).toMatchObject({ code: "stale" })
    expect(output.folder).toBe(folder())
    await output.close()
    expect(namesIn(still())).toEqual([STAMP])
    expect(namesIn(folder())).toEqual([])
  })

  test.if(process.platform === "darwin")(
    "on macOS, get no name through a link that took the folder's place",
    async () => {
      const output = start()
      await output.write("a.png", bytes("whole"))
      // The folder is moved aside while a file's content comes, and a link takes its name.
      async function* moved(): AsyncIterable<Uint8Array> {
        yield bytes("never named")
        renameSync(folder(), join(still(), "aside"))
        symlinkSync(place.elsewhere, folder())
      }
      const error = await failure(output.write("b.png", moved()))
      expect(error).toMatchObject({ code: "forbidden", details: { setting: "output_dir" } })
      expect(namesIn(place.elsewhere)).toEqual([])
      expect(namesIn(join(still(), "aside")).filter((name) => !name.startsWith("."))).toEqual(["a.png"])
      // No link was made, so the name is free for the call, which the link still stops.
      expect(await failure(output.write("b.png", bytes("again")))).toMatchObject({ code: "forbidden" })
    },
  )

  test.if(process.platform === "linux")("on Linux, are named in the held folder also after it was moved", async () => {
    const output = start()
    await output.write("a.png", bytes("whole"))
    async function* moved(): AsyncIterable<Uint8Array> {
      yield bytes("named")
      renameSync(folder(), join(still(), "aside"))
      symlinkSync(place.elsewhere, folder())
    }
    await output.write("b.png", moved())
    expect(namesIn(place.elsewhere)).toEqual([])
    expect(namesIn(join(still(), "aside"))).toEqual(["a.png", "b.png"])
  })
})
