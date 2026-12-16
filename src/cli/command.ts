import { ToolError } from "../core"

/** The exit codes of a command: it did its work, the work failed, or the command line was wrong. */
export const EXIT_OK = 0
export const EXIT_FAILED = 1
export const EXIT_USAGE = 2

/** The flag that names the directory a command works in. */
export const CWD_FLAG = "--cwd"

/** A mistake in the command line, which a command answers with one line on standard error and `EXIT_USAGE`. */
export function usageError(message: string): ToolError {
  return new ToolError("invalid_argument", message)
}

/** Splits `<flag> <value>` or `<flag>=<value>` from the remaining arguments; the last one given wins. */
export function takeFlag(argv: string[], flag: string): { value: string | undefined; rest: string[] } {
  let value: string | undefined
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg.startsWith(`${flag}=`)) {
      value = arg.slice(flag.length + 1)
    } else if (arg === flag) {
      value = argv[++i]
      if (value === undefined || value.startsWith("--")) throw usageError(`Option ${flag} needs a value.`)
    } else {
      rest.push(arg)
    }
  }
  if (value === "") throw usageError(`Option ${flag} needs a value.`)
  return { value, rest }
}
