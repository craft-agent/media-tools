import type { Kind } from "../kinds"
import type { ByteSource } from "../source"

/**
 * What a rule makes of a file: the kind it fits, why it came close to one and is none, or nothing. A reason is a
 * sentence of the rule's own, and holds no byte of the file.
 */
export type Told = { kind: Kind } | { almost: string } | undefined

/**
 * The rule of one kind, or of the kinds one structure holds. `head` is the file's first bytes, and `source` the
 * whole file for what a structure leads to past them.
 */
export type Rule = (head: Uint8Array, source: ByteSource) => Told | Promise<Told>

/** The bytes of a file from `position` on, `length` of them or as many as there are: from `head` where it holds them. */
export async function bytesAt(
  head: Uint8Array,
  source: ByteSource,
  position: number,
  length: number,
): Promise<Uint8Array> {
  const end = Math.min(position + length, source.size)
  if (end <= head.length) return head.subarray(position, Math.max(position, end))
  return source.read(position, length)
}
