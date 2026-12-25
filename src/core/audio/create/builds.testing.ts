import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { printed } from "../../programs/programs.testing"

/** What the fake of a build is left without: one name of one of its lists. */
export type Without = {
  program: "ffmpeg" | "ffprobe"
  list: "protocols" | "demuxers" | "muxers" | "encoders" | "filters" | "options"
  name: string
  /** Of the list of protocols: the part of it the name is left out of. */
  part?: "Input" | "Output"
}

/** The build whose lists the fakes of `../read.testing` answer with. */
const LISTED_BUILD = "ffmpeg-9.1"

/** Has the fake of a build in `bin`, which must be there, give one of its lists without the lines that name `name`. */
export function leaveOut(bin: string, { program, list, name, part }: Without): void {
  // An option stands in the long help after a dash, with a bracket or a space after its name.
  const named = list === "options" ? `-${name}` : name
  let heading = ""
  const kept = printed(LISTED_BUILD, list)
    .split("\n")
    .filter((line) => {
      if (line === "Input:" || line === "Output:") heading = line
      return (part !== undefined && heading !== `${part}:`) || !line.split(/[\s[]+/).includes(named)
    })
  const shortened = join(bin, `${program}-${list}.txt`)
  writeFileSync(shortened, kept.join("\n"))
  const script = join(bin, program)
  // The options of a program are what its long help names, and every other list has an argument of its own.
  const asked = list === "options" ? "-h" : `-${list}`
  const listing = `if [ "$2" = "${asked}" ]; then /bin/cat "${shortened}"; exit 0; fi`
  writeFileSync(script, readFileSync(script, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\n${listing}\n`))
}
