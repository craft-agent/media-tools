import { Buffer } from "node:buffer"
import { readdirSync, readFileSync } from "node:fs"
import { latin1 } from "../file/bytes"
import { be, bytesOf } from "../file/file.testing"
import { PNG_SIGNATURE } from "../file/tell/signatures"
import { chunksOf } from "./png/chunks"
import { crc32 } from "./png/crc"

/** The bytes of a file whose path is given from this directory. */
const bytesAt = (path: string) => new Uint8Array(readFileSync(new URL(path, import.meta.url)))

/** The bytes of a fixture: a PNG of `fixtures/`, which the README there describes. */
export function fixture(name: string): Uint8Array {
  return bytesAt(`./fixtures/${name}`)
}

/** The pixels a reader must give of a fixture, as 8-bit RGBA. */
export function expected(name: string): Uint8Array {
  return bytesAt(`./fixtures/expected/${name}.rgba`)
}

/** RGBA pixels, each as eight hexadecimal digits. */
export function hexPixels(data: Uint8Array): string[] {
  return Buffer.from(data).toString("hex").match(/.{8}/g) ?? []
}

/** The names of the fixtures. */
export const FIXTURES: string[] = readdirSync(new URL("./fixtures", import.meta.url))
  .filter((name) => name.endsWith(".png"))
  .sort()

/** A chunk of a PNG with the checksum its bytes give. */
export function chunk(type: string, data: Uint8Array): Uint8Array {
  const summed = bytesOf(type, data)
  return bytesOf(be(data.length, 4), summed, be(crc32(summed), 4))
}

/** The chunks of a file, whose data are views of it: a change to one is a change to the file. */
export function parts(file: Uint8Array): { type: string; data: Uint8Array }[] {
  const chunks: { type: string; data: Uint8Array }[] = []
  for (const chunk = chunksOf(file); chunk.next();) {
    // The four bytes before a chunk's data are its type.
    chunks.push({ type: latin1(file, chunk.start - 4, 4), data: file.subarray(chunk.start, chunk.end) })
  }
  return chunks
}

/** A PNG of these chunks. */
export function png(chunks: readonly Uint8Array[]): Uint8Array {
  return bytesOf(PNG_SIGNATURE, ...chunks)
}
