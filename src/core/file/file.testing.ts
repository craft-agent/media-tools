import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { fakeBuild, type Place } from "../programs/programs.testing"
import { sourceOfBytes, type ByteSource } from "./source"
import type { Rule, Told } from "./tell/rule"

/** The bytes of a fixture: a real file of `fixtures/`, which the README there describes. */
export function fixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)))
}

/** The builds whose ffprobe was recorded: the oldest and the newest of those that were measured. */
export const OLDEST = "ffmpeg-4.4.2"
export const NEWEST = "ffmpeg-9.1"

export type RecordedBuild = typeof OLDEST | typeof NEWEST

/** Where the recording of what a build of ffprobe printed for a fixture is kept, in `fixtures/ffprobe/`. */
export function recordingPath(name: string, build: RecordedBuild = OLDEST): string {
  return fileURLToPath(new URL(`./fixtures/ffprobe/${build}/${name}.json`, import.meta.url))
}

/** What a build of ffprobe printed for a fixture: a recording, which the README of the fixtures describes. */
export function recorded(build: RecordedBuild, name: string): string {
  return readFileSync(recordingPath(name, build), "utf8")
}

/** The build a fake ffprobe answers as when it is asked what it is and holds, and the version it says. */
const FAKE_BUILD = OLDEST
export const FAKE_VERSION = "4.4.2-0ubuntu0.22.04.1"

/**
 * Puts a fake ffprobe into a place. It answers the questions a build is asked as FFmpeg 4.4.2 did, and run on a
 * file it does `run`, a line of shell: unless told otherwise, it prints what that build printed for `name`.
 */
export function fakeFfprobe(place: Place, name: string, run = `/bin/cat "${recordingPath(name)}"`): void {
  fakeBuild(place.bin, "ffprobe", FAKE_BUILD, run)
}

/** Puts a fixture into the working directory of a place, under its own name or another, and gives its path. */
export function put(place: Place, name: string, as = name): string {
  return putBytes(place, as, fixture(name))
}

/** Puts a file of these bytes into the working directory of a place, and gives its path. */
export function putBytes(place: Place, name: string, bytes: Uint8Array | string): string {
  const path = join(place.cwd, name)
  writeFileSync(path, bytes)
  return path
}

/** Bytes put together from single bytes, texts of ASCII and runs of bytes, in the order given. */
export function bytesOf(...parts: readonly (number | string | ArrayLike<number>)[]): Uint8Array {
  return Uint8Array.from(
    parts.flatMap((part) => {
      if (typeof part === "number") return [part]
      if (typeof part === "string") return Array.from(part, (letter) => letter.charCodeAt(0))
      return Array.from(part)
    }),
  )
}

/** A whole number as `count` bytes, the largest first. */
export function be(value: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => Math.floor(value / 256 ** (count - 1 - index)) % 256)
}

/** A whole number as `count` bytes, the smallest first. */
export function le(value: number, count: number): number[] {
  return be(value, count).reverse()
}

/**
 * A file of `size` bytes that are zero but for `parts`, each at the place its key gives: a file longer than
 * memory holds, of which only the bytes a reader asks for are ever made.
 */
export function sparse(size: number, parts: Readonly<Record<number, Uint8Array>>): ByteSource {
  return {
    size,
    async read(position, length) {
      const bytes = new Uint8Array(Math.max(0, Math.min(length, size - position)))
      for (const [key, part] of Object.entries(parts)) {
        const start = Number(key)
        const from = Math.max(start, position)
        const to = Math.min(start + part.length, position + bytes.length)
        if (from < to) bytes.set(part.subarray(from - start, to - start), from - position)
      }
      return bytes
    },
  }
}

/** What a rule makes of a file, handed its first `headBytes` as the head. */
export async function tellSource(rule: Rule, source: ByteSource, headBytes: number): Promise<Told> {
  return rule(await source.read(0, headBytes), source)
}

/** What a rule makes of a file of these bytes, handed its first `headBytes` as the head. */
export async function tellBy(rule: Rule, bytes: Uint8Array, headBytes = bytes.length): Promise<Told> {
  return tellSource(rule, sourceOfBytes(bytes), headBytes)
}
