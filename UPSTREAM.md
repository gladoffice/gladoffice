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
| zip-gate     | `6f20ab6380`    | 6             |
| font-metrics | `6f20ab6380`    | 14            |
| html2docx    | `6f20ab6380`    | 229           |
| file-parse   | `6f20ab6380`    | 8             |
| pdf2docx     | `6f20ab6380`    | 136           |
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
commit; a rebase, a squash or a cherry-pick loses it.** If that happened, run `update` with the
commit in the table above again (`init` if the engine has no vendor commit left).

## Update an engine

In a worktree of its own, with nothing uncommitted. One engine at a time, in the order of the
table; pptx-engine, pptx-ops and pptx-render belong together.

```bash
git remote add upstream https://github.com/genspark-ai/genoffice   # once in a new clone
git fetch upstream
git log --oneline <commit in the table>..upstream/main -- packages/<engine>   # what is new
node tools/upstream.mjs update <engine> <new upstream commit>
```

The command takes only a commit of `upstream/main` that is newer than the last one. It writes the
vendor commit, merges it and prints the conflict places. Then:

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

### zip-gate

- `src/index.ts`: `verifiedSize` is exported, for our gate. The package's entry is
  `src/glad/index.ts`: it reads the directory as JSZip does, ZIP64 included, refuses layouts that
  two readers could take differently, and has our lower limits (docs/spec/quality.md, Malformed
  files). Tests: `tests/glad/`.

### font-metrics

- `tests/font-covering.test.ts`: a noncharacter in place of U+0378, which GNU Unifont on GitHub's
  Ubuntu maps.
- `tests/woff2.test.ts`: our name of the Korean subset; we have no Thai one.

### html2docx

- `src/drivers/electron.ts`: left out, as nothing here runs it and it needs Electron's types.
- `src/generate.ts`, `src/generate/page-settings.ts`, `src/generate/table-renderers.ts`: bytes
  without Node's Buffer, zlib and process, as we convert in a browser
  (`tests/glad/png.test.ts`, e2e/web/code.spec.ts).

### file-parse

- `src/docx.ts`: one call before the scan. `src/glad/other-text.ts` writes equations, symbols, form
  dropdowns and check boxes, WordArt, note numbers, chart titles and SmartArt into the parts as
  `w:t`, as the AI panel reads Word attachments with it
  (`packages/ai-web/src/agent-attachments-office.ts`). Test: `tests/glad/other-text.test.ts`.
- `package.json`: the two packages it uses for them, i18n (note numbers) and math-latex.
- `tests/docx-text-light.test.ts`: a Wingdings symbol reads as the sign it shows, not as its
  private-use code.

### pdf2docx

- `src/pipeline.ts`: `readIrDocument` runs the page loop over any reader of pages, and
  `graphicsGuard` can be off: the Design export (docs/spec/design-docx-export.md). Test:
  `tests/glad/convert-pages.test.ts`.
- `src/analyze/blocks.ts`, `src/analyze/chars.ts`: the Design export's own paragraphs. Test:
  `tests/glad/names-and-bullets.test.ts`.
- `src/rebuild/index.ts`: a picture pinned behind the text can leave the margins alone, and a
  numbered list goes on counting over a page break. Tests: `tests/glad/margins.test.ts`,
  `tests/glad/list-over-pages.test.ts`.
- `src/analyze/furniture.ts`, `src/analyze/footnotes.ts`: a repeated line leaves the page only when
  the header or footer carries it; a two-page document has headers too. Tests:
  `tests/glad/furniture.test.ts`, and `tests/furniture.test.ts`, where upstream expects one copy
  to stay.
- `src/analyze/vector.ts`: a watermark over the text is not rasterized with it. Test:
  `tests/glad/watermark.test.ts`.
- `src/analyze/lists.ts`, `src/extract/fontname.ts`: the symbol-font bullets, and `SimSun,Bold`, as
  Word writes them. Test: `tests/glad/names-and-bullets.test.ts`.
- `src/rebuild-pptx/rebuild.ts`: a fill painted twice is one shape. Test: `tests/glad/fills.test.ts`.
- `tests/canvas-rebuild.test.ts`, `tests/links.test.ts`, `tests/rebuild.test.ts`: a saved `<w:p>` has a
  `w14:paraId`, which is our docx-engine's.
- Given up: our wording of the note on repeated headers; upstream's says the same.
