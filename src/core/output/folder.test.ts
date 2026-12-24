import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { stampOf, startOutput, type Output } from "./folder"
import { AT, STAMP, broken, bytes, makeWritingPlace, modeOf, namesIn, type WritingPlace } from "./output.testing"

let place: WritingPlace
let outputs: Output[]

beforeEach(() => {
  place = makeWritingPlace()
  outputs = []
})

afterEach(async () => {
  await Promise.all(outputs.map((output) => output.close()))
  place.remove()
})

/** The writing of a call of the `still` domain that starts at the test's time. */
const start = (domain = "still", at: Date = AT): Output => {
  const output = startOutput(domain, place.ctx(), () => at)
  outputs.push(output)
  return output
}
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex")
async function* parts(...texts: string[]): AsyncIterable<Uint8Array> {
  for (const text of texts) yield bytes(text)
}

describe("a call that writes", () => {
  test("makes nothing before its first file, and leaves nothing where it writes none", async () => {
    const output = start()
    expect(output.folder).toBeUndefined()
    expect(output.files).toEqual([])
    await output.close()
    expect(namesIn(place.home)).toEqual([])
  })

  test("makes the output directory, the folder of its domain and its own folder with its first file", async () => {
    const output = start()
    const folder = join(place.out, "still", STAMP)
    expect(await output.write("a.png", bytes("whole"))).toEqual({
      name: "a.png",
      size_bytes: 5,
      sha256: sha256("whole"),
    })
    expect(output.folder).toBe(folder)
    expect(readFileSync(join(folder, "a.png"), "utf8")).toBe("whole")
    expect(modeOf(join(folder, "a.png"))).toBe("600")
    for (const dir of [folder, join(place.out, "still"), place.out, join(place.home, "Downloads")]) {
      expect([dir, modeOf(dir)]).toEqual([dir, "700"])
    }
  })

  test("leaves a directory that was there as it is, and writes in it", async () => {
    mkdirSync(join(place.out, "still"), { recursive: true })
    for (const dir of [place.out, join(place.out, "still")]) chmodSync(dir, 0o755)
    writeFileSync(join(place.out, "still", "a-file"), "kept")
    await start().write("a.png", bytes("whole"))
    expect(modeOf(place.out)).toBe("755")
    expect(modeOf(join(place.out, "still"))).toBe("755")
    expect(namesIn(join(place.out, "still"))).toEqual([STAMP, "a-file"])
  })

  test("gives each file its size and the SHA-256 of its bytes, also where they come in parts or are none", async () => {
    const output = start()
    const written = [
      await output.write("in-parts.wav", parts("one ", "", "two ", "three")),
      await output.write("empty.txt", new Uint8Array(0)),
      await output.write("none.txt", parts()),
    ]
    expect(written).toEqual([
      { name: "in-parts.wav", size_bytes: 13, sha256: sha256("one two three") },
      { name: "empty.txt", size_bytes: 0, sha256: sha256("") },
      { name: "none.txt", size_bytes: 0, sha256: sha256("") },
    ])
    expect(output.files).toEqual(written)
    expect(readFileSync(join(output.folder!, "in-parts.wav"), "utf8")).toBe("one two three")
    expect(namesIn(output.folder!)).toEqual(["empty.txt", "in-parts.wav", "none.txt"])
  })

  test("writes one file at a time, in the order asked, also where it is asked for several at once", async () => {
    const output = start()
    const written = await Promise.all(["c.txt", "a.txt", "b.txt"].map((name) => output.write(name, bytes(name))))
    expect(written.map(({ name }) => name)).toEqual(["c.txt", "a.txt", "b.txt"])
    expect(output.files.map(({ name }) => name)).toEqual(["c.txt", "a.txt", "b.txt"])
    expect(namesIn(join(place.out, "still"))).toEqual([STAMP])
  })

  test("names its folder by the time it starts at, in UTC", () => {
    expect(stampOf(new Date("2027-01-02T03:04:05.999+09:00"))).toBe("20270101-180405")
  })
})

describe("the folder of a call", () => {
  test("is another one for each call, also within one second", async () => {
    const folders = []
    for (const name of ["a.png", "a.png", "b.png"]) {
      const output = start()
      await output.write(name, bytes(name))
      folders.push(output.folder)
    }
    const still = join(place.out, "still")
    expect(folders).toEqual([join(still, STAMP), join(still, `${STAMP}-2`), join(still, `${STAMP}-3`)])
    expect(folders.map((folder) => namesIn(folder!))).toEqual([["a.png"], ["a.png"], ["b.png"]])
  })

  test("takes the next name where its name is taken, and leaves what has it as it is", async () => {
    const still = join(place.out, "still")
    mkdirSync(still, { recursive: true })
    writeFileSync(join(still, STAMP), "a file")
    symlinkSync(place.elsewhere, join(still, `${STAMP}-2`))
    symlinkSync(join(place.root, "nothing"), join(still, `${STAMP}-3`))
    mkdirSync(join(still, `${STAMP}-4`))
    const output = start()
    await output.write("a.png", bytes("whole"))
    expect(output.folder).toBe(join(still, `${STAMP}-5`))
    expect(readFileSync(join(still, STAMP), "utf8")).toBe("a file")
    expect(namesIn(place.elsewhere)).toEqual([])
    expect(existsSync(join(place.root, "nothing"))).toBe(false)
    expect(namesIn(join(still, `${STAMP}-4`))).toEqual([])
  })

  test("lies in the folder of its own domain, beside those of other domains", async () => {
    await start("still").write("a.png", bytes("a"))
    await start("audio_mix").write("a.wav", bytes("a"))
    expect(namesIn(place.out)).toEqual(["audio_mix", "still"])
  })

  test("is removed again by a call that ends with no file in it, and kept with what was written", async () => {
    const empty = start()
    await expect(empty.write("a.png", broken())).rejects.toThrow("the content broke")
    expect(namesIn(join(place.out, "still", STAMP))).toEqual([])
    await empty.close()
    expect(namesIn(join(place.out, "still"))).toEqual([])
    const kept = start()
    await kept.write("a.png", bytes("whole"))
    await kept.close()
    await kept.close()
    expect(namesIn(join(place.out, "still", STAMP))).toEqual(["a.png"])
  })
})
