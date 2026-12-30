# Development

How a tool is added to the package, how a name is added to its vocabulary of
motion, and where everything lives. [`conventions.md`](conventions.md) has
the rules for tools and skills, and [`CONTRIBUTING.md`](../CONTRIBUTING.md)
the checks to run and how a change is proposed.

## Adding a tool

1. Write the spec in `src/core/<domain>/<verb>.ts` with `defineTool`: an ID
   `<prefix>_<domain>_<verb>`, a title and description, the Zod argument and
   output schemas, its toolset and write class, and `execute(args, context)`.
   A write tool also gives `targets(args, context)`: what the call writes to,
   as a permission rule should name it. A tool whose settings can put some
   calls out of reach whatever the person answers gives
   `gate(args, context)`, which throws for such a call; it is refused before
   anyone is asked, and before `execute`. A write tool that gives
   `describe(args, context)` for the prompt also throws there what `execute`
   refuses after the same reads, so the native plugins refuse the call without
   a question; `execute` keeps the check, since the MCP server never describes
   a call. When the arguments alone do not show what the call will do, as with
   files to move that are given by path, the tool also declares
   `needsDescription: true`, and a native plugin refuses a call it cannot
   describe instead of asking without a description.
2. Test it beside the spec (`<verb>.test.ts`), calling it through `invoke` as
   the entry points do. A tool that runs a program is tested against a fake of
   that program on `PATH`; no test reaches a real service.
3. List it in `src/tools.ts`. A new toolset goes into `toolsets` in
   `src/project.ts` (and `defaultToolsets` when it is on by default), a
   setting of the package's own into `options` (and `OPTIONS` in `project.py`
   with `config_schema` in `plugin.yaml`), and a variable the tool reads
   besides the settings into `toolVariables` (and `SECRET_VARIABLES` in
   `project.py` when it holds a credential).
