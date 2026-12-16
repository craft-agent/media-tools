import { contextOf, type Place } from "../programs/programs.testing"
import { invoke, type ToolContext } from "../tool"
import { FAKE_VERSION } from "./file.testing"
import { fileRead } from "./read"
import type { FileReadOutput } from "./schemas"

/** What a result names the fake ffprobe as, once it was asked what it is. */
export const RAN_FFPROBE: FileReadOutput["programs"] = [{ name: "ffprobe", version: FAKE_VERSION }]

/** Reads a file through the tool, as an entry point does. */
export function read(
  place: Place,
  args: Record<string, unknown>,
  ctx: ToolContext = contextOf(place),
): Promise<FileReadOutput> {
  return invoke(fileRead, { method: "probe", ...args }, ctx)
}

/** What the tool refuses a call with. */
export function refusal(place: Place, args: Record<string, unknown>, ctx?: ToolContext): Promise<unknown> {
  return read(place, args, ctx).catch((error: unknown) => error)
}
