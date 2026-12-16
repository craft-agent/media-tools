import { holds, viewOf } from "../bytes"
import type { ByteSource } from "../source"
import { bytesAt, type Rule } from "./rule"

/** How an ICO starts: two zero bytes, then the type 1 in two. A cursor file has the type 2, and is none. */
const ICO_START = [0, 0, 1, 0]

/** The bytes before the directory's entries (the start, then a count in two bytes), and the bytes of one entry. */
const DIRECTORY_START_BYTES = 6
const ENTRY_BYTES = 16

/** The side of an image whose entry gives it as 0: one byte counts to 255. */
const LARGEST_SIDE = 256

/** One image of an ICO, as the directory has it. */
export type IcoEntry = {
  /** The sides in pixels, as the entry gives them: from 1 to 256. */
  width: number
  height: number
  /** The bits of a pixel the entry gives, or 0 where it gives none. */
  bits: number
  /** Where the image's bytes start in the file, and how many they are. */
  offset: number
  bytes: number
}

/**
 * Reads the directory of an ICO: undefined when the bytes start as no ICO does, when the directory counts no
 * image or does not lie within the file, or when an image does not lie within the file after the directory.
 */
export async function readIcoDirectory(head: Uint8Array, source: ByteSource): Promise<IcoEntry[] | undefined> {
  if (head.length < DIRECTORY_START_BYTES || !holds(head, ICO_START)) return undefined
  const count = viewOf(head).getUint16(4, true)
  const directory = await bytesAt(head, source, DIRECTORY_START_BYTES, count * ENTRY_BYTES)
  if (count === 0 || directory.length < count * ENTRY_BYTES) return undefined
  const end = DIRECTORY_START_BYTES + count * ENTRY_BYTES
  const view = viewOf(directory)
  const entries: IcoEntry[] = []
  for (let at = 0; at < directory.length; at += ENTRY_BYTES) {
    const bytes = view.getUint32(at + 8, true)
    const offset = view.getUint32(at + 12, true)
    if (bytes === 0 || offset < end || offset + bytes > source.size) return undefined
    entries.push({
      width: view.getUint8(at) || LARGEST_SIDE,
      height: view.getUint8(at + 1) || LARGEST_SIDE,
      bits: view.getUint16(at + 6, true),
      offset,
      bytes,
    })
  }
  return entries
}

/** A file is an ICO when its directory fits it: the four bytes an ICO starts with are those of other files too. */
export const ico: Rule = async (head, source) => ((await readIcoDirectory(head, source)) ? { kind: "ico" } : undefined)
