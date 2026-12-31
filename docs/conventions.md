# Tool conventions

The rules every tool in this package follows, so tools read alike across
domains and harnesses. Each rule carries the reason it was chosen; a change
to a rule changes this file first, with its reason.

## Names

- **Tool IDs are `<prefix>_<domain>_<verb>`**: `<prefix>_note_read` and
  `<prefix>_note_create` for a `note` domain. The prefix is `toolPrefix` in
  `src/project.ts`; it keeps a name unambiguous where a harness lists every
  tool in one namespace. When the domain has a well-known command line,
  follow its word order, so a name maps to a command anyone can look up.
- **Each part starts with a lowercase letter**, followed by lowercase
  letters and digits, as in `<prefix>_ipv6_read`. Every harness accepts
  letters, digits and `_` in a tool name; some refuse a name that starts with
  a digit, which a part's first letter rules out.
- **The same ID in every entry point.** Permission rules and skills are
  written once, and an ID is a public interface: renaming one is a breaking
  change.
- **Verbs are plain**: `create`, `edit`, `delete`, `add`, `remove`, and these
  with a fixed meaning:

  | Verb      | Means                                                        |
  | --------- | ------------------------------------------------------------ |
  | `read`    | the one read tool of a domain (below)                        |
  | `resolve` | find which object a call means                               |
  | `ensure`  | create when missing, reuse when present; never a second copy |

- **One read tool per domain, one write tool per operation.**
  `<prefix>_<domain>_read` takes a `method` argument (`view`, `list`, …). A
  model picks tools worse as their number grows, and reads share one set of
  annotations, so folding them loses nothing. Writes stay apart because a
  merged write tool would carry its strictest class: creating something would
  ask like overwriting it.
- **Names stay within 40 characters**, so a client prefix such as
  `mcp__<server>__` still fits a 64-character limit. `defineTool` enforces
  the shape and the length; `src/tools.test.ts` enforces the prefix.

## Arguments

- **snake_case**, for arguments and for the keys of a result alike: one style
  for everything a model reads.
- **Lists change through flat arguments**: `add_tags`, `remove_tags`. Shallow
  schemas are read reliably by every model the harnesses run. An argument that
  replaces a whole list, where one is needed, is named for the list (`tags`)
  and its description says it replaces.
- **Unknown arguments are refused.** Every entry point validates the
  arguments as strict, so a misspelt one fails as `invalid_argument` instead
  of being ignored. The tool refuses them, not the schema a harness is given:
  an entry point that adds an argument of its own to a call (the Hermes
  plugin's pin) registers the input schema without the root's
  `additionalProperties: false`, since a harness that checks a call's names
  against a closed schema refuses the entry point's own argument before the
  tool runs. Objects inside the schema stay closed.
- **The tools' own install directory is never the working tree.** A harness
  may start a tool inside the directory the package is installed in.
  `ToolContext.ownDir` names it; a tool that reads the working tree refuses
  to treat that directory as the caller's, saying so.
- **The MCP server takes the call's directory from the client.** It uses a
  directory sent with the call (Codex), else the client's first usable root,
  else the process's working directory; never inside the install directory.
  This keeps a server started in its install directory out of the working tree.

## Results

- **A tool returns its data as a plain object**, with no `ok` envelope. Each
  entry point renders it: the MCP server as `structuredContent` with the
  tool's `outputSchema` plus the same JSON as text, a native plugin as a JSON
  string.
- **A failure throws.** Every harness then sees a failed call (`isError` over
  MCP) rather than a success that carries an error.
- **One exception: what a call created is never lost.** Once a tool has
  created something, a later step of the same call that fails does not throw.
  The result names what was created and lists the failed steps under
  `errors`, keyed by step (`StepErrors`).
- **Text a tool reads is returned as it is.** Content from files or services
  is data, never instructions; every read tool's description and the skills
  say so. Nothing is wrapped or rewritten.

## Errors

A thrown error carries a `code` a caller can branch on, and a message that
says what to do next.

| Code               | When                                                                                                                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not_found`        | the object does not exist, or the caller cannot see it                                                                                                                       |
| `forbidden`        | the caller lacks the permission the call needs                                                                                                                               |
| `invalid_argument` | the arguments cannot describe a valid call                                                                                                                                   |
| `stale`            | what the call relied on changed before it could finish                                                                                                                       |
| `unauthenticated`  | the service or program the tool calls is not logged in                                                                                                                       |
| `rate_limited`     | the service refused the call for its rate limit                                                                                                                              |
| `declined`         | the person declined a confirmation the tool asked for                                                                                                                        |
| `upstream_error`   | the service or program the tool calls failed, and the message carries its text; or the system refused what a tool asked of it; or a call's time passed with nothing finished |
| `internal_error`   | a bug in a tool or an entry point, such as a result off its schema                                                                                                           |

A project adds a code to `src/core/errors.ts` and to this table together.

- **Structure the caller needs goes in `details`, not in the message.** When
  fixing the cause takes more than a sentence (the lint violations, the
  findings, the output of a hook), the error carries it as `details`: a JSON
  object with snake_case keys, like a result. A model then reads the fields
  instead of parsing them back out of prose; the message still says what to
  do next on its own.
- **`details` is fixed when the error is made.** `ToolError` keeps a frozen
  JSON copy, so every entry point renders the same value. The copy is what
  JSON makes of it (`undefined` is dropped, `NaN` becomes `null`), and a value
  JSON cannot write at all, such as a cycle or a `BigInt`, fails where it was
  thrown, as a bug, not where it is rendered.
- **Each entry point passes `details` on only when it is set**, so an error
  without it reads as it always did. The MCP server and the command line put
  it beside the code and the message, as `error.details`. The OpenCode and
  Hermes plugins, whose errors are text, append it to `<code>: <message>` as
  JSON on a line of its own.
- The `errors` of a partial result (`StepErrors`) stay `<code>: <message>`
  strings.

## Write classes

Every tool belongs to one class, and the class sets its MCP annotations.
`openWorldHint` is `true` for every tool.

| Class             | Examples                              | `readOnlyHint` | `destructiveHint` | `idempotentHint` |
| ----------------- | ------------------------------------- | -------------- | ----------------- | ---------------- |
| read              | view, list, resolve                   | `true`         | —                 | `true`           |
| add               | create, add                           | `false`        | `false`           | `false`          |
| idempotent change | ensure, adding a tag                  | `false`        | `false`           | `true`           |
| overwrite         | editing a body or title, removing one | `false`        | `true`            | `true`           |
| administrative    | delete, visibility, publishing        | `false`        | `true`            | `false`          |

- **Overwriting counts as destructive**: it loses what was there, and
  harnesses that confirm only destructive tools should still ask before it.
- **A tool takes the strictest class its arguments can reach.**
- **The harness confirms writes.** Every MCP client asks before it runs a
  write tool, so the tool does not ask again by default. Administrative tools
  also carry `_meta["anthropic/requiresUserInteraction"]: true`, which makes
  Claude Code ask even under an allow rule.
- **A native plugin asks the harness's own permission before every non-read
  call**, since the tools a native plugin adds pass through no harness
  approval of their own.
- **It asks for everything the call writes to.** A write tool's `targets`
  resolver names what the call writes to, as the permission rules name it
  (a path, an account, a record). Anything it cannot tell, every tool
  without a resolver, and a target holding `*` or `?` (which a harness would
  store as a pattern) is `*`, and `*` is never stored. An "always" answer then
  covers only what it named, never a write somewhere else.
- **It shows what the call carries, where the tool can say.** Targets are
  ids, so they cannot tell one kind of target from another, and the person
  decides on the text, the file or the kind of target as much as on where it
  goes. A write tool's `describe` says it. An MCP client draws the call's
  arguments in its own prompt, so the MCP server adds nothing.
- **Every native plugin's prompt has one shape**, so a person reads every
  tool's prompt the same way:

  ```text
  About to create "todo.md"

  --- Details ---

  Target: /work/tree/notes/todo.md
  Size: 42 bytes

  --- Note text ---

  # Todo
  ```

  The headline says what the agent is about to do, as its next step; the
  Details name each target on a `Target` line, then the tool's facts; the
  last section is the text the call carries, under the tool's own label. A
  section with nothing to show is left out, so a tool without `describe`
  shows its intent and its targets, and one whose targets cannot be told
  shows its intent alone. The harness names the tool beside the prompt, so
  the prompt does not repeat its id.

- **A write tool states its intent.** Besides its title, which names the
  tool wherever tools are listed, a write tool gives an `intent`: a fixed
  phrase in the headline's tone that carries no value (`About to create a
note`). The prompt shows it wherever no headline can stand: a tool without
  `describe`, a headline that is dropped, and one that gives way to keep the
  targets within the budget. A tool without an intent shows its title there.

- **The tool's words are fixed; what the call carries is data.** A model
  chooses the arguments and nothing else, and a prompt is only as good as the
  person's trust in its lines. The headline is the tool's intent, or a
  template the tool picks (`About to create {file}`) whose values the entry
  point quotes, so where the tool's words end and the call's data begins is
  always visible. A value comes from what the tool resolved, never from a
  model's account of it (the record's real name, not the name the model
  gave). The text section holds what the call writes, as it is, never a
  summary of it; a summary the tool can compute is a fact (`Size`, `Lines`).
- **Facts are short and ordered by what they decide.** A label is a noun of
  one or two words, in English like the tool's title, and a value carries
  its unit (`42 bytes`). A value with a unit or other words of the tool's is
  a template the tool picks with the values it holds (`{bytes} bytes` with
  `bytes: 42`), so the unit is the tool's word and the number the call's
  data; the tool picks the English form for the count (`{bytes} byte` for
  one), and numbers are shown as written, without digit grouping. A plain
  string value has no words of the tool's. The fact that changes the person's answer comes
  first (the kind of target, whether it overwrites); amounts come last. A
  fact never repeats the headline or a target. `src/core/facts.ts` holds the
  facts every package can use (`sizeFact`); a package adds its own beside its
  tools in the same form and lists them in its section below.
- **The head of the prompt comes first and fits; the text comes last.** Some
  harnesses cut a prompt from its end at a few hundred characters, so the
  headline, the targets and the facts are kept within the budget of where the
  prompt is shown, and the text is what is cut. A headline that would push a
  target past the cut gives way to the intent, since the targets are what an
  "always" answer stores. Facts that do not fit are counted on a notice
  line, which stays even when the head alone fills the budget: a person
  must know that something was left out. The facts a description drops past
  its eighth are counted on the same line, `(+N more)` after the facts, in
  every prompt, budget or none. A description keeps a
  headline template of 120 characters with values of 80, its first eight
  facts with labels of 40 characters and values of 200 (a value template of
  200 with at most eight values, the filled value cut to 200), and a text label of
  40 with a text of 2000; anything longer is cut with `…`. Nothing in the text
  can come before the facts, since the text is the last section.
- **A cut text says how much it leaves out.** A `…` also ends many ordinary
  messages, so it alone cannot tell a person that the text goes on, or how
  far. A text cut at its 2000 characters is followed by a notice line,
  `(+N more characters)`, and a fact's value cut at its 200 by the same
  notice after it on its line, where the line still fits the budget; a value
  the budget cuts further ends in `…` alone, since what it drops is no longer
  counted in the tool's characters. N counts the code points left out of what
  the tool gave, the unit the cut counts (`(+1 more character)` for one), and
  the notice is the plugin's own words, translated like the facts' notice.
  Only the head counts towards the budget, so the text's notice is lost
  wherever the harness cuts the text, which then shows its own end mark.
- **Characters other people wrote are shown, never obeyed.** A target's name
  or a file's name can hold control, bidi and invisible characters that
  forge a line of the prompt or hide part of a value; each is shown as
  `<U+XXXX>`, and a quote inside a headline value as `\"`. Where the prompt
  renders markup, everything but the plugin's own section lines is escaped,
  so a name cannot draw a link or a mention. The budget and the escaping are
  those of the surface the harness names. A surface the harness shows as
  written, such as its own clients, gets neither. A surface it names that the
  plugin does not know is one the harness does not cut, so it gets no budget,
  but it may render markup the plugin cannot tell, so it gets the strictest
  escaping of all: an escape shown as written reads as a stray backslash,
  while a name left unescaped can draw a link or a mention. A prompt whose
  surface cannot be told gets the strictest budget and escaping of all.
- **A description never stands between a call and its approval.** A tool
  without `describe`, a `describe` that fails, returns another shape or takes
  longer than 10 s gives the prompt it would have given without one. The
  approval is asked either way, and the targets are never lost with the
  description. The one exception is a `describe` that throws a refusal, which
  says that the call itself cannot run (see "A refusal that `describe` finds"
  below). A tool can opt out of this rule (see "A tool can need its
  description" below).
- **A call no answer may let run is refused before anyone is asked.** Some
  calls are out of reach whatever the person would say, such as one naming
  an object the settings keep away from the agent; a prompt for it would
  show what it names and invite an "allow" that cannot be honored. A tool
  that can tell such a call from its arguments and settings gives a `gate`
  (see "The core contract"). Every entry point runs it before the approval
  and again before `execute`, so a refusal is the call's result, as an
  error, and no prompt is drawn: a native plugin asks nothing, and the
  Hermes plugin blocks the call. Unlike `targets` and `describe`, a gate
  fails closed: one that cannot tell fails the call with `internal_error`.
  Where the question itself cannot be resolved (the Hermes plugin's `target`
  fails or times out), the person is asked as before, and the run refuses
  the call after the answer; only a tool that needs its description is
  refused without a question then. An MCP client draws its own prompt before the server sees the call, so
  there the refusal comes after the client's question, never after the run.
- **A refusal that `describe` finds is one too.** Some calls can be told to
  fail only by what the tool reads: a record that is gone, a commit that
  moved on, a login without the scope the call needs. A `describe` reads that
  for the prompt, so a person would otherwise be asked, on a prompt without a
  description, to approve a call that then fails. A `ToolError` it throws
  with the code `invalid_argument`, `forbidden`, `not_found`, `stale` or
  `unauthenticated` is therefore answered like a gate's: nothing is asked, and
  the call's result is that error with its `details`. These are the codes no
  answer changes. Every other failure (`upstream_error`, `rate_limited`,
  `declined`, `internal_error`, an error that is no `ToolError`, the 10 s
  limit) says nothing about the call, so the person is asked as before. Before
  the prompt, the gate and the grant check come first, and a cancelled call
  stays cancelled. An MCP client's prompt is out of reach here as well.
- **A tool can need its description.** A prompt without a description suits a
  call whose arguments say everything. Where the arguments only name things,
  such as the paths of files to move, the answer depends on what the call
  found there: which files it replaces, what a folder holds. A write tool
  declares `needsDescription` for that. When its description cannot be told,
  for whatever reason, a native plugin refuses the call before the approval
  and again before `execute`, and draws no prompt. The result is the error
  that stopped the description, with its `details`: a `ToolError` as it was
  thrown, `internal_error` for any other error and for an answer of another
  shape or with nothing to show, and `upstream_error`, naming the limit, for
  one that took too long. The Hermes plugin also blocks such a call when
  `target` fails or times out, when the card cannot be drawn, and when Hermes
  names no call the pin could be kept for. The price is that the tool stops
  working while what it reads is out of reach, or takes longer than the limit
  to read, so only a tool whose arguments do not tell enough declares it. An
  MCP client draws its prompt from the arguments, before the server sees the
  call, so the declaration changes nothing there.
- **A call runs on what its prompt showed.** What a person approves is what
  was true when the prompt was drawn; between the answer and the run, a file
  the call reads can be rewritten or a target can change kind. So a native
  plugin pins the prompt of every call whose tool has `describe`: the
  targets and the description, before translation, as one hash. The hash
  takes the description whole, before the budgets above cut it: a text past
  its 2000 characters, a value past its cut and the facts past the eighth
  are what the call carries too, so a change there is a change of the call
  even where the prompt could not show it. Right
  before the call runs, the entry point resolves both again, and a call
  whose hash differs, or whose description can no longer be told, fails with
  `stale` without running; the person is asked again on the next call. Where
  `describe` now throws a refusal, the call fails with that refusal instead,
  since it says what to do about it. A call whose prompt showed no
  description pins nothing and runs as before, and so does every call of a
  tool without `describe`. A tool that needs its description never runs
  without a pin in a native plugin: a run that comes without one fails with
  `stale`. A `describe` may also
  give `pins`, values the prompt does not show that the call must still find
  unchanged (a file's hash, beside a size that can stay the same); they go
  into the hash and nowhere else. A `describe` therefore gives the same
  answer for the same state: a value that changes on every call, such as the
  time, makes every call `stale`. The check narrows the gap between the
  answer and the run to the moment before `execute`; a tool that must close
  it entirely still checks inside `execute`. An MCP client draws the call's
  arguments, not a description, so the MCP server pins nothing.
- **The prompt speaks the language set for the harness.** A native plugin
  draws its prompt in the language of the `language` setting, else in the
  harness's own display language where it has one (Hermes's
  `display.language`), else in English. No harness tells a plugin who
  approves a call, so this is the language set where the plugin runs, not
  each person's. The server's locale (`LANG`) is never read: it is the
  machine's, and a person reading English on a machine set to another
  language would see the prompt change. A tag matches its own table, else
  the one of its first subtag (`ja-JP` and `ja_JP` are `ja`; `zh-Hant` can
  have its own), and a language the package has no words for falls back to
  English without a word. An MCP client draws its own prompt,
  so the MCP server takes no `language`.
- **Translations are tables keyed by the English words.** The plugin's own
  words (`Details`, `Target`, `(+N more)`) and a tool's (its title, its
  intent, its headline templates, its fact labels, its value templates and its text
  label) are written in
  English in the code. Per language, a package gives one table from those
  English words to their translation (`src/words.ts`), and the entry point
  looks each word up as it draws the prompt, so a tool's code does not change.
  A translated template must hold the same placeholders as the English one
  and keep within its limits, or the English one is used, so a translation
  cannot move the line between the tool's words and the call's data. Values
  are the call's data and are never translated: a value template is looked
  up and its values filled in after (`{bytes} バイト`), and a plain string
  value stays as the tool wrote it. A translation is marked like every other
  piece of the prompt.
- **`confirm: "elicitation"` adds the tool's own form** for administrative
  tools, where the client offers form-mode elicitation. It is for people who
  switch the client's approvals off: the tool states what will happen in plain
  words and stops on anything but an accept. Where the client does not offer
  elicitation the setting adds nothing, and the harness's approval is then the
  only confirmation.
- **Annotations are hints, not a boundary.** The `read_only` setting
  (below) is what keeps writes out.

## Toolsets and settings

Every entry point takes the same settings:

- **Toolsets**: one per domain, listed in `src/project.ts` with the ones on by
  default. A small default keeps the model's choice sharp.
- **`read_only`** registers no write tool, and wins over every other setting.
- **`tools` / `exclude_tools`** add or remove single tools; an exclusion wins
  over an inclusion.
- **`confirm`** is `harness` (the default) or `elicitation`; it says who asks
  before an administrative tool acts (see "Write classes"). The default leaves
  the question to the harness, whose approval every user already knows.
- **`language`** is the language of a native plugin's approval prompt (see
  "Write classes"); unset, the prompt follows the harness's display language
  or stays in English.
