import { ascii, holds, viewOf } from "../../file/bytes"
import { unfit } from "../../file/picture/error"
import { PNG_SIGNATURE } from "../../file/tell/signatures"
import { crc32 } from "./crc"

/** The types of the chunks a read of a PNG's pixels takes something from. A message names a chunk by these alone. */
const TYPES = ["IHDR", "PLTE", "tRNS", "IDAT", "IEND"] as const

export type PngChunkType = (typeof TYPES)[number]

/** A chunk of a PNG: its type and its data. */
export type PngChunk = { type: PngChunkType; data: Uint8Array }

/** Each of those types by the number its four bytes make: a type is told by that number, so none is made a text. */
const TYPE_OF: ReadonlyMap<number, PngChunkType> = new Map(
  TYPES.map((type) => [viewOf(ascii(type)).getUint32(0), type]),
)

/**
 * A walk over the chunks of a PNG, which stands at one chunk at a time: at its type, where that is one a read
 * takes something from, and at where its data lies in the file. A chunk of any other type is the file's own
 * bytes, which nothing here holds.
 */
export type ChunkWalk = {
  type: PngChunkType | undefined
  start: number
  end: number
  /**
   * Moves to the next chunk, whose bytes gave its checksum, and says whether there was one: there is none after
   * the chunk a PNG ends with. A file that ends before that chunk is refused.
   */
  next(): boolean
}

/** The bytes of the parts of a chunk around its data: its length, its type and the checksum it ends with. */
const LENGTH_BYTES = 4
const TYPE_BYTES = 4
const CHECKSUM_BYTES = 4

/** The bytes a chunk starts with, before its data. */
const START_BYTES = LENGTH_BYTES + TYPE_BYTES

/** What a message calls a chunk it does not name. */
const UNNAMED = "one of its chunks"

/** What a message calls a chunk of this type. */
const nameOf = (type: PngChunkType | undefined) => (type === undefined ? UNNAMED : `its ${type} chunk`)

/**
 * Walks the chunks of a PNG held whole in memory, from the first after its signature to the one it ends with.
 * Nothing is kept of a chunk and nothing is made for one, so a file of very many chunks takes no more memory
 * than a file of few. The bytes of a chunk the walk has moved to are not read again: they are the caller's to
 * write over.
 */
export function chunksOf(file: Uint8Array): ChunkWalk {
  if (!holds(file, PNG_SIGNATURE)) throw unfit("It does not start with the eight bytes a PNG starts with.")
  const view = viewOf(file)
  let at = PNG_SIGNATURE.length
  let ended = false
  const walk: ChunkWalk = {
    type: undefined,
    start: at,
    end: at,
    next() {
      if (ended) return false
      if (at >= file.length) throw unfit("The file ends before the chunk a PNG ends with.")
      if (file.length - at < START_BYTES) throw unfit(`The file ends inside ${UNNAMED}.`)
      const type = TYPE_OF.get(view.getUint32(at + LENGTH_BYTES))
      const start = at + START_BYTES
      const end = start + view.getUint32(at)
      if (end + CHECKSUM_BYTES > file.length) throw unfit(`The file ends inside ${nameOf(type)}.`)
      if (crc32(file, at + LENGTH_BYTES, end) !== view.getUint32(end)) {
        throw unfit(`The bytes of ${nameOf(type)} do not give the checksum the chunk ends with.`)
      }
      walk.type = type
      walk.start = start
      walk.end = end
      ended = type === "IEND"
      at = end + CHECKSUM_BYTES
      return true
    },
  }
  return walk
}

/**
 * The file of these chunks in their order: the eight bytes a PNG starts with, then each chunk with its length and
 * its type before its data and its checksum after.
 */
export function fileOf(chunks: readonly PngChunk[]): Uint8Array {
  const length = chunks.reduce(
    (sum, { data }) => sum + START_BYTES + data.length + CHECKSUM_BYTES,
    PNG_SIGNATURE.length,
  )
  const file = new Uint8Array(length)
  const view = viewOf(file)
  file.set(PNG_SIGNATURE)
  let at = PNG_SIGNATURE.length
  for (const { type, data } of chunks) {
    const end = at + START_BYTES + data.length
    view.setUint32(at, data.length)
    file.set(ascii(type), at + LENGTH_BYTES)
    file.set(data, at + START_BYTES)
    view.setUint32(end, crc32(file, at + LENGTH_BYTES, end))
    at = end + CHECKSUM_BYTES
  }
  return file
}
