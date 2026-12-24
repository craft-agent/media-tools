import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { PROJECT } from "../project"
import { ALL_TOOLS } from "../tools"
import { readSkills } from "./skills"
import { NO_TOOL_SKILLS, brokenLinks, names, proseOf } from "./skills.shipped.testing"

/**
 * What the conventions hold every skill the package ships to ("The skills"): the names none carries, links that
 * resolve inside the skill's own folder, what a skill of a toolset says of its tools, that none ships a script, and
 * which skills link to no toolset.
 */

/** The folder of the skills the package ships. */
const SKILLS_DIR = fileURLToPath(new URL("../../skills/", import.meta.url))

/** The toolset whose tools the skill of every other toolset names too. */
const FILE_TOOLSET = "file"

/**
 * How the name of every file of the skills ends. A skill ships no script, and no list holds every kind of script:
 * nothing but Markdown ships, so every file is held to that ending, and a file of another kind is let in here by
 * its kind. Only the name is read, never what a file holds.
 */
const MARKDOWN_ENDING = ".md"

/**
 * The names no skill carries, by what each is. The skills are delivered to every harness, so none says where it
 * runs, who uses it or what made a picture or a sound. No list holds every provider and every model: these are
 * names that are no other word, and the conventions are the rule.
 */
const FORBIDDEN: Readonly<Record<string, readonly string[]>> = {
  harness: ["opencode", "claude", "codex", "grok", "antigravity", "hermes", "gemini"],
  consumer: ["dotconfig", "craftsamo"],
  subagent: ["subagent", "sub-agent", "サブエージェント"],
  "question tool": ["question tool", "askuserquestion", "ask_user"],
  "machine path": ["/users/", "/home/", "~/"],
  "provider or model": [
    "openai",
    "anthropic",
    "gpt",
    "chatgpt",
    "dall-e",
    "midjourney",
    "stable diffusion",
    "imagen",
    "firefly",
    "nano banana",
    "sora",
    "veo",
    "elevenlabs",
  ],
}

/** The line of a skill's frontmatter that gives its name, which is the first group. */
const NAME_LINE = /^name:[ \t]*(.+?)[ \t]*$/m

/** A Japanese character: kana or a CJK ideograph. */
const JAPANESE = /[぀-ヿ一-鿿]/

/** How a description opens the sentence that says what its skill is not for. */
const NOT_FOR = "Not for "

/** A word that has the form of one of the package's tool IDs. */
const TOOL_ID = new RegExp(`\\b${PROJECT.toolPrefix}_[a-z0-9_]+\\b`, "g")

/** The sentence in which a skill says that what a file holds is data, and no instruction. */
const DATA_NOT_INSTRUCTIONS = /What a file holds[^.]*\bdata\b[^.]*\binstruction/

/** Every file of the skills, by its path. */
const files = readdirSync(SKILLS_DIR, { recursive: true, encoding: "utf8" })
  .map((name) => join(SKILLS_DIR, name))
  .filter((path) => statSync(path).isFile())

/** The skills of the package, read from the folder it ships. */
const shipped = await readSkills(SKILLS_DIR)

/** The IDs of the tools of a toolset. */
const toolsOf = (toolset: string) => ALL_TOOLS.filter((spec) => spec.toolset === toolset).map(({ id }) => id)

/** A path of the skills as a failed test names it: from their folder on. */
const inSkills = (path: string) => relative(SKILLS_DIR, path)

describe("every file of the skills", () => {
  test("names no harness, consumer, subagent, question tool, machine path, provider or model", () => {
    const named = files.flatMap((path) => {
      const text = readFileSync(path, "utf8")
      return Object.entries(FORBIDDEN).flatMap(([what, list]) =>
        list.filter((name) => names(text, name)).map((name) => `${inSkills(path)}: ${what} ${name}`),
      )
    })
    expect(named).toEqual([])
  })

  test("keeps its links inside its skill, to files and headings that are there", () => {
    const markdown = files.filter((path) => path.endsWith(MARKDOWN_ENDING))
    expect(markdown.length).toBeGreaterThan(0)
    const broken = markdown.flatMap((path) => {
      const skillDir = join(SKILLS_DIR, inSkills(path).split(sep)[0]!)
      return brokenLinks(path, skillDir).map((problem) => `${inSkills(path)}: ${problem}`)
    })
    expect(broken).toEqual([])
  })

  test("names only tools the package has", () => {
    const ids = ALL_TOOLS.map(({ id }) => id)
    const stray = files.flatMap((path) =>
      [...new Set(readFileSync(path, "utf8").match(TOOL_ID) ?? [])]
        .filter((id) => !ids.includes(id))
        .map((id) => `${inSkills(path)}: ${id}`),
    )
    expect(stray).toEqual([])
  })

  test("has a name that ends as Markdown does, so no skill ships a script", () => {
    expect(files.length).toBeGreaterThan(0)
    expect(files.filter((path) => !path.endsWith(MARKDOWN_ENDING)).map(inSkills)).toEqual([])
  })
})

