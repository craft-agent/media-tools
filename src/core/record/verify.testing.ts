import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { openJudged, reachJudged } from "../judged"
import { RECORD_NAME } from "../output/folder"
import { AT, STAMP, bytes, makeWritingPlace, sha256, type WritingPlace } from "../output/output.testing"
import { startRecording } from "../output/record"
import type { Recorded } from "../output/writer"
import type { OpenedEntry, ReachedFolder } from "../reach-folder"
import type { ToolContext } from "../tool"
import type { MediaRecord } from "./form"
import type { RecordReadInput, RecordReadOutput } from "./schemas"
import { verifyFolder } from "./verify"

/** The tool whose call a test's folder is that of. */
const TOOL = "media_still_create"

/** The files the call writes into its folder, in the order its record names them. */
export const STILLS = ["still-0001.png", "still-0002.png", "still-0003.png"]

/** What a test writes under the record's name for `record`: a text as it is, anything else as JSON. */
export function textOf(record: unknown): string {
  return typeof record === "string" ? record : JSON.stringify(record)
}

/**
 * What a test puts in the place of parts of the folder a call reached, given the folder itself: what it gives
 * is asked in the folder's stead, so a test can act between two steps of a call, which no clock can time.
 */
export type StandIn = (folder: ReachedFolder) => Partial<ReachedFolder>

/** Stands in for a folder's opening of `name`: `act` is done once the name was opened, before the call goes on. */
export function onceOpened(name: string, act: (entry: OpenedEntry) => void | Promise<void>): StandIn {
  return (folder) => ({
    async open(asked) {
      const entry = await folder.open(asked)
      if (asked === name) await act(entry)
      return entry
    },
  })
}

/** A place with a folder a call wrote, and what a test needs to hold it against its record. */
export type VerifyingPlace = WritingPlace & {
  /** The folder the call wrote, by its path. */
  folder: string
  /** What the call's result gave of it. */
  made: Recorded
  /** The record as the call wrote it. */
  record(): MediaRecord
  /** Writes `record` over the folder's, as someone else would. */
  rewrite(record: unknown): void
  /**
   * Verifies the folder, or another one, as a call in this place does: in `timeoutMs` where a test gives the
   * call less time, and on what `standIn` puts in the place of the folder it reached.
   */
  verify(
    more?: Partial<RecordReadInput>,
    ctx?: Partial<ToolContext>,
    timeoutMs?: number,
    standIn?: StandIn,
  ): Promise<RecordReadOutput>
}

/**
 * Makes a place and has a call write a folder in it: three stills from one source, `clip.mp4` of the working
 * directory, with their record.
 */
export async function makeVerifyingPlace(): Promise<VerifyingPlace> {
  const place = makeWritingPlace()
  writeFileSync(join(place.work, "clip.mp4"), "the clip")
  const file = await openJudged("clip.mp4", place.ctx())
  const recording = startRecording(TOOL, place.ctx(), () => AT)
  let made: Recorded
  try {
    const clip = await recording.source(file)
    for (const name of STILLS) {
      await recording.write(name, bytes(`the bytes of ${name}`))
    }
    made = await recording.finish({ arguments: { path: clip, format: "png" }, programs: [] })
  } finally {
    await recording.close()
    await file.close()
  }
  const folder = join(place.out, "still", STAMP)
  const path = join(folder, RECORD_NAME)
  return {
    ...place,
    folder,
    made,
    record: () => JSON.parse(readFileSync(path, "utf8")) as MediaRecord,
    rewrite: (record) => writeFileSync(path, textOf(record)),
    verify: (more = {}, ctx = {}, timeoutMs, standIn) =>
      verifyFolder(
        { method: "verify", path: folder, ...more },
        { ...place.ctx(), ...ctx },
        timeoutMs,
        standIn === undefined
          ? undefined
          : async (path, context) => {
              const reached = await reachJudged(path, context)
              return { ...reached, ...standIn(reached) }
            },
      ),
  }
}

/** A folder beside the call's, made by hand: `files` by name, and `record` where it is given. */
export function handMade(place: WritingPlace, name: string, files: Record<string, string>, record?: unknown): string {
  const folder = join(place.work, name)
  mkdirSync(folder, { recursive: true })
  for (const [file, content] of Object.entries(files)) writeFileSync(join(folder, file), content)
  if (record !== undefined) writeFileSync(join(folder, RECORD_NAME), textOf(record))
  return folder
}

/** A record that names `files` by what they hold, and `sources` likewise, as a tool would state it. */
export function recordOf(files: Record<string, string>, sources: Record<string, string> = {}): MediaRecord {
  const named = (held: Record<string, string>) =>
    Object.entries(held).map(([name, content]) => ({
      name,
      size_bytes: Buffer.byteLength(content),
      sha256: sha256(content),
    }))
  return {
    record_version: 1,
    tool: TOOL,
    package_version: "1.2.3",
    arguments: {},
    sources: named(sources),
    files: named(files),
    programs: [],
    measures: {},
    failed: [],
    not_run: [],
  }
}