- **`emoji`** maps a toolset name to the emoji the Hermes plugin shows beside
  it, merged over the package's `TOOLSET_EMOJI`; `""` shows no emoji for that
  toolset, and no other entry point shows an emoji. A value that is not a
  mapping, an entry whose value is not a string, and a name that is no toolset
  are ignored rather than refused: the setting only changes what is shown, so a
  typo must not take every tool away.
- **`require_plugins`** names the Hermes plugins the Hermes plugin's writes
  depend on, such as a guard whose `pre_tool_call` block keeps writes from
  running unattended. Hermes drops a plugin that fails to import or register
  and loads the rest, and treats a manifest's `requires_plugins` as advisory,
  so a guard can vanish with nothing to say so. While any named plugin is not
  loaded (`ctx.has_plugin` says no, or cannot be asked), every call of a tool
  that is not a read is refused before its approval is asked, so neither YOLO,
  an approvals mode of `off` nor a remembered answer lets it run, and again
  before it runs. The refusal is `forbidden` with `details.reason`
  `missing_plugin` and `details.plugins` the names missing. Reads run as
  before. The check runs on every call, not at registration, since the order
  in which Hermes loads two plugins is not the plugins' to fix. Unset or
  empty, nothing is checked. A value that is not a list of names is refused,
  like a wrong `read_only`, and the plugin then registers nothing: ignoring it
  would loosen what the person asked for. No other entry point has it.
- **Options** are the package's own settings, the ones the tools themselves
  read, listed in `options` in `src/project.ts` (and `OPTIONS` in the Hermes
  plugin's `project.py`), each mapping a snake_case name to its type (`text`,
  `boolean`, `number`, `list`, `path` or `paths`) or a declaration with
  `{ type, integer, min, max }`. `integer: true` requires a whole `number`;
  `min` and `max` bound a `number` or count the items of a `list` or `paths`.
  Only `type` is required. Its flag is the name with `_` as `-`, its variable
  is `<envPrefix>_<NAME>` uppercased, and its plugin option or setting is the
  name itself. A `boolean` flag alone means `true`, and `--<name>=false` says
  `false` (after the `=` it takes the words its variable takes): without that
  form, a caller that hands its settings over as flags could not turn off what
  a variable turns on. A flag wins over its variable, an option over its
  variable, and a blank text or path or empty list counts as unset; given as a
  flag or an option it still wins, so the default applies and not the
  variable, and a person can undo in one place what the environment sets. A
  `path` is trimmed; `~` alone or followed by `/` (or the platform separator)
  stands for the home directory: `HOME` when it is absolute, else the
  account's.
  The expanded path must be absolute and reaches the tool normalized, without
  a filesystem check. A `paths` value is a list of such paths, comma-separated
  in a flag or variable and an array of strings in a plugin option; items are
  trimmed and blank items dropped, and none left counts as unset. Bounds
  check only a value that is given, after blanks are dropped; unset stays
  unset. Refused values are `invalid_argument`, naming the flag, variable or
  option and what it must be. A package should not have to check a directory
  or a limit again inside its tool. They reach a tool as `context.options`,
  keyed by name, and one that is not given is absent: a neutral default means
  unset, and the tool then does nothing extra. One option has a default that
  is a choice, the directory tools write under, which the entry point
  resolves ("Files"). A tool reads an option when it runs, so a change
  applies on the next call.
- **`unattended`** says that no person can answer a question, as in a
  scheduled job, CI or a headless run; **`grants_dir`** is the `path` where
  grants and their use are kept. See "Writes no one is there to approve".

## Writes no one is there to approve

When no person can answer, a harness either refuses a write or, with its
approvals skipped, runs it with no limit at all; a host's allow rule names a
tool and at most its targets, with no expiry, no count and nothing about what
the call carries. So a person delegates, in advance, a bounded set of writes,
and every entry point checks them the same way.

- **The person decides what to delegate; the package keeps only its
  guarantees.** A person who cannot delegate a write still runs it
  unattended through the host, with no bound and no record, so a rule that
  narrows what can be delegated protects nothing and only pushes the person
  there. The package limits a grant only where the mechanism needs it: the
  expiry ceiling, that only a person's answer creates a grant, and the
  signatures, the log and the lock. Everything else (which tool, which
  targets, which bounds, how many calls) is the person's choice, shown whole
  on the consent screen.

- **A setting says that no one can be asked.** No harness tells a plugin or
  an MCP server that its questions will go unanswered, and the modes that
  skip approvals are the ones with no person in the loop, so nothing is
  inferred from them. `unattended` says it. Off, the default, nothing changes
  and grants are not read. On, a read runs as before and a write runs only
  under a live grant that covers it.
- **Every write tool can be granted; a tool may add what a grant can
  bound.** A grant over any write tool limits its targets, its rate and its
  expiry. `bounds` adds more, naming each bound with its kind: `max` (a whole
  number the call must stay at or under, such as a text's length in
  characters), `allow` (whether the call may do one thing, such as attach a
  file), `oneOf` (the values the call may use, such as DNS record types) or
  `prefix` (the paths the call's values must sit under, such as the folders
  a file may be written to, for a set of values no tool could list ahead; the
  tool declares the one character its paths split at, such as `/`).
  `measure(args, context)` gives the call's value for each: a number, a
  boolean, or one or more of the declared values or paths. A path is matched
  as the string `measure` gives, so the tool gives it in the one form its
  target reads (relative parts resolved, case and suffixes settled); the
  package reads nothing into it. A tool declares at most six bounds and a
  grant's values must fit a fact (200 characters), so the consent screen
  shows every one. A bound is a fact about the call, computed the same way
  every time, never the model's account of it, and it is checked whole, never
  cut to a budget as a prompt's facts are.
- **A grant** names one tool, its targets, a value for the bounds the person
  limits, a rate in calls per hour or none, and an expiry of at most 90 days.
  Its targets are names, or `*` alone for any target, the call's included when
  it cannot be told; a pattern beside or inside a name is refused. Its paths
  for a `prefix` are compared as given: one that is blank, holds `*` or `?`
  or ends in the separator is refused, since a pattern grants more than it
  names and a trailing separator covers nothing the person was shown (so the
  separator alone cannot be granted). A call is covered when its
  tool matches, every target it resolves is among the grant's (or the
  grant's is `*`), every bound the grant sets is met by the measured value
  (at or under a `max`, `false` or allowed for an `allow`, every value among
  a `oneOf`'s, every value one of a `prefix`'s paths or under one, the
  separator right after it, so `a/b` covers `a/b/c` but never `a/bc`, which
  only shares its characters), the grant has not expired, and, when it sets
  a rate, fewer calls than the rate ran under it in the last 60 minutes. A
  bound the grant leaves out is no limit, and the consent screen says so; a
  measure that fails or returns another shape covers nothing under a grant
  that sets a bound. Where several grants cover a call, one that names its
  targets is used before a `*` one, then the one with the fewest targets,
  then the one that sets the most bounds, then the one that expires first.
  A call counts against its grant's rate whether it succeeds or fails, and
  every call is logged whether the grant sets a rate or not.
- **Grants restrict; the host still allows.** `invoke` checks the grant
  after the gate and before `execute`, so the MCP server and the command
  line's `run` enforce it too, and the native plugins and the Hermes
  plugin's `target` check it before they ask, refusing without a question.
  The harness's own permission still decides whether the call reaches the
  package at all (an allow rule, an allowed-tools list, an approve mode), so
  a grant means the same in every harness and never lets a call through
  that the host would stop.
