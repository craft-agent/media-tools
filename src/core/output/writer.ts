import { join } from "node:path"
import { z } from "zod"
import { ToolError } from "../errors"
import { SHA256 } from "../record/form"
import { TOOL_ID_PATTERN, type ToolContext } from "../tool"
import { judgeOutputDir, outputDirOf, type OutputContext } from "./dir"
import { FILE_NAME } from "./folder"

/**
 * What every tool that writes shares beside the writing itself: the folder its call writes to, as a permission
 * rule names it, the refusal of a call that cannot write, and the form its result gives what the call made in.
 * "Files" in `docs/conventions.md`.
 */

/** The domain a tool's ID names, between its prefix and its verb: `still` for `<prefix>_still_create`. */
export function domainOf(tool: string): string {
  if (!TOOL_ID_PATTERN.test(tool)) {
    throw new ToolError("internal_error", "A tool that writes has an ID of a prefix, a domain and a verb.")
  }
  return tool.split("_").slice(1, -1).join("_")
}

/**
 * What a call of the tool `tool` writes to, as a permission rule names it: the folder of the tool's domain, as
 * the setting spells the output directory. An answer of "always" then covers that folder and nothing else.
 */
export function outputTargets(tool: string, ctx: Pick<ToolContext, "options">): string[] {
  const dir = outputDirOf(ctx.options)
  if (dir === undefined) {
    throw new ToolError("internal_error", "Writing a file requires the output directory, as an absolute path.")
  }
  return [join(dir, domainOf(tool))]
}

/**
 * Refuses a call whose output directory does not qualify, before anyone is asked to approve it. A writing tool's
 * gate calls it. Nothing is made, and the directory is judged again where the call's folder is made.
 */
export async function gateOutput(ctx: OutputContext): Promise<void> {
  await judgeOutputDir(ctx)
}

/** A hash, as a writer's result gives it. */
const sha256 = z.string().regex(SHA256)

/** A file a call wrote, as a writer's result gives it. A tool adds to it what it measured of the file. */
export const writtenFile = z.strictObject({
  name: z.string().regex(FILE_NAME).describe("The file's name in the call's folder, which the record names it by."),
  path: z.string().min(1).describe("The real path of the file."),
  size_bytes: z.int().min(0).describe("The file's size."),
  sha256: sha256.describe("The SHA-256 of the file's bytes, in lowercase hexadecimal."),
})

/**
 * What a writer's result gives beside its `files`: where the call's folder and its record are, and the record's
 * hash. A tool's output schema takes the three keys as they are.
 */
export const writerResult = {
  folder: z.string().min(1).describe("The real path of the folder the call made, which holds every file it wrote."),
  record: z
    .string()
    .min(1)
    .describe(
      "The real path of the record, `record.json`, written last in the folder: what each file was made from, and how.",
    ),
  record_sha256: sha256.describe(
    "The SHA-256 of the record's bytes. A caller that keeps it can later ask whether the folder's record is still this one.",
  ),
} as const

/** A file a call wrote, as a writer's result gives it. */
export type WrittenFile = z.output<typeof writtenFile>

/** What a writer's result gives of what a call made. */
export type Recorded = {
  /** The call's folder, by its real path. */
  folder: string
  /** The record in it. */
  record: string
  /** The SHA-256 of the record's bytes, which a caller keeps to know the record again. */
  record_sha256: string
  files: WrittenFile[]
}
