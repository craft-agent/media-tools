import { ToolError } from "../errors"
import type { NotReady } from "./call"
import { PROGRAM_SETTINGS } from "./names"

/** Why a program did not run, as a result lists it under `not_run`. */
export type NotRunReason = {
  reason: NotReady["reason"]
  program: NotReady["program"]
  /** With `build_lacks`: what the build lacks, each as its kind and its name. */
  lacks?: string[]
  /** A sentence for a person: where the program was looked for, or what its build lacks, and what would mend it. */
  detail: string
}

/** The sentence that says why a program is not ready. */
function sentenceOf(why: NotReady): string {
  const setting = PROGRAM_SETTINGS[why.program]
  if (why.reason === "build_lacks") {
    return `This build of ${why.program} (${why.version}) lacks ${why.lacks.join(", ")}.`
  }
  switch (why.missing) {
    case "setting":
      return `The ${setting} setting names no program that can be run.`
    case "path":
      return `${why.program} is in no directory of PATH that is searched. A person installs it, or names it with the ${setting} setting.`
    case "no_answer":
      return `${why.program} was found and did not answer. ${why.detail ?? ""}`.trimEnd()
  }
}

/** What a read lists under `not_run` for what needed the program. */
export function notRunOf(why: NotReady): NotRunReason {
  return {
    reason: why.reason,
    program: why.program,
    ...(why.reason === "build_lacks" ? { lacks: [...why.lacks] } : {}),
    detail: sentenceOf(why),
  }
}

/**
 * The refusal of a call that can do nothing without the program: `not_found`, with the reason and the program in
 * its details. A write's gate throws it, so no one is asked to approve a call that cannot run.
 */
export function refusalOf(why: NotReady): ToolError {
  const { detail, ...details } = notRunOf(why)
  return new ToolError("not_found", detail, { details })
}