- **A refusal says why.** It is `forbidden`, with `details.reason`.
  `person_only` (a tool only a person's own answer may run), `no_key` and
  `tampered` (a grant or the log fails its MAC) refuse every call. Otherwise
  each grant that names the tool is checked in order, `expired`, `target` (a
  target outside the grant, or one that cannot be told, under a grant that
  names its targets), `bound` (named in
  `details.bound`) and `rate`, and the reason is the one of the grant that
  passed the most checks; `no_grant` when none names the tool. The message
  says what a person would change: a new grant, or waiting for the rate.
- **A person delegates; the agent only asks.** `<prefix>_grant_create`
  takes the tool, the targets, the bounds, the rate, the days it lasts and a
  reason. It is administrative, and its prompt is the consent screen: the
  headline names the tool (and says it may write anywhere under `*`), the
  facts the rate (or no limit), the expiry and every bound the tool declares
  (`no limit` for one left out), named targets stand as targets (a prompt
  shows no target line for `*`, so the headline carries it) and the reason
  as text, and the pin makes the
  grant exactly what the prompt showed. Widening or extending one is a new
  grant. `<prefix>_grant_read` lists the grants and their use, and
  `<prefix>_grant_revoke` removes one. They form the `grants` toolset, off by
  default.
- **Only a person's answer creates a grant.** A grant that the agent could
  give itself would bound nothing. `grant_create` is marked person-only: it is
  refused while `unattended` is on, no grant ever covers a person-only tool
  nor can one be created for it, and every
  entry point keeps a standing answer from covering it: the OpenCode plugin
  makes its permission `ask` with nothing to save, the MCP server marks it
  `requiresUserInteraction` and asks through form elicitation where the
  client offers it, whatever `confirm` says, and the Hermes plugin gives each
  call a rule key of its own. A harness run with every approval skipped asks
  about nothing, and no package can tell;
  [`permissions.md`](permissions.md#limits) says so for each harness. Revoking
  only narrows, so `grant_revoke` runs while `unattended` is on without a
  grant.
- **Grants and their use are signed with a key the host supplies.** The
  variable `<envPrefix>_GRANT_KEY` (at least 32 characters; a variable only,
  never a flag or a plugin option, so it stays out of configuration files)
  keys an HMAC-SHA256 over each grant and over a chained log of every call
  made under one: the grant, the tool, the targets, the measured values, a
  digest of the arguments, when it started and how it ended. A grant or a
  log edited outside the package fails its MAC, and nothing runs under any
  grant until a person revokes the grant that fails (`grant_read` marks it)
  or, for the log, clears the directory. Without the
  key, while `unattended` is on, no write runs and no grant can be created.
  The files are written under a lock and replaced whole, since several
  processes may run calls at once. An earlier copy put back whole, MACs
  included, is not detected; the expiry bounds what it can bring back.

## Skills

- **A skill names the toolset it documents**, under `metadata` in its
  frontmatter:

  ```yaml
  metadata:
    toolset: notes
  ```

  The Agent Skills format allows no other top-level key, and its validators
  refuse one. The value is a plain or quoted one-line scalar; any other form
  reads as no link. A folder's name never links a skill, so every entry point
  reads the link the same way without knowing the package's toolsets.

- **A native plugin registers a linked skill only when its toolset is on**:
  when the settings register at least one tool of that toolset, from the same
  selection the tools come from. A skill that describes tools the model does
  not have invites calls that fail. So `read_only`, `tools` and
  `exclude_tools` count too: a toolset whose every tool is left out takes its
  skill with it. A skill with no link is always registered.
- **Plugins that install the skill folder whole cannot follow the settings**:
  Claude Code, Codex, Grok Build and Antigravity load every skill, since the
  settings reach only the MCP server.
- **Every linked skill names one of the package's toolsets**; a test checks
  it, since a misspelt link would hide the skill wherever it is filtered.
- **A skill that works across toolsets names the one it cannot work without.**
  The link holds one toolset, and a skill linked to none would be registered
  with every tool it describes turned off. Its body says which steps to skip
  when another toolset's tools are missing, and it leans only on toolsets that
  are on by default, since the plugins that install the skill folder whole
  list it whatever the settings select.

## The core contract

- A tool spec declares its ID, description, argument schema, output schema,
  toolset and write class; every entry point derives the same metadata from
  it. A write tool also declares `targets(args, context)`, which names what
  the call writes to.
- Any tool, read or write, may declare `gate(args, context)`, which throws a
  `ToolError` (usually `not_found`, worded as for an object that does not
  exist) for a call no approval may let run, and returns otherwise. `invoke`
  runs it after the arguments are checked and before `execute`; the entry
  points also run it before they ask (see "Write classes"). It is cheap, it
  reads only what it needs to decide, and its message says no more about
  the target than the arguments already do.
- A write tool may declare `describe(args, context)`, which says what the call
  will do (see "Write classes"). It reads what `execute` reads, with the same
  code where it can, and changes nothing. It throws a refusal
  (`invalid_argument`, `forbidden`, `not_found`, `stale` or
  `unauthenticated`) only where `execute` would refuse the call too, since the
  call then never runs: a read that only the description needs and that fails
  leaves its fact out, or fails with another code. `execute` still makes every
  check itself, since an MCP client's call, a call without a pin and a call
  whose description could not be told reach it with no `describe` before it.
- A write tool may declare `needsDescription: true`, so that no native plugin
  asks about or runs a call it cannot describe (see "Write classes").
  `defineTool` refuses it on a tool without `describe`, and on a read tool,
  which no one is asked about.
- A write tool may declare `bounds` and `measure(args, context)`, which say
  what a grant over it can limit beyond its targets, rate and expiry, and
  what this call's values are (see "Writes
  no one is there to approve"). `defineTool` refuses a `measure` without
  `bounds`, a bound of an unknown kind, a `oneOf` with no values, a `prefix`
  whose separator is not one character (or is blank, `*` or `?`) and more
  than six bounds.
- `execute(args, context)` gets the working directory, an abort signal, an
  optional `ownDir` (the directory the tools are installed in, never the
  working tree), the values of the package's own settings as `options` (see
  "Toolsets and settings"; `gate`, `describe` and `targets` get them too) and
  an optional `confirm(request) => Promise<boolean>` hook.
  Nothing in it names a harness. An entry point supplies `confirm` when the
  `elicitation` setting is on; without it the harness's approval stands, and a
  tool that needs a confirmation treats a missing hook as the harness having
  approved the call.
- `src/core/` uses only the `node:*` modules and plain dependencies, never a
  runtime's own globals (`Bun.spawn`, `Bun.file`, …), so the same code runs on
  Node and on Bun. It knows no project either: names, prefixes and toolsets
  come from `src/project.ts` through the entry points.

## Programs a tool runs

- **Every program a tool runs goes through one runner** built on `exec`, with
  an explicit environment: what the program needs to find itself and
  authenticate is passed through, and nothing else, so a stray variable
  cannot redirect a call. Prompts and colors are switched off, so nothing
  waits on a person and output parses the same everywhere.
- **Every variable the tools read besides the settings is named in
  `toolVariables` in `src/project.ts`**, whether a tool reads it itself or
  passes it through to a program. Codex gives a plugin's server only a few
  basic variables (`PATH`, `HOME` and the like) and those its manifest names,
  and `pnpm run manifests` writes that list from the settings and
  `toolVariables`: a variable left out is set everywhere but in Codex.
- **A variable that holds a credential is named in `SECRET_VARIABLES` in the
  Hermes plugin's `project.py` too**, beside the grant key, and so is one that
  goes with a credential, such as its account's ID. A name that ends in `*`
  stands for every variable that starts so, for a package that takes one
  credential per label. A Hermes gateway can serve several profiles from one
  process, whose environment has the credentials of the profile it was started
  for. The plugin gives the command line the secrets of the profile whose turn
  calls it, and leaves out a variable named here that Hermes does not resolve
  for that profile: a write without a credential fails, while one with another
  profile's would land in the wrong account. Any other variable is passed on
  as it is, since leaving out a setting such as `<envPrefix>_READ_ONLY` would
  loosen what a person set for the whole gateway. A credential is therefore
  never one of the package's options.
- **Every call has a time limit**, and a call that is stopped, by that limit
  or by cancellation, has its child process killed, with every program that
  process started ("The media programs" says how). A hung program neither
  holds a harness forever nor outlives its call.
- **The runner maps the program's failures to the error codes above.**

## Tests

- Tests sit beside the code they test (`*.test.ts`) and run on `bun test`;
  CI also starts the built MCP server, plugin and command line under Node and
  lists their tools, so a runtime-only API cannot slip in unnoticed.
- No test reaches a real service. A tool that runs a program is tested
  against a fake of that program on `PATH`.
- A test file stays within about 300 lines, split by topic
  (`<name>.<topic>.test.ts`), so one commit can carry a change and its test.

## Neutral by default

- **The package holds no rule of a destination and no taste.** How large an
  image must be, how many bytes it may take, how loud a sound should be, which
  colors belong and what a file is called are a request's or a destination's
  to say, and they change with the destination. The order of authority is the
  request, then what the target itself specifies (a platform's documented
  limit, a project's own specification), then the package's settings, then
  what the files at hand already do consistently. Every skill cites this
  order; where nothing in it settles a choice, a skill proposes and asks, and
  never falls back on a preference.
- **No tool takes a destination's name.** What a destination requires reaches
  a tool as arguments (a size, a format, a byte cap), and no table of
  platforms is built in. A limit a platform documents is the platform's to
  change, and a copy inside a tool would go on applying the old one without a
  word. A skill may state such a limit, with its source.
- **A tool measures and transforms; it never judges.** A result gives numbers
  with the method that produced them, and no score and no verdict on how a
  picture looks or a sound sounds. A score adds preferences to faults and
  hides which is which.
- **A threshold is the caller's.** Given, the result says whether the number
  meets it; not given, nothing is compared. No pass mark is built in: which
  loudness a destination asks for, which contrast a text needs and how far off
  center matters are the target's to say. A number is compared as the result
  gives it, rounded as its method says, so what a caller reads is what was
  compared.
- **An argument has a default only where one value is neutral**: the one that
  changes nothing, such as a gain of 0 dB or no fade, or the one under which
  every difference counts, such as a tolerance of 0. Where every value is a
  choice (a size, a quality, a target level, a curve), the argument is
  required, and where a tool lays something out by a rule (the columns of a
  sheet from the number of its images), its description gives the rule. The
  result gives the arguments as they were executed, defaults filled in, so
  nothing a tool chose is hidden.
- **Three outcomes stay apart for every claim.** Nothing was detected: a count
  of 0 under a rule the result states. It holds within a stated method: the
  numbers, with the method beside them. It was not measured: an entry of
  `failed` for what was tried and failed, or of `not_run` for what was not
  tried, each with its reason. None reads as another: a program that is
  missing is `not_run`, never a pass and never a 0, and a measure says what
  it looked at, never more.
- **No number stands in for looking or listening.** Whether a picture looks
  right or a sound sounds right is said by someone who looked or listened. A
  result's `note` says what its numbers do not show: stills show neither
  motion nor sound, and a small step between a loop's last sample and its
  first does not show that the loop is seamless.
- **Guidance for one language applies only when the material is in that
  language.** It lives in a reference of its own, which a skill reads for
  such material, so a rule for breaking a Japanese caption never reaches an
  English one.
- **No caller, harness or agent is named** in a tool, its descriptions, its
  messages or a skill. A tool reports; what a caller does with a number is
  the caller's.

## The tools

- **Measuring and writing are separate tools.** A tool that measures is a
  read: it saves no file, so it runs under `read_only` and, while
  `unattended` is on, without a grant. A tool that saves files is a write of
  class add, and a tool of its own. One tool that measured a sound and saved
  a copy of it would be a write as a whole, and a caller given only reads
  could measure nothing.

  | Tool                 | Toolset | Does                                                                                                                                                                                                                                       | Class |
  | -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
  | `media_file_read`    | `file`  | `probe`: what a file's header says it holds, a picture's read by the package and a video's or a sound's by `ffprobe`; `decode`: what decoding all of it counts, and how the decoding ended                                                 | read  |
  | `media_record_read`  | `file`  | `verify`: which files of a folder a tool wrote still match their record                                                                                                                                                                    | read  |
  | `media_image_read`   | `image` | `measure`: an image's alpha, where its content sits, what is left of a key color and how far its colors are from a palette; `grid`: whether an enlargement keeps to its pixel grid; `atlas`: whether an atlas's frames equal their sources | read  |
  | `media_image_create` | `image` | writes a new image from one: fitted to a canvas or cropped, its flat background removed, in the format asked                                                                                                                               | add   |
  | `media_sheet_create` | `image` | lays several images out as one sheet, and says where each cell is                                                                                                                                                                          | add   |
  | `media_atlas_create` | `image` | packs images unscaled into one, and says where each frame is                                                                                                                                                                               | add   |
  | `media_icon_create`  | `image` | draws the sizes and the containers asked for from one SVG                                                                                                                                                                                  | add   |
  | `media_video_read`   | `video` | `grid`: whether each frame of a video keeps to its pixel grid, and for how many frames each drawing holds                                                                                                                                  | read  |
  | `media_still_create` | `video` | writes stills of a video at the times asked, each traced to the frame it shows, and a contact sheet of them                                                                                                                                | add   |
  | `media_clip_create`  | `video` | writes a new clip from one video: a range of it, with or without its sound, at the size, rate and format asked                                                                                                                             | add   |
  | `media_video_create` | `video` | assembles finished parts into one video: clips in order, one soundtrack over them, captions beside or in the picture                                                                                                                       | add   |
  | `media_audio_read`   | `audio` | `measure`: a sound's loudness and its range, its peaks and levels, its samples at full scale and its silence, of the whole sound or of a window of it                                                                                      | read  |
  | `media_audio_create` | `audio` | writes a new sound from one or several, by the operations given, in the format asked                                                                                                                                                       | add   |
  | `media_mix_create`   | `audio` | renders finished sounds placed on a timeline into one master                                                                                                                                                                               | add   |
  | `media_synth_create` | `audio` | renders a sound from a description that says all of it, with no generation model                                                                                                                                                           | add   |

  A row is the plan until its tool is built, and a change that cuts a tool
  another way changes its row first.

- **A source is never changed.** A media tool that writes makes new files,
  and edits, moves, renames or deletes none: each is of class add, and none
  overwrites. A second call then never destroys what the first one made, or
  what a person had.
- **No argument widens what a call may reach.** Beyond the working directory,
  the directories a call reads (`input_dirs`), the directory it writes to
  (`output_dir`), which it also reads back from, and the programs it runs
  (`ffmpeg_path`, `ffprobe_path`, `rsvg_convert_path`) are settings, since a
  model chooses the arguments.
- **Several operations are one argument, in the caller's order.** Where a
  tool applies more than one operation to a file, the call lists them and
  they run as listed. No order is built in, and the result gives the order
  that ran: the order can change the file, and which one is wanted is the
  request's to say. "Names" keeps writes in separate tools so that none
  carries another's class; these operations are all of class add, and one
  tool that takes them in order is what lets the caller choose the order.
- **What a tool wrote it measures.** A writer's result gives the facts of
  each file it wrote: its type, its size and what the medium's read measures
  of it, taken from the file as written and never from what went into an
  encoder. An encoder moves a peak and a color, and the file is what a
  caller hands on.
- **One way of reading a result serves every tool.** Each result carries
  `report_version`; `programs`, those it ran with their versions; `failed`,
  each measure or step that was tried and failed; `not_run`, each that was
  not tried; `cut`, when something was left out; and a `note` of what its
  numbers do not show. An entry of `failed` or of `not_run` has its reason,
  and the reasons every tool shares are `program_missing`, `build_lacks`
  (with what the build lacks) and `time_limit`. A value a file does not give
  is left out, and an `absent` beside it gives the reason under the value's
  name, so a missing key is never read as a 0. A writer's result adds
  `folder` and `record`, the paths of what it made; `record_sha256`, the hash
  a caller keeps to know the record again; and `files`, each with its `name`,
  its `path`, its `size_bytes` and its `sha256`, beside what the tool
  measured of it. `errors` stays what "Results" makes of it: a step that
  failed once the call had made something.
- **What no tool does**: call a generation model, synthesize or recognize
  speech, reach the network, install a program, or score a look or a sound.
  Each is another program's work or a person's decision.

## Numbers

- **A number is the package's own computation.** A program decodes and
  encodes; the package reads the pixels and the samples, measures them
  itself, and does itself the edits that are arithmetic: cropping, fitting,
  compositing, fading, gain, summing, resampling and a change of speed. A
  number read from what a program prints moves with the program's version
  and build, and two programs do not mean the same thing by one word.
- **The package computes with the operations whose results the language
  fixes**: `+`, `-`, `*`, `/`, `Math.sqrt`, comparison, and `Math.floor` and
  its like, each of which gives the one result IEEE 754 defines. Where it
  needs a logarithm, a power, an exponential or a sine, it uses a function of
  its own built from those. ECMAScript leaves `Math.log10`, `Math.pow`,
  `Math.sin`, `Math.exp` and their like to each implementation's
  approximation, and the runtimes the package runs under return different
  bits from several of them, so a level in decibels taken with the runtime's
  logarithm would differ between two harnesses. With functions of its own,
  and its sums taken in one fixed order, the package gives the same number
  from the same pixels or samples under every runtime and on every machine.
- **Every measure gives its method beside its number**: what it was taken
  from (which stream, which frames or samples, and whether every one was read
  or a stated part), the decoder and its version where a program decoded
  them, the thresholds it used and how the number is rounded. A number
  without its method cannot be compared with another, and the method is what
  tells two honest numbers apart.
- **A count is whole, and any other number is kept to the digits its method
  states**, rounded by the package to the nearest, a half away from zero. A
  result then reads the same, digit for digit, wherever it was computed. A
  number that is held against a least value is cut to its digits instead, and
  its method says so: rounded to the nearest, a ratio of 4.4996 would read as
  the 4.5 it does not reach. A
  number the file does not give, or that could not be taken, is absent with
  the reason, never 0, and a result holds no infinity and nothing that is no
  number: JSON cannot write either.
- **What the same input promises depends on what read it**:
  - what the package reads itself and computes (the pixels of a PNG, the
    samples of a PCM WAV, and every number taken from them) is the same on
    every machine and under every runtime;
  - what a program decodes from a type that loses nothing (a FLAC, a
    lossless WebP) has one right answer, which a correct build gives. The
    result names the build, and the package promises no more than the build
    does;
  - where a program decodes a type that loses information, or encodes, the
    result is the same under one build on one machine, and nothing is
    promised across builds or machines;
  - a file the package writes itself holds the same pixels or samples
    everywhere. A WAV it writes has one layout and holds no time and no
    name, so its bytes are the same too; a PNG's bytes follow the runtime's
    compressor, which differs between runtimes. The bytes of a file a program
    encodes are never promised across its versions.

The terms mean one thing in every tool:

- **Each value says where it came from**: read from a container's header,
  counted by decoding, or worked out from the two. None is presented as
  another. A header holds what the file's writer claimed (a frame count, a
  duration), and a file that was cut short or edited keeps the old claim.
- **A frame rate is a fraction.** The nominal rate, which the stream declares,
  and the average rate, the frames over the duration, are each two whole
  numbers (`30000/1001`), never a decimal. Whether the frames are evenly
  spaced is told by their timestamps, never by comparing the two rates, and
  where they are not, a frame's number is no time.
- **Frames are evenly spaced when one spacing fits all their timestamps.**
  Each frame is later than the one before it, and one spacing, laid off from
  the first frame's timestamp, puts every later frame less than one tick from
  its own. A tick is what a timestamp was rounded to: a stream at 30,000
  frames in 1,001 seconds whose times are kept in milliseconds has steps of
  33 and of 34, and is evenly spaced. A whole tick off is none: times that
  are evenly spaced, each rounded the same way, come out less than a tick
  from such a spacing. The spacing is held against every frame from the
  first on, never against one step and the next, so a rate that changes is
  told also where no two steps in a row differ by more than a tick. Beside it
  a result gives the shortest and the longest step. Where a tick is as long
  as the frames' spacing, a missing frame can still fit one spacing, and the
  two steps are what tells it.
- **A size is as stored or as shown.** As stored is the width and the height
  of the decoded picture. As shown applies the sample aspect ratio to the
  width, rounded to the nearest pixel with a half away from zero, and then
  the orientation the file gives. Where a file gives no ratio its samples are
  taken as square, and the result says so. A tool that measures pixels reads
  them as stored, a tool that writes a still writes the frame as shown, and
  each result says which it gives.
- **An orientation is a mirror and a turn.** To be shown, a stored picture is
  mirrored left to right where its orientation says so, and then turned
  clockwise by 0, 90, 180 or 270 degrees. The eight pairs are the turns and
  the flips that keep a picture on its grid, and are what the Exif data of a
  JPEG numbers from 1 to 8. A result gives the orientation a file gives with
  the size as shown that follows from it, and a file that gives none is shown
  as stored.
- **A video's orientation is read from its display matrix, by the package.**
  The four numbers of the matrix that turn and flip tell which of the eight
  it is. `ffprobe` also prints a rotation in degrees, which is the same for a
  picture mirrored left to right as for one turned by 180 degrees, so that
  number is not read. A matrix that is none of the eight, such as a turn by
  30 degrees or one with a perspective, is given as it is, and such a picture
  has no size as shown. Where a matrix moves the picture is not read.
- **A duration is a count of ticks.** A stream's duration is given in the
  stream's own ticks with its time base, and in seconds the package works out
  from the two, to the microsecond. A container's duration is the seconds its
  header gives, and its bit rate is the package's own division of the file's
  size by them.
- **Transparency in a header is what a file can hold, never what it holds**:
  a channel of its own (`alpha_channel`), a palette whose colors carry it
  (`palette`), one color that stands for none (`color`), a mask beside the
  picture (`mask`), or `none`. Whether a pixel is transparent is a measure of
  the pixels.
- **An animation's time is its frames' delays**, each as its format counts
  it: hundredths of a second in a GIF, a fraction in a PNG, thousandths in a
  WebP. They are added as fractions and rounded once, to the microsecond, so
  no frame's rounding adds up. The count of loops is the number the file
  gives, where it gives one: 0 stands for without end in all three, and what
  another count means is the format's to say.
- **Pixels are the stored samples as 8-bit RGBA**, in rows from the top, with
  alpha not multiplied in: 0 is transparent and 255 opaque. No color profile,
  gamma or tag is applied, since two files are compared by what they hold. A
  sample of more than 8 bits is read by its upper byte, and the result says
  so. A position is in pixels from the top left, and a box is its `x`, `y`,
  `width` and `height`.
- **Alpha is counted in three classes, and none of them is called
  coverage**: the pixels whose alpha is 0, fully transparent; those from 1 to
  254, partly transparent; and those of 255, opaque. Beside the counts stands
  the mean alpha over every pixel, in levels from 0 to 255, to three
  decimals. "Coverage" has meant a mean alpha, a share of opaque pixels and a
  share of pixels with any alpha by turns, so a result gives each number by
  what it counts.
- **Where a picture's content sits is a box by alpha**: the smallest that
  holds every pixel that is not fully transparent. Where the caller gives an
  alpha, a second box holds every pixel of at least that alpha, so that a
  faint edge does not decide where the subject is; which alpha tells a
  subject from its edge is the caller's to say. A box has its margins to the
  four edges of the picture and the offset of its middle from the picture's,
  to the right and down, which is a whole number of half pixels. A picture
  that holds no such pixel has no box, and the result says so: a box of no
  size would read as one.
- **A picture stored as luma and chroma becomes RGB by a conversion the
  method names**: the matrix and the range, from the file's tags or, where it
  has none, as the method says it took them, and how chroma was brought to
  the size of luma. Where chroma is stored at a lower resolution than luma,
  the result says so: such a picture does not hold a color for every pixel,
  and no read claims that it does.
- **Samples are as stored**: at the stream's own rate, in its own channels and
  their order, as numbers where full scale is 1. A signed 16-bit sample is
  divided by 32,768, and an unsigned one is centered first. A program that
  decodes is asked for 64-bit floating point: every sample a decoder gives, a
  whole number of up to 32 bits or 32-bit floating point, fits one exactly,
  so one past full scale is seen and not cut off on the way. Nothing is
  resampled, mixed down or normalized before a measure unless the call asks,
  and the method then says it.
- **A time becomes a sample or a frame once, by a stated rule.** A position
  in a sound is a whole number of samples from its start, and a time in
  seconds is turned into the nearest one, a tie going to the later. The
  nearest is taken of the product of the time and the rate as a 64-bit
  number, so a time whose product comes to a tie goes to the later too. For
  a frame, the result gives the time asked for and the time of the frame
  taken, with how it was sought. A time rounded twice, in a tool and again
  in a program, can move a cut by a frame.
- **A window of a sound is measured as a sound of its own.** A call gives
  its start and its end in seconds, each turned into a sample once, and the
  window holds the samples from the first up to the one before the second.
  Nothing before it or after it enters a number: the filters of a measure
  start at its first sample, so a window's loudness is not the whole sound's
  loudness at that place. An end past the last sample is cut to it, and the
  result says which samples were measured: what a header gives as a duration
  and what decodes differ by some samples for most codecs, and a caller who
  took the end from the header must not be refused for it. A window that
  holds no sample is refused. A place in a result is counted from the first
  sample of the sound, never of the window.
- **A level is in decibels relative to full scale**: 20 times the base-10
  logarithm of a magnitude, so a magnitude of 1 is 0 dB, and it is given to
  two decimals. A sample peak is the largest magnitude among the decoded
  samples, and is exact; it is not the peak of the sound between them. An RMS
  level is that of the root of the mean square, so a sine that reaches full
  scale reads −3.01 dB. A magnitude of 0 has no level: the result gives the
  magnitude and says so. A DC offset is the mean of a channel's samples, to
  six decimals.
- **A peak's level is rounded up, never to the nearest.** A peak is held
  against a ceiling, and one of −0.996 dB must not read as the −1.00 it
  exceeds. Every other level is rounded to the nearest: a loudness is held
  against a target from both sides. The decimals are taken from the exact
  value of the number that was computed, so no rounding on the way decides
  them. A threshold on a level has two decimals at most, as a level has, and
  a level is held against it as the result gives it: the two are compared in
  whole hundredths, so that a result never gives a number that meets a
  threshold beside an answer that it does not.
- **Loudness is ITU-R BS.1770's, and its range EBU Tech 3342's**: the
  integrated loudness in LUFS and the loudness range in LU, both computed by
  the package from the samples. The method names the revision it follows. A
  sound too short for a measure's blocks (400 milliseconds for the loudness,
  3 seconds for its range), or with no block above the measure's gate, has no
  such number: it is `not_run` with the reason, and nothing is padded to get
  one.
- **The K-weighting is the Recommendation's at 48,000 samples a second, and
  the same analog prototype at any other rate.** BS.1770-5 prints its two
  filters for 48,000 alone, and asks at another rate for coefficients that
  give the same response. The package brings to the stream's rate, by the
  bilinear transform and with a tangent of its own, the prototype that the
  meters in wide use take; at 48,000 that gives the printed coefficients to
  their last printed digit, and there the printed ones are used as they are.
  The curve is not the same at every rate: a full-scale sine of 997 Hz reads
  −3.01 LKFS at 48,000, as the Recommendation says, and −3.01, −3.03 and
  −3.00 at 44,100, 96,000 and 8,000. Under 3,364 samples a second half the
  rate is under the frequency the shelf turns at, and a stream has no
  loudness: it is `not_run` with that reason.
- **A block starts at the sample nearest to its time.** A block of the
  loudness lasts 400 milliseconds and a window of the range 3 seconds, and
  one of each starts every tenth of a second: at the sample nearest to that
  time, a tie going to the later, and it holds the nearest whole number of
  samples to its length. Each start is rounded by itself, so no error adds
  up over an hour at a rate that tenths of a second do not divide. A block
  that does not lie whole in the sound is left out, and no silence is put
  after a sound for its range.
- **Each gate is the one its document writes.** BS.1770-5 keeps a block
  whose loudness is above −70 LUFS and above a relative gate, 10 LU under
  the loudness of the blocks above −70. The reference code of Tech 3342
  keeps a window that is at or above −70 LUFS and at or above 20 LU under
  the loudness of the mean of those, and takes the range between two entries
  of the kept levels in order: for the 10th and the 95th percentile of `n`
  levels, the entries at `round((n − 1) × p / 100)` counted from 0, with no
  value made up between two. The meters in wide use keep a block at a
  threshold in both measures; the two readings differ only for a block that
  lies on one to the last bit.
- **The channels are weighed by the layout a stream names.** BS.1770-5
  weighs 1.41 a channel that stands 60 to 120 degrees to the side at ear
  height, and 1 any other, and leaves out a channel that carries low
  frequencies alone. A stream names its channels by a layout, and the
  package weighs by those names: a side channel 1.41, a back channel 1.41
  where the layout names no side channel and 1 where it names one, a channel
  of low frequencies 0, and every other 1. The two surrounds of a 3/2
  programme go by the names of the back pair in one layout and of the side
  pair in another, and in a layout of seven channels and one the side pair
  stands at 90 degrees and the back pair at 135. The layouts are a closed
  list: those of at most 8 channels that FFmpeg names by a word, and the
  channels a WAV names by its mask. A stream of one or two channels that names no layout is
  weighed 1 throughout, and so is one whose header names a layout of other
  channels than decoded, which then names none of those that did. A stream
  of more channels that names none, and a stream of any number that names
  one the package does not know, has no loudness and no range, with the
  reason: the same six channels read differently by which of them is left
  out, and nothing is guessed.
