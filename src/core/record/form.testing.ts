import { RECORD_VERSION, readRecord } from "./form"

/** A text in the form of a SHA-256. */
export const HASH = "a".repeat(64)

/** A record as a tool writes one, with what a test sets otherwise. */
export function record(more: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    record_version: RECORD_VERSION,
    tool: "media_still_create",
    package_version: "1.2.3",
    arguments: { path: { source: 0 }, times: [0, 1.5], format: "png", caption: "Saved under /home/a b/clips" },
    sources: [{ name: "clip one.MP4", size_bytes: 4729, sha256: HASH }],
    files: [
      { name: "still-0001.png", size_bytes: 120, sha256: HASH },
      { name: "still-0002.png", size_bytes: 0, sha256: HASH },
    ],
    programs: [{ name: "ffmpeg", version: "8.1.2" }],
    measures: { "still-0001.png": { kind: "png", width: 64, layout: "2 channels (FL+FR)" } },
    failed: [],
    not_run: [{ what: "sheet", index: 2, reason: "build_lacks", program: "ffmpeg", lacks: ["encoder libwebp"] }],
    ...more,
  }
}

/** Where a value is found not to be a record: none where it is one. */
export function problems(value: unknown): string[] {
  const read = readRecord(value)
  return "problems" in read ? read.problems.map((each) => each.at) : []
}
