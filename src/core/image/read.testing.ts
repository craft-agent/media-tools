import { contextOf, type Place } from "../programs/programs.testing"
import { invoke, type ToolContext } from "../tool"
import { imageRead } from "./read"
import type { ImageReadOutput } from "./schemas"

/** Measures a file through the tool, as an entry point does. */
export function read(
  place: Place,
  args: Record<string, unknown>,
  ctx: ToolContext = contextOf(place),
): Promise<ImageReadOutput> {
  return invoke(imageRead, { method: "measure", ...args }, ctx)
}

/** What the tool refuses a call with. */
export function refusal(place: Place, args: Record<string, unknown>, ctx?: ToolContext): Promise<unknown> {
  return read(place, args, ctx).catch((error: unknown) => error)
}