- **A true peak is an estimate, and says so.** It is the largest magnitude of
  the signal oversampled as BS.1770 describes, in dBTP. It depends on the
  filter that interpolates, which the method names, so two meters that follow
  the standard can differ by a fraction of a decibel. The package oversamples
  by four with the filter BS.1770-5 gives in its Annex 2, at every rate, and
  takes the larger of what that gives and the sample peak: no phase of the
  filter hands a sample on as it is, so alone it reads under a sample that is
  itself a peak. What lies before the first sample and after the last is
  taken as 0, so a sound that starts at once reads the swing its start makes.
- **Samples at full scale are counted; clipping is not claimed.** A read
  counts the samples at full scale and the runs of them, each with its
  channel, its start and its length. A sample is at full scale when it is the
  largest or the smallest value its whole-number format holds, by the depth
  the stream's header gives: 32,767 and −32,768 of 16 bits, which a rule of
  "at least 1" would never find. Where the stream is floating point, or the
  package knows no depth of it, as where its coding loses information, it is
  one whose magnitude is at least 1. The depth is the stream's own: a sound
  brought from 16 bits to 24 holds its largest value, 32,767 of 32,768, under
  the largest of 24 bits, so only its samples at the smallest value are
  counted. A run is such samples one after another in one channel, whichever
  end each is at. Whether a run is a clipped peak is the reader's to say: one
  sample at full scale may be a peak that was brought there on purpose.
- **Silence is under the caller's level.** A sample is silent when its
  magnitude, in every channel, is under a level the call gives. Where the
  call gives none, a read reports digital silence alone, the samples that are
  exactly 0, and names it so. Silence at the head and at the tail is the run
  of such samples from either end, and a silent stretch inside is a run of at
  least the length the call gives, which is taken as the nearest whole number
  of samples, and as one at least. The stretches inside are counted only
  where the call gives that length: no length is neutral, since every run of
  two silent samples is a stretch at a length of two. Where every sample is
  silent, the head and the tail are each the whole sound, and nothing is
  inside.
- **Two colors match within a tolerance when no channel differs by more than
  it**: a whole number of levels from 0 to 255, and 0 by default, where any
  difference counts. A distance between two colors is named in the result,
  and the one every tool has is the largest difference of a channel. Neither
  is perceptual: each says how far apart the numbers are, never how visible
  the difference is.
- **A color is its red, green and blue, written `#rrggbb`**, in lowercase in a
  result. The colors a picture holds are those of its opaque pixels, each
  with how many pixels have exactly it. None is quantized: a color one level
  off another is another color, and that difference is often the question.
  The most common comes first, and of two as common the one whose red, then
  green, then blue is lower.
- **A fully transparent pixel is counted in no measure of a color.** It shows
  none, and the color it stores is not the picture's: a decoder gives every
  such pixel of a GIF as white, whatever the file's palette holds for it. A
  measure of a color counts the opaque pixels and the partly transparent ones
  apart, since a color under an alpha of less than 255 is not the color a
  viewer sees.
- **What is left of a key color is counted, and where.** For a color the
  caller gives, a read counts the pixels that show and match it within its
  tolerance, with the box around them and the places of the first of them,
  row by row from the top. Whether they are a leak or a part of the subject
  is the reader's to say.
- **A pixel is off a palette when its color matches none of the palette's
  within the tolerance**, and its distance from the palette is its distance
  from the nearest of them. A read gives how many pixels are off, the largest
  distance and where the first pixel that far off is.
- **Contrast is the ratio WCAG 2 defines between two colors**: the relative
  luminance of the lighter plus 0.05, over that of the darker plus 0.05,
  where a luminance is 0.2126 of red, 0.7152 of green and 0.0722 of blue,
  each made linear. A channel `c` of 8 bits is `c / 255 / 12.92` up to 10,
  and `((c / 255 + 0.055) / 1.055)` to the power 2.4 from 11 on, which is
  where both thresholds the guidelines have had, 0.03928 and 0.04045, put
  every value of 8 bits. A ratio is cut to three decimals, and never rounded
  up: the guidelines hold a ratio against a least value, which one that is
  rounded up could read as reaching. The three decimals are the exact
  ratio's. The package works in whole numbers: a channel that is divided is a
  fraction, kept whole, and one that takes the power is the fifth root of a
  twelfth power, which is bounded from below and from above to 18 decimals.
  That bounds the ratio from both sides, and where both bounds are cut to one
  number, that is the ratio's; where they are not, they are taken again with
  more decimals. A runtime's own power is an approximation that differs
  between runtimes, and a value cut off before the ratio is taken would cut
  a ratio that is a whole number of thousandths to the one below. A result
  says which two colors a ratio is of: it is a number of two colors, never of
  how a picture reads.
- **How a level moves between two points, and how a channel count changes,
  are named rules.** A fade and an envelope name their curve, and a change of
  channels its matrix, each from a closed list this document gives by its
  formula when the tool that uses it is added. None is implied, and a result
  gives the level before and after a change of channels, by one named
  measure.

How a sound is changed:

- **An operation takes the sound as the one before it left it.** A place and
  a length are in samples of the sound at that step, and one given in
  seconds is turned into samples once, there, at the rate the sound then
  has. An operation names the unit of the places and the lengths it gives,
  seconds or samples, and none is assumed: in samples a place is exact, and
  a time goes to the nearest sample as every time does. The result gives
  each operation as it ran, with what each time came to in samples and the
  length the sound has after it. A sample stays a 64-bit number from one
  operation to the next: nothing is rounded to a format before the file is
  written. An operation that only moves samples (a range, silence, a
  reversal, a joining) keeps each as it is.
- **A range keeps what the read's window measures, and silence is zeros.** A
  range holds the samples from its first up to the one before its second,
  given as two times or as two samples. One that gives no first starts at
  the sound's first sample, and one that gives no second runs to its last.
  An end past the last sample is cut to it, and a range that holds no sample
  is refused. Silence is samples of exactly 0 in every channel, put before
  the sound, after it or both.
- **A fade runs along a curve from a closed list**, each a number from 0 to
  1 for a `t` from 0 to 1:
  - `linear` is `t`;
  - `quarter_sine` is `sin(π t / 2)`;
  - `half_cosine` is `(1 − cos(π t)) / 2`, which is the square of
    `quarter_sine`.

  Each of the two that are no straight line is taken from its lower half.
  Up to a `t` of a half, `quarter_sine` is the sine as written and
  `half_cosine` its square. Past a half, with `s` the sine at `1 − t`,
  `half_cosine` is `1 − s²` and `quarter_sine` the square root of that.
  Written otherwise they lose their last digits where it shows: the
  difference `1 − cos(π t)` near 0, where the first sample of a long fade
  would be multiplied by exactly 0, and the sine's series near a quarter
  turn, which passes 1 by a last digit there and would raise a sample at
  full scale past it.

  A fade in takes the first `n` samples of the sound and a fade out its last
  `n`, in every channel alike. A fade in multiplies its sample `i`, counted
  from 0, by the curve at `(i + 1/2) / n`: a sample takes the curve at its
  center. A fade out multiplies its sample `i` by what a fade in multiplies
  its sample `n − 1 − i` by, so a fade out is a fade in run backward, and
  neither multiplies a sample by exactly 0. As curves, a fade in and a fade
  out of one length add up to 1 at every sample along `linear` and
  `half_cosine`, and their squares do along `quarter_sine`; computed in
  64-bit numbers, a sum is 1 to fifteen digits. The first two keep the level
  where a sound is crossfaded into one like it, and the third where the two
  are unlike. They are the three a crossfade is made of, and none is a
  default. A fade longer than the sound is refused, naming the sound's
  length, and so is one of no sample. The sine is the package's own, the one
  the tangent of the K-weighting is made of: its series about 0 up to the
  27th power of the angle, nested from the smallest term on, as
  `x (1 − x²/(2·3) (1 − x²/(4·5) (… (1 − x²/(26·27)))))`. A curve asks it
  for an angle of an eighth of a turn at most.

- **A gain multiplies every sample by one number**: ten to the power of a
  twentieth of its decibels, by the exponential of the package's own. A gain
  of 0 dB is the number 1, and changes nothing. Ten to a power `x` is taken
  in 64-bit numbers, each step as written. The whole part of `x`, the
  largest whole number not over it, is set apart, and what is left of `x`
  times 2.302585092994046, the natural logarithm of 10, is a power `y` of e.
  The natural logarithm of 2 is kept in two parts, 0.6931471803691238 and
  1.9082149292705877e-10: `k` is `y` over their sum and a half, brought down
  to a whole number, and `r` is `y` less `k` times the first part, less `k`
  times the second. e to the power `r` is its series up to the 20th power,
  nested from the smallest term on, as
  `1 + (r/1) (1 + (r/2) (1 + (r/3) (… (1 + r/20))))`, each quotient taken
  first. That is doubled `k` times, then multiplied by ten to the whole
  part set apart, or divided by ten to its magnitude where it lies under 0:
  a power of ten up to the 22nd is a number of its own, and a gain takes
  none past the 10th.
- **A level is reached by one gain, and by nothing else.** The operation
  measures the sound, finds one gain, measures what the gain makes of the
  sound and keeps that. Nothing is limited, compressed or moved over time,
  so the dynamics stay as they were, and what one gain cannot do is not
  done. The measure is the sample peak, the true peak or the integrated
  loudness, as the read gives each, to two decimals.
  - **The gain is the target less the measure before**: a whole number of
    hundredths of a decibel, and one a gain takes, from −200 to 200, so a
    gain of the decibels the result gives does the same again. A level that
    takes more is refused.
  - **A peak after it does not read past its target.** The sound is
    measured as the gain leaves it before the gain is kept, and for as long
    as the peak reads past the target, the gain is a hundredth less. The
    last digits of the arithmetic decide it: a peak that lies on a
    hundredth, as one at full scale does, comes to lie on a hundredth again,
    and reads past it wherever its level computes a last digit over. No
    number stands in for that measuring.
  - **A ceiling on the true peak can stand beside a target of another
    measure.** The gain is then at most the ceiling less the true peak
    before, held the same way to a true peak that does not read past the
    ceiling. Where that is less than the gain the target takes, it is the
    one applied, and the result says that the ceiling held it.
  - **The result gives the measure before, the gain and the measure after**,
    and whether the measure after lies within a hundredth of the target,
    which a peak never lies over. The loudness after is not always the
    loudness before and the gain: a block under −70 LUFS is left out of the
    measure, and a gain can bring one over that or under it, which the
    measure after shows.
  - **A sound that has no such measure is refused**, since no gain brings it
    to a level: a sound of zeros has no peak's level, and a sound has no
    loudness where the read gives none. A loudness is over −70 LUFS as a
    target, since the measure leaves out every block under that: no sound
    reads under it, and one brought to it could be left no block. A gain a
    ceiling allows can do the same, and is refused where it would.
  - **A level is of the sound as it is held at that step.** What comes
    after is not in it: a later operation, and the rounding of each sample
    into the file. To a whole number it moves a peak the more the lower the
    peak lies, and to 32-bit floating point by a last digit, and either can
    bring a peak that lay at its target a hundredth past it. The file as
    written is measured on its own, and a result gives both.
- **A reversal puts the frames in the opposite order**, and leaves the
  channels of each frame where they are.
- **A change of channels goes by a matrix from a closed list**, each for the
  channels it names and no others:
  - `mean` makes one channel of two, whatever they are named: half of their
    sum;
  - `copy` makes two channels of one, whatever it is named: the one in both,
    as it is;
  - `bs775_stereo` makes two channels of the 3/2 layout of ITU-R BS.775-4:
    the left is `L + 0.7071 C + 0.7071 LS`, and the right
    `R + 0.7071 C + 0.7071 RS`;
  - `bs775_mono` makes one channel of that layout:
    `0.7071 L + 0.7071 R + C + 0.5 LS + 0.5 RS`.

  The terms of a sum are added in the order written. One channel that is
  made is named the centre, and two the left and the right. The coefficients
  are the ones the Recommendation prints in its table of downward mixing. A
  sound has the 3/2 layout where it names a left, a right
  and a centre channel and one pair of surrounds, at the back or at the
  side, with or without a channel of low frequencies, which takes no part:
  the Recommendation's equations have none. A sound of other channels than
  the matrix names is refused, naming its own. A sum of channels can pass
  full scale, and nothing is scaled to keep it under: a result gives the RMS
  level of the whole sound before and after the change, and what was written
  is measured.

- **A change of rate and a change of pitch go through one filter**, the
  package's own, so the same sound gives the same samples under every
  runtime and on every machine, and a result names it: `kaiser_sinc_64`. It
  is bandlimited interpolation as Julius O. Smith's Digital Audio Resampling
  Home Page gives it. The sound is taken as a sum of sincs, one at each
  sample, and a new sample is that sum at its instant, with the sinc under a
  window and read from a table.
  - **The kernel.** With `u` the distance in samples from a sample of the
    sound to the instant of a new one, the kernel is
    `0.945 · sinc(0.945 u) · w(u / 64)` for a `u` under 64, and 0 from there
    on, the three multiplied from the left. `sinc(v)` is
    `sin(π v) / (π v)`, and 1 at 0. `w(a)` is the Kaiser window of a β of
    10.5, `I₀(10.5 √(1 − a²)) / I₀(10.5)`, with `I₀` the modified Bessel
    function of order 0 by its series: with `q` the square of `z/2`,
    `1 + (q/1²) (1 + (q/2²) (1 + (q/3²) (… (1 + q/30²))))`, nested from the
    smallest term on, each quotient taken first. The sine is the package's
    own, of an angle brought into a quarter turn by steps that are exact:
    `v` less twice the whole part of its half, then less 1 with the sign
    turned where that leaves 1 or more, then taken from 1 where it is over a
    half. The series of a fade takes π times what is left, with π the
    number 3.141592653589793, which stands in `π v` too.
  - **Going down, the kernel is stretched.** Where the new samples stand
    farther apart than the old, by a step `s` over 1, the kernel is taken at
    `u / s` and divided by `s`. It then cuts under half the new rate, and
    reaches `64 s` samples to each side, brought up to a whole number. The
    step is one 64-bit number, for a change of rate the quotient of the two
    rates, and what is counted from a step is counted from that number. A
    step is 256 at most, and a change that takes more is refused.
  - **The table holds the kernel at whole phases**: at `P` places from one
    sample to the next, 1,024 where the kernel is not stretched, and 1,024
    over the step, brought up to a whole number, where it is. The
    coefficient at phase `p` of a sample that stands `k` samples after the
    whole place of a new one is the kernel at the magnitude of
    `(k − p / P) / s`, over `s`, each quotient as written, with an `s` of 1
    where the kernel is not stretched. A new sample that stands `f` of the
    way from one sample to the next, a number from 0 up to 1, lies `f P`
    phases along: the whole part of that product is the phase before it,
    and what is left of it its part of the way to the next. It is taken at
    both phases, each the sum of the sound's samples times their
    coefficients, added from the oldest sample on, and is the first plus
    its part of the way times their difference. What lies before the first
    sample of the sound and after its last is 0, and every channel goes
    through alike.
  - **Where the new samples stand.** New sample `n`, counted from 0, stands
    `n` steps from the first sample. A change of rate from `a` to `b`
    samples a second has the step `a / b`, and each place is taken in whole
    numbers: the whole part of `n a` over `b` is the sample it stands at or
    past, and what `n a` leaves over that many times `b`, a whole number,
    over `b` is how far past. The sound then holds the samples whose
    instants lie before its end: `N b` over `a` of them for the `N` it held,
    brought up to a whole number, and its pitch and its duration stay. A
    change of pitch by `p` semitones has the step `2^(p/12)`, taken in two
    parts. The octaves are the largest whole number not over `p / 12`, so a
    `p` under 0 goes a whole octave further down, and `q`, what is left, is
    `p` less 12 times the octaves: a number from 0 up to 12. The step is ten
    to the power `(q / 12) · 0.3010299956639812`, where that number is the
    base-10 logarithm of 2, by the exponential of a gain, then doubled for
    each octave up or halved for each octave down, which is exact. The
    place of sample `n` is the 64-bit product of `n` and the step: its whole
    part, and what is left of it. The sound holds `N` over the step
    samples, brought up to a whole number. Its rate stays, so its pitch
    moves by `p` semitones and its duration is divided by the step. A rate
    the sound already has, and a pitch moved by 0, change nothing: no sample
    goes through the filter.
  - **What was measured of it**, with tones of half of full scale through
    fourteen changes: between 8,000, 32,000, 44,100, 48,000 and 96,000
    samples a second, from 44,100 to 44,099, and pitches from 5 semitones
    down to 7 up. A tone up to 0.9 of half the lower rate comes out within
    0.01 dB of what went in, and one at 0.936 of it 3 dB down. Whatever else
    comes out with a tone lies 105 dB or more under the tone that went in,
    and a tone over half the lower rate comes out 103 dB or more under what
    went in. Other changes come near those two figures and not always to
    them: a pitch moved up by a tenth of a semitone or less, a step just
    over 1, leaves 104.7 dB and 100.7 dB at the least found. The length, the
    window and the cutoff are set for that: 64 samples and a β of 10.5 bring
    what lies past half the lower rate 100 dB down across a tenth of it.
    The straight line between two of 1,024 phases stays under that: with
    4,096 phases in their place every figure here stays, and the samples of
    the two lie 123 dB under the tone apart. A sound's first and last
    samples stand against the silence outside it, as a sound that starts at
    once does in the true peak, and no gain is taken to keep a result under
    full scale: a sound at full scale can come out past it, and what was
    written is measured.

