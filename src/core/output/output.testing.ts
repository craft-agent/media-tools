import { lstatSync, readdirSync } from "node:fs"

/** The permissions of what a name holds, in octal. */
export function modeOf(path: string): string {
  return (lstatSync(path).mode & 0o7777).toString(8)
}

/** The names a directory holds, sorted. */
export function namesIn(dir: string): string[] {
  return readdirSync(dir).sort()
}

/** A failure of the system, as `node:fs` rejects with it. */
export function systemError(code: string): Error {
  return Object.assign(new Error(code), { code })
}
