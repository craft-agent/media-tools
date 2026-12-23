import { readFileSync } from "node:fs"
import { putBytes } from "../file/file.testing"
import { fakeFrame, framePicture, type FakeFrame } from "../pixels/pixels.testing"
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

/** How a kept frame fixture is measured: by which fakes, and of which bytes in place of the picture's own. */
export type How = FakeFrame & { bytes?: Uint8Array }

/** Measures a kept frame fixture, with the fakes printing what was kept of it. */
export function readFrame(
  place: Place,
  name: string,
  how: How = {},
  args: Record<string, unknown> = {},
): Promise<ImageReadOutput> {
  fakeFrame(place.bin, name, how)
  const path = putBytes(place, name, how.bytes ?? framePicture(name))
  return read(place, { path, ...args })
}

/** Puts a picture of this module's own fixtures, which the README there describes, into a place: its path there. */
export function putKept(place: Place, name: string): string {
  return putBytes(place, name, new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url))))
}

/** The colors of the stripes of `palette.png`, from the left. */
export const STRIPES = ["#102030", "#405060", "#708090", "#a0b0c0"]