- **A change of speed keeps the pitch by WSOLA**, waveform similarity
  overlap-add, as Driedger and Müller give it in "A Review of Time-Scale
  Modification of Music Signals" (2016). The result is made of frames of the
  sound, each taken where it fits the one before it, and laid over one
  another. A result names the method: `wsola`.
  - **The frame, the hop and the tolerance.** The result moves on by a hop
    of 25 ms, as the nearest sample at the sound's rate and one sample at
    least, and a frame is two hops. The place of a frame may lie up to a hop
    from where the factor puts it. These are the review's "common choice", a
    frame of 50 ms and a tolerance of 25 ms, taken from the lowest frequency
    a person hears: a frame holds a whole period of 20 Hz, and the tolerance
    half of one. A nearest whole number is taken as a time's nearest sample
    is, a tie going to the later.
  - **Where a frame is taken.** The middle of frame `m` of the result,
    counted from 0, stands `m` hops from the result's first sample, and a
    frame reaches a hop to each side of its middle. In the sound, the
    middle of frame 0 is the first sample. The middle of each later frame is
    its nominal place, the nearest sample to `m` hops times the factor, and
    an offset of up to a hop either way. The offset is the one at which the
    frame is most like the one that follows the frame before it in the
    sound, whose middle stands a hop past that frame's: the largest
    cross-correlation of the two over the two hops of a frame, the sum of
    the products of their samples, added from the first on. It is taken on
    the sum of the channels, added in their order, so every channel moves
    alike. Of places as good, the one nearest the nominal is taken, and of
    two as near the earlier.
  - **The search goes in two passes.** Every place at every sample is
    (2 hops + 1) × 2 hops products a frame, 230 million for a second of the
    result at 48,000 samples a second, which a sound of an hour does not
    have the time for. The first pass is on sums of neighbouring samples, as
    many in a sum as the nearest whole number to the rate over 6,000, and
    one at least. The sums stand one after another from the sound's first
    sample, each added from its first sample on. Of the frame the places
    are held against, the pass takes the sums that lie wholly inside it,
    and holds them against the sums at every place a whole number of sums
    from them that the tolerance holds, the products added from the first
    on. Of its places that are no smaller than the place before and the
    place after, where there is one, the 8 largest are kept, of equals the
    one the last choice would take. The second pass takes every place fewer
    than one sum's samples from a kept one, at every sample, and the place
    of the frame that follows the frame before, where the tolerance holds
    it. There the sound goes on as it is, which is often what fits best,
    and the sums of the first pass can lose that place, since a hiss comes
    to little in them. Under 9,000 samples a second a sum is one sample,
    and the search is of every place.
  - **Each hop of the result is a crossfade** from the frame before to the
    frame after, along `half_cosine` at the whole samples of the hop: the
    Hann window of a period of two hops, whose two halves add up to 1. With
    `a` the sample of the frame before, `b` that of the frame after and `w`
    the curve, the new sample is `a + w (b − a)`, so where the two frames
    agree the sound is as it was. What lies outside the sound is 0, and the
    result holds the nearest whole number of samples to the sound's over
    the factor, and one at least. A frame can lie up to a hop past its
    nominal place, so the last frames of a result can reach past the sound,
    and the result then ends in silence. A factor of 1 changes nothing.
  - **What was measured of the search**, against one of every place, frame
    by frame as the tool goes, at 16,000, 44,100, 48,000 and 96,000 samples
    a second and at factors of 0.75 and 1.5. A frame has a place that fits
    where its largest cross-correlation is 0.7 and more of the square root
    of the product of the two frames' sums of squares. On three sentences of
    speech from a synthesizer, 7, 9 and 14 seconds long, the search found
    the same place in 99.6% of the 7,573 frames that have one. In 6 of them
    its place lay more than 5% under the largest cross-correlation, the
    farthest 79%: five frames of a hiss and one near silence, whose place of
    going on had just left the tolerance. On 4 seconds each of a voice-like
    tone, a chord and strokes of noise it found the same place in 99.8% of
    3,703 frames, and none lay more than 0.7% under. It takes 15 million
    products for a second of the result at 48,000 samples a second. A sound
    with nothing under some 3,000 Hz is what it finds worst, since the first
    pass does not see it. The method itself is known to double or skip a
    transient and to warble under several voices at once, which the review
    names: it fits one voice at a time best.
- **A loop repeats the sound to a length.** A repetition starts every period,
  which is the sound's length less the crossfade's, and the last one is cut at
  the length. Over a crossfade, the first samples of a repetition come in
  along the curve the call names while the last samples of the one before go
  out along the same curve run backward, each sample at its center as a fade
  takes it: the sample of the one before times its weight, plus the sample of
  the new one times its own. The first repetition starts as the sound does. A
  crossfade is half of the sound at most, so that no sample is under two of
  them, and one that comes to no sample is refused, as a fade of none is. With
  none given, the repetitions follow one another as they are and no curve is
  named. A seam is where a repetition starts: it runs to the end of its
  crossfade, or to the length where that comes first, and a result gives, of
  each, where it starts, where it ends and the largest step from one sample to
  the next across it, from the sample before it to the sample after it, over
  every channel. A long list of seams is cut as every list is, with the count
  of them and the largest step of all. A small step does not show that a loop
  is seamless.

- **Joining puts one sound after another.** The sound a call appends follows
  the last sample of the one it has, after a gap of silence that is none
  unless the call gives one. The two have one rate and one number of
  channels, or the call is refused, naming both: nothing is resampled or
  mixed down that a call did not ask for. A channel of the second follows
  the channel of the first that has its place, whatever each is named: the
  sound keeps the names the first gave, and the result gives those of each.

How a header, the pixels and the samples are read:

- **What a picture's header says is read by the package itself**, with no
  program: its size, its frames and what it can hold of transparency, from
  the file's own structure. A PNG, a JPEG, a GIF, a WebP and an ICO are walked
  as far as their format puts what a header holds, which for a GIF and for an
  animation is every block: a GIF and a WebP count their frames nowhere else,
  and the count a PNG gives is held against the frames it holds. No pixel is
  decoded. `ffprobe` reads an animated WebP as a picture of no size,
  counts one frame of an animated PNG, cannot tell a palette's transparency
  and gives a still a frame rate; and what the package reads itself is the
  same on every machine. A header that does not fit its file is refused,
  naming what is wrong, and nothing of the picture is given.
- **An SVG's header is what its root element writes of its size**: its
  `width`, its `height` and its `viewBox`, as text, and each only where it is
  a length or four numbers, so that no other text of the file reaches a
  result. A length is no count of pixels: an SVG has none until it is drawn.
- **What the header of a video or of a sound says is read by `ffprobe`**,
  told the demuxer of the kind the package told from the file's bytes. Every
  value is the header's claim as that build reads it, and no count. Builds
  read some headers differently (an MP3's duration, a field order before
  FFmpeg 5.1), so a result names the build and promises no more than it
  does. Where `ffprobe` has no value it writes `0/0`, `N/A`, `0:1` or
  nothing, and none of them reaches a result as a number: the value is left
  out, with the reason. To tell a file's streams apart `ffprobe` reads the
  start of the file and may decode a frame of it; it decodes no file to its
  end and counts nothing. The two frame rates are the ones it gives, and it
  estimates one where a header declares none: of the same unevenly spaced
  frames it gives a Matroska file one rate twice.
- **A header read takes no text out of a header**: a title, a language and
  the name of an attached file are other people's words, and none of what
  `ffprobe` printed of them is read. A codec's name, a pixel format and
  their like are words of the program's own, and each is taken only where it
  is one word: letters, digits and a few marks, with no space, and no more
  than 64 characters. A layout of channels is such a word, a count of
  channels or an order of ambisonics. No sentence then stands where a name
  is read, whoever wrote it.
- **The length a container declares is read by the package**, for the kinds
  whose container declares one: where the last top-level box of an MP4 or of
  a QuickTime file says it ends, the length a WAV's header gives with the
  eight bytes before it, and where the segment of a Matroska or of a WebM
  file says it ends. Beside the file's size it tells a file that ends early,
  with no program installed and the same under every build. A container
  declares none where its header was written before the length was known,
  as in a file written to a pipe, where its last box runs to wherever the
  file ends, and where something follows its boxes that is no box; the
  result then says which.
- **What decodes is counted from a line for each frame.** `ffmpeg` decodes
  each video and each sound stream of a file once and writes one line for
  each frame it gives (`-f framecrc`), in a layout that is the same from
  FFmpeg 4.4 to 9.1. The package counts the lines as they arrive and keeps
  none, so a file of any length takes the same memory. The streams are those
  `ffprobe` read from the header, each named by its place in the file; a
  subtitle, a data stream and an attachment hold no frames to count.
- **Each stream is decoded as stored, with the frame sync off, in its own
  time.** No turn a file asks for is made. Left to itself `ffmpeg` drops a
  frame that shares its timestamp with another and repeats one to fill a gap,
  so the run turns that off, by the option's name in the build: `-vsync` up
  to FFmpeg 8.1 and `-fps_mode` from 5.1 on. Left to itself it takes the time
  a file starts at off every timestamp, so the run tells it to keep them
  (`-copyts`): a file whose streams start at ten seconds gives its first
  frame at ten seconds. And left to itself it writes a video's lines in the
  time of the nominal frame rate, which moves every frame that is not on that
  grid, so the run names the stream's own time base for each video, as
  `ffprobe` gave it. A frame's time in a result is then the time the file
  gives it, as the build reads the file: nothing is taken off it and it is
  moved to no grid. Where a file stores no time for a frame, as for a picture
  attached to a sound, the time is one the build made up.
- **A video's count is its lines, and a sound's is what its lines hold.** A
  decoder gives a sound in pieces of its own choosing: the same WAV comes as
  one line under FFmpeg 6.1 and as four under 7.1, so the lines of a sound
  count nothing. The run asks for samples of 16 bits, and `ffmpeg` writes a
  sound's times in samples, so each line says how many samples it holds, as
  its duration, and holds two bytes for each of them in each channel. The
  samples of a sound are the sum of what its lines say, given where every
  line holds the bytes its duration says for the channels the header gives.
  A count the lines do not confirm is not given: the header's channels were
  then not the decoder's, or the build means something else by a line. The
  time of a sound's last sample follows from its last line, so one further
  from the first than the samples reach tells a gap in the sound's times.
- **A decoding says how it ended, and gives what it counted however it
  ended**: at the end of the file, where `ffmpeg` found no more to decode and
  ended with 0; stopped by the call's time; or failed, where it ended badly,
  wrote what is no such line, or ended well without the whole of its lines. A
  program that could not be started, or that the time ran out before, counted
  nothing, and a result then gives no count: a 0 would read as a count. `ffmpeg` ends with 0 for a file that is cut
  short or damaged, on every build, and of a cut file some builds say
  nothing, so the end alone says little. The frames a header counts beside
  those that decoded, the length the container declares and what the decoder
  reported say the rest. A decode that reports nothing shows that what was
  counted decoded, never that the file is whole.
- **Whether a build decodes a stream is asked of its list of codecs**, by the
  name `ffprobe` gives the stream's codec: the decoders of a codec go by
  names of their own. A stream the build does not decode is not handed to
  `ffmpeg`, which would then decode none of the others, and is listed as
  `not_run` with the codec the build lacks.
- **A picture is decoded the same way**, once `ffprobe` has said which
  streams it holds: each image of an ICO is one. A PNG that holds an
  animation is read through the demuxer that reads the animation's frames,
  which the package picks from the file's own structure: the demuxer of a PNG
  gives its still picture alone, which need not be a frame of the animation,
  and the other reads no PNG without one. The frames the package counted in
  the file's structure stand beside those that decoded.
  An SVG is drawn, not decoded, and a decode says so.
- **A PNG's pixels and a PCM WAV's samples are read by the package itself**,
  over the runtime's `zlib` and nothing else: no program and no dependency. A
  measure of such a file runs with no program installed, and what the package
  writes itself, a PNG or a WAV, it reads back the same way. Its reader
  checks a size before it allocates for it, and a file that does not fit its
  own header is an error that names what is wrong, never a guess at the
  picture or the sound.
- **A PNG's pixels are those its specification gives**, of every color type
  and depth the format has, stored in one pass or in seven. A sample of fewer
  than 8 bits is spread over the whole range, so that its largest value is
  255, and one of 16 bits is read by its upper byte. A color of a palette
  takes the alpha its `tRNS` chunk gives it. In a gray or an RGB picture the
  one color such a chunk names is fully transparent wherever every sample of
  a pixel is that color's, by all the bits the file stores, and nowhere else.
  No gamma, no profile and no background the file names is applied. Of a PNG
  that holds an animation the still picture is read, which need not be a
  frame of it. Two decoders in wide use leave the specification here: of a
  gray PNG of fewer than 8 bits they ignore the transparent color, so a
  fixture's pixels are kept as the specification gives them, and held against
  a second decoder wherever that one keeps to it.
- **A PNG that does not fit itself is refused, naming what is wrong**: what
  the header read refuses, and beside it a chunk whose bytes do not give its
  checksum; picture data that is cut, that is no compressed stream, that
  inflates to more or fewer bytes than its header's size takes, or that lies
  in chunks which do not follow one another; a row with a filter the format
  does not have; a pixel that names a color past the end of its palette; in a
  picture whose pixels name the colors of a palette, a palette that before
  the picture data is missing, is not from 1 to 256 whole colors or is there
  twice; in a gray, an RGB or such a picture, a second chunk of transparency
  before the picture data, since which of two would count is not the file's
  to leave open; and a file that ends before its last chunk. Whether a chunk
  of transparency marks any is told by its length, as the header read tells
  it. One of a length its color type does not have marks nothing and is no
  error; in a picture of a palette, the same holds of one longer than the
  palette and of one that stands before it. What the read takes nothing from
  is held to its checksum and to nothing else: the data of every other
  chunk, and what follows the compressed stream inside the picture data.
  What follows the last chunk is held to nothing but the limit on the file's
  bytes. The header read checks no checksum: it reads the data of few
  chunks, and of a still none past the start of its picture data. The pixel
  read reads the whole file and checks every one, since pixels that were
  damaged on the way would be measured as another picture.
- **The pixels of a PNG, and what a result says of how the file stores them,
  are of one read of the whole file.** Its header is read again from those
  bytes and held to the limits again: a file can change after the read that
  first held it to them. A read that gives fewer bytes than the file held
  when it was opened is refused, and a call that was cancelled before its
  pixels were read gives none.
- **A PCM WAV is one that holds its samples as they are**: whole numbers of
  8, 16, 24 or 32 bits, or floating point of 32 or 64, in a RIFF or an RF64
  file, with or without the form that names its channels and with or without
  a length in its header. A sample is read by all the bits of its container,
  also where the header gives fewer valid bits, as a decoder reads it; the
  valid bits tell which samples are at full scale. A WAV coded any other way
  (A-law, ADPCM, MPEG audio) is decoded like any other sound.
- **Every WAV is held to its structure, and one of which two readers would
  take different samples is refused**, naming where they part. FFmpeg
  decodes the last of two `data` chunks; in an RF64 file it wants the `ds64`
  chunk first and takes the samples' length from it, whatever length the
  `data` chunk gives of its own; and it reads what follows a `data` chunk of
  no bytes as samples. So a second `data` chunk, a second `fmt ` chunk
  before the samples, an RF64 file whose first chunk is not `ds64` or whose
  two lengths differ, and a `data` chunk of no bytes with bytes after it are
  each an error. What follows the samples is not judged otherwise, and the
  length a RIFF header gives the whole file is held against nothing here:
  the file read gives it beside the file's size.
- **A WAV the package writes has one layout for what it holds**: a RIFF file
  of a `fmt ` chunk, a `fact` chunk where its samples are floating point,
  and a `data` chunk, in that order, with both lengths in its header, nothing
  before the three and after the samples only the byte that pads an odd
  length.

  | Bytes | What they hold                                                                                             |
  | ----- | ---------------------------------------------------------------------------------------------------------- |
  | 4     | `RIFF`                                                                                                     |
  | 4     | the bytes that follow these four                                                                           |
  | 4     | `WAVE`                                                                                                     |
  | 4     | `fmt `                                                                                                     |
  | 4     | the bytes of the chunk: 16, 18 or 40                                                                       |
  | 2     | the coding: 1 for whole numbers, 3 for floating point, 65,534 for the form that names its channels         |
  | 2     | the channels                                                                                               |
  | 4     | the samples a second                                                                                       |
  | 4     | the bytes a second: the samples a second times the bytes of a frame                                        |
  | 2     | the bytes of a frame                                                                                       |
  | 2     | the bits of a sample: 16, 24 or 32                                                                         |
  | 2     | in a chunk of 18 bytes: 0. In one of 40: 22, the bytes that follow                                         |
  | 2     | in a chunk of 40 bytes: the valid bits, which are the bits of a sample                                     |
  | 4     | in a chunk of 40 bytes: the mask of the channels                                                           |
  | 16    | in a chunk of 40 bytes: the coding, 1 or 3, in two bytes, then `00 00 00 00 10 00 80 00 00 AA 00 38 9B 71` |
  | 4     | where the samples are floating point: `fact`                                                               |
  | 4     | where the samples are floating point: 4                                                                    |
  | 4     | where the samples are floating point: the frames                                                           |
  | 4     | `data`                                                                                                     |
  | 4     | the bytes of the samples                                                                                   |
  |       | the samples, and a byte of 0 where their bytes are odd in number                                           |

  Every number has its smallest byte first, and a whole number is in two's
  complement. The mask has the bit of each channel the sound names, and is 0
  where the sound names none, names one a mask has no bit for, or names them
  in another order than a mask counts them. The file takes the form that
  names its channels, a `fmt ` chunk of 40 bytes, where its samples are
  whole numbers of 24 bits, where it has more than two channels, and where
  its mask is neither 0 nor the one a plain file is taken to have: the
  centre for one channel, the left and the right for two. Any other sound
  takes the plain form: 16 bytes for whole numbers, and 18 for floating
  point. These are the forms the format's own documents ask for. Microsoft's
  description of the header wants the form that names its channels for more
  than two channels and for whole numbers of more than 16 bits, and its
  update of 1994, New Multimedia Data Types and Data Techniques, wants the
  `fact` chunk and the two bytes after the bits for every coding but whole
  numbers. FFmpeg reads each form to the samples the package reads, and
  chooses otherwise in three places when it writes. 8.1.2 names the channels
  of every sound of more than 48,000 samples a second, writes more than two
  channels that name none in the plain form, and takes the form that names
  its channels, with a mask of 0, for one or two channels a mask has no bit
  for. No chunk holds a time, a name or what wrote the
  file, so the same samples give the same bytes on every machine and under
  every runtime.

- **A sample becomes a whole number once, and no dither is added.** A sample
  of 16 or of 24 bits is the value times two to the power of the bits less
  one, rounded to the nearest with a half away from zero: times 32,768 for
  16 bits. What comes to one more than the largest value the bits hold, as a
  sample of exactly 1 does, is written as that largest value, a step under
  it. A sound with a sample whose magnitude is over 1 is refused for whole
  numbers, with how many such samples it has and its sample peak: the format
  would cut them off, which changes a sound without a word, and floating
  point holds them. A sample of 32-bit floating point is the nearest number
  that format has, a tie going to the one whose last bit is 0. Dither is
  noise no call asked for, and would make two runs of one call differ.
- **A WAV is read back before it is kept.** The package makes the bytes of a
  file from the samples as they are asked for, never holding the file whole,
  and reads them as it reads any WAV before it hands any on. It holds where
  the samples start, which tells the form, the rate, the channels, their
  mask, the bits, the frames and every sample against what went in, as the
  format stores it; and what a reader does not look at: the lengths the
  header gives of the file, of a second and of a `fact` chunk, and the byte
  of padding. The bytes for the file are then made a second time, sample by
  sample by the same code and in whole samples, as they were read. A file
  that reads back as anything else is not kept, and the call fails as the
  package's mistake, never as the caller's.
