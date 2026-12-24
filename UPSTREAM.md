<!-- SPDX-License-Identifier: Apache-2.0 -->

# Upstream provenance

Source repository: https://github.com/genspark-ai/genoffice
Branch: main
Commit: 2490e20db8a9e89feb95a6914211c9aad3b34a2b
Cloned: 2026-10-07 UTC
Remote `upstream` preserves original history; target `origin` is https://github.com/gladoffice/gladoffice.
Upstream source is Apache-2.0 except separately licensed third-party assets and excluded enterprise source. New GladOffice code is Apache-2.0 too. Original legal notices are retained.

The commit above is the clone. The engine packages have moved on since; each has its own commit:

| engine       | upstream commit | changed lines |
| ------------ | --------------- | ------------- |
| zip-gate     | `2490e20db8`    | open          |
| font-metrics | `2490e20db8`    | open          |
| html2docx    | `2490e20db8`    | open          |
| file-parse   | `2490e20db8`    | open          |
| pdf2docx     | `2490e20db8`    | open          |
| pptx-engine  | `2490e20db8`    | open          |
| pptx-ops     | `2490e20db8`    | open          |
| pptx-render  | `2490e20db8`    | open          |
| xlsx-gateway | `2490e20db8`    | open          |
| docx-engine  | `2490e20db8`    | open          |

"Changed lines" counts the lines added and removed in files that upstream has too, tests
included. `bun run check:upstream` fails when an engine has more than its number, or when a
changed file is not listed below. `open`: the engine is not split yet, so it is only reported.

## Where a change of ours goes

The first that fits:

1. Upstream does the same now: take theirs, delete ours.
2. Our code only calls the engine: a GladOffice package.
3. The engine calls our code: a file of ours in the engine's folder, `src/glad/<name>.ts`, with one
   import and one call in upstream's file. Upstream never has that folder, so it cannot conflict. A
   package of its own would make a dependency cycle.
4. Only then an edit in upstream's lines, listed under "Our changes".

Upstream's text never moves to another file: a later fix to it would not be offered, and nothing
would say so.

## How an update works

Each engine has a line of vendor commits: upstream's package alone at one commit, after a few
mechanical rules (`vendorText` in `tools/upstream.mjs`: the package scope, our type checker and
TypeScript version, the `Buffer` import where the code runs in a browser, a temp folder for the
tests, and the notice in a file the rules changed). They are parents of our own commits, so git
merges from the right base in any full clone. **Merge a branch that holds one with a merge
commit; a rebase, a squash or a cherry-pick loses it.** If that happened, run `init` with the
commit in the table above.

## Update an engine

In a worktree of its own, with nothing uncommitted. One engine at a time, in the order of the
table; pptx-engine, pptx-ops and pptx-render belong together.

```bash
git fetch upstream
git log --oneline <commit in the table>..upstream/main -- packages/<engine>   # what is new
node tools/upstream.mjs update <engine> <new upstream commit>
```

The command writes the vendor commit, merges it and prints the conflict places. Then:

1. Resolve them: read why each side changed the line, and use the order above.
2. `bun install --lockfile-only` if a `package.json` changed; check a new dependency's licence and
   add it to NOTICE.md.
3. `bun run --filter @gladoffice/<engine> typecheck`, the same for the packages and apps that
   import it, and their tests.
4. Set the engine's commit and changed lines in the table, and correct its list below.
   `bun run check:upstream` prints the number.
5. `bun run check:licence-headers`, then `git commit` (the merge message is ready).

To give up: `git merge --abort`.

## Our changes

Per engine: file, why, and the test that fails without it.
