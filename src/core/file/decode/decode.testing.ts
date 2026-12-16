import { countLines, type StreamTally } from "./lines"

const encoder = new TextEncoder()

/** What is counted of a text for `streams` streams, handed over in chunks of `size` bytes. */
export function tallies(text: string, streams = 1, size = Math.max(1, text.length)): readonly StreamTally[] {
  const lines = countLines(streams, 1_048_576)
  const bytes = encoder.encode(text)
  for (let at = 0; at < bytes.length; at += size) void lines.sink.take(bytes.subarray(at, at + size))
  return lines.tallies
}