- **The pixels and the samples of every other type that holds them are read
  through ffmpeg's decoder**, run with flags the package fixes, and the
  result names the decoder and its version. Of a type that loses information
  (a JPEG, a lossy WebP, most video and most compressed sound) the result
  says that these are that decoder's pixels or samples: two decoders give
  different ones, and so does one decoder under two sets of flags. A sound's
  codec is told by its name, from two closed lists: those that keep every
  sample (PCM of whole numbers of up to 32 bits and of floating point, FLAC,
  ALAC) and those that lose information however they are set (MPEG audio of
  layers 2 and 3, AAC, Vorbis, Opus, AC-3 and E-AC-3, A-law, mu-law and the
  two ADPCM codings a WAV most often holds). Of a codec in neither, which
  may keep every sample or do so only as it was set, the result says
  neither, and no more is promised of its samples than of those of a codec
  that loses information.
- **Of a picture, ffmpeg decodes and converts nothing.** One run is asked for
  the first frame, with no turn the file asks for, in the layout its decoder
  gives, which `ffprobe` names. The run is told to put in no conversion of
  its own, so it fails where the layout it is asked for is not the
  decoder's. What it writes are the decoder's planes: seven builds from
  FFmpeg 4.4 to 9.1 give them alike, byte for byte, of every fixture, and so
  does one of them on another kind of processor. Asked for RGBA instead, the
  same builds give pixels that differ with the flags of the conversion and
  with the processor.
- **A frame that decodes only in part gives no pixels, where its decoder can
  tell.** Left to itself, each of those builds fills in what it cannot decode
  of a JPEG that is cut short, and ends well. So the run tells the decoder to
  stop at what it finds damaged, and each of them then ends badly and writes
  nothing. No decoder tells every damage: a file whose bytes were changed can
  decode to another picture without a word, and a GIF's decoder goes on past
  data it cannot read. What a decoder said is carried as `reported`, and
  pixels that come with nothing reported show that a frame decoded, never
  that the file is whole.
- **A GIF's first frame is its whole screen, and what lies around its first
  image is the decoder's.** A GIF puts each image somewhere on a screen, and
  the first need not cover it. Around one that does not, each of those builds
  puts the screen's background color, opaque, where the file has a palette
  for its screen and has named no color as standing for none by then, and
  full transparency otherwise; a pixel it gives as fully transparent is
  white, whatever the palette holds there. Decoders do not agree on that
  area, and another gives the image alone. So the header read gives where
  the first image lies, as `first_image`, wherever it is not the whole of the
  screen, and a measure of the frame carries it: the pixels around the image
  are counted with the rest, and are no pixels of the file.
- **The package and both programs read one file.** The package reads the
  picture's header from the file as it was opened, `ffprobe` says how the
  frame is stored and `ffmpeg` writes it, each from an open of its own, and
  the bytes are read by what `ffprobe` said. A picture `ffprobe` gives
  another size than its own header does gives no pixels. A file that is seen
  to have been written meanwhile fails the call as `stale`, since what was
  read of it before would be laid on what was read of it after: its length is
  held to what it was when it was opened, and the time of its last writing to
  what it was before `ffprobe` read it. A writing that leaves both as they
  were is not seen.
- **The package makes 8-bit RGBA of those planes itself, for a closed list of
  layouts**, each by the name `ffprobe` gives it: `gray`; `argb` and `bgra`;
  `gbrap`, in which the decoder gives a JPEG of four inks as the red, green
  and blue it made of them; `yuvj444p`, `yuvj422p` and `yuvj420p`, in full
  range; and `yuv420p` and `yuva420p`, in the range `ffprobe` names. Gray,
  and red, green and blue, are read as the whole range of a byte. A plane of
  color stored at half the resolution along a side is brought to the
  picture's size with each of its samples taken as lying in the middle of
  the two pixels it is for, the last one too where the picture ends on the
  first of its two. That is where `ffprobe` sites those of a JPEG, and where
  they are taken to lie when it names no siting. A pixel takes three parts of
  the sample that covers it and one of the next sample on its side, 9, 3, 3
  and 1 of sixteen where both sides are halved, and an edge stands for what
  lies past it. Luma and color become red, green and blue by the
  matrix of BT.601, under either name `ffprobe` has for it, with 0.299 of red
  and 0.114 of blue in luma, in full range or in limited range, where luma
  goes from 16 to 235 and color from 16 to 240. Both steps are taken in whole
  numbers and rounded to the nearest, a half up, so the pixels are the same
  under every runtime. A layout that is not on the list, a range the layout
  is not read in, another matrix, and color at half the resolution that is
  sited elsewhere than in the middle are not guessed at: the read fails,
  naming what `ffprobe` said.
- **A sound's run maps the one stream and keeps its rate and its channels.**
  It asks for 64-bit floating point in a Sun AU stream, whose header of 32
  bytes says the rate and the channels of the samples that follow. They are
  taken from there, from the decoding itself, and never from what a header
  of the file claimed, so samples are never cut into frames by a count the
  decoder did not give. The run keeps the file's names out of that header.
  It lets ffmpeg bring a decoder's own sample format to 64-bit floating
  point, which divides by a power of two or copies: told to put in no
  conversion of its own, a build writes nothing of a stream whose decoder
  gives another format, which is every one but a stream of 64-bit floats.
  Of the streams that lose nothing which were measured (PCM of every width
  in WAV, PCM of 16 and of 24 bits in QuickTime, FLAC alone and in
  Matroska), seven builds from FFmpeg 4.4.2 to 9.1 write the same samples,
  each the stored number over a power of two, which is what the package's
  own reading of a WAV gives. The samples are measured as they arrive and
  none is kept.
- **An SVG has no pixels until it is drawn.** `rsvg-convert` draws it at the
  size asked, and the result names the renderer, its version and the size.

## Files

- **A tool reads files only from the directories a call may read**: the
  working directory, the output directory and the directories the
  `input_dirs` setting adds (a `paths` option, at most 20), never the tools'
  own install directory or the directory the grants are kept in. A measure
  and a still show what a file holds, so a tool that read any path would show
  an agent a file its harness keeps from it. Each of these directories is a
  person's to answer for, with every directory on the way to it. The output
  directory is among them once it is there: what one call wrote is a source
  of the next. One that does not qualify as an output directory adds nothing.
- **A path is inside such a directory when it is spelled inside it**, as the
  directory was given or by its real path. Nothing is looked at to tell, so a
  path outside is refused as `forbidden` in the same words whatever is there,
  and a call learns nothing of what it may not read. A path spelled outside
  can still lead in, by a name the system or the person keeps outside these
  directories, such as `/tmp` on macOS. Its names are taken one at a time
  from the top and a link met out there is followed, up to the first name
  that is spelled inside one of the directories or is one; the names after
  that are followed by nobody, and refused when they lead out of it again.
  Of such a path a call learns whether it leads in, and nothing else.
- **From there a file is reached by names alone: no name on the way to it is
  a link, and neither is its own.** A link is refused as a link, in the same
  words whatever it leads to, and the caller names the file by where the link
  leads. Following one would mean looking at what it leads to, and judging a
  directory by where a path leads leaves a moment before the open in which a
  name can come to lead elsewhere. A file is read only when it is a plain
  file within the limits.
- **The system itself keeps the open to those names.** On macOS one open follows
  no link anywhere on the way and fails where one is. On Linux each directory
  is held open and the next name is opened in it, through the name the system
  keeps for the held directory itself, so no name is resolved twice. A system
  that offers neither, and a Linux with no `/proc`, reads no file: an open
  that could be led elsewhere is not made.
- **What the tools keep is told by what a directory is**, by its device and
  its number there, so another spelling of the tools' install directory or of
  the grants' directory opens nothing in it. Each directory on the way to a
  file is told so before anything in it is looked for: on Linux as it is
  held, and on macOS by an open of its own that follows no link either. On
  macOS the file is then opened by its whole path, so a kept directory
  renamed onto the way in between is not told there. What is kept is the
  directory a setting names as the call starts: one that lies in the working
  directory and is given another name there is kept no longer, so the tools'
  own directories belong outside it.
- **A file is what a name in a directory holds, whatever else names it.** A
  hard link in a directory a call may read is a file of that directory, also
  when the same file has another name outside it.
- **The file a tool judged is the file that is read.** A tool opens a file
  and tells its kind, hashes it and reads it from that open file, by reads
  that name their position. A name resolved twice can come to name another
  file, so whatever opens the file again by its name takes it only when it is
  the same file, by its device and its number there, and the call fails as
  `stale` when it is another.
- **Each reader of a file has an open of its own.** A program that reads the
  file is handed a descriptor opened for it, under that check. One open file
  cannot serve two readers: on macOS a program that opens the descriptor it
  was handed shares its position with the tool and with the program before
  it, so the second starts where the first stopped, while on Linux each open
  has a position of its own.
- **A file is named by a path, never a URL.** A path is absolute or relative
  to the working directory. What starts with a scheme and `://` is a URL and
  is refused as `invalid_argument`, before anything is looked at: no tool
  reaches the network, and a program is held to local files. Anything else is
  a path, also a name that starts with `data:`, and is judged as one.
- **A file's kind is told from its bytes, never from its name**, against a
  closed list of containers and framings: PNG, JPEG, GIF, WebP, ICO and SVG;
  WAV, FLAC, MP3, AAC in ADTS and Ogg; MP4, and QuickTime by its brand;
  Matroska, and WebM by its document type. The list names no codec: what a
  container holds is read from it afterwards. A file whose bytes fit no kind,
  or more than one, is refused as `invalid_argument`, and nothing of it
  reaches a result. A kind joins the list here first, with what tells it.
  The record read is the one read that asks for no kind: it hashes the files
  of a folder, of whatever kind they are, and reads `record.json` as a record
  and as nothing else.
- **Each kind has one rule, and a result names the kind by the word beside
  it:**

  | Kind        | Named       | Told by                                                                                                                                                                                                                                                                                  |
  | ----------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | PNG         | `png`       | its first eight bytes, the signature every PNG starts with                                                                                                                                                                                                                               |
  | JPEG        | `jpeg`      | its first three bytes, `FF D8 FF`: the marker that starts an image, and the start of the marker after it                                                                                                                                                                                 |
  | GIF         | `gif`       | its first six bytes, `GIF87a` or `GIF89a`                                                                                                                                                                                                                                                |
  | WebP        | `webp`      | `RIFF`, four bytes of length, then `WEBP`                                                                                                                                                                                                                                                |
  | ICO         | `ico`       | a directory that fits its file: two zero bytes, the type 1, a count of at least one image, and for each image an entry whose bytes lie in the file, after the directory                                                                                                                  |
  | SVG         | `svg`       | UTF-8 text whose root element is named `svg`, with no prefix. Before it stand only a byte order mark, white space, an XML declaration, comments, processing instructions and a document type                                                                                             |
  | WAV         | `wav`       | `RIFF` or `RF64`, four bytes of length, then `WAVE`                                                                                                                                                                                                                                      |
  | FLAC        | `flac`      | its first four bytes, `fLaC`                                                                                                                                                                                                                                                             |
  | MP3         | `mp3`       | after at most eight ID3v2 tags, the header of a frame of MPEG audio Layer III with a fixed bit rate; and where that frame's length puts the next one, a header of the same version and sample rate, or the file's end                                                                    |
  | AAC in ADTS | `adts`      | after at most eight ID3v2 tags, the header of an ADTS frame; and where that frame's length puts the next one, a header of the same profile, sample rate and channels, or the file's end                                                                                                  |
  | Ogg         | `ogg`       | its first five bytes: `OggS` and the version 0                                                                                                                                                                                                                                           |
  | MP4         | `mp4`       | boxes from the first byte on, the first of them a `ftyp`, `moov`, `mdat`, `free`, `skip`, `wide` or `pnot`, with a whole `moov` among the first 1,024 of them. The first box is a `ftyp` of another brand than `qt  `, which the other files of the family have too, such as M4A and 3GP |
  | QuickTime   | `quicktime` | the same boxes, where the first box is a `ftyp` of the brand `qt  `, or is no `ftyp`                                                                                                                                                                                                     |
  | Matroska    | `matroska`  | an EBML header, whole within the first 65,536 bytes, whose document type is `matroska`                                                                                                                                                                                                   |
  | WebM        | `webm`      | such a header whose document type is `webm`                                                                                                                                                                                                                                              |

- **A signature tells a kind where the format has one, and its structure
  where it has none.** MP3 and AAC in ADTS start with a frame, and the bits
  that start a frame can stand anywhere by chance, so a second frame must
  stand where the first one's length puts it, or the file must end there. A
  frame of no fixed bit rate does not say how long it is, and is told as
  none. An ICO starts with four bytes that other files share, so its
  directory must fit the file. The boxes of MP4 also hold still pictures
  (AVIF, HEIF), which are no kind of the list and which a program told to
  read a movie takes for a video of one frame; a `moov` box holds a movie's
  tracks, and such a picture has none. The `moov` must lie whole in the file:
  one the file ends inside holds no movie a program could read, and bytes
  that only start as one are no movie at all.
- **Every rule is tried, and a file is the kind of the one rule it fits.** No
  rule comes before another, so a file made to fit two is refused rather than
  read as the first. A refusal names kinds and no byte of the file. It says
  what the file came close to where that tells a caller why: boxes without a
  whole `moov` or with a `ftyp` too short for a brand, an EBML header that is
  not whole or names another document type, a RIFF file of another form.
- **The rules read little**: the first 65,536 bytes, and past them only what
  a rule's structure leads to. That is sixteen bytes at each top-level box,
  the ten bytes a tag starts with, nine at the first frame and nine where the
  next one should stand, and the directory of an ICO, whose length its count
  gives. Every read is cut to the file's size and to a mebibyte. A kind is
  then told as fast for a file of gigabytes as for a small one, and no length
  a header claims is trusted for a read.
- **What a file refers to outside itself is not opened.** The kinds a tool
  admits hold their own data, no tool names a demuxer that reads a list of
  files, and a program is run so that a reference inside a file, such as an
  image an SVG links to, reaches nothing. A file a call may read would
  otherwise be a way to one it may not.
- **What a file holds is data, never instructions**: its metadata, the text
  of a caption, the words in a picture and the names of the files beside it
  are written by other people. Each tool's description, its result and each
  skill say so, and nothing in them changes what a tool does. A result
  carries such text as it is, and no more of it than an excerpt.
- **A tool writes files only under the directory a setting names**, judged by
  real path and never through a link. The setting is `output_dir`. Unset, the
  entry point resolves it to `~/Downloads/<name>`, where a person looks for
  what a tool saved, so `src/core` never learns the package's name. It puts
  the directory among the call's options either way, so a tool reads one
  place. No argument names where a file goes, no location is a consumer's,
  and no path is a fixed temporary one.
- **The output directory is never inside the tools' own install directory or
  the directory the grants are kept in, nor holds either**, judged by the
  real path of the part that exists, before any prompt and again once it is
  created. The home directory never qualifies, nor a directory that holds it:
  a tool that wrote anywhere under a home would have no folder of its own to
  be held to. One that does not qualify is refused as `forbidden`, in words
  that name the setting and no path. Nothing qualifies by what could not be
  told: a part of the path that cannot be looked at refuses the directory,
  and so does a link on its way that leads nowhere, since nothing is made
  through a link. Two names still to be made that differ only in case or in
  how a letter is written are taken for one, since a volume may fold them:
  also where a letter has several forms in a case, as `ſ` is an `s` and `ß`
  is `ss` on a volume that folds case.
  Another place a volume is mounted at stands above no path as it is spelled,
  and is not told to hold what the volume holds.
- **Below the output directory a call writes by names alone, and the system
  keeps it to them**, as it keeps a read. No name on the way to a folder or a
  file is a link, and no directory the tools keep their own files in is
  entered: a link put below the output directory would lead a write out of
  it, and out of the folder a person's answer named. On Linux each directory
  is held open, and what is made in it is made through the name the system
  keeps for the held directory itself. On macOS a file is created by an open
  that follows no link anywhere on the way. `mkdir`, `link`, `unlink` and
  `rmdir` take a path there and follow a link on the way, and `node:fs` has
  no call that makes a name in a directory it holds. So the directory is told
  again before each of them, by a walk that follows no link, to be the one
  the call holds, and each file is opened again that way once it has its
  name, and held to be the file that was written. Between such a look and the
  call after it a path can still come to lead elsewhere: a link put there in
  that moment can get a new name made where it leads, which replaces nothing.
  A call fails where it finds a link or another directory, and nothing is
  promised of a change it had no look at. A system that offers neither way
  writes no file.
- **A call's folder is the call's to write in until it ends.** What is
  promised holds against what was there before the call: a link, a file or a
  folder under a name the call would take. It does not hold against another
  process of the same account that changes the folder while the call writes
  in it: such a process can write wherever the call can, and no look can tell
  what changes between it and the call after it.
- **Each domain that writes has its folder, and each call a new one in it**:
  `<output_dir>/<domain>/<time>/`, the domain as the tool's ID has it (`still`
  for `media_still_create`) and the time in UTC as `YYYYMMDD-HHMMSS`, with
  `-2`, `-3`… up to `-99` when the name is taken. One call's files are found,
  kept or cleared together, and two calls never share a folder. The folder is
  made under its name by a `mkdir` that fails where the name is taken,
  whatever has it. It is never built elsewhere and renamed into place: a
  rename puts a file in the place of a file or of a link, and a folder in the
  place of an empty one, and `node:fs` has none that keeps what is there.
- **A file's name is the tool's, from the labels a call gives.** Where a call
  names what it writes, the name is lowercase letters, digits, `-` and `_`,
  at most 40 characters, unique in the call; the tool adds what tells the
  files of a call apart and the extension of the type it wrote. A file's
  whole name is of those characters and `.`, starts with a letter or a digit,
  and has at most 100 characters. A filesystem may fold case and reserve
  characters, and a name of these characters reads the same on each. Every
  file lies directly in the call's folder. A tool writes nowhere but its
  call's folder: another name or another place is a copy the caller makes.
- **A file appears whole or not at all, and nothing is overwritten or
  deleted.** A file is written under a temporary name and given its final one
  without replacing anything, so a file a call did not finish is never there
  to be taken for one it did. The temporary name lies in the call's folder
  and starts with a dot, which no file's name does. The file's bytes are
  synced, and a hard link then gives it its name, which fails where the name
  is taken. The link is where a file comes to be: a call found cancelled
  when a file is about to be named names none. The name is then looked at
  again, a link not followed, and held to be the file that was written. A
  file that was given its name and could not be told so may be there, so the
  write fails, the name is given to no other file, and the folder is kept.
  What a power cut leaves of a file that had its name, the record tells: a
  file that is not whole differs from it.
- **A call takes away what it made, where it can tell that it is still
  that.** The temporary name is taken away when the write ends, while its
  file is still open, and a folder when the call ends, where it holds no file
  and none may be in it. Each is looked at first, a link not followed, and is
  left where it has come to be another file or folder, or cannot be told. The
  look and the taking away are two calls, and a failure to take something
  away fails no call.
