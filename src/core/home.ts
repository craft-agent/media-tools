import { userInfo } from "node:os"
import { isAbsolute } from "node:path"

/**
 * The home directory of whoever runs a call: `HOME` of the environment at hand when it is absolute, else the
 * account's own, which is absolute whatever the process's `HOME` says. Throws where the account has none to tell.
 */
export function homeOf(env: Readonly<Record<string, string | undefined>> | undefined): string {
  const home = env?.HOME
  return home !== undefined && isAbsolute(home) ? home : userInfo().homedir
}