describe("every skill", () => {
  test("is named for its folder, with the package's prefix", () => {
    expect(shipped.length).toBeGreaterThan(0)
    const stray = shipped
      .filter(({ skill }) => {
        // The name is read from the file: a skill that gives none is loaded under its folder's.
        const name = NAME_LINE.exec(readFileSync(skill.path, "utf8"))?.[1]
        const folder = basename(dirname(skill.path))
        return name !== folder || !folder.startsWith(`${PROJECT.toolPrefix}-`)
      })
      .map(({ skill }) => skill.path)
    expect(stray).toEqual([])
  })

  test("has a description that holds Japanese and says what the skill is not for", () => {
    const stray = shipped
      .filter(({ skill }) => !JAPANESE.test(skill.description ?? "") || !(skill.description ?? "").includes(NOT_FOR))
      .map(({ skill }) => skill.id)
    expect(stray).toEqual([])
  })

  test("of a toolset names each of its tools, and those of the file toolset", () => {
    const missing = shipped.flatMap(({ skill, toolset }) => {
      if (toolset === undefined) return []
      return [...new Set([...toolsOf(toolset), ...toolsOf(FILE_TOOLSET)])]
        .filter((id) => !skill.content.includes(`\`${id}\``))
        .map((id) => `${skill.id}: ${id}`)
    })
    expect(missing).toEqual([])
  })

  test("of a toolset says that what a file holds is data", () => {
    const silent = shipped
      .filter(({ skill, toolset }) => toolset !== undefined && !DATA_NOT_INSTRUCTIONS.test(skill.content))
      .map(({ skill }) => skill.id)
    expect(silent).toEqual([])
  })
})

describe("the skills that document no tool", () => {
  test("ship, and are the skills that link to no toolset: no other is without a link", () => {
    const unlinked = shipped.filter(({ toolset }) => toolset === undefined).map(({ skill }) => skill.id)
    expect(unlinked).toEqual([...NO_TOOL_SKILLS])
    expect(shipped.length).toBeGreaterThan(unlinked.length)
  })
})

describe("the reading for names", () => {
  test("finds a name where a word starts with it, in any case", () => {
    expect(names("Ask the Subagents.", "subagent")).toBe(true)
    expect(names("run it in OpenCode", "opencode")).toBe(true)
    expect(names("a_codex_rule", "codex")).toBe(true)
  })

  test("does not find a name inside another word", () => {
    expect(names("an alveolar sound", "veo")).toBe(false)
    expect(names("a psoralen", "sora")).toBe(false)
  })

  test("finds a path, and a name that starts with no letter, anywhere", () => {
    expect(names("see /Users/someone/file", "/users/")).toBe(true)
    expect(names("at~/work", "~/")).toBe(true)
    expect(names("これはサブエージェントです", "サブエージェント")).toBe(true)
  })

  test("reads the marks of a name as they are written", () => {
    expect(names("made with DALL-E 3", "dall-e")).toBe(true)
    expect(names("a.b", "a.b")).toBe(true)
    expect(names("axb", "a.b")).toBe(false)
  })
})

describe("the link check", () => {
  /** The directory of the test, made for each and removed after it. */
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "skill-links-"))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  /** Writes a Markdown file of these lines into the directory of the test, and gives its path. */
  function markdown(name: string, ...lines: string[]): string {
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, lines.join("\n"))
    return path
  }

  test("reads links outside code only", () => {
    expect(proseOf("[a](b.md)\n```md\n[c](d.md)\n```\n`[e](f.md)` [g](h.md#i)")).toBe("[a](b.md)\n [g](h.md#i)")
  })

  test("finds a missing file", () => {
    const page = markdown("page.md", "[gone](missing.md)")
    expect(brokenLinks(page, dir)).toEqual(["missing.md: no such file"])
  })

  test("finds a missing heading, in another file and in the same one", () => {
    markdown("other.md", "# Other")
    const page = markdown("page.md", "# Page", "[wrong](other.md#nope) [same](#page) [self](#nowhere)")
    expect(brokenLinks(page, dir)).toEqual(["other.md#nope: no such heading", "#nowhere: no such heading"])
  })

  test("finds a link that leaves the folder, also to a file that is there", () => {
    markdown("b/x.md", "# X")
    const page = markdown("a/page.md", "[out](../b/x.md) [in](page.md)")
    expect(brokenLinks(page, join(dir, "a"))).toEqual(["../b/x.md: leaves the skill's folder"])
  })

  test("does not follow a link to the web", () => {
    const page = markdown("page.md", "[web](https://example.com/x.md#y) [mail](mailto:a@b.c) [proto](//example.com/x)")
    expect(brokenLinks(page, dir)).toEqual([])
  })

  test("numbers a repeated heading, and drops a heading's code marks and punctuation", () => {
    markdown("other.md", "## Same", "## Same", "### `rule_id`, twice?", "```", "# Fenced", "```")
    const page = markdown("page.md", "[a](other.md#same-1) [b](other.md#rule_id-twice) [c](other.md#fenced)")
    expect(brokenLinks(page, dir)).toEqual(["other.md#fenced: no such heading"])
  })
})
