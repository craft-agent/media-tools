import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { isToolError } from "../core"
import { exitOnEndSignals } from "../entry/end-signals"
import { packageRoot } from "../entry/package-root"
import { PACKAGE_VERSION } from "../entry/runtime"
import { parseSettings } from "../entry/settings"
import { PROJECT } from "../project"
import { PACKAGE_TOOLS } from "../entry/tools"
import { createServer } from "./server"

/** The exit code of a command line the settings reject. */
const EXIT_USAGE = 2

async function main(): Promise<void> {
  let server: ReturnType<typeof createServer>
  try {
    const settings = parseSettings(process.argv.slice(2), process.env)
    server = createServer(PACKAGE_TOOLS, settings, {
      ownDir: packageRoot(import.meta.url),
      version: PACKAGE_VERSION,
    })
  } catch (error) {
    if (!isToolError(error)) throw error
    process.stderr.write(`${PROJECT.name}: ${error.message}\n`)
    process.exitCode = EXIT_USAGE
    return
  }
  exitOnEndSignals()
  await server.connect(new StdioServerTransport())
}

main().catch((error: unknown) => {
  process.stderr.write(`${PROJECT.name}: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
