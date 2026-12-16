import { abortError } from "../exec"
import {
  ASK_TIMEOUT_MS,
  askNames,
  askProtocols,
  askVersion,
  runBasics,
  type Answer,
  type NamedList,
  type RunBasics,
  type RunContext,
} from "./ask"
import {
  findProgram,
  planSearch,
  type FoundProgram,
  type MissingProgram,
  type ProgramLookup,
  type Search,
} from "./find"
import type { Protocols } from "./lists"
import { PROGRAMS, type ProgramName } from "./names"
import { ALTERNATIVE, NEED_KINDS, NEED_WORDS, needed, sayName, type Need, type NeedKind } from "./needs"

/** A program that is there, answers, and whose build holds what was needed of it. */
export type Ready = { ready: true; program: FoundProgram; version: string }

/** A program a call cannot run, and why. */
export type NotReady =
  | {
      ready: false
      reason: "program_missing"
      program: ProgramName
      /** Where it was looked for, or `no_answer` for a program that is there and did not answer a question. */
      missing: MissingProgram["missing"] | "no_answer"
      /** The sentence that says why a program gave no answer. */
      detail?: string
    }
  | {
      ready: false
      reason: "build_lacks"
      program: ProgramName
      version: string
      /** What the build lacks, each as its kind and its name: `encoder libwebp`. */
      lacks: string[]
    }

export type Readiness = Ready | NotReady

/** A program a call ran, as a result names it. */
export type ProgramUse = { name: ProgramName; version: string }

/** One call's dealings with the programs. Each program is looked up once and each question asked once. */
export type Programs = {
  /** What the call's lookups go by: the directories of `PATH` that are searched, worked out once. */
  search(): Promise<Search>
  /** What every run of the call takes from it: the environment, the searched `PATH` and the signal. */
  basics(): Promise<RunBasics>
  find(name: ProgramName): Promise<ProgramLookup>
  /**
   * Whether the program can be run and its build holds what `need` names. Asks the build what it was not asked
   * yet. A build is said to lack only what a list it gave does not hold: one that gave no list did not answer.
   * Throws when the call was cancelled.
   */
  check(need: Need): Promise<Readiness>
  /** The programs that said their version in this call, in the order of the closed list. */
  used(): ProgramUse[]
}

/** Which list answers each kind of need. */
const LIST_OF: Readonly<Record<Exclude<NeedKind, "inputProtocols" | "outputProtocols">, NamedList>> = {
  demuxers: "demuxers",
  muxers: "muxers",
  decoders: "decoders",
  encoders: "encoders",
  filters: "filters",
  decodedCodecs: "codecs",
  options: "options",
}

/**
 * Starts a call's dealings with the programs. Nothing is kept beyond the object: the next call looks the programs
 * up and asks them again, so a program a person replaced is never run on what the one before it answered.
 */
export function createPrograms(ctx: RunContext, timeoutMs = ASK_TIMEOUT_MS): Programs {
  let search: Promise<Search> | undefined
  const lookups = new Map<ProgramName, Promise<ProgramLookup>>()
  const versions = new Map<ProgramName, Promise<Answer<string>>>()
  const protocols = new Map<ProgramName, Promise<Answer<Protocols>>>()
  const names = new Map<string, Promise<Answer<ReadonlySet<string>>>>()
  const said = new Map<ProgramName, string>()

  /** The value under `key`, made by `make` the first time it is asked for. */
  function once<K, V>(map: Map<K, Promise<V>>, key: K, make: () => Promise<V>): Promise<V> {
    let value = map.get(key)
    if (value === undefined) {
      value = make()
      map.set(key, value)
    }
    return value
  }

  /** Throws when the call was cancelled: an answer that was kept would otherwise outlast the cancellation. */
  function live(): void {
    if (ctx.signal?.aborted) throw abortError(ctx.signal)
  }

  const programs: Programs = {
    search: () => (search ??= planSearch(ctx)),
    basics: async () => runBasics(ctx, await programs.search()),
    find: (name) => once(lookups, name, async () => findProgram(name, ctx, await programs.search())),
    used: () => PROGRAMS.flatMap((name) => (said.has(name) ? [{ name, version: said.get(name)! }] : [])),
    async check(need) {
      live()
      const found = await programs.find(need.program)
      if ("missing" in found) {
        live()
        return { ready: false, reason: "program_missing", program: need.program, missing: found.missing }
      }
      const version = await once(versions, found.name, async () =>
        askVersion(found, await programs.basics(), timeoutMs),
      )
      if ("noAnswer" in version) return silent(need.program, version.noAnswer)
      said.set(found.name, version.answer)
      const lacks = await lacking(found, need)
      live()
      if ("noAnswer" in lacks) return silent(need.program, lacks.noAnswer)
      if (lacks.answer.length > 0) {
        return {
          ready: false,
          reason: "build_lacks",
          program: need.program,
          version: version.answer,
          lacks: lacks.answer,
        }
      }
      return { ready: true, program: found, version: version.answer }
    },
  }

  /** A program that is there and did not answer a question. */
  function silent(program: ProgramName, detail: string): NotReady {
    live()
    return { ready: false, reason: "program_missing", program, missing: "no_answer", detail }
  }

  /** The names the build's list for `kind` holds, or why the build did not give that list. */
  async function listed(found: FoundProgram, kind: NeedKind): Promise<Answer<ReadonlySet<string>>> {
    if (kind === "inputProtocols" || kind === "outputProtocols") {
      const asked = await once(protocols, found.name, async () =>
        askProtocols(found, await programs.basics(), timeoutMs),
      )
      if ("noAnswer" in asked) return asked
      return { answer: kind === "inputProtocols" ? asked.answer.input : asked.answer.output }
    }
    const list = LIST_OF[kind]
    return once(names, `${found.name} ${list}`, async () => askNames(found, list, await programs.basics(), timeoutMs))
  }

  /** Whether the build's list for `kind` holds `name`, or one of its alternatives; or why it gave no such list. */
  async function holds(found: FoundProgram, kind: NeedKind, name: string): Promise<Answer<boolean>> {
    const asked = await listed(found, kind)
    if ("noAnswer" in asked) return asked
    return { answer: name.split(ALTERNATIVE).some((one) => asked.answer.has(one)) }
  }

  /**
   * What the build lacks of `need`, in the order the kinds and the names are given, or why it did not give one of
   * the lists that would say. The lists are asked for at once.
   */
  async function lacking(found: FoundProgram, need: Need): Promise<Answer<string[]>> {
    const items = NEED_KINDS.flatMap((kind) => needed(need, kind).map((name) => ({ kind, name })))
    const held = await Promise.all(items.map(({ kind, name }) => holds(found, kind, name)))
    const unanswered = held.find((one) => "noAnswer" in one)
    if (unanswered !== undefined && "noAnswer" in unanswered) return unanswered
    const lacks = items.filter((_, index) => "answer" in held[index]! && !held[index].answer)
    return { answer: lacks.map(({ kind, name }) => `${NEED_WORDS[kind]} ${sayName(name)}`) }
  }

  return programs
}
