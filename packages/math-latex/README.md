<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/math-latex

Equations for every editor: LaTeX → OMML (Word's math), OMML → LaTeX and OMML → MathML Core
that the browser draws. Docs, Slides, Sheets, the AI ops, the CLI and the Markdown converter
use it; `@gladoffice/docx-engine/math` re-exports it. No third-party math library.

## Public API

Two entries: `.` (`src/index.ts`) reads OMML; `./parse` (`src/parse.ts`) is the LaTeX parser,
kept apart so that showing equations never loads it (Docs loads it after opening).

- `latexToOmml(latex)`: the children of `<m:oMath>`; throws `LatexError` (`code`, `detail`,
  `pos`) for LaTeX it cannot read. Takes off pasted `$…$`, `$$…$$`, `\(…\)`, `\[…\]`.
- `ommlToLatex(xml)`: one `<m:oMath>` as LaTeX that reads back into the same formula; null
  for no formula or more than one.
- `ommlToMathML(xml)`: one `<math display="block">` per `<m:oMath>` (Docs switches inline
  ones to `display="inline"`).
- `latexToMathML(latex)`: a dialog preview: `{ mathml }`, `{ error }` or null for nothing
  typed.
- `ommlFragmentsOf(xml)`, `LatexError`, `LatexErrorCode`.

The editors say a `LatexError` in the UI language with `@gladoffice/ui/svelte/latex-error`.

## Layout

- `src/symbols.ts`: the vocabulary (symbols, functions, big operators, accents,
  delimiters, environments, fonts, spaces).
- `src/latex-parser.ts`: LaTeX → formula tree; `src/ast.ts`: the tree and its OMML writer.
- `src/omml-tree.ts`: OMML read into elements; `src/omml-to-latex.ts`, `src/omml-to-mathml.ts`.
- `src/alphabets.ts`: Unicode math letters (𝐯, ℝ, 𝒜) for OMML fonts, both ways.
- `tests/corpus.ts`: about 290 real-world formulas; `tests/measure.ts` the three measures.

## Test

- `bun run --filter @gladoffice/math-latex test` and `… typecheck`.
- `MATH_CORPUS_REPORT=1` prints the corpus summary and any failure.

## Rules

- Apache-2.0, environment-free (no DOM): the CLI and the npm packages run it in Node
  (`bun run check:core-env`).
- New LaTeX goes into `src/symbols.ts` or the parser with a corpus case, and must read back
  the same through `ommlToLatex`.

Spec: [docs/spec/equations.md](../../docs/spec/equations.md).