4. Add or update the toolset's skill, `skills/<prefix>-<toolset>/SKILL.md`,
   whose frontmatter names the toolset under `metadata`. A test holds every
   skill to what [the conventions](conventions.md#the-skills) ask of it: it
   names each tool of its toolset, carries none of the names a skill must not
   carry, and keeps its links inside its own folder.
5. Run `pnpm run build && pnpm run manifests` to list the tool in
   `plugin.yaml` and its variables in Codex's manifest, then describe it in
   [`tools.md`](tools.md), and a new toolset in the README's
   [Tools and skills](../README.md#tools-and-skills) list too.

[`conventions.md`](conventions.md) has the rules each step follows.

### A tool that writes files

A media tool that writes goes through one code path,
`src/core/output/record.ts`, and writes no file or record of its own:

- `targets` is `outputTargets(id, ctx)`, the folder of the tool's domain as
  the `output_dir` setting spells it, and `gate` calls `gateOutput(ctx)`,
  which refuses a call whose output directory does not qualify before anyone
  is asked (both in `src/core/output/writer.ts`).
- `execute` runs its writing in `writeRecorded(id, ctx, write)`. Inside, the
  tool takes each file it reads with `recording.source(file)` before it hands
  the file to a program, writes each file with `recording.write`, and ends
  with `recording.finish`, which writes the record last and gives the
  `folder`, the `record`, its `record_sha256` and the `files` of the result.
- What the tool hands a program and no call named, such as a picture it made
  on its way to an encoder, goes into the call's scratch:
  `withScratch(ctx, use)` in `src/core/scratch.ts` makes a private directory
  for the call and removes it however the call ends, and `scratch.put(bytes)`
  gives the file open, as any file a program is handed is. Nothing of it is
  part of a result or of a record.
- The statement gives the arguments as executed, with each path replaced by
  what `source` gave for it or by `{ file: name }`, the programs that ran,
  the measures of what was written and what failed or did not run. An entry
  of the result's `failed` or `not_run` goes in through `notDoneOf`, which
  leaves its sentence to the result.
- The output schema spreads `writerResult` and extends `writtenFile` with
  what the tool measured of each file.

A test of the tool reads the record back and holds it to what was stated: a
path the tool was given stands among the arguments as a source or a file,
never as a path. `pnpm run check:programs` writes a folder and verifies it on
the file system at hand, which is where the calls a write is made of run for
real on each system.

A package declares each option as `text`, `boolean`, `number`, `list`, `path`
or `paths`, or as an object with `type` and optional bounds. For example, in
`src/project.ts`:

```ts
options: {
  notes_dir: "path",
  note_limit: { type: "number", integer: true, min: 1, max: 50 },
}
```

`integer: true` requires a whole number; `min` and `max` bound a number or
count a `list` or `paths` value's items. An object with only `type` means the
same as the type alone. Hermes's `OPTIONS` mirrors the declarations on one
line, with double quotes and Python's `True` for `integer`:

```python
OPTIONS: dict[str, str | dict[str, object]] = {"notes_dir": "path", "note_limit": {"type": "number", "integer": True, "min": 1, "max": 50}}
```

## Adding a name to the motion vocabulary

An entry of `media-motion-vocabulary` names one motion: a change over time
that a viewer sees, or hears against the picture. A look, a layout and the
structure of a piece have no entry.

1. **Look for the motion first.** Where an entry already says what a viewer
   sees, the motion has its name, and another word for it belongs in that
   entry at most. Where the craft has a name for a kind of that motion, the
   kind can have an entry of its own, which names the more general motion.
   Where `webui-motion` of the web-ui-tools package names the motion, the
   entry takes that name.
2. **Name it** by the word the craft has for it, and by a plain description
   where the craft has none. The name of a preset of one authoring stack or
   of one design system is no name of a motion.
3. **Write the entry** in the reference of what moves, in the parts
   `SKILL.md` gives: the name in bold with a Japanese alias in full-width
   parentheses, what a viewer sees, then `Feel`, `For` and `Tell`. What a
   viewer sees leaves out any count, order, direction or end that the motion
   can lack. `Feel` holds words of the skill's table, or `by its values`.
   Where another entry could be taken for this one, the tell names it in
   bold and says what separates the two, and where both names can hold for
   one passage, it says what each picks out. No part gives a build, a
   duration, a distance or a curve with its numbers.
4. **Credit what was taken.** A term or a principle taken from elsewhere is
   credited in the `Sources` section of the reference, once the source was
   opened and found to say it. Every part of the entry is written for the
   package.
5. **List the name** in `SKILL.md`, under its file and in the file's order.
   A new reference gains its row in the table of what moves.
6. **Run the test**: `bun test src/opencode/skills.vocabulary.test.ts`. It
   reports an entry that does not open with a name and an alias that holds
   Japanese, labels that are not `Feel`, `For` and `Tell` in that order, a
   `Feel` that is neither `by its values` nor words of the table, a name in
   bold that is no entry's, a name that stands twice, and a list of names in
   `SKILL.md` that differs from its file. It flags a fenced block and a
   backtick in a reference, and a number followed by `ms`, `s`, `px` or
   `fps` in an entry. The conventions list all it reports.

An entry that holds only for material in one language goes into the
reference for that language, which is read for such material alone.

The test holds an entry to what a script can tell. Whether its words say
what the motion looks like is seen by watching the motion.

## What a grant can limit

Every write tool can be granted for its targets, calls per hour and expiry.
A tool adds what a grant can also limit by declaring `bounds` and giving
`measure(args, context)` in its spec: a ceiling (`max`), a yes or no
(`allow`), values from a list (`oneOf`) or the paths a value must sit under
(`prefix`); see the
[conventions](conventions.md#writes-no-one-is-there-to-approve).

## Layout

- `src/project.ts` — the package's name, tool ID prefix, setting prefix,
  toolsets, tool options and the other variables its tools read.
- `src/core/` — the tool contract and the tools, free of any harness and of
  the project's names.
- `src/tools.ts` — the list of every tool, which each entry point registers.
- `src/words.ts` — the translations of the tools' words, per language, which
  the native plugins use in their approval prompts.
- `src/mcp/` — the MCP server, built to `dist/mcp.js` and run by
  `media-tools`.
- `src/opencode/` — the OpenCode plugin, built to `dist/opencode.js`.
- `src/cli/` — the command line the Hermes plugin calls, built to `dist/cli.js`
  and run by `media-tools-cli`.
- `src/hermes/`, `plugin.yaml` and `__init__.py` — the Hermes plugin.
- `skills/` — one skill per media toolset, and the craft skills that document
  no tool, `skills/<name>/SKILL.md`, which every harness that takes skills
  loads from the package or plugin root; the native plugins load a toolset's
  skill only where that toolset is on.
- `docs/` — the tool conventions and the pages the README links to.
- `.claude-plugin/`, `.codex-plugin/`, `.agents/plugins/`, `.mcp.json`,
  `.antigravity-plugin/` and `mcp_config.json` — the plugin manifests of the
  other harnesses. Codex reads `.codex-plugin/plugin.json`; a root
  `plugin.json` would make it load the plugin as an Agent Plugin, whose tool
  budget hides tools past a fixed size. The root `.mcp.json` is the
  configuration Grok Build reads (with `${CLAUDE_PLUGIN_ROOT}`, the variable
  both Grok Build and Claude Code expand); when working on this repository in
  Claude Code, decline the project MCP server it offers from that file.

How a release is made is in [`RELEASING.md`](../RELEASING.md).