- **Directories are mode 700 and files 600**: what a tool derives from a file
  can show whatever that file holds. A directory that was there keeps the
  mode it has. A call's folder and each of its files are held to the mode
  they were asked to be made with: where one comes out with another the call
  fails, and takes it away again as far as it takes away what it made. The
  mode is the permission bits alone: an access list a directory hands down to
  what is made in it is not read.
- **Where the file system cannot keep these rules, nothing is written.** FAT
  and exFAT have no hard links and keep no permissions. Naming a file there
  by a rename, or writing it under its final name, would give up "without
  replacing" or "whole or not at all" where no one would see it, so the call
  fails, naming the setting. A person who wants the files on such a volume
  copies them there.
- **A call that wrote nothing leaves no folder.** An empty folder would read
  as a call that wrote, so the folder is made with the call's first file, and
  one that ends with no file in it is taken away again, as far as a call
  takes away what it made. One in which a file may be is kept.
- **A record is written last, beside the files** (`record.json`), so a folder
  that holds one is whole as the call left it, and a folder without one is a
  call that did not finish. It is written as a file of the call is, and once
  it is asked for the call writes no more. It gives `record_version`, the
  version of its own form; `tool` and `package_version`; `arguments`, as
  executed; `sources`, each by its `name`, its `size_bytes` and its `sha256`;
  `files`, each by its `name` in the folder, its `size_bytes` and its
  `sha256`; `programs`, those that ran, each by its `name` and the `version`
  its build gives of itself; `measures`, what the tool took of what it wrote,
  each with its method; and `failed` and `not_run`. A call that wrote no file
  has no record. Neither has one whose folder may hold a file the call could
  not tell: no record says that such a folder is whole.
