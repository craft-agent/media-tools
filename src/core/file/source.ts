import type { FileHandle } from "node:fs/promises"
import { ToolError } from "../errors"
import { unread } from "../reach"

/**
 * A file's bytes, read by position. A read that reaches past the end gives the bytes that are there, and one that
 * starts at the end or past it gives none: what a header claims of a length is never trusted for a read.
 */
export type ByteSource = {
  /** The file's size in bytes, as it was when the file was opened. */
  readonly size: number
  read(position: number, length: number): Promise<Uint8Array>
}

/** The most bytes one read takes: no header a reader takes whole is longer, so a longer read is a reader's bug. */
export const MAX_READ_BYTES = 1_048_576

/** How many bytes a read of `length` at `position` takes of a file of `size`. A read no reader should make throws. */
export function span(position: number, length: number, size: number): number {
  const whole = Number.isSafeInteger(position) && Number.isSafeInteger(length) && position >= 0 && length >= 0
  if (!whole || length > MAX_READ_BYTES) {
    throw new ToolError("internal_error", "A read names a position and a length within the bound of one read.")
  }
  return Math.max(0, Math.min(length, size - position))
}

/**
 * The bytes of an open file, by reads that name their position, so the position of the open file stays where it
 * is. The file is read as far as it was long when it was opened: what was added since is not looked at.
 */
export function sourceOf(file: { handle: FileHandle; size: number }): ByteSource {
  return {
    size: file.size,
    async read(position, length) {
      const wanted = span(position, length, file.size)
      const bytes = new Uint8Array(wanted)
      let filled = 0
      while (filled < wanted) {
        // A read the system refuses says nothing of the file but that it cannot be read.
        const { bytesRead } = await file.handle.read(bytes, filled, wanted - filled, position + filled).catch(() => {
          throw unread()
        })
        // A file that became shorter since it was opened ends here.
        if (bytesRead === 0) break
        filled += bytesRead
      }
      return bytes.subarray(0, filled)
    },
  }
}

/** Bytes held in memory, read the same way. */
export function sourceOfBytes(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    async read(position, length) {
      return bytes.subarray(position, position + span(position, length, bytes.length))
    },
  }
}
