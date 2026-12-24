import { join } from "node:path"
import type { JudgedFile } from "../judged"
import { AT, STAMP, makeWritingPlace, type WritingPlace } from "./output.testing"
import { startRecording, type Recording, type RecordingContext, type Statement } from "./record"
import { sourceFiles } from "./sources.testing"

/** The tool whose calls a test records. */
export const TOOL = "media_still_create"

/** What a tool states of a call that states nothing, with what a test sets otherwise. */
export function statement(more: Partial<Statement> = {}): Statement {
  return { arguments: {}, programs: [], ...more }
}

/** A place where the calls of a test write and record, with what is ended when the test is. */
export type RecordingPlace = WritingPlace & {
  /** A recording of a call of `TOOL` that starts at `at`. */
  start(more?: Partial<RecordingContext>, at?: Date): Recording
  /** Writes a file of the working directory, or of `dir`, and opens it as a call may read it. */
  source(name: string, content: string | Uint8Array, dir?: string): Promise<JudgedFile>
  /** The folder of a call that starts at `AT`. */
  folder(): string
  /** Ends every recording, closes every source and removes the place. */
  end(): Promise<void>
}

/** Makes a place to record in, under the system's temporary directory. */
export function makeRecordingPlace(): RecordingPlace {
  const place = makeWritingPlace()
  const recordings: Recording[] = []
  const files = sourceFiles()
  return {
    ...place,
    start(more = {}, at = AT) {
      const recording = startRecording(TOOL, place.ctx(more), () => at)
      recordings.push(recording)
      return recording
    },
    source: (name, content, dir) => files.open(place, name, content, dir),
    folder: () => join(place.out, "still", STAMP),
    async end() {
      await Promise.all(recordings.map((recording) => recording.close()))
      await files.close()
      place.remove()
    },
  }
}
