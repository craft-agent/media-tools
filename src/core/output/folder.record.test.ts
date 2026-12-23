import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { startOutput, type Output, type Written } from "./folder"
import { system } from "./held"
import {
  AT,
  MISUSE,
  STAMP,
  bytes,
  failure,
  makeWritingPlace,
  modeOf,
  namesIn,
  pause,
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

/** The writing of a call of the `still` domain, which is ended when the test is. */
const start = (): Output => {
  const output = startOutput("still", place.ctx(), () => AT)
  outputs.push(output)
  return output
}
/** The folder of a call that starts at `AT`. */
const folder = (): string => join(place.out, "still", STAMP)

describe("the record of a call's folder", () => {
  test("is written as a file is, under its own name, and is no file of the call", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    const written = await output.writeRecord(() => bytes("the record"))
    expect(written).toMatchObject({ name: "record.json", size_bytes: 10 })
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("the record")
    expect(modeOf(join(folder(), "record.json"))).toBe("600")
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
    expect(output.files.map((file) => file.name)).toEqual(["a.png"])
  })

  test("is made from the files the call wrote, once every write before it has ended", async () => {
    const output = start()
    // Neither write is waited for before the record is asked for.
    const first = output.write("a.png", bytes("one"))
    const second = output.write("b.png", bytes("two"))
    let seen: readonly Written[] = []
    const record = output.writeRecord((files) => {
      seen = [...files]
      return bytes(files.map((file) => file.name).join(","))
    })
    expect(seen).toEqual([])
    await record
    expect(seen).toEqual([await first, await second])
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("a.png,b.png")
  })

  test("is asked for once, and from then on the call writes no more", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    const record = output.writeRecord(() => bytes("the record"))
    // The record is asked for and not yet written: the call already writes no more.
    expect(await failure(output.write("b.png", bytes("late")))).toMatchObject(MISUSE)
    await record
    expect(await failure(output.writeRecord(() => bytes("another")))).toMatchObject(MISUSE)
    expect(await failure(output.write("c.png", bytes("later")))).toMatchObject(MISUSE)
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("the record")
  })

  test("is not written where what makes it fails, and is not asked for again", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    const broke = new Error("the record broke")
    const failed = output.writeRecord(() => {
      throw broke
    })
    expect(await failure(failed)).toBe(broke)
    expect(await failure(output.writeRecord(() => bytes("another")))).toMatchObject(MISUSE)
    expect(await failure(output.write("b.png", bytes("late")))).toMatchObject(MISUSE)
    await output.close()
    expect(namesIn(folder())).toEqual(["a.png"])
  })

  test("is none for a call that wrote no file, which leaves no folder", async () => {
    const output = start()
    let asked = false
    const record = output.writeRecord(() => {
      asked = true
      return bytes("the record")
    })
    expect(await failure(record)).toMatchObject(MISUSE)
    expect(asked).toBe(false)
    await output.close()
    expect(existsSync(place.out)).toBe(false)
  })

  test("is waited for by the end of the call's writing", async () => {
    let release = (): void => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    const output = start()
    await output.write("a.png", bytes("one"))
    const record = output.writeRecord(async () => {
      await held
      return bytes("the record")
    })
    let ended = false
    const end = output.close().then(() => void (ended = true))
    try {
      await pause(30)
      expect(ended).toBe(false)
    } finally {
      release()
    }
    await Promise.all([record, end])
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
  })

  test("replaces nothing: a record's name that is taken fails it, and what has the name stays", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    writeFileSync(join(folder(), "record.json"), "another's")
    expect(await failure(output.writeRecord(() => bytes("the record")))).toMatchObject({ code: "stale" })
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("another's")
    expect(await failure(output.writeRecord(() => bytes("again")))).toMatchObject(MISUSE)
  })

  test("is not written where a file of the call may be there and could not be told", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    const real = system.open
    spyOn(system, "open").mockImplementation((path, flags, mode) =>
      path.endsWith("/b.png") ? Promise.reject(systemError("EMFILE")) : real(path, flags, mode),
    )
    const unsure = await failure(output.write("b.png", bytes("unsure")))
    expect(unsure).toMatchObject({ code: "upstream_error" })
    mock.restore()
    // The folder holds a file the call cannot name, so no record says that the folder is whole.
    let asked = false
    const record = output.writeRecord(() => {
      asked = true
      return bytes("the record")
    })
    expect(await failure(record)).toBe(unsure)
    expect(asked).toBe(false)
    await output.close()
    expect(namesIn(folder())).toEqual(["a.png", "b.png"])
  })

  test("may be there where it was given its name and could not be told: the call still fails", async () => {
    const output = start()
    await output.write("a.png", bytes("one"))
    const real = system.open
    spyOn(system, "open").mockImplementation((path, flags, mode) =>
      path.endsWith("/record.json") ? Promise.reject(systemError("EMFILE")) : real(path, flags, mode),
    )
    expect(await failure(output.writeRecord(() => bytes("the record")))).toMatchObject({ code: "upstream_error" })
    mock.restore()
    await output.close()
    // What is there is the record as it was written, whole: a later read of the folder says what it holds.
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("the record")
    expect(namesIn(folder())).toEqual(["a.png", "record.json"])
  })

  test("is made from files nobody can change: not one of them, and not the list", async () => {
    const output = start()
    const written = await output.write("a.png", bytes("one"))
    const other = { name: "b.png", size_bytes: 0, sha256: "0".repeat(64) }
    expect(() => ((written as Written).name = "b.png")).toThrow()
    // The list is one of its own each time it is asked for, so what is done to it changes no file of the call.
    expect(() => Object.assign(output.files, { 0: other })).toThrow()
    expect(() => (output.files as Written[]).push(other)).toThrow()
    expect(output.files).not.toBe(output.files)
    await output.writeRecord((files) => {
      expect(() => ((files[0] as Written).size_bytes = 0)).toThrow()
      expect(() => (files as Written[]).push(other)).toThrow()
      return bytes(files.map((file) => file.name).join(","))
    })
    expect(readFileSync(join(folder(), "record.json"), "utf8")).toBe("a.png")
    expect(output.files).toEqual([written])
  })

  test("is refused, as a file is, without a word to whoever does not wait for the refusal", async () => {
    // A refusal nobody waits for is answered where it is made: one that was not would fail the tests after this.
    const output = start()
    void output.write("No Name Of A File", bytes("refused"))
    void output.writeRecord(() => bytes("refused, with no file written"))
    void output.writeRecord(() => bytes("a second record"))
    await output.close()
    void output.write("late.png", bytes("refused"))
    await pause(10)
    expect(existsSync(place.out)).toBe(false)
  })

  test("is none for a call that ended its writing, and its name is no file's", async () => {
    const output = start()
    expect(await failure(output.write("record.json", bytes("a file")))).toMatchObject(MISUSE)
    await output.write("a.png", bytes("one"))
    await output.close()
    expect(await failure(output.writeRecord(() => bytes("the record")))).toMatchObject(MISUSE)
    expect(namesIn(folder())).toEqual(["a.png"])
  })
})
