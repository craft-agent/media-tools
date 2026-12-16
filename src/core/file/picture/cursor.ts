import { abortError } from "../../exec"
import type { ByteSource } from "../source"

/** The bytes a cursor reads at once: a walk over many small parts of a file then costs few reads. */
const WINDOW_BYTES = 65_536

/** What a cursor throws when a file holds fewer bytes than a reader asked for: the reader says what it was reading. */
export class EndOfFile extends Error {
  constructor() {
    super("The file ends before the bytes that were asked for.")
    this.name = "EndOfFile"
  }
}

/** A place in a file that moves on as bytes are taken: what walks a file's parts one after another reads through it. */
export type Cursor = {
  /** Where the next bytes are taken from. */
  readonly position: number
  /** How many bytes lie between the position and the end of the file. */
  readonly left: number
  /** The next `length` bytes, which the cursor then stands after. Throws `EndOfFile` when the file holds fewer. */
  take(length: number): Promise<Uint8Array>
  /** Moves `length` bytes on without reading them. Throws `EndOfFile` when the file holds fewer. */
  skip(length: number): void
}

/**
 * A cursor over a file, standing at `start`. It reads the file in windows, so the bytes of small parts that follow
 * one another come from memory, and a call that was cancelled stops at the next window.
 */
export function cursorOf(source: ByteSource, start = 0, signal?: AbortSignal): Cursor {
  let position = start
  let window: Uint8Array = new Uint8Array(0)
  let windowStart = 0
  return {
    get position() {
      return position
    },
    get left() {
      return Math.max(0, source.size - position)
    },
    async take(length) {
      if (length > source.size - position) throw new EndOfFile()
      const from = position - windowStart
      if (from < 0 || from + length > window.length) {
        if (signal?.aborted) throw abortError(signal)
        window = await source.read(position, Math.max(length, WINDOW_BYTES))
        windowStart = position
        // The file became shorter than it was when it was opened.
        if (window.length < length) throw new EndOfFile()
      }
      const bytes = window.subarray(position - windowStart, position - windowStart + length)
      position += length
      return bytes
    },
    skip(length) {
      if (length > source.size - position) throw new EndOfFile()
      position += length
    },
  }
}
