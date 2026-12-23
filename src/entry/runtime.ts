import type { ToolRuntime } from "../core"
import { PROJECT } from "../project"

/** What an entry point may replace in the runtime it gives its tools; each has a default, and a test supplies its own. */
export type RuntimeOptions = {
  /** Where the settings and the tools read their variables from; defaults to `process.env`. */
  env?: Record<string, string | undefined>
}

/** The version a call names where the source runs as it is, unbundled, as in a test: no release has it. */
export const UNBUILT_VERSION = "0.0.0-unbuilt"

/** The package's version: the one the build wrote into the bundle that runs. */
export const PACKAGE_VERSION = typeof __VERSION__ === "string" ? __VERSION__ : UNBUILT_VERSION

/** The runtime of a tool call: the package's command line, the environment and the package's version. It reads nothing. */
export function createToolRuntime(options: RuntimeOptions = {}): ToolRuntime {
  return { cli: PROJECT.cli, env: options.env ?? process.env, version: PACKAGE_VERSION }
}
