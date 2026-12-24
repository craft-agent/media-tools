import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { ToolSpec } from "../core"
import { PACKAGE_TOOLS } from "../entry/tools"
import { PROJECT } from "../project"
import type { PluginDeps } from "./shared"
import { readSkills } from "./skills"
import { NO_TOOL_SKILLS } from "./skills.shipped.testing"
import { PROFILE, fixtureSpecs } from "./testing"
import type { V2Context, V2Skill } from "./types"
import { createV2Setup } from "./v2"

/** The folder of the skills the package ships. */
const SHIPPED = fileURLToPath(new URL("../../skills/", import.meta.url))

/** The ids of the skills the plugin registers for these tools, from the folder `deps` names, under these options. */
async function registeredSkills(
  specs: ToolSpec[],
  deps: PluginDeps,
  options?: Record<string, unknown>,
): Promise<string[]> {
  const skills: V2Skill[] = []
  const ctx: V2Context = {
    options,
    session: {
      async get() {
        return {}
      },
    },
    permission: { async assert() {} },
    tool: { transform: async (callback) => callback({ add: () => {} }) },
    skill: { transform: async (callback) => callback({ add: (added) => skills.push(added) }) },
  }
  await createV2Setup(specs, deps)(ctx)
  return skills.map(({ id }) => id)
}

describe("V2 skills follow the selected toolsets", () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "skills-"))
    await skill("free", "")
    await skill("alpha-skill", "metadata:\n  toolset: alpha\n")
    await skill("beta-skill", "metadata:\n  toolset: beta\n")
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  async function skill(name: string, extra: string): Promise<void> {
    await mkdir(join(dir, name))
    await writeFile(join(dir, name, "SKILL.md"), `---\nname: ${name}\n${extra}---\nBody\n`)
  }

  /** The skills registered from the directory of the test, for the fixture tools. */
  const registered = (options?: Record<string, unknown>) =>
    registeredSkills(fixtureSpecs([]), { env: {}, profile: PROFILE, skillsDir: dir }, options)

  test("the default options register the alpha-linked and the unlinked skills", async () => {
    expect(await registered()).toEqual(["alpha-skill", "free"])
  })

  test('toolsets "all" registers every skill', async () => {
    expect(await registered({ toolsets: "all" })).toEqual(["alpha-skill", "beta-skill", "free"])
  })

  test("an option that removes every tool of a toolset hides its skill", async () => {
    expect(await registered({ toolsets: "all", read_only: true })).toEqual(["alpha-skill", "free"])
    expect(await registered({ toolsets: "all", exclude_tools: ["demo_other_delete"] })).toEqual(["alpha-skill", "free"])
    expect(await registered({ toolsets: ["beta"] })).toEqual(["beta-skill", "free"])
  })
})

describe("the package's own skills", () => {
  /** The skills registered from the folder the package ships, for the package's tools. */
  const registered = (options?: Record<string, unknown>) =>
    registeredSkills(PACKAGE_TOOLS, { env: {}, skillsDir: SHIPPED }, options)

  test("with every tool left out are those that document no tool, and no skill of a toolset", async () => {
    // A setting that names no toolset means the default ones, so none is on where every tool is left out.
    const none = await registered({ toolsets: "all", exclude_tools: PACKAGE_TOOLS.map(({ id }) => id) })
    expect(none).toEqual([...NO_TOOL_SKILLS])
  })

  test("by default are those that document no tool beside those of the toolsets that are on", async () => {
    const on = (await readSkills(SHIPPED))
      .filter(({ toolset }) => toolset === undefined || PROJECT.defaultToolsets.includes(toolset))
      .map(({ skill }) => skill.id)
    const byDefault = await registered()
    expect(byDefault).toEqual(on)
    expect(byDefault).toEqual(expect.arrayContaining([...NO_TOOL_SKILLS]))
    expect(byDefault.length).toBeGreaterThan(NO_TOOL_SKILLS.length)
  })
})
