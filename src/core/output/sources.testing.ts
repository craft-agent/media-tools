import { mkdirSync, writeFileSync, type BigIntStats } from "node:fs"
import type { FileHandle } from "node:fs/promises"
import { join } from "node:path"
import { openJudged, type JudgedFile } from "../judged"
import { pause, type WritingPlace } from "./output.testing"
import type { Sources } from "./sources"

/** Seals the sources, and gives them as a record would name them then. */
export function named(sources: Sources) {
  sources.seal()
  return sources.held()
}

/** The files a test opens as sources, which it closes together when it ends. */
export type SourceFiles = {
  /** Writes `content` as `name` in the working directory of `place`, or in `dir`, and opens it as a call may. */
  open(place: WritingPlace, name: string, content: string | Uint8Array, dir?: string): Promise<JudgedFile>
  /** Opens a file that is there once more, as another open of the same file. */
  again(place: WritingPlace, path: string): Promise<JudgedFile>
  close(): Promise<void>
}

/** Starts the files of one test. */
export function sourceFiles(): SourceFiles {
  const opened: JudgedFile[] = []
  const again = async (place: WritingPlace, path: string): Promise<JudgedFile> => {
    const file = await openJudged(path, place.ctx())
    opened.push(file)
    return file
  }
  return {
    again,
    open(place, name, content, dir = place.work) {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, name), content)
      return again(place, join(dir, name))
    },
    async close() {
      await Promise.all(opened.splice(0).map((file) => file.close()))
    },
  }
}

/** What the system tells of a file that stands in for a source. */
type Told = { size: bigint; mtimeNs: bigint; ctimeNs: bigint }

/** A file that stands in for a source in a test: its bytes, and reads the test lets through when it says. */
export type StandIn = {
  file: JudgedFile
  /** What the system tells of the file from here on; a test sets it to have the file changed. */
  now: Told
  /** The position of each read that was asked for, in the order they were. */
  reads: number[]
  /** Keeps every read at `from` or after it waiting, from here on, until `release` is called. */
  hold(from?: number): void
  /** Keeps every look at the file waiting, from here on, until `release` is called. */
  holdLooks(): void
  release(): void
  /** Waits until `count` reads were asked for, and fails where they are not in a while. */
  asked(count: number): Promise<void>
  /** Waits until a look at the file is waiting, and fails where none is in a while. */
  looked(): Promise<void>
  /** Has every read from here on fail as the system fails one, by its word for it. */
  refuse(code: string): void
}

/** The device every stand-in says it is on. */
const DEVICE = 1n

/** When a stand-in says it was last written and changed, as it is opened. */
const OPENED_NS = 1_000n

/** How often a wait for a stand-in looks again, and how many times it looks: two seconds in all. */
const LOOK_EVERY_MS = 5
const MOST_LOOKS = 400

/** The number of the next stand-in, which tells its file from every other one. */
let next = 1n

/**
 * A file that stands in for a source: `name` in a directory of its own, holding `content`, and another file than
 * every other one made here. It is read `chunk` bytes at a time, so a test can stand between two reads.
 */
export function standIn(name: string, content: Uint8Array, chunk = content.length): StandIn {
  const number = next++
  const opened: Told = { size: BigInt(content.length), mtimeNs: OPENED_NS, ctimeNs: OPENED_NS }
  const reads: number[] = []
  let gate: { from: number; opened: Promise<void>; open(): void } | undefined
  let lookGate: { opened: Promise<void>; open(): void } | undefined
  let looking = 0
  let refused: string | undefined
  /** A gate that stays shut until it is opened. */
  const shut = (): { opened: Promise<void>; open(): void } => {
    let open = (): void => {}
    const opened = new Promise<void>((resolve) => (open = resolve))
    return { opened, open }
  }
  /** Waits until `done` says so, and fails where it does not in two seconds. */
  const until = async (done: () => boolean, what: string): Promise<void> => {
    for (let waited = 0; !done(); waited++) {
      if (waited === MOST_LOOKS) throw new Error(`The stand-in was not ${what} in time.`)
      await pause(LOOK_EVERY_MS)
    }
  }
  const stand: StandIn = {
    file: undefined as unknown as JudgedFile,
    now: { ...opened },
    reads,
    hold(from = 0) {
      gate ??= { from, ...shut() }
    },
    holdLooks() {
      lookGate ??= shut()
    },
    release() {
      gate?.open()
      lookGate?.open()
      gate = lookGate = undefined
    },
    asked: (count) => until(() => reads.length >= count, `read ${count} times`),
    looked: () => until(() => looking > 0, "looked at"),
    refuse(code) {
      refused = code
    },
  }
  const told = (): BigIntStats => ({ dev: DEVICE, ino: number, ...stand.now }) as unknown as BigIntStats
  const handle = {
    async stat() {
      if (lookGate !== undefined) {
        looking += 1
        await lookGate.opened
        looking -= 1
      }
      if (refused !== undefined) throw Object.assign(new Error(refused), { code: refused })
      return told()
    },
    async read(buffer: Uint8Array, offset: number, length: number, position: number) {
      reads.push(position)
      if (gate !== undefined && position >= gate.from) await gate.opened
      if (refused !== undefined) throw Object.assign(new Error(refused), { code: refused })
      const bytes = content.subarray(position, position + Math.min(length, Math.max(chunk, 1)))
      buffer.set(bytes, offset)
      return { bytesRead: bytes.length, buffer }
    },
  }
  stand.file = {
    path: `/sources/${number}/${name}`,
    size: content.length,
    info: { dev: DEVICE, ino: number, ...opened } as unknown as BigIntStats,
    handle: handle as unknown as FileHandle,
    reopen: () => Promise.reject(new Error("A stand-in is not opened again.")),
    close: () => Promise.resolve(),
  }
  return stand
}
