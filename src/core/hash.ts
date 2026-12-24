import { createHash } from "node:crypto"
import type { FileHandle } from "node:fs/promises"

/** How many bytes of a file are read at once for its hash. */
const HASH_READ_BYTES = 1_048_576

/** What hashing an open file gave. */
export type Hashed = {
  /** The SHA-256 of the bytes that were read, in lowercase hexadecimal. */
  sha256: string
  /** How many bytes were read: all the file had. */
  size_bytes: number
  /** The bytes themselves, where they were asked to be kept and the file has no more than was asked for. */
  bytes?: Uint8Array
}

/** How an open file is hashed. */
export type Hashing = {
  /**
   * Asked before each read, with the bytes read so far: where it says so, the hashing ends there and gives
   * nothing. What it throws is thrown.
   */
  stop?(read: number): boolean
  /** Keeps the bytes of a file that has at most this many. */
  keep?: number
}

/**
 * Hashes an open file whole, by reads that name their position, so the position of the open file stays where it
 * is. A file is read to its end as it is found, whatever length it had before. A read the system refuses rejects
 * as the system does, and whoever asked says what that means.
 */
export async function hashOpen(handle: FileHandle, how: Hashing = {}): Promise<Hashed | undefined> {
  const hash = createHash("sha256")
  const buffer = new Uint8Array(HASH_READ_BYTES)
  let kept: Uint8Array[] | undefined = how.keep === undefined ? undefined : []
  let size = 0
  for (;;) {
    if (how.stop?.(size)) return undefined
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, size)
    if (bytesRead === 0) break
    const part = buffer.subarray(0, bytesRead)
    hash.update(part)
    size += bytesRead
    // A file with more bytes than were asked for is not kept at all, so what is given is whole or nothing.
    if (kept !== undefined && size > how.keep!) kept = undefined
    kept?.push(part.slice())
  }
  const hashed: Hashed = { sha256: hash.digest("hex"), size_bytes: size }
  if (kept === undefined) return hashed
  const bytes = new Uint8Array(size)
  let at = 0
  for (const part of kept) {
    bytes.set(part, at)
    at += part.length
  }
  return { ...hashed, bytes }
}
