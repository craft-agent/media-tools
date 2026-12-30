import { Buffer } from "node:buffer"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { deflateSync } from "node:zlib"
import { latin1 } from "../file/bytes"
import { NEWEST, be, bytesOf, type RecordedBuild } from "../file/file.testing"
import { PNG_SIGNATURE } from "../file/tell/signatures"
import { fakeBuild, printed } from "../programs/programs.testing"
import { layoutOf, type FrameLayout, type FrameWords } from "./frame/layouts"
import { chunksOf } from "./png/chunks"
import { crc32 } from "./png/crc"
import { RGBA_BYTES, type Rgba } from "./rgba"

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

/** A fixture's picture as a reader must give it: of the size its name ends with, and 9 by 7 where it names none. */
export function fixturePicture(name: string): Rgba {
  const [, width, height] = /-(\d+)x(\d+)\.png$/.exec(name) ?? [undefined, "9", "7"]
  return { width: Number(width), height: Number(height), data: expected(name) }
}

/** The words ffprobe gives for a frame of each layout the package reads, by the layout's name. */
export const FRAME_WORDS: Readonly<Record<string, FrameWords>> = {
  gray: { layout: "gray" },
  argb: { layout: "argb" },
  bgra: { layout: "bgra" },
  gbrap: { layout: "gbrap", matrix: "bt470bg", siting: "center" },
  yuvj444p: { layout: "yuvj444p", range: "pc", matrix: "bt470bg", siting: "center" },
  yuvj422p: { layout: "yuvj422p", range: "pc", matrix: "bt470bg", siting: "center" },
  yuvj420p: { layout: "yuvj420p", range: "pc", matrix: "bt470bg", siting: "center" },
  yuv420p: { layout: "yuv420p", range: "tv", matrix: "bt470bg" },
  yuva420p: { layout: "yuva420p", range: "tv", matrix: "bt470bg" },
}

/** The layout that the words for a layout's name give. */
export function frameLayout(name: string): FrameLayout {
  const read = layoutOf(FRAME_WORDS[name])
  if ("unknown" in read) throw new Error(read.unknown)
  return read.layout
}

/** Where `fixtures/frames/` is, from this directory. */
const FRAME_FIXTURES = "./fixtures/frames"

/** The names of the pictures of `fixtures/frames/`, which the README of the fixtures describes. */
export const FRAMES: string[] = readdirSync(new URL(`${FRAME_FIXTURES}/expected`, import.meta.url))
  .map((name) => name.replace(/\.rgba$/, ""))
  .sort()

/** Where a file of `fixtures/frames/` is kept, by its path from there. */
export function framePath(path: string): string {
  return fileURLToPath(new URL(`${FRAME_FIXTURES}/${path}`, import.meta.url))
}

/** The bytes of a picture of `fixtures/frames/`. */
export function framePicture(name: string): Uint8Array {
  return bytesAt(`${FRAME_FIXTURES}/${name}`)
}

/** The planes a decoder wrote of a picture's first frame, with the name of the layout they are in. */
export function framePlanes(name: string): { layout: string; planes: Uint8Array } {
  const files = readdirSync(new URL(`${FRAME_FIXTURES}/planes`, import.meta.url))
  const file = files.find((kept) => kept.startsWith(`${name}.`))
  if (file === undefined) throw new Error(`No planes are kept of ${name}.`)
  return { layout: file.slice(name.length + 1), planes: bytesAt(`${FRAME_FIXTURES}/planes/${file}`) }
}

/** Where the planes a decoder wrote of a picture's first frame are kept. */
export function framePlanesPath(name: string): string {
  return framePath(`planes/${name}.${framePlanes(name).layout}`)
}

/** Where what a build's ffprobe printed for a picture is kept. */
export function frameProbePath(name: string, build: RecordedBuild = NEWEST): string {
  return framePath(`ffprobe/${build}/${name}.json`)
}

/** The pixels that must come of a picture's planes, as 8-bit RGBA. */
export function expectedFrame(name: string): Uint8Array {
  return bytesAt(`${FRAME_FIXTURES}/expected/${name}.rgba`)
}

/** The line of shell that writes a kept file on standard output. */
export const printing = (path: string) => `/bin/cat "${path}"`

/** How the fakes of a frame's read differ from the kept files. */
export type FakeFrame = {
  /** The build whose kept ffprobe output is printed. The fakes answer for their build as the newest one does. */
  build?: RecordedBuild
  /** A line of shell in place of printing that output; `false` for no fake of ffprobe. */
  probe?: string | false
  /** A line of shell in place of writing the kept planes; `false` for no fake of ffmpeg. */
  decode?: string | false
}

/**
 * Puts fakes of ffprobe and of ffmpeg into a directory of programs: run on a file, they print what was kept of
 * the picture of `fixtures/frames/` that is named.
 */
export function fakeFrame(bin: string, name: string, how: FakeFrame = {}): void {
  if (how.probe !== false) fakeBuild(bin, "ffprobe", NEWEST, how.probe ?? printing(frameProbePath(name, how.build)))
  if (how.decode !== false) fakeBuild(bin, "ffmpeg", NEWEST, how.decode ?? printing(framePlanesPath(name)))
}

/** What a fake of a build of ffmpeg is left without: one name of one of its lists, by the list's kept file. */
export type Without = { list: "demuxers" | "muxers" | "encoders" | "codecs" | "filters" | "options"; name: string }

/** Has the fake of the newest build of ffmpeg in `bin` give one of its lists without the lines that name `name`. */
export function leaveOut(bin: string, { list, name }: Without): void {
  const shortened = join(bin, `${list}.txt`)
  const kept = printed(NEWEST, list)
    .split("\n")
    .filter((line) => !line.split(/\s+/).includes(name))
  writeFileSync(shortened, kept.join("\n"))
  const script = join(bin, "ffmpeg")
  // The options of a program are what its long help names, and every other list has an argument of its own.
  const asked = list === "options" ? "-h" : `-${list}`
  const listing = `if [ "$2" = "${asked}" ]; then /bin/cat "${shortened}"; exit 0; fi`
  writeFileSync(script, readFileSync(script, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\n${listing}\n`))
}

/** The line of shell of a fake of ffmpeg that writes one file for a run that encodes, and another for any other. */
export function encodeOrDecode(encoded: string, decoded: string): string {
  return `case "$*" in *"-c:v libwebp"*|*"-c:v mjpeg"*) ${encoded} ;; *) ${decoded} ;; esac`
}

/** A PNG of 8-bit RGBA that holds these pixels, each row with no filter. */
export function pngOf({ width, height, data }: Rgba): Uint8Array {
  const row = width * RGBA_BYTES
  const rows = Array.from({ length: height }, (_, y) => bytesOf(0, data.subarray(y * row, (y + 1) * row)))
  return png([
    chunk("IHDR", bytesOf(be(width, 4), be(height, 4), 8, 6, 0, 0, 0)),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", new Uint8Array(0)),
  ])
}

/** RGBA pixels, each as eight hexadecimal digits. */
export function hexPixels(data: Uint8Array): string[] {
  return Buffer.from(data).toString("hex").match(/.{8}/g) ?? []
}

/** A picture `width` pixels wide of these RGBA pixels, row by row, each as eight hexadecimal digits. */
export function pictureOf(width: number, pixels: readonly string[]): Rgba {
  return { width, height: pixels.length / width, data: new Uint8Array(Buffer.from(pixels.join(""), "hex")) }
}

/** Whole numbers that follow from a seed, the same on every run: a generator of the kind C's `rand` is. */
export function numbersFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
    return Math.floor(state / 128)
  }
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
