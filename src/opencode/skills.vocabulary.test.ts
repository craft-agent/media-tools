import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { vocabularyProblems } from "./skills.vocabulary.testing"

/** The skill the package ships. */
const SHIPPED = fileURLToPath(new URL("../../skills/media-motion-vocabulary", import.meta.url))

/** The table of feel of the fixture. */
const TABLE = `| Feel  | Asked for in words such as |
| ----- | -------------------------- |
| quick | brisk                      |
| calm  | relaxed                    |
| sharp | crisp                      |
`

/** The fixture's list item for its first reference. */
const MOVES_LIST = "- [moves.md](references/moves.md): slow rise, quick drop."
/** The fixture's list item for its second reference. */
const PATHS_LIST = "- [paths.md](references/paths.md): side slide, long turn."

/** A valid entry of a fixture reference. */
function entry(name: string, feel = "by its values", tell = "It ends at rest."): string {
  return `- **${name}**（ゆっくり上がる）. A thing moves.
  - Feel: ${feel}.
  - For: an arrival.
  - Tell: ${tell}
`
}

/** The first reference of the fixture. */
const MOVES = `# Moves

## Starting

${entry("slow rise", "calm")}${entry("quick drop", "quick")}`

/** The second reference of the fixture. */
const PATHS = `# Paths

## Travel

${entry("side slide")}${entry("long turn")}`

/** What a test changes of the valid skill. */
type Overrides = { table?: string; lists?: string[]; moves?: string; paths?: string }

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "vocabulary-"))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** Writes the valid skill, with what a test changes of it, and gives its problems. */
async function problems({
  table = TABLE,
  lists = [MOVES_LIST, PATHS_LIST],
  moves = MOVES,
  paths = PATHS,
}: Overrides = {}): Promise<string[]> {
  await mkdir(join(dir, "references"), { recursive: true })
  await writeFile(join(dir, "SKILL.md"), `# Names\n\n${table}\n${lists.join("\n")}\n`)
  await writeFile(join(dir, "references", "moves.md"), moves)
  await writeFile(join(dir, "references", "paths.md"), paths)
  return vocabularyProblems(dir)
}

/** Expects one problem, about `file`, that holds each of `parts`. */
function expectOne(found: string[], file: string, ...parts: string[]): void {
  expect(found).toHaveLength(1)
  expect(found[0]).toStartWith(`${file}:`)
  for (const part of parts) expect(found[0]).toContain(part)
}

describe("the vocabulary the package ships", () => {
  test("holds to its format", () => {
    expect(vocabularyProblems(SHIPPED)).toEqual([])
  })
})

describe("vocabularyProblems", () => {
  test("passes a valid skill", async () => {
    expect(await problems()).toEqual([])
  })

  test("reports a missing SKILL.md and a missing references folder", () => {
    expect(vocabularyProblems(join(dir, "none"))).toEqual(["SKILL.md: missing", "references: the folder is missing"])
  })

  test("reports a reference that is not linked", async () => {
    expectOne(await problems({ lists: [MOVES_LIST] }), "references/paths.md", "not linked")
  })

  test("reports names listed out of order", async () => {
    const list = "- [moves.md](references/moves.md): quick drop, slow rise."
    expectOne(await problems({ lists: [list, PATHS_LIST] }), "SKILL.md", "moves.md", "out of order", "slow rise")
  })

  test("reports a name missing from the list", async () => {
    const list = "- [moves.md](references/moves.md): slow rise."
    expectOne(await problems({ lists: [list, PATHS_LIST] }), "SKILL.md", "moves.md", "missing: quick drop")
  })

  test("reports a name the list has and the reference has not", async () => {
    const list = "- [moves.md](references/moves.md): slow rise, quick drop, high hop."
    expectOne(await problems({ lists: [list, PATHS_LIST] }), "SKILL.md", "moves.md", "extra: high hop")
  })

  test("reports a list of names for a reference that is not there", async () => {
    const list = "- [gone.md](references/gone.md): lost step."
    expectOne(await problems({ lists: [MOVES_LIST, PATHS_LIST, list] }), "SKILL.md", "gone.md", "not there")
  })

  test("reports a reference with no entry", async () => {
    const paths = "# Paths\n\n## Travel\n\nNothing yet.\n"
    expectOne(await problems({ paths }), "references/paths.md", "holds no entry")
  })

  test("reports an entry with no alias", async () => {
    const moves = MOVES.replace("**slow rise**（ゆっくり上がる）", "**slow rise**")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "does not open with")
  })

  test("reports an alias with no Japanese", async () => {
    const moves = MOVES.replace("ゆっくり上がる", "rise")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "no Japanese")
  })

  test("reports an entry that lacks its Tell", async () => {
    const moves = MOVES.replace("  - Tell: It ends at rest.\n", "")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "has the labels")
  })

  test("reports a Feel outside the table", async () => {
    const moves = MOVES.replace("Feel: calm", "Feel: grand")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "outside the table", "grand")
  })

  test("reports a SKILL.md with no table of feel", async () => {
    expectOne(await problems({ table: "" }), "SKILL.md", "no table of feel")
  })

  test("reports a name repeated in two references, whatever its case", async () => {
    const paths = PATHS.replace("side slide", "Slow Rise")
    const list = "- [paths.md](references/paths.md): Slow Rise, long turn."
    const found = await problems({ paths, lists: [MOVES_LIST, list] })
    expectOne(found, "references/paths.md", "Slow Rise", "more than once")
  })

  test("reports a name in bold that is no entry", async () => {
    const moves = MOVES.replace("It ends at rest.", "Not a **high hop**.")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "no entry: high hop")
  })

  test("reports a fenced code block", async () => {
    const moves = MOVES.replace("# Moves\n", "# Moves\n\n```\ntext\n```\n")
    expectOne(await problems({ moves }), "references/moves.md", "fenced code block")
  })

  test("reports a code span", async () => {
    const moves = MOVES.replace("It ends at rest.", "It ends `at rest`.")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "code span")
  })

  test("reports a duration with its unit inside an entry", async () => {
    const moves = MOVES.replace("It ends at rest.", "It ends after 1.5s.")
    expectOne(await problems({ moves }), "references/moves.md", "slow rise", "measure", "1.5s")
  })

  test("takes two words of feel", async () => {
    expect(await problems({ moves: MOVES.replace("Feel: calm", "Feel: quick, sharp") })).toEqual([])
  })

  test("takes an entry whose text starts on the line after its name", async () => {
    const moves = MOVES.replace("（ゆっくり上がる）. A thing moves.", "（ゆっくり上がる）.\n  A thing moves.")
    expect(await problems({ moves })).toEqual([])
  })

  test("takes a name in bold that wraps over a line break", async () => {
    const moves = MOVES.replace("It ends at rest.", "Not a **long\n    turn**.")
    expect(await problems({ moves })).toEqual([])
  })

  test("takes a Sources section with a list item, a URL and a decade", async () => {
    const moves = `${MOVES}
## Sources

- **A book** of the 1930s: <https://example.com/motion>.
`
    expect(await problems({ moves })).toEqual([])
  })

  test("takes a list of names that wraps over several lines", async () => {
    const list = "- [moves.md](references/moves.md): slow\n  rise,\n  quick drop."
    expect(await problems({ lists: [list, PATHS_LIST] })).toEqual([])
  })
})
