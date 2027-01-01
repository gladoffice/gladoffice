<!-- SPDX-License-Identifier: Apache-2.0 -->

# Feature coverage map

Owner decision, 2026-11-17: every user-facing command has an automated test that checks its
**result**, not only that a click did not throw. This page holds the rule, the map's format and
its guard; the map itself is `docs/testing/coverage/<area>.json`.

## The rule

- A **command** is anything a user can do: a menu or context-menu item, a toolbar, ribbon or
  palette button, a keyboard shortcut, a dialog action, an AI operation in an op catalogue, a
  File-menu entry, and the Home and shell actions (new, open, convert, batch convert, settings,
  language, theme, tabs).
- A test **covers** a command when it runs the command (or the function the command calls,
  with the same arguments) and asserts its effect: the document or model state, the exported
  bytes, the rendered output, or that undo restores the state before. A test that only clicks
  and checks for no error does not count.
- Use the cheapest test that proves the effect: a unit or integration test on the command or
  op layer first (the `*_apply` op catalogues and the editors' headless stores), an E2E spec
  only where the effect lives in the UI.
- E2E specs for long-tail commands are named `*.nightly.spec.ts`: the push set leaves them out
  and the release suites' full set runs them (`e2e/web/ci-specs.ts`), so the push tier stays within its
  time budget.
- A test that exposes a bug: fix the bug when the fix is small and clearly correct; otherwise
  mark the test `fixme` (`test.fixme` / `it.todo` with the failing body kept) with a TODO.md
  line, and list the entry as `partial` with a note naming the bug. Never weaken a test to
  make it pass.
- A new command lands with its map entry and its test (`bun run check:coverage-map`).

## The map

One JSON file per area: a kind (`docs`, `sheets`, `pdf`, …), a shared editor (`artboard` for
Design, Slides, Website & App and Video), or a shared surface (`shell`).

The style site, the Help site and the developer docs (`apps/styles-site`) are not in the map
(owner decision, 2026-11-30): they are static content sites, not the app, and their own tests
(`apps/styles-site/tests`: build, links, SEO, i18n, the Help content and the docs) cover them.

```json
{
  "area": "docs",
  "strict": false,
  "sources": [
    {
      "id": "context-menu",
      "files": ["apps/docs/src/renderer/context-menu-model.ts"],
      "pattern": "id: '([a-z][\\w.-]*)'",
      "prefix": "context."
    }
  ],
  "commands": [
    {
      "id": "context.copy",
      "label": "Copy",
      "surface": "context-menu",
      "defined": "apps/docs/src/renderer/context-menu-model.ts",
      "tests": ["apps/docs/tests/context-menu.test.ts › copy puts the selection on the clipboard"],
      "status": "covered"
    }
  ]
}
```

- `area` is the file name. `strict: true` makes a `missing` entry fail in this area (set it
  once the area is filled).
- `sources` find the command ids in the code: `files` (paths or globs from the repository
  root), `pattern` (a regular expression; its first capture group or group `id` is the id),
  optional `flags`, `prefix` (prepended to each id) and `min` (the least number of ids it must
  find, default 1). A source covers one registry: a palette, a ribbon model, a menu list, a
  shortcut table, an op catalogue. A component whose buttons have no label key to match (a
  ternary or attribute label, an icon) gets a source on what its controls carry instead: a
  `data-command` or other `data-` attribute, a class, or its handlers' names
  (`onclick={addShape}`, `onclick={() => arrange(…)}`; the Fly-through panels in
  `artboard.json`), one source per file with its own prefix, so a new control in that file
  needs its entry.
- `commands` holds one entry per command:
  - `id`: stable, `<surface>.<name>`, unique in the area;
  - `label`: the label's i18n key (its English source string), when it has one;
  - `surface`: menu, toolbar, ribbon, palette, context-menu, shortcut, dialog, ai-op, file,
    home, tab, settings, …;
  - `defined`: the file (and line, if it helps) that defines it;
  - `tests`: test references, `path` or `path › test name`, the name a substring of the test's
    title in that file;
  - `status`: `covered` (a test checks the result), `partial` (some of the result, or only
    one of several modes; a `note` says what is left), `missing` (no such test yet) or
    `exempt` (nothing to check beyond what another entry covers, or the effect leaves the
    app, such as opening an outside link; a `note` says why, and it is used sparingly);
  - `manual: true` for a command no source can find (a hand-written button in a Svelte
    component, say); prefer a source.
  - `note`: free text.

## The guard

`bun run check:coverage-map` (`tools/check-coverage-map.mjs`) fails when a source matches
nothing, an id found in the code has no entry, an entry is no longer found by a source (and is
not `manual`), an id is listed twice, a `covered` or `partial` entry lists no test, a `partial`
or `exempt` entry has no note, a listed test file does not exist, no test in it that runs
(not `.skip`, `.fixme` or `.todo`) has the listed name in its title, or the counts
below are out of date (`node tools/check-coverage-map.mjs --summary` rewrites them). A
`missing` entry fails: every area is `strict`, and `MISSING_FAILS` is on since 2026-11-17, when the
last area was filled.
`node tools/check-coverage-map.mjs --list <area> [status]` prints an area's commands.

The guard runs in the push tier's checks.

## Counts

<!-- coverage-counts:begin -->

| Area      | Commands |  Covered | Partial | Missing |  Exempt |
| --------- | -------: | -------: | ------: | ------: | ------: |
| ai-design |      270 |      270 |       0 |       0 |       0 |
| artboard  |      778 |      724 |       3 |       0 |      51 |
| audio     |      145 |      145 |       0 |       0 |       0 |
| cli       |      202 |      189 |       0 |       0 |      13 |
| code      |       42 |       42 |       0 |       0 |       0 |
| docs      |      696 |      672 |       1 |       0 |      23 |
| image     |      415 |      413 |       0 |       0 |       2 |
| music     |      270 |      264 |       0 |       0 |       6 |
| pdf       |      489 |      438 |       1 |       0 |      50 |
| scene3d   |      265 |      260 |       0 |       0 |       5 |
| sheets    |      496 |      474 |       0 |       0 |      22 |
| shell     |      306 |      303 |       0 |       0 |       3 |
| slides    |      494 |      494 |       0 |       0 |       0 |
| svg       |      309 |      309 |       0 |       0 |       0 |
| video     |      150 |      150 |       0 |       0 |       0 |
| viewers   |      171 |      169 |       0 |       0 |       2 |
| **All**   | **5498** | **5316** |   **5** |   **0** | **177** |

<!-- coverage-counts:end -->
