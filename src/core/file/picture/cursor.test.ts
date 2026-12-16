import { describe, expect, test } from "bun:test"
import { sourceOfBytes, type ByteSource } from "../source"
import { cursorOf, EndOfFile } from "./cursor"

/** A file whose byte at each place is the place itself, as far as a byte counts. */
const counting = (length: number) => Uint8Array.from({ length }, (_, index) => index % 256)

/** A source that counts the reads made of it. */
function counted(bytes: Uint8Array): ByteSource & { reads: number } {
  const source = sourceOfBytes(bytes)
  const made = {
    size: source.size,
    reads: 0,
    read: (position: number, length: number) => source.read(position, length),
  }
  made.read = (position, length) => {
    made.reads++
    return source.read(position, length)
  }
  return made
}

describe("a cursor over a file", () => {
  test("gives the bytes at its place and moves on by them", async () => {
    const cursor = cursorOf(sourceOfBytes(counting(100)))
    expect([...(await cursor.take(3))]).toEqual([0, 1, 2])
    expect(cursor.position).toBe(3)
    expect([...(await cursor.take(2))]).toEqual([3, 4])
    cursor.skip(10)
    expect([...(await cursor.take(1))]).toEqual([15])
    expect(cursor.left).toBe(84)
  })

  test("starts where it is told", async () => {
    const cursor = cursorOf(sourceOfBytes(counting(100)), 40)
    expect([...(await cursor.take(2))]).toEqual([40, 41])
  })

  test("says the file ends where fewer bytes are left than were asked for, and stays where it was", async () => {
    const cursor = cursorOf(sourceOfBytes(counting(10)), 8)
    expect(await cursor.take(3).catch((error: unknown) => error)).toBeInstanceOf(EndOfFile)
    expect(() => cursor.skip(3)).toThrow(EndOfFile)
    expect(cursor.position).toBe(8)
    expect([...(await cursor.take(2))]).toEqual([8, 9])
    expect(cursor.left).toBe(0)
    expect([...(await cursor.take(0))]).toEqual([])
  })

  test("reads many small parts with few reads, and a part past its window with one more", async () => {
    const source = counted(counting(200_000))
    const cursor = cursorOf(source)
    for (let taken = 0; taken < 1000; taken++) await cursor.take(8)
    expect(source.reads).toBe(1)
    cursor.skip(100_000)
    expect([...(await cursor.take(2))]).toEqual([108_000 % 256, 108_001 % 256])
    expect(source.reads).toBe(2)
  })

  test("gives a part longer than its window whole", async () => {
    const cursor = cursorOf(sourceOfBytes(counting(200_000)), 5)
    const part = await cursor.take(150_000)
    expect(part).toHaveLength(150_000)
    expect(part[149_999]).toBe(150_004 % 256)
    expect(cursor.position).toBe(150_005)
  })

  test("keeps the bytes it gave when it reads on", async () => {
    const cursor = cursorOf(sourceOfBytes(counting(200_000)))
    const first = await cursor.take(4)
    cursor.skip(100_000)
    await cursor.take(4)
    expect([...first]).toEqual([0, 1, 2, 3])
  })

  test("stops at its next read once the call was cancelled", async () => {
    const controller = new AbortController()
    const cursor = cursorOf(sourceOfBytes(counting(200_000)), 0, controller.signal)
    await cursor.take(4)
    controller.abort()
    // What its window holds is still given: nothing is read for it.
    expect([...(await cursor.take(2))]).toEqual([4, 5])
    cursor.skip(100_000)
    expect(await cursor.take(2).catch((error: unknown) => error)).toMatchObject({ name: "AbortError" })
  })

  test("says the file ends when it became shorter than it was", async () => {
    const whole = sourceOfBytes(counting(100))
    const shorter: ByteSource = { size: 100, read: (position, length) => whole.read(position, Math.min(length, 10)) }
    const cursor = cursorOf(shorter)
    expect(await cursor.take(20).catch((error: unknown) => error)).toBeInstanceOf(EndOfFile)
  })
})
