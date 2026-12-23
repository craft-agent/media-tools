import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { judgeOutputDir, outputDirOf, type OutputContext } from "./dir"

/** A place with a home, a directory the tools are installed in and one the grants are kept in. */
let root: string
let home: string
let own: string
let grants: string

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), "output-dir-")))
  home = join(root, "home")
  own = join(root, "tools")
  grants = join(root, "state", "grants")
  for (const dir of [join(home, "Downloads"), join(own, "dist"), grants]) mkdirSync(dir, { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** The context of a call that sets the output directory to `dir`, with `more` laid over it. */
const ctx = (dir: string, more: Partial<OutputContext> = {}): OutputContext => ({
  options: { output_dir: dir },
  ownDir: own,
  grants: { unattended: false, dir: grants, key: undefined },
  runtime: { cli: "tools-cli", env: { HOME: home } },
  ...more,
})
/** What judging `dir` comes to: the refusal it is given, or "qualifies". */
const refused = async (dir: string, more: Partial<OutputContext> = {}) =>
  judgeOutputDir(ctx(dir, more)).then(
    () => "qualifies",
    (error: unknown) => error,
  )
/** What a refusal for `reason` carries: its code and the details that name the setting. */
const refusal = (reason: string) => ({ code: "forbidden", details: { setting: "output_dir", reason } })

describe("an output directory that qualifies", () => {
  test("is a directory that is there, given by its real path and by what it is", async () => {
    const out = join(home, "Downloads")
    const judged = await judgeOutputDir(ctx(out))
    expect(judged).toMatchObject({ given: out, existing: { path: out }, missing: [] })
    expect(typeof judged.existing.device).toBe("bigint")
  })

  test("may not be there yet: the part that is there is given with the names still to be made, and none is", async () => {
    const out = join(home, "Downloads", "the-tools", "deep")
    expect(await judgeOutputDir(ctx(out))).toMatchObject({
      given: out,
      existing: { path: join(home, "Downloads") },
      missing: ["the-tools", "deep"],
    })
    expect(existsSync(join(home, "Downloads", "the-tools"))).toBe(false)
  })

  test("is judged by where a link in the part that is there leads", async () => {
    mkdirSync(join(root, "volume", "saved"), { recursive: true })
    symlinkSync(join(root, "volume"), join(home, "linked"))
    expect(await judgeOutputDir(ctx(join(home, "linked", "saved", "new")))).toMatchObject({
      given: join(home, "linked", "saved", "new"),
      existing: { path: join(root, "volume", "saved") },
      missing: ["new"],
    })
  })

  test("is one beside what the tools keep, also where neither is there yet", async () => {
    const more = { grants: { unattended: false, dir: join(root, "later", "grants"), key: undefined } }
    expect(await refused(join(root, "later", "out"), more)).toBe("qualifies")
    expect(await refused(join(root, "later", "grants-of-another"), more)).toBe("qualifies")
  })

  test("is one beside a file under a name the tools would keep a directory by: a file holds nothing", async () => {
    writeFileSync(join(root, "a-file"), "")
    const more = { ownDir: join(root, "a-file"), grants: undefined }
    expect(await refused(join(root, "out"), more)).toBe("qualifies")
  })

  test("is told as its path is written out: the names a `..` takes back, and a separator at its end", async () => {
    const judged = await judgeOutputDir(ctx(`${home}/Downloads/absent/../../saved/`))
    expect(judged).toMatchObject({ given: join(home, "saved"), existing: { path: home }, missing: ["saved"] })
  })

  test("needs no install directory, no grants and no home to be told", async () => {
    const bare = { options: { output_dir: join(root, "out") } }
    expect(await judgeOutputDir(bare)).toMatchObject({ existing: { path: root }, missing: ["out"] })
  })
})

describe("an output directory that does not qualify", () => {
  test("is one the tools keep their own files in, one inside it, and one that holds it", async () => {
    for (const dir of [own, join(own, "dist"), join(own, "absent", "deeper"), grants, join(grants, "absent"), root]) {
      expect(await refused(dir)).toMatchObject(refusal("kept"))
    }
    expect(await refused(join(root, "state"))).toMatchObject(refusal("kept"))
  })

  test("is one that would hold what the tools keep, or lie in it, once both are made", async () => {
    const later = join(root, "later", "grants")
    const more = { grants: { unattended: false, dir: later, key: undefined } }
    for (const dir of [later, join(later, "out"), join(root, "later")]) {
      expect(await refused(dir, more)).toMatchObject(refusal("kept"))
    }
  })

  test("is one whose names still to be made are those of what the tools keep, however they are written", async () => {
    // A volume may fold the two into one directory, so what differs only in case or form is taken for one.
    const more = { grants: { unattended: false, dir: join(root, "Later", "Gr\u00e4nts"), key: undefined } }
    for (const dir of [join(root, "later", "gra\u0308nts"), join(root, "LATER", "GR\u00c4NTS", "out")]) {
      expect(await refused(dir, more)).toMatchObject(refusal("kept"))
    }
    expect(await refused(join(root, "later", "grunts"), more)).toBe("qualifies")
    // A letter with several forms in a case is one letter on such a volume: `ß` is `ss`, and `ſ` is `s`.
    const forms = { grants: { unattended: false, dir: join(root, "Later", "Ma\u00dfe"), key: undefined } }
    for (const dir of [join(root, "later", "MASSE"), join(root, "later", "ma\u017f\u017fe", "out")]) {
      expect(await refused(dir, forms)).toMatchObject(refusal("kept"))
    }
  })

  test("is one a link leads into what the tools keep, and one under another name of it", async () => {
    symlinkSync(own, join(home, "to-the-tools"))
    expect(await refused(join(home, "to-the-tools", "out"))).toMatchObject(refusal("kept"))
    // Another spelling of the directory on a volume that folds case.
    const other = own.toUpperCase()
    if (other !== own && existsSync(other)) expect(await refused(join(other, "out"))).toMatchObject(refusal("kept"))
  })

  test("is the home directory and a directory that holds it, and never one below it", async () => {
    const free = { ownDir: undefined, grants: undefined }
    for (const dir of [home, root, "/"]) expect(await refused(dir, free)).toMatchObject(refusal("home"))
    expect(await refused(join(home, "Downloads"), free)).toBe("qualifies")
    symlinkSync(home, join(root, "to-home"))
    expect(await refused(join(root, "to-home"), free)).toMatchObject(refusal("home"))
  })

  test("is a path that leads through what is no directory", async () => {
    writeFileSync(join(home, "a-file"), "")
    for (const dir of [join(home, "a-file"), join(home, "a-file", "below")]) {
      expect(await refused(dir)).toMatchObject(refusal("no_directory"))
    }
  })

  test("is a path that leads through a link to nothing, which is no name still to be made", async () => {
    // Where the link would lead, were it made, is what the tools keep: nothing is made through a link.
    symlinkSync(join(own, "later"), join(home, "to-later"))
    for (const dir of [join(home, "to-later"), join(home, "to-later", "below")]) {
      expect(await refused(dir)).toMatchObject(refusal("no_directory"))
    }
  })

  test("is one that cannot be judged: a part that cannot be looked at is never taken for absent", async () => {
    symlinkSync(join(home, "round"), join(home, "round"))
    expect(await refused(join(home, "round", "out"))).toMatchObject(refusal("unjudged"))
    // What the tools keep, or the home, is a link to nothing: what it would come to hold cannot be told.
    symlinkSync(join(home, "Downloads", "later"), join(root, "to-nothing"))
    const out = join(home, "Downloads")
    const linked = { unattended: false, dir: join(root, "to-nothing"), key: undefined }
    expect(await refused(out, { grants: linked })).toMatchObject(refusal("unjudged"))
    expect(await refused(out, { ownDir: join(root, "to-nothing") })).toMatchObject(refusal("unjudged"))
    const runtime = { cli: "tools-cli", env: { HOME: join(root, "to-nothing") } }
    expect(await refused(out, { runtime })).toMatchObject(refusal("unjudged"))
  })

  test("is refused in words that name the setting and no path", async () => {
    writeFileSync(join(home, "a-file"), "")
    symlinkSync(join(home, "round"), join(home, "round"))
    for (const dir of [own, `${home}/Downloads/../`, join(home, "a-file", "below"), join(home, "round", "out")]) {
      const error = await refused(dir)
      expect(error).toBeInstanceOf(Error)
      const { message } = error as Error
      expect(message).toStartWith("The output_dir setting ")
      expect(message).not.toContain(root)
    }
  })
})

describe("the output directory a call's options name", () => {
  test("is the setting's absolute path, and none where the options hold no such path", () => {
    expect(outputDirOf({ output_dir: join(root, "a", "..", "out") })).toBe(join(root, "out"))
    const none: OutputContext["options"][] = [undefined, {}, { output_dir: "relative/out" }, { output_dir: ["/a"] }]
    for (const options of [...none, { output_dir: 3 }]) expect(outputDirOf(options)).toBeUndefined()
  })

  test("is required of a call that is judged: none is a bug of whoever built the call", async () => {
    const none: OutputContext["options"][] = [undefined, {}, { output_dir: "relative/out" }]
    for (const options of none) {
      expect(await judgeOutputDir({ options }).catch((error: unknown) => error)).toMatchObject({
        code: "internal_error",
      })
    }
  })
})
