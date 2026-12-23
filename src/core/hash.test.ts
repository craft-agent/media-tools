import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { open, type FileHandle } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { hashOpen } from "./hash"

let root: string
let handles: FileHandle[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "hash-"))
  handles = []
})

afterEach(async () => {
  await Promise.all(handles.map((handle) => handle.close().catch(() => undefined)))
  rmSync(root, { recursive: true, force: true })
})

/** A file that holds `content`, open for reading. */
async function opened(content: string | Uint8Array): Promise<FileHandle> {
  const path = join(root, `file-${handles.length}`)
  writeFileSync(path, content)
  const handle = await open(path, "r")
  handles.push(handle)
  return handle
}

/** The SHA-256 of a text or of bytes, in lowercase hexadecimal. */
const sha256 = (content: string | Uint8Array): string => createHash("sha256").update(content).digest("hex")

/** More bytes than one read takes, so a file of them is hashed in three reads and the one that finds its end. */
const LARGE = new Uint8Array(2_500_000).map((_, at) => at % 251)

describe("the hash of an open file", () => {
  test("is the SHA-256 of all its bytes, with how many they are", async () => {
    expect(await hashOpen(await opened(LARGE))).toEqual({ sha256: sha256(LARGE), size_bytes: LARGE.length })
    expect(await hashOpen(await opened(""))).toEqual({ sha256: sha256(""), size_bytes: 0 })
  })

  test("is taken by reads that name their position, so the open file's own position stays", async () => {
    const handle = await opened("letters")
    await handle.read(Buffer.alloc(3), 0, 3, null)
    expect((await hashOpen(handle))?.sha256).toBe(sha256("letters"))
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(8), 0, 8, null)
    expect(buffer.subarray(0, bytesRead).toString()).toBe("ters")
  })

  test("is of the file as it is found, to its end, whatever length it had before", async () => {
    const handle = await opened("letters")
    appendFileSync(join(root, "file-0"), " and more")
    expect(await hashOpen(handle)).toEqual({ sha256: sha256("letters and more"), size_bytes: 16 })
  })

  test("comes with the bytes where they were asked to be kept and are no more than that", async () => {
    const kept = await hashOpen(await opened("letters"), { keep: 7 })
    expect(new TextDecoder().decode(kept?.bytes)).toBe("letters")
    expect((await hashOpen(await opened(""), { keep: 0 }))?.bytes).toEqual(new Uint8Array(0))
    // A file with one byte more is hashed all the same, and none of its bytes is given.
    const over = await hashOpen(await opened("letters"), { keep: 6 })
    expect(over).toEqual({ sha256: sha256("letters"), size_bytes: 7 })
    const large = await hashOpen(await opened(LARGE), { keep: LARGE.length })
    expect(large?.bytes).toEqual(LARGE)
    expect((await hashOpen(await opened(LARGE), { keep: 2_000_000 }))?.bytes).toBeUndefined()
  })

  test("is none where it is stopped, which is asked before each read with the bytes read so far", async () => {
    const asked: number[] = []
    const none = await hashOpen(await opened(LARGE), {
      stop(read) {
        asked.push(read)
        return read >= 2_000_000
      },
    })
    expect(none).toBeUndefined()
    expect(asked).toEqual([0, 1_048_576, 2_097_152])
    expect(await hashOpen(await opened("letters"), { stop: () => true })).toBeUndefined()
    // Not asked once the end of the file is found: a file that was read whole is hashed.
    const whole: number[] = []
    await hashOpen(await opened("letters"), { stop: (read) => (whole.push(read), false) })
    expect(whole).toEqual([0, 7])
  })

  test("fails with what its stop throws, and as the system does where a read is refused", async () => {
    const stopped = new Error("stopped")
    const thrown = hashOpen(await opened("letters"), {
      stop() {
        throw stopped
      },
    })
    expect(await thrown.catch((error: unknown) => error)).toBe(stopped)
    const closed = await opened("letters")
    await closed.close()
    expect(await hashOpen(closed).catch((error: unknown) => error)).toMatchObject({ code: "EBADF" })
  })
})
