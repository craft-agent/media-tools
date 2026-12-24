import { ToolError } from "../../errors"
import { abortError } from "../../exec"
import type { ByteSource } from "../../file/source"

/** The refusal of a file that starts as a WAV does and does not go on as one, with the sentence that says what is wrong. */
export function damagedWav(wrong: string): ToolError {
  return new ToolError(
    "invalid_argument",
    `The file starts as a WAV does and does not go on as one, so none of its samples are read. ${wrong}`,
  )
}

/** Throws the stop of a call that was stopped. */
export function throwIfStopped(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal)
}

/**
 * Reads bytes that the file held when it was opened. A read that gives fewer is one of a file that became shorter
 * since, and refuses it. A call that was stopped reads nothing more, and takes nothing that arrives afterwards.
 */
export async function readWhole(
  source: ByteSource,
  position: number,
  length: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  throwIfStopped(signal)
  const bytes = await source.read(position, length)
  throwIfStopped(signal)
  if (bytes.length < length) throw damagedWav("The file became shorter while it was read.")
  return bytes
}
