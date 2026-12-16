import { join } from "node:path"
import { OUTPUT_DIR_OPTION, type ToolOptions } from "../core"
import type { EntryProfile } from "./profile"

/** The folder of the home directory where a person looks for what a tool saved. */
const DOWNLOADS_DIR_NAME = "Downloads"

/** The output directory when no setting names one: `<home>/Downloads/<name>`. */
export function defaultOutputDir(home: string, profile: Pick<EntryProfile, "name">): string {
  return join(home, DOWNLOADS_DIR_NAME, profile.name)
}

/**
 * The options a call gets: as the settings gave them, with the output directory resolved where no setting names
 * one. A tool then finds the directory among its options either way, and never learns the package's name. A
 * package that has no such setting gets its options as they are. `home` is asked only where the default is needed.
 * Nothing is made, and no path is looked at.
 */
export function withOutputDir(options: ToolOptions, home: () => string, profile: EntryProfile): ToolOptions {
  if (profile.options?.[OUTPUT_DIR_OPTION] === undefined || options[OUTPUT_DIR_OPTION] !== undefined) return options
  return { ...options, [OUTPUT_DIR_OPTION]: defaultOutputDir(home(), profile) }
}
