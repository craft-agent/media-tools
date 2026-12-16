import { ToolError } from "../errors"
import { KINDS, listKinds, type Kind } from "./kinds"
import type { ByteSource } from "./source"
import { boxes } from "./tell/boxes"
import { ebml } from "./tell/ebml"
import { frames } from "./tell/frames"
import { ico } from "./tell/ico"
import type { Rule } from "./tell/rule"
import { flac, gif, jpeg, ogg, png, riff } from "./tell/signatures"
import { svg } from "./tell/svg"

/** The bytes of a file's head that every rule is handed: the first 64 KiB. */
export const HEAD_BYTES = 65_536

/** The rules of the kinds, in no order: every one is tried, and a file is the kind of the one rule it fits. */
const RULES: readonly Rule[] = [png, jpeg, gif, riff, flac, ogg, ebml, boxes, frames, ico, svg]

/** The refusal of a file whose bytes fit no kind, with what the file came close to. It holds no byte of the file. */
function noKind(almost: readonly string[]): ToolError {
  const none = `The file is none of the kinds the tools read: ${listKinds(KINDS, "or")}. A kind is told from a file's bytes, never from its name.`
  return new ToolError("invalid_argument", [none, ...almost].join(" "))
}

/** The refusal of a file whose bytes fit more than one kind: it is read as none rather than as the first. */
function severalKinds(kinds: readonly Kind[]): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file's bytes fit more than one kind (${listKinds(kinds, "and")}), so it is read as none of them.`,
  )
}

/** The head of a file: the bytes every rule is handed, and whoever reads the file on from its kind. */
export function readHead(source: ByteSource): Promise<Uint8Array> {
  return source.read(0, HEAD_BYTES)
}

/**
 * Tells what a file is from its bytes, against the closed list of kinds. A file that fits no kind, or more than
 * one, is refused as `invalid_argument`, and the refusal names kinds and nothing the file holds. `head` is the
 * file's head where the caller has read it already.
 */
export async function tellKind(source: ByteSource, head?: Uint8Array): Promise<Kind> {
  head ??= await readHead(source)
  const told = await Promise.all(RULES.map((rule) => rule(head, source)))
  const kinds = told.flatMap((one) => (one !== undefined && "kind" in one ? [one.kind] : []))
  if (kinds.length > 1) throw severalKinds(kinds)
  const [kind] = kinds
  if (kind !== undefined) return kind
  throw noKind(told.flatMap((one) => (one !== undefined && "almost" in one ? [one.almost] : [])))
}