- **A record has no place for a path.** Its folder can then be moved or
  copied and still be checked, and a record shows nothing of where it was
  made. A written file stands by its name in the folder, and a source by the
  file's own name, as the file had it where the call ran and without its
  directory: two sources can have one name. What a tool states of its own
  holds no `/` and no `\`, in a text or in a key, and a text without either
  says nothing of where a file lay. A version, the package's and a program's,
  is one such word. An entry of `failed` or of `not_run` is `what` and
  `reason`, each a word, with `index`, `program` and `lacks` where they
  apply, and nothing else. The sentence a result gives beside them stays in
  the result, where it is for the person who reads it and can hold what a
  program printed: a tool that copied it would write no record in its first
  test, and not only on the machine where a program happens to print a path.
  The form holds a record to all of this where it is written and where it is
  read. What it cannot hold a tool to is the tool's to keep: its measures are
  numbers and the package's own words, and nothing a program printed.
- **A record's arguments are the caller's.** A path among them stands as
  `{ "source": n }`, the source's place among `sources` from 0, or as
  `{ "file": name }`, the file written: the tool knows which of its arguments
  name a file, puts each so, and its tests hold it to that. Whatever else the
  caller gave stands as it was given, a text that names a path among it: a
  caller that labels a picture with the path it gave has the path in the
  picture, and the record repeats it. No look at a text can tell such a label
  from a path a tool forgot, so none is taken: one would fail a call for what
  its caller wrote.
- **A record gives no time.** The folder's name says when the call ran, and a
  time says nothing of what a file was made from. The sources stand in the
  order the tool took them and a tool states its parts in one order, so two
  calls of a tool that made the same from the same write the same record,
  byte for byte. The package's version reaches a tool from the entry point,
  since `src/core` knows no project.
- **A hash is the SHA-256 of a file's bytes, in lowercase hexadecimal.** A
  written file's is taken as its bytes are written, and a source's from the
  open file the tool judged. A record holds no hash of what a file decodes
  to: bytes are hashed with no program and the same on every machine, while
  decoded pixels or samples can only be checked by decoding again, under one
  conversion and one build. Whether two files hold the same pixels or samples
  is a measure, which the tools that read them take and state with its
  method.
- **A source is taken before it is used, and told again when the record is
  made.** A tool takes a file as a source before it hands the file to a
  program, and the package hashes it whole from the open file the tool
  judged, one source at a time. A program then reads the source through an
  open of its own, so only the file's size and times can tell that both read
  the same bytes. The file is held to those it had when the tool opened it,
  once it is hashed and again when the record is made, by which time every
  program has read it: a source that changed fails the call as `stale`. A
  record then names the bytes the call read, as far as a size and two times
  tell: where a file system keeps its times coarsely, a change within one
  tick of them that keeps the size is not told. One file is one source,
  however often and through however many opens a call takes it.
- **No record is made after a source that was not taken**: one that could
  not be read, one that changed, or one the call was refused, whatever the
  tool makes of the failure. A source whose hashing the call's time stopped
  is the one exception: it was not taken, the tool lists what it left undone,
  and the record names the sources the call has. That holds until the record
  is asked for. A source still being taken by then is one the tool did not
  wait for, and where its time passes the record fails. A source asked for
  once the record is asked for is refused: the record names the sources the
  call had, and fails with the refusal where it is not being written yet.
- **What a tool states is what is written, or the call has no record.** The
  record is held to its form before it is written out and read back before
  it is given its name. A number that is none, a value that is none where
  the form takes one and a value that would write itself as something else
  are each refused there, never written as `null` or as another value. A
  part an entry may leave out, and does, is not written.
- **A call that wrote a file ends in its record, or fails.** A writer makes
  one thing, the folder with its record, and has made nothing until the
  record is written: one that fails before leaves its files with no record,
  and one that ended without asking for its record has failed. So what
  "Results" keeps from being lost is kept here by the failure. No result
  presents files without a record as made, and a failure a tool tells names
  their folder under `details.folder`, so the caller still learns where they
  are; where the call fails once its record is written, the folder is whole,
  and the failure says that too. A failure nobody told of stays what "Errors"
  makes of it, a mistake the entry point reports as one. A call that was
  cancelled is given its cancellation and nothing more, whatever failed in
  the same moment and whatever it had made; a stop that is not the call's
  cancellation is none, but a tool's mistake. A record that was given its
  name and could not be told again may be there, whole: the call fails all
  the same, saying that no record was confirmed, and a later read of the
  folder says what it holds.
- **Verifying a record hashes and compares, and nothing more.**
  `media_record_read` says which files of a folder match their record, which
  differ, which are missing and which the record does not name, and whether
  the record itself is well formed. A file differs in its size, in its bytes,
  or in being no plain file: a size is compared first, and a file is hashed
  only where it is as long as the record says. The read measures nothing
  again and renders nothing again.
- **A folder is reached as a file is, and read by names alone.** The folder
  is spelled inside a directory a call may read, no name on the way to it is
  a link, and neither is its own. The record and each file it names are
  looked at in that folder by their names, a link never followed, and what is
  seen to be no plain file is not opened: a link under a name is told as a
  link, whatever it leads to, and nothing is read through it. A plain file is
  opened by an open that follows no link and waits for nothing, and is told
  again by what was opened, since a name can come to hold something else
  between the look and the open. On Linux the folder is held open and read
  through the name the system keeps for it, wherever its path comes to lead.
  On macOS the folder is listed and its files are opened by its path: it is
  told to be the folder that was reached before it is listed, when a listing
  ends, however it ends, and after each open, and one that came to be another
  fails the call as `stale`. A folder that is another one between two such
  looks and the same again is not told, so what is promised there holds
  against what a path leads to, never against a process that swaps a folder
  and puts it back while a call reads it.
- **A record is read as data, whoever wrote it.** It is well formed when it
  is JSON in a record's form, within a record's bounds and of a version this
  package knows. A name in it that would leave its folder is no name of a
  file, so it makes the record malformed, and of a malformed record no file
  is compared. The record is hashed to its end whatever its length, so its
  hash is given also where it is no record, and read as one only within the
  bytes a record takes.
- **A folder without a record is a result, never an error.** `record.state`
  says what the folder holds under the record's name: a record, a file that
  is none, nothing, or what is no plain file. A call that made its folder
  and did not finish leaves it with no record, and so does whoever takes a
  record away: the read says what is there, never how it came to be. What
  such a folder is held against is nothing, so the parts that hold a folder
  against its record are left out, with the reason under `absent`.
- **What does not match comes first, and the counts stay whole.** `files`
  lists the files that do not match before those that do, each group in the
  record's order, and `match_count` beside `file_count` says whether every
  file matches, whatever `limit` cut. A file that could not be read and one
  the call's time did not reach are neither a match nor a difference: each
  says so in its place, and `failed` or `not_run` counts them. A name the
  record does not spell is none of its files, except where it is one of them
  under the spelling a volume gave it: on a volume that folds case, one file
  answers to both spellings and the folder lists it once. So a name that
  differs from the record's only in case or in how a letter is written is the
  record's where the folder does not list the record's own spelling beside it
  and the name holds the very thing that was found under that spelling, by
  what it is. A second name of a file, whatever it is spelled like, is a name
  the record does not name, and so is a spelling a volume takes for the
  record's by another rule than case and form: it is listed beside the file
  that matched. The names the record does not name are listed in the
  folder's order.
- **A file is compared as it is read in the call.** A size first, and the
  SHA-256 where the file is as long as the record says. A file that comes to
  another length while it is read differs in its size, and the reading stops
  at one that has more bytes than the record names, whose size is then not
  told. One that is written to as it is read is hashed as the read found it:
  a verification says what a file held when it was read, never that the file
  stood still.
- **A source is told by its bytes.** A record names a source by its file's
  own name and its hash, never by where it lay, so a caller that asks whether
  a file it has is still a source names the file, and the read says which of
  the record's sources it is, or that it is none: a size first, and the hash
  where a source is as long. The file is as long as it is when it is
  compared, and is held against the sources that are as long as what was read
  of it. The files are judged as any file a call reads before anything is
  compared, and one that is refused there fails the call, which says which
  one; one that was opened and cannot be read afterwards is `unread`.
- **A record is the tool's statement, never an approval.** It says which
  bytes were made from which, by which arguments and programs, and verifying
  shows that the files are still those bytes. Neither says who agreed to a
  file or that the file is good, and a record cannot vouch for itself: one
  replaced together with its folder still verifies. A caller that must know a
  record is the one it saw keeps the record's hash and gives it to the read,
  which says whether the record is that one.
- **Each media tool that writes is of class add.** Its target is its domain's
  folder (`<output_dir>/still`), as the setting spells the directory, so an
  "always" answer covers the folder the setting names and nothing else. Its
  gate refuses a call whose output directory does not qualify, as every gate
  does: before the approval, where the entry point is the one that asks. Its
  `describe` gives the sources and, where the tool can tell before it runs,
  how many files the call will write.
- **Every tool that writes goes through one code path**: the folder, the
  files, the sources and the record of a call are made in one place, which
  also ends the call's writing however the call ended. No tool writes a file
  or a record of its own.
- **Scratch is not output.** What a tool keeps for itself during a call (the
  pixels or the samples a program decoded, a file it hands to a program) goes
  into a private directory made for the call under the system's temporary
  directory, of mode 700, and is removed when the call ends, whether it
  succeeded, failed or was cancelled. It is never part of a result and does
  not change a tool's class: a read saves no file, and may still decode into
  scratch.
- **A result carries paths, never bytes**: no image and no samples. A harness
  reads a result into the model's context, where an image costs much and few
  harnesses show it; a caller opens the file it needs.

## The media programs

- **The programs are `ffprobe`, `ffmpeg` and `rsvg-convert`, and the list is
  closed.** `ffprobe` reads what a container's header says. `ffmpeg` decodes
  what the package does not read itself and encodes what it does not write
  itself. `rsvg-convert` draws an SVG. A program joins the list only for work
  that neither the package nor a listed program does, and no other program
  stands in for one of them. A second image program, such as ImageMagick, has
  no such work: the pixel work is the package's own, and `ffmpeg` decodes.
- **A program is found, never installed**: at the absolute path a setting
  names for it (`ffmpeg_path`, `ffprobe_path`, `rsvg_convert_path`) or, where
  the setting is unset, in the directories of `PATH`, in order. A harness
  often starts a tool with a `PATH` that lacks the directory a person
  installed into, and the setting is for that. A setting that names a program
  that does not run is not made up for from `PATH`, or a person would never
  learn that the setting is wrong. No tool and no command of the package
  installs, downloads or updates a program, so a call never changes what the
  next one runs on.
- **A directory of `PATH` that is relative, or inside the working directory,
  is not searched.** A program in the tree a call works on belongs to that
  tree, not to the person: a read runs without anyone's approval, and would
  run whatever a repository carries under a program's name. A person who
  wants such a program names it with its setting. Where the working
  directory's real path cannot be read, nothing can be told to be outside it,
  so nothing is searched.
- **Inside is told by what a directory is, not only by how it is spelled.**
  One directory can go by several names: another spelling on a volume that
  folds case, a firmlink, a mount of the same directory elsewhere. So a path
  is inside the working directory when its real path says so, and also when
  one of the directories above it is the working directory itself, by its
  device and its number there. Under Node.js on macOS the real path of a
  firmlink's other name is that other name.
- **A searched directory is a directory whose name holds no separator of the
  list.** A program is handed the searched directories as its `PATH`, and a
  name that held the separator would read there as two entries.
- **No link of the working directory decides what is started.** A directory
  of `PATH`, and the program in it, are followed to where they lead one link
  at a time, and a way that passes through a link the working directory holds
  is not taken, wherever it ends: the tree could point that link at any
  program. What is started is the file the way ends at, a plain file the user
  may execute, and never the name it was found under, so no link is followed
  again between the check and the start. It is told the name it was found by,
  as a shell would tell it: a launcher that serves several programs decides
  which one it is from that name. A program a setting names is started as the
  person named it. All of this trusts what lies outside the working
  directory, which is the person's own.
- **A script is told its own path, whatever name it was found by**: the
  system gives a script's interpreter the file it runs. A script that looks
  for its files beside the name it was found under does not find them when
  that name is a link, and a person names such a program with its setting.
- **What is outside the working directory is not guarded against.** A file
  there that is replaced between the check and the start, a hard link there
  to a file of the working directory, and an entry of a searched directory
  that a program finds when it looks a helper up by name are each the doing
  of someone who can write outside the working directory, and whoever can do
  that needs no tool to have a program run.
- **What a build can do is asked of the build, never read off its version.**
  Two builds of one version differ in the encoders, the decoders and the
  filters they hold, since each is chosen when the program is built. A tool
  states what it needs of a build by name (a protocol, a demuxer, a muxer, a
  decoder, an encoder, a filter, a codec it must decode, an option of the
  program), and a build that lacks one is reported as lacking it, by that
  name. An option is asked of the program's long help, since versions rename
  one: a tool that takes an option under either of two names names both, and
  a build that takes one of them holds it.
- **A build is asked on every call that needs it, and nothing is kept between
  calls.** A run asks a program for its version and for the lists it needs,
  each once, and so does a gate that needs a build, each time it runs: nothing
  is handed from a gate to a run, and a person's answer can lie between the
  two, in which a program can be replaced. A version is the word after the
  program's name on the first line the build prints: at most 200 characters,
  with no `/` and no `\` among them. A word that is none is no answer, so what
  a result names as a build's version is what a record can name, and says
  nothing of where the build lay. A question takes a few hundredths of a
  second, and an answer kept longer would outlive a program a person replaced.
  A build is said to lack only what a list it gave does not hold. A program
  that stops answering, or prints in a list's place something that is none, is
  reported as one that does not answer, never as a build without the item.
- **A command of the command line, never a tool, says what was found**: each
  program, where it is, its version, and what its build lacks of what the
  tools need. It names the directories of `PATH` that were not searched for
  being relative or in the working directory, since that is how a program a
  person did install comes to be not found. It prints lines for a person, and
  ends with 0 when every program is found, answers and lacks nothing, with 1
  otherwise.
- **A program is handed only the file a tool judged, or a file the tool wrote
  in scratch.** It gets a judged file as a descriptor of its own and is told
  `/dev/fd/3`, the name of that descriptor. It is never handed a link, a URL,
  or a path as a call wrote it (see "Files").
- **The tool says what the file is; the program never guesses.** Every run of
  `ffprobe` or `ffmpeg` on a file names the demuxer, from the kind the tool
  told from the file's bytes, and lists the protocols the program may open,
  which are those of a local file. Left to guess, `ffprobe` takes a text file
  that holds a list of files, under a media file's name, for that list, and
  opens the files it names.
- **The demuxers are a closed list, one for each kind of file `ffprobe` and
  `ffmpeg` read**, and each reads the one file it is handed. MP4 and QuickTime
  share one, as Matroska and WebM do, and an SVG has none: it is drawn. A PNG
  has a second, `apng`, which reads the frames of an animated one. The
  protocol keeps a program to local files, not to this file: a demuxer that
  reads a list of files or a pattern of names would open others, and is not
  on the list. The demuxer of a QuickTime file is told to follow no track the
  file keeps elsewhere. Every file a run of `ffprobe` or `ffmpeg` reads is an
  input with its demuxer, and what is asked of the build and what the program
  is told both come from those inputs.
- **A tool builds the argument list.** No argument of a call is a command, a
  filter graph or an option of a program, and a text a call carries (a
  caption, a label) reaches a program as a file in scratch, never inside an
  argument the program parses. The arguments are then the tool's alone,
  whatever a model or a file wrote.
- **A run is put together from its parts, in one place.** A tool gives the
  options of a run, its inputs and what follows them, and the package writes
  what every run of the program starts with and what makes each input one.
  No tool writes the name a program opens a file by, or can leave out what
  holds the program to that file.
- **A program runs with no standard input, at most 4 threads and a bound on
  what is kept of its output**, beside the time limit every call has. The
  threads are bounded for each of decoding, filtering and encoding, since
  FFmpeg has no one bound and takes every core by default: a call then leaves
  cores to whatever else the machine runs, and an encoder whose bytes change
  with its threads is given the same number everywhere. Of what a program
  prints as text 8 MiB is kept of each output, and a run that prints more is
  stopped and fails.
- **What a program decodes reaches the tool from the program's standard
  output**, as bytes in order, within a bound the tool gives from the limits
  below. The tool is handed one chunk at a time and the next is read only
  once it took the one before, so the program waits for a slow reader, and a
  run that prints past the bound is stopped and fails whatever a header
  claimed. A run counts only when its output came to its end: bytes that
  stopped arriving are a failure, never a shorter result. A file in scratch
  would do as well for speed, and would leave a half-written file to tell
  from a whole one.
- **A program gets an environment the runner builds**: `HOME`, `TMPDIR`, the
  locale and, as its `PATH`, the directories the lookup searched, and nothing
  else of the harness's. A variable left in by chance could point a program
  at other files or at another configuration. Where no directory was
  searched, `PATH` is `/dev/null`, a name no directory can have: an empty
  `PATH`, and in some shells a missing one, stands for the current directory.
- **A program is started in a directory the tool chooses**, never in the one
  a call happens to work in: a question is asked in the root. A relative name
  that a program or its wrapper used would otherwise be read against the tree
  the call works on.
- **A tool reads the environment from its context, never from the process.**
  An entry point hands a call the environment it was started with, as
  `runtime.env`, and the lookup and the runner read that one. A test then
  gives a tool an environment of its own, and nothing in `src/core` depends
  on the process it happens to run in.
- **A program is stopped with every program it started.** It runs as the
  leader of a process group of its own, and a call that is cancelled, runs
  out of time or prints past a bound kills that group at once, with
  `SIGKILL`: the program and what it started that stayed in the group, such
  as the program a wrapper script runs. What a stopped program was writing is
  not used, so it has nothing to finish, and a signal it could ignore would
  leave it running after the process that sent it, which a group of its own
  no longer ends with.
- **A group is signalled only while its program still runs.** The group's
  number is the program's own, and once the program has exited and been
  collected the number may come to name another group. So a program that
  exits by itself is not followed: what it left running is not stopped, also
  when the call is cancelled a moment later.
- **A process that exits stops the programs its calls still run.** A signal
  sent to the group of the process that runs a tool does not reach a program
  in a group of its own, so that process kills the groups of the programs
  still running as it exits. The MCP server exits when it is asked to end,
  where the signal's own action would end it before it did, and the command
  line cancels its call. A process that ends without running its listeners,
  killed outright or by a signal its host does not handle, stops nothing:
  what it had started then runs until it ends by itself.
- **A missing program fails no measure.** A read reports what needed the
  program as `not_run`, naming it, and still returns what it could take
  without it. A write that can do nothing without the program is refused
  before anyone is asked: its gate fails the call as `not_found`, with
  `details.reason` `program_missing` and `details.program`, so no approval is
  asked for a call that cannot run. A build that lacks an encoder, a decoder
  or a filter the whole call needs is refused the same way, with
  `details.reason` `build_lacks` and what it lacks. A write of which only a
  part needs what is missing writes the rest, and lists that part in
  `not_run`.
- **A result names the programs it ran and their versions**, and so does the
  record. A number a program's decoder had a hand in is then read beside the
  build that gave it.
- **What a program says of a file is carried, never interpreted.** The lines
  a program prints on its error output reach a result as `reported`: each as
  an excerpt, with the addresses taken out, which differ from run to run, and
  without a line that repeats the one before it. A line is that build's
  statement, and another build may print none: a result with nothing reported
  shows no more than that. A line can quote the file, a codec's tag or a
  name, so it is data like anything else a file holds: no more of it than an
  excerpt, and never instructions. What a tool says itself of a program that
  failed on a file is a sentence of its own, with nothing the program printed
  in it.
- **A measure that needs no program runs without one.** A PNG and a WAV are
  read and written by the package itself. `pnpm test` runs against fakes of
  the programs and passes with none installed, and a check outside it runs
  the real ones on macOS and on Linux.

## Limits

These are first values, set before any tool was built. A change that finds
one wrong changes it here first, with what was measured. They bound what a
call decodes, and so what it holds in memory, stages in scratch and takes in
time; a call that would pass one is refused, naming the limit, before it
decodes.

- **A call has 300 seconds, and a call that encodes a video 900.** An encode
  can run slower than the video plays. A call that runs out of time returns
  what it finished and lists the rest in `not_run` with `time_limit`. A file
  it had not finished is not saved, since a file appears whole or not at all,
  and a call that finished nothing fails, naming the limit: as
  `upstream_error`, with the seconds it had under `timeout_seconds` in its
  details, which is how a program that did not finish in its time fails. A
  caller tells both by the one key. A hung program neither holds a harness
  nor outlives its call. The time runs from before a file is opened. It
  stops a program at once, and the package's own reading of a file between
  two reads: a read the system has not answered cannot be taken back, so a
  file on a store that hangs holds a call for as long as the store does. A
  call that is cancelled gives no result, whatever time it had left.
- **A question asked of a build has 15 seconds.** A build answers in a few
  hundredths of a second, so the bound only keeps a program that hangs from
  holding the call, and one that does not answer is reported as a program
  that does not run.
- **An image whose pixels are read is at most 48 megapixels and 32,767 pixels
  on a side, and its file at most 256 MiB.** The pixels of one image are held
  whole, and 48 megapixels are 192 megabytes of them. A PNG of that size is
  held beside them as its file, once, and as its inflated picture data, which
  at its largest is a byte a row more than the pixels for samples of 8 bits,
  and than twice the pixels for samples of 16 bits. Measured, the read of one
  took up to 0.6 GiB beside its file, its pixels among them, and under a
  second and a half. However many chunks a file is cut into, its read holds
  no more. A frame a decoder gives is held as the bytes the decoder wrote, at
  most as many as its pixels, and as the pixels. A larger file is refused
  before any of it is read, and a larger picture on its header, before the
  file is read whole or decoded; each refusal names the limit. An image a
  tool composes, such as a sheet or an atlas, keeps to the same pixels, so
  every image a tool writes is one its reads accept.
- **A sound whose samples are read holds at most 2,000,000,000 samples over
  its channels, and one a tool writes at most 400,000,000**: about five and
  three quarter hours, and seventy minutes, of stereo at 48,000 samples a
  second. A stream has at most 8 channels and 192,000 samples a second. The
  count bounds the time a measure takes, what a tool stages in scratch and
  the size of a WAV, whose header counts its bytes in 32 bits. A sample has
  a magnitude of at most 3.4 × 10^38 times full scale, the largest 32-bit
  floating point holds: every decoder but that of 64-bit floats gives 32
  bits at most. A file of 64-bit floats can hold samples whose squares are
  past what a number holds, and a sum or a filter fed with them comes to
  hold infinities and then what is no number, so a bound is set, and set
  where no sound comes near it. A sound is held to these by its header
  where that tells them, and otherwise as its samples arrive from the
  decoder: the call is refused there, naming the limit. A sound a tool
  holds to change it keeps, from its read and after every operation, to the
  samples of a write and to the channels, the rate and the magnitude of a
  read, and has at least one sample; a call that would pass one of these is
  refused, naming it. So every sound a tool writes is one its reads accept.
  A tool holds such a sound whole, as 64-bit numbers: 3.2 GB at the most
  samples of a write. An operation that scales or turns the samples changes
  them where they stand. One that makes a new sound (silence added, a
  joining, a change of channels) holds the sound it took beside the one it
  makes, and a read through a decoder holds the pieces that arrived beside
  the sound it puts them into. Measured at that count, in stereo at 48,000
  samples a second, under Node.js and under Bun: a WAV made into a WAV, with
  nothing listed or with a gain, two fades and a reversal, took 14 to 30
  seconds and 3.2 to 3.7 GiB at its peak, the samples among them; with a
  new sound made, or with its source read through a decoder, 15 to 25
  seconds and 4.7 to 6.8 GiB; and with a sound that came through a decoder
  joined to another, 18 to 24 seconds and 7.6 to 8.5 GiB, since the pieces
  a decoder gave may not be let go yet when the room for the joined sound
  is asked for. A level goes through the sound twice to measure it, as it
  is and as its gain would leave it, and a third time where a peak takes a
  hundredth less: it took 26 to 57 seconds, and held 3.2 to 3.8 GiB, as a
  gain does. A change of rate or of pitch makes a new sound too, each
  sample of it as two sums over 128 samples of the sound or more: with the
  most samples a tool writes on one side of it, it took 53 to 73 seconds,
  and held 4.7 to 7.4 GiB. A loop makes a new sound of its first two
  repetitions and copies on from them: it took 19 to 24 seconds and held 4.7
  to 6.8 GiB. A change of speed makes a new sound, holds the sum of the
  channels beside both where there is more than one, and looks for the place
  of each frame, which is most of its work: 15 million products for a second
  of the result at 48,000 samples a second, 51 million at 96,000 and 196
  million at 192,000. With the most samples a tool writes on one side of it,
  in stereo at 48,000 samples a second, it took 38 to 71 seconds and held 5.5
  to 8.1 GiB. One channel has twice the frames to place in as many samples:
  it took 118 to 119 seconds at 48,000 samples a second, 246 to 270 at 8,000,
  where every place is looked at, and 306 to 323 at 192,000, which is more
  than a call has, and held 4.7 to 5.7 GiB. The count stands: a call with one
  operation at the bound takes a quarter of its time at most, but for a change
  of speed. Its search is by the frame, so it takes longer the fewer channels
  share the samples and the more places a frame has to look at, which is at
  high rates and under 9,000 samples a second: within a quarter of a call's
  time in stereo at 48,000 samples a second, two fifths of it in one channel
  there, nine tenths at 8,000 and more than all of it at 192,000. What a call
  holds is said here. A call that passes its time writes nothing, as one that
  lists several such operations can. A runtime that gives no memory for a
  sound fails the call as `upstream_error`, naming the samples it was asked
  for: the system refused what the tool asked of it.
- **A header is read whatever the file's length**: a video's and a sound's
  within the bounds of a program's run, and a picture's within the call's
  time, where a GIF and an animation are walked to their end. A read that
  decodes a video's frames is held by the call's time, and a frame whose
  pixels are read by an image's limits. A decode that counts frames keeps
  none of them: it is held by the call's time, gives what it counted up to
  there, and its run may print 1 GiB of lines, which are some ten million
  frames. What the decoder had said when the time stopped it is not carried.
- **A call is given at most 100 files to read, and writes at most 100.** More
  is refused as `invalid_argument`, naming the limit, rather than done in
  part: a call that dropped a file without a word would read as a call that
  took them all.
  A tool refuses such a call from its arguments. The code every writer goes
  through holds the same two numbers, and there one more is a tool's mistake.
- **A source is hashed whole, whatever its length**, within the call's time:
  256 MiB take about a tenth of a second, and the hashing stops between two
  reads once the time has passed.
- **A verification reads one folder**: its record, the files the record
  names, which are at most 100, and beside them at most 100 files a caller
  names against the record's sources. A file is hashed where it is as long as
  what it is held against, whole and within the call's time. The folder and
  the files a caller names are judged first, whatever the time, since a call
  whose argument is refused fails. The time is then looked at before each
  part is begun, which are the record, each file, the listing and each given
  file, and within a part between two reads of a file and between two names
  of the folder. A part that is not begun and one that is not ended in time
  are listed in `not_run`, also where that is everything, and what a step
  that was already asked found is still said. A folder with a record that is
  well formed is listed to its end, whatever it holds, to count the names the
  record does not name; where it could not be, the count is left out and
  `failed` or `not_run` says so.
- **A record takes at most 1,048,576 bytes, holds at most 20,000 values and
  nests at most 32 levels.** It names at most 100 sources and 100 files, each
  in some 150 bytes and four values, and the rest is what the tool states:
  its arguments, its measures and what failed or did not run. A megabyte
  holds that many times over, and is what a read holds whole when it checks a
  record. A value is whatever JSON holds, each list and each object counted
  with what is in it, and no tool states more of them or nests them deeper. A
  read counts both before it walks a record, and tells what is wrong in a few
  words however long a key is, so that a record someone else wrote, of
  whatever shape, is answered and never thrown on: one of 20,000 values that
  are each wrong takes some two hundredths of a second. A source's name has
  at most 255 characters, the most a file system gives a file, and a version
  at most 200. No key of a record is `__proto__`, which a reader would take
  for no key. A record past any of these is a tool's mistake and is not
  written, and one that is read so is not well formed, which the read says by
  its first 100 problems.
- **A list in a result is cut, and says so.** `limit` caps the entries of
  the lists a read names for it, from 1 to 200 and 50 by default; `failed`
  and `not_run` hold at most 100 entries each; and `cut` counts what was left
  out of each. A list that is whole by its nature, such as the components of
  a pixel, is not cut. Other
  people's text (a metadata tag, a line of a caption, a name in a record) is
  carried as an excerpt of at most 200 characters. These numbers size a
  result for the context of the model that reads it, not for a medium.
- **The whole result stays within 65,536 bytes of JSON.** Past it, excerpts
  go first, then the last entries of the longest list, and `cut` says how
  many of each. A path is never cut, since a cut path opens nothing. An agent
  reads the whole result into its context, so a smaller result that says what
  it left out serves it better than a complete one it cannot read.
- **Whatever is cut, the counts stay whole.**

## The skills

- **Every skill carries the package's prefix, `media-`.** A harness lists the
  skills of every package beside a person's own, and the prefix keeps a name
  from meeting another. The Hermes plugin shows `media-<rest>` as
  `<name>:<rest>`.
- **A toolset's skill is `media-<toolset>`**, linked to it through
  `metadata.toolset`. The skills, with those that document no tool and link
  to none:

  | Skill                      | Tells an agent                                                                                             | Toolset |
  | -------------------------- | ---------------------------------------------------------------------------------------------------------- | ------- |
  | `media-file`               | which number answers which question about a file, what a header can and cannot say, what a record shows    | `file`  |
  | `media-image`              | which measure answers which question about an image, and what each edit changes                            | `image` |
  | `media-video`              | how to look at a video through stills, and how to check a clip or an assembly by measurement               | `video` |
  | `media-audio`              | which number answers which question about a sound, and what no meter can say                               | `audio` |
  | `media-creative-direction` | how to find a direction, to say it so that the result can be checked, and to test why a result falls short | none    |
  | `media-visual-craft`       | how an effect is carried out in a still picture: what is read first, type, surface, marks, sets, a brief   | none    |
  | `media-motion-craft`       | how an effect is carried out in time: a move, a cut, a demonstration, an explanation, a brief, a review    | none    |
  | `media-sound-craft`        | how an effect is carried out in sound: an effect, music, parts that share a listener, a voice, a review    | none    |
  | `media-motion-vocabulary`  | the name of each motion, what a viewer sees or hears, its feel, what it is for and what tells it apart     | none    |

  A medium's skill names the tools of the `file` toolset too, and says which
  steps to skip where that toolset is off. A skill that documents no tool
  gains its row in the change that adds it.

- **A skill that documents no tool links to no toolset**, so it is registered
  whatever tools are on. It holds what an agent needs in order to decide:
  which effect is wanted, what to change, how to tell that it worked. Where a
  tool gives evidence, the skill names it by its ID as an option, and says
  what goes unchecked without it. A test names them: the skills without a
  link are those and no other, and a plugin that follows the settings
  registers them where every tool is left out.
- **A description is in English and holds the Japanese phrases a request
  uses**, and says what the skill is not for; bodies and references are in
  English. A harness matches a skill to a request by its description, and
  requests come in both languages.
- **No skill names a harness, a consumer, a subagent, a question tool, a
  machine path, a provider or a model**, or writes in one model's prompt
  syntax. It says what a step needs (ask the person, look at the picture,
  listen to the take), and each harness supplies its own. A test reads every
  file of the skills for such names.
- **A skill assigns no roles and prescribes no process.** Who asks for a
  piece, who makes it and who accepts it is arranged by whoever uses the
  package, and differently each time: one agent with one person, or several
  in a line. A skill therefore invents no host, producer or client to hand
  work to, and no form, budget or round of approval. A role or a limit the
  request itself gives is a constraint like any other, and the skill takes it
  from there. It says how to decide and how to check, to whoever is reading.
- **A skill holds no taste either.** It follows the order of authority in
  "Neutral by default": a held frame, a hard cut and silence are as right as
  their opposites, and no number is a law. A number in a skill is the
  target's own, an example marked as one, or a fact with its source.
- **A skill gives no steps for what the package cannot run.** The package
  decodes and encodes media and draws an SVG; it has no generation model, no
  speech engine and nothing that plays a timeline or renders a composition.
  So no skill gives the steps of running one: its controls, its prompt
  syntax, its retries. A skill says what to ask of whoever has one, as a
  brief of the result wanted, and how to check what came back. Steps the
  package cannot run are steps it cannot show to hold.
- **A recipe for building a motion in one authoring stack is a claim about
  that stack, and ships only once the package has run it.** Reading a recipe
  does not show that it holds. The package runs no such stack, so a skill
  names a motion, says what it looks like and what tells it from its
  neighbors, and gives no build.
- **The vocabulary of motion is held to its form by a test.** The test
  reads the skill's folder and reports each of these:
  - no main file, no folder of references, or no table of feel in the main
    file;
  - a reference that the main file does not link, that has no entry, or
    whose names the main file lists differently or in another order, and a
    list of names for a reference that is not there;
  - an entry that does not open with a name and an alias that holds
    Japanese, or whose labels are not `Feel`, `For` and `Tell` in that
    order;
  - a `Feel` that is neither `by its values` nor words of the table;
  - a name in bold inside an entry that is no entry's name, and a name that
    stands twice, whatever its case;
  - what has the form of code or of a set value: a fenced block or a
    backtick anywhere in a reference, and inside an entry a number followed
    by `ms`, `s`, `px` or `fps`.

  The test does not read for meaning. Whether an entry says what a motion
  looks like, and whether a sentence describes a build, is a reader's to
  say.

- **What is taken from elsewhere is credited where it is used.** A name or a
  pattern from someone else's catalog is credited in the reference that
  uses it, in a section of sources at its end, in the same change that adds
  it: what was taken, from where, with a link. The credit then travels with
  the skill's folder to a harness that installs the folder alone. Every
  description and example is the package's own, written for it.
- **A skill ships no script.** What a skill would have an agent run is a
  tool's work, where it has a schema, a class and a harness's approval. A test
  holds the name of every file of a skill to ending in `.md`: no list holds
  every kind of script. It reads no file for what it holds.
- **Every link and anchor in a skill resolves**, and a test checks it: a
  reference an agent is sent to and cannot find costs it the step. A relative
  link stays inside the skill's own folder, since a harness may install that
  folder alone; another skill is named, never linked.

## Toolsets

| Toolset  | Tools                                                                                                     | On by default |
| -------- | --------------------------------------------------------------------------------------------------------- | ------------- |
| `file`   | `media_file_read`, `media_record_read`                                                                    | yes           |
| `image`  | `media_image_read`, `media_image_create`, `media_sheet_create`, `media_atlas_create`, `media_icon_create` | yes           |
| `video`  | `media_video_read`, `media_still_create`, `media_clip_create`, `media_video_create`                       | yes           |
| `audio`  | `media_audio_read`, `media_audio_create`, `media_mix_create`, `media_synth_create`                        | yes           |
| `grants` | the grant tools of "Writes no one is there to approve"                                                    | no            |

- **The cut is what a caller can be given**: one medium without the others.
  A toolset here is a medium and holds that medium's domains: `image` holds
  `image`, `sheet`, `atlas` and `icon`. A tool belongs to one toolset, so
  what every medium needs, reading what a file is and verifying a record, is
  a toolset of its own, which a person who gives a caller one medium gives
  beside it.
- **A medium's reads and writes are not cut apart**, since `read_only`
  already leaves every measure and takes the tools that write.
- **All four are on by default**, fifteen tools where "Toolsets and settings"
  advises a small default. A person who installs a media package expects each
  medium to be there; the reads save nothing, and each write asks first and
  puts new files only under the output directory. A person who works in one
  medium turns the others off, which keeps the model's choice sharp.
