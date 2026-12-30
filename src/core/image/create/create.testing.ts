import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { putBytes } from "../../file/file.testing"
import { sourceOfBytes } from "../../file/source"
import { makeWritingPlace, namesIn } from "../../output/output.testing"
import {
  encodeOrDecode,
  expectedFrame,
  fakeFrame,
  framePath,
  framePicture,
  framePlanesPath,
  pngOf,
  printing,
  type FakeFrame,
} from "../../pixels/pixels.testing"
import { readPngPixels } from "../../pixels/png"
import type { Rgba } from "../../pixels/rgba"
import { contextOf, makePlace, runsOf, type Place } from "../../programs/programs.testing"
import { invoke, type ToolContext } from "../../tool"
import { imageCreate } from "../create"
import type { ImageCreateOutput } from "./schemas"

/** Where a test of the image write runs: a working directory, its programs and an output directory. */
export type CreatePlace = Place & {
  /** The output directory, which is not there until a call makes it. */
  out: string
  /** The context of a call here, with what a test sets otherwise. */
  ctx(more?: Partial<ToolContext>): ToolContext
}

/** A place for a test of the image write: a working directory with its programs, and an output directory. */
export function makeCreatePlace(): CreatePlace {
  const place = makePlace()
  const writing = makeWritingPlace()
  return {
    ...place,
    out: writing.out,
    ctx(more = {}) {
      const { options, runtime } = writing.ctx()
      const base = contextOf(place, [place.bin], options)
      return { ...base, runtime: { ...base.runtime!, version: runtime!.version }, ...more }
    },
    remove() {
      place.remove()
      writing.remove()
    },
  }
}

/** Calls the tool as an entry point does, for a PNG unless a test says otherwise. */
export function create(
  place: CreatePlace,
  args: Record<string, unknown>,
  ctx: ToolContext = place.ctx(),
): Promise<ImageCreateOutput> {
  return invoke(imageCreate, { format: "png", ...args }, ctx)
}

/** What the tool refuses or fails a call with. */
export function refusal(place: CreatePlace, args: Record<string, unknown>, ctx?: ToolContext): Promise<unknown> {
  return create(place, args, ctx).catch((error: unknown) => error)
}

/** Puts a picture of the fixtures of the operations into the working directory, and gives its path. */
export function putSource(place: CreatePlace, name: string): string {
  const bytes = readFileSync(new URL(`../edit/fixtures/${name}.png`, import.meta.url))
  return putBytes(place, `${name}.png`, new Uint8Array(bytes))
}

/** Puts a kept frame fixture into a place with the fakes of the programs that read it, and gives its path. */
export function putFrame(place: CreatePlace, name: string, how: FakeFrame = {}): string {
  fakeFrame(place.bin, name, how)
  return putBytes(place, name, framePicture(name))
}

/** The size of every picture of the frame fixtures. */
export const FRAME_SIZE = { width: 21, height: 13 } as const

/** How the fakes of a written file differ from those that write and decode one kept picture. */
export type FakeWriting = {
  /** A line of shell in place of printing what ffprobe said of the kept picture. */
  probe?: string
  /** A line of shell in place of writing the kept picture, on a run that encodes. */
  encode?: string
  /** A line of shell in place of writing the kept planes, on a run that decodes. */
  decode?: string
}

/**
 * Puts fakes of ffprobe and of ffmpeg into a place for a call that has ffmpeg write a file: ffmpeg writes the kept
 * picture that is named and decodes it again, and ffprobe says of it what was kept.
 */
export function fakeWriting(place: CreatePlace, name: string, how: FakeWriting = {}): void {
  const run = encodeOrDecode(how.encode ?? printing(framePath(name)), how.decode ?? printing(framePlanesPath(name)))
  fakeFrame(place.bin, name, { probe: how.probe, decode: run })
}

/** The arguments of each run of ffmpeg that encoded, oldest first. */
export function encodes(place: CreatePlace): string[] {
  return runsOf(place.bin, "ffmpeg").filter((run) => run.includes("-c:v libwebp") || run.includes("-c:v mjpeg"))
}

/** Puts a PNG of the pixels a kept picture decodes to into the working directory, and gives its path. */
export function putDecoded(place: CreatePlace, name: string): string {
  return putBytes(place, "decoded.png", pngOf({ ...FRAME_SIZE, data: expectedFrame(name) }))
}

/** The pixels of a PNG file. */
export async function pictureAt(path: string): Promise<Rgba> {
  const { width, height, data } = await readPngPixels(sourceOfBytes(new Uint8Array(readFileSync(path))))
  return { width, height, data }
}

/** The folders of calls the output directory holds. */
export function folders(place: CreatePlace): string[] {
  const domain = join(place.out, "image")
  return existsSync(domain) ? namesIn(domain) : []
}
