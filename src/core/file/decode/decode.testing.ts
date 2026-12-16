import { parseSaid } from "../container/said"
import { NEWEST, decoding, fixture, recorded, type RecordedBuild } from "../file.testing"
import type { Counted } from "./counted"
import { countLines, type StreamTally } from "./lines"
import { streamsToDecode, type DecodeStream } from "./streams"

const encoder = new TextEncoder()

/** What is counted of a text for `streams` streams, handed over in chunks of `size` bytes. */
export function tallies(text: string, streams = 1, size = Math.max(1, text.length)): readonly StreamTally[] {
  const lines = countLines(streams, 1_048_576)
  const bytes = encoder.encode(text)
  for (let at = 0; at < bytes.length; at += size) void lines.sink.take(bytes.subarray(at, at + size))
  return lines.tallies
}

/** The streams a decode reads of a fixture, as a build of ffprobe read its header. */
export function streamsOf(name: string, build: RecordedBuild = NEWEST): DecodeStream[] {
  return streamsToDecode(parseSaid(recorded(build, name))!, fixture(name).length)!.streams
}

/** The streams of a fixture, each with what is counted of the lines a build of ffmpeg wrote for it. */
export function countedOf(name: string, build: RecordedBuild = NEWEST): Counted[] {
  const streams = streamsOf(name, build)
  const counted = tallies(decoding(build, name), streams.length)
  return streams.map((stream, place) => ({ stream, tally: counted[place]! }))
}
