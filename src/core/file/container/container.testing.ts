import { NEWEST, fixture, recorded, type RecordedBuild } from "../file.testing"
import { GIVES_NONE, headerOf, type Header, type Stream } from "./header"
import { parseSaid, type Section } from "./said"

/** The reason beside each color tag of a picture that has none. */
export const UNTAGGED = {
  color_range: GIVES_NONE,
  color_space: GIVES_NONE,
  color_transfer: GIVES_NONE,
  color_primaries: GIVES_NONE,
}

/** A picture of 64 by 48 square samples that is shown as it is stored, as most fixtures hold one. */
export const UPRIGHT = {
  width: 64,
  height: 48,
  sample_aspect_ratio: { num: 1, den: 1 },
  orientation: { mirror: false, turn: 0 },
  shown: { width: 64, height: 48 },
} as const

/** The header of a fixture as a build of ffprobe read it, with the first `limit` streams. */
export function headerRead(name: string, build: RecordedBuild = NEWEST, limit = 50): Header {
  const said = parseSaid(recorded(build, name))
  const header = said && headerOf(said, fixture(name).length, limit)
  if (header === undefined) throw new Error(`The recording of ${name} under ${build} holds no header.`)
  return header
}

/** The stream at `index` of a fixture's header. */
export function streamRead(name: string, index = 0, build: RecordedBuild = NEWEST): Stream {
  const stream = headerRead(name, build).streams[index]
  if (stream === undefined) throw new Error(`The recording of ${name} under ${build} holds no stream ${index}.`)
  return stream
}

/** The header ffprobe would give had it printed these streams, each numbered by its place, for a file of 1,000 bytes. */
export function headerOfStreams(streams: readonly Section[], format: Section = { duration: "1.000000" }): Header {
  const header = headerOf({ format, streams: streams.map((stream, index) => ({ index, ...stream })) }, 1000, 50)
  if (header === undefined) throw new Error("The streams are not numbered by their place.")
  return header
}

/** The one stream of such a header. */
export function streamOfSection(stream: Section): Stream {
  return headerOfStreams([stream]).streams[0]!
}
