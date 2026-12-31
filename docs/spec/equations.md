<!-- SPDX-License-Identifier: Apache-2.0 -->

# Equations: LaTeX, OMML and MathML

One converter package, `packages/math-latex` (`@gladoffice/math-latex`, Apache-2.0), turns LaTeX into
Word's OMML, OMML back into LaTeX, and OMML into MathML Core that the browser draws. Docs,
Slides, Sheets, the AI ops, the CLI and the Markdown converter all go through it; the
upstream engine `docx-engine` re-exports it from `math.ts` (owner request, 2026-11-26).
The LaTeX parser is its own entry (`@gladoffice/math-latex/parse`): Docs starts loading it
right after the editor opens, so its first open only carries the OMML readers;
AutoCorrect waits for it, and a Markdown import, an AI tool call with a formula and the CLI
await it.
No third-party math library (KaTeX, MathJax, temml) takes part. (Markdown previews that
are not Word equations, Code & Text's and the CLI's Markdown → HTML, keep their KaTeX.)

## 1. The LaTeX subset

The parser reads the LaTeX people type in textbooks, papers and Q&A sites:

- **Structures:** `\frac` `\dfrac` `\tfrac` `\cfrac`, `{a \over b}`, `\binom` `\dbinom`,
  `{n \choose k}`, `\sqrt[n]{…}`, `^` `_` (a number is one base: `10^{-3}`), primes,
  prescripts (`{}^{14}_{6}\mathrm{C}`), big operators (`\sum` `\prod` `\int` `\iint`
  `\iiint` `\oint` `\bigcup` `\bigcap` `\bigoplus` `\bigotimes` …, `\limits`, `\nolimits`,
  `\substack`), functions (`\sin` … `\log_2` `\sin^2`), limits (`\lim` `\max` `\min` `\sup`
  `\inf` `\liminf` `\limsup` `\det` `\gcd` `\Pr`), `\operatorname{…}` and
  `\operatorname*{…}`, `\mathop`, accents (`\hat` `\widehat` `\bar` `\vec` `\dot` `\ddot`
  `\tilde` `\widetilde` `\check` `\breve` `\acute` `\grave` `\mathring`
  `\overrightarrow` `\overleftarrow`), `\overline` `\underline`, `\overbrace{…}^{…}`
  `\underbrace{…}_{…}`, `\overset` `\underset` `\stackrel`, `\xrightarrow[…]{…}` and the
  other extensible arrows, `\boxed` `\fbox`, `\cancel` (`\bcancel` strikes the other
  diagonal, `\xcancel` both), `\phantom` (`\hphantom` keeps only the width, `\vphantom`
  only the height), `\not`.
- **Delimiters:** `\left … \middle … \right` with every TeX delimiter (`.` for none),
  `\bigl … \bigr` and the other sizes (a lone `\big(` is its character).
- **Environments:** `matrix` `pmatrix` `bmatrix` `Bmatrix` `vmatrix` `Vmatrix`
  `smallmatrix` `array` (its column spec and `\hline` are read and not drawn), `cases`
  `dcases` `rcases`, `aligned` `align` `align*` `alignat` `split` `gather` `gathered`
  `multline` `eqnarray` `flalign`, and `equation` (its content). A top-level `\\` or `&` is
  an aligned block.
- **Fonts and text:** `\mathbb` `\mathcal` `\mathscr` `\mathfrak` `\mathbf` `\boldsymbol`
  `\mathit` `\mathrm` `\mathsf` `\mathtt` and the old switches `\bf` `\rm` `\it` `\cal`;
  `\text` `\mbox` `\textbf` `\textit` (with `$…$` inside read as math; bold and italic are drawn).
- **Symbols:** Greek (with the `\var` forms), relations, binary operators, arrows, dots,
  letter-like symbols (with KaTeX's `\R` `\N` `\Z` for ℝ ℕ ℤ), `\#` `\%` `\&` `\$` `\_`
  `\{` `\}`. A control character XML does not allow (U+0000–U+001F other than tab and line
  breaks, U+FFFE, U+FFFF) is an `unexpected-character` error, so a formula whose backslash
  was lost to a JSON escape (`"\frac"` is U+000C + `rac`) is refused, never written into
  a file Word cannot open; inside `\text{…}` such a character is dropped.
- **Spacing:** `\,` `\:` `\;` `\ ` `~` `\quad` `\qquad` `\hspace{…}` `\kern`, `\!`
  (nothing). Layout hints are read and dropped: `\displaystyle` and the other styles,
  `\label`, `\tag`, `\nonumber`, `\color` (the content stays).
- **Pasted delimiters:** `$…$`, `$$…$$`, `\(…\)` and `\[…\]` around the whole formula are
  taken off. Any other unescaped `$` is an `unexpected-character` error (in TeX it ends the
  formula), so two pasted formulas (`$a$ and $b$`) are refused, never run into one.

OMML is written the way Word writes it: function names as `m:func` (with `m:limLow` for
limits), a big operator's operand inside its `m:e` (the atoms after it up to the next
relation, `+` or `−` outside brackets), fonts as `m:scr`/`m:sty` on plain letters,
`\text` as `m:nor`, alignment `&` kept as text in an `m:eqArr` row (a literal `\&` is a run
marked `m:lit`, including inside `\text`, so reading and drawing keep the character,
`aligned text keeps its ampersand in one cell`), every matrix row with
the same number of cells and the column alignment in `m:mPr`.

For native slide equations, `insertEquation` writes ordinary text with DrawingML run
properties. Bold and italic text read back as `\textbf` and `\textit`
(`insertEquation saves styled text as DrawingML and reads its LaTeX back`).

## 2. Reading Word equations (OMML → LaTeX)

Every OMML structure has a LaTeX form that reads back into the same formula: fonts as
`\mathbb{…}` (also for Unicode math letters such as ℝ typed in the file), `m:nor` runs as
`\text{…}` (`\textbf` / `\textit` for bold or italic text), skewed and linear fractions
as `a/b`, unknown n-ary characters through `\mathop`, unknown accents and group
characters through `\overset` / `\underset`, structures without a LaTeX name (`m:box`,
unknown elements) as their content. Tracked insertions, content controls, smart tags and
links inside an equation count as their content, in LaTeX and drawn; tracked deletions are
left out. Only a fragment that is not OMML, or more than one
formula, gives none. Docs uses it for re-editing a formula from a file, `docs read` for
`$LaTeX$`, the AI's document text, copying and Markdown and HTML export, in table cells too
(`formulas in cells are seen as LaTeX and stay equations in the rewritten table`, `keeps the
formulas and | characters of table cells`). Plain text (Docs' Save As and `convert --to txt`)
writes `$LaTeX$`, and `$$LaTeX$$` for a display equation, beside text too (`plain text writes an
equation as its LaTeX`). Of several display equations in one paragraph, plain text, Markdown and
HTML write each on its own (`equationsOf`; `plain text keeps display equations apart, two in a
paragraph and one beside text`, `exports each of two display equations in one paragraph`,
`Markdown export writes each of two display equations in one paragraph`).

HTML read as a document's content (`create --type docx --from x.html`, the AI's and `docs
apply`'s HTML) takes `<formula>LaTeX</formula>`, the `data-latex` nodes our HTML exports write,
and MathML that carries its LaTeX (`<annotation encoding="application/x-tex">`, as KaTeX and
Wikipedia write it), inside a wrapper such as `<section>` too (`formulas inside a section or
another wrapper of an HTML file are equations`). LaTeX outside the subset in the last two stays as its `$…$` source, and
MathML without LaTeX as its letters; `create` warns with their number (`formulas_as_text`). In
`<formula>`, which its writer can correct, it stays an error
(`reads the formulas of an exported HTML file back as equations, and writes them to .txt`,
`reads the LaTeX that MathML carries, and warns about MathML without it`).

Opening a file reads no LaTeX: a formula from a file keeps only its OMML (`formulaDisplay`
and inline equations carry `latex` only when the editor made them), and the LaTeX is read
from the OMML when something asks for it (`formulaLatex`, `inlineMathLatex` in
`docs-core/editor/equation`). The reader loads with the LaTeX parser, after Docs opens; the
CLI awaits it. Re-editing a file's display equation replaces the equation alone: the
paragraph's alignment, style, spacing and bookmarks stay (`apps/docs/tests/svelte-insert.test.ts`:
`re-editing a file's display equation replaces the equation and keeps its paragraph`); the
equation's own run formatting (colour, size) is written new, and a line break that ends it stays.
A paragraph with several display equations has an Edit button beside each, which opens and
replaces that one alone (`apps/docs/tests/svelte-insert.test.ts`: `each of two display equations
in a paragraph has its own Edit, which replaces it alone`; `e2e/web/docs-display-equations.spec.ts`:
`two display equations in a paragraph each show Edit on their own line`). Until the reader has
arrived, a double-click on a file's formula and its tooltip wait for it.

## 3. Drawing equations (OMML → MathML)

MathML Core, with Word's look where Core leaves a choice:

- Letters are italic except capital Greek, which Word draws upright; upright (`m:sty p`)
  words are one identifier (`sin`, `max`); fonts become Unicode math letters.
- A thin space separates a function name from an argument that is not bracketed.
- A plain space in a run is drawn, 0.22 em wide as in Cambria Math, also at the start or end of
  the run (`0 , в другом случае` in `2120112713`, whose row is padded with spaces); after a comma
  and beside an operator it is the space those bring, not a second one. An upright run of spaces alone, as
  Word's own equations write a gap (`math-mso2k7`), is not drawn yet; Word gives each 1 em. The spaces of ordinary text (`m:nor`) stay too.
- N-ary operators are `largeop` (large in display) with `movablelimits` for limits above
  and below, so an inline formula draws them at the side as Word does; integrals keep their
  limits at the side.
- An equation array aligns its rows at their `&` marks (right, then left, as amsmath);
  rows without marks are centred. Matrix columns follow `m:mcJc`.
- The equation's size is the size most of its runs ask for (`w:rPr/w:sz`), so a display
  equation drawn at 18 pt in Word is 18 pt here; without one it is the paragraph's size, as
  in Word: its style's size, else Normal's, else the document default
  (`formulaDisplay.sizeHalfPoints`, set when the file is read). A display equation the
  editor inserted is drawn at 12 pt until the document is read again (then at Normal's size).
- Delimiters (`m:d`) stretch unless `m:grow` is off; a bracket typed in a run does not.
- A display equation is laid out as a paragraph line, as in Word: it takes the line height
  and spacing of its own `w:spacing`, else of its paragraph style, else of the document
  (`display equations take the spacing of their paragraph and its style`), and has no chip box (border or padding) around it; its
  hover and selection frames are outlines, which take no room. Each equation of the
  paragraph has a line of its own, at least as high as a line of the document's text and
  higher when the equation is (`every display equation has at least a line of text to
itself` in `e2e/web/docs-display-equations.spec.ts`).

## 4. Error messages

A formula the parser cannot read throws `LatexError` with `code`, `detail` (the command,
environment or character) and `pos` (its offset). Its message is English (logs, CLI,
AI ops); the editors say it in the UI language with the place it was found, from one
shared dictionary (`@gladoffice/ui` `latex-errors`): "Unknown command “\foo” at
character 7." The Docs, Slides and Sheets equation dialogs show it under the preview.

## 5. Typing LaTeX in Docs

Word converts LaTeX typed in an equation. Docs' smallest equivalent is an AutoCorrect rule,
**LaTeX equations** (`latexMath`, on by default, in AutoCorrect Options with the others):
typing the closing `$` of `$…$` turns the text between into an inline equation.

- It fires only when the opening `$` is not escaped (`\$`) and not preceded by a letter,
  digit or `$`; the character after it and the one before the closing `$` are not spaces;
  the text has no `$`; a text that starts with a digit holds a LaTeX command or one of
  `^ _ = + - * / ( ) { }` and does not end in one of `- + * / = ^ _` (so `$5 and $10`,
  `$5,$`, `$5-$10` and `$10/$20` stay text: a price range is never an unfinished formula);
  and it parses.
- Never inside code (a code mark or code block), a link, or a word that holds `://` or
  `www.`; never on paste, drop, AI edits or IME composition (AutoCorrect only sees typed
  text).
- It is one step: Backspace right after it gives back the typed text, closing `$`
  included; Undo removes the equation and gives back the text before the closing `$`.
- **Alt+=** (Word's shortcut; **Ctrl+=** on macOS, as in Word for Mac) opens Insert
  Equation, the existing dialog.

## 6. Coverage corpus

`packages/math-latex/tests/corpus.ts` holds about 290 real-world formulas by construct. For
each, the tests measure (a) LaTeX → OMML parses into well-formed OMML, (b) the MathML is
well-formed, holds no LaTeX and has the elements the case lists, and (c) LaTeX → OMML →
LaTeX → OMML gives the same OMML. All three are 100 %.

## Acceptance

- `packages/math-latex/tests/corpus.test.ts`: `every corpus formula parses, draws and
reads back the same`, `the corpus holds at least 200 formulas`.
- `packages/math-latex/tests/latex.test.ts`: `a big operator takes its operand up to the
next relation`, `a function takes its argument and its brackets`, `fonts are OMML
script and style on plain letters`, `aligned rows keep their & marks in an equation
array`, `a literal \& is no alignment mark`, `matrix rows all have the same number of cells`, `pasted math delimiters are
taken off`, `two pasted formulas are an error, not one formula`, `an error says what is wrong and where`, `characters XML does not allow are
refused, and stripped from \text`, `KaTeX's blackboard shortcuts \R, \N and \Z are
double-struck letters`, `cancel directions and one-way phantoms reach the OMML`,
  `latexToMathML gives the MathML or the error`.
- `packages/math-latex/tests/omml.test.ts`: `Word's equations read back as LaTeX that
parses into the same formula`, `Unicode math letters read back as font commands`, `gives
null for what is not one formula`, `upright words keep the spaces between them`,
  `numeric character references are read as their characters`, `tracked insertions and content controls keep their content, deletions go`, `cancel directions and one-way phantoms read back as
they were written`,
  `a space of a run is drawn, but not after a comma or beside an operator`,
  `capital Greek is upright and a function name is followed by a thin space`, `an equation
array aligns its rows at the & marks`, `the equation takes the size of its runs`,
  `n-ary limits below move to the side inline`, `draws a linear fraction as a slash and a
box as its content`.
- `packages/docx-engine/tests/math-display.test.ts`: `an opened display equation reads no
LaTeX`, `a display equation takes its paragraph style's size`.
- `packages/docs-core/tests/equation-latex.test.ts`: `a formula from a file gives its LaTeX
on demand`, `an editor-made formula keeps the LaTeX it was typed with`.
- `apps/docs/tests/math-display-align.test.ts`: `a display equation is drawn at its
paragraph's size`, `a display equation has no chip box around it`.
- `apps/docs/tests/grid-object-snap.test.ts`: `in-flow picture, chart and display equation
blocks take the document paragraph spacing`.
- `packages/ui/tests/latex-errors.test.ts`: `every LaTeX error code has a message with its
place`, `counts characters as the user sees them, and falls back without a place`.
- `packages/artboard/src/components/dialogs/EquationDialog.test.ts`: `a formula the parser
rejects says so in the UI language, not the parser’s`.
- `apps/docs/tests/autocorrect.test.ts`: `typing the closing $ turns $…$ into an inline
equation`, `prices and escaped dollars stay text`, `a price range stays text: $5-$10 and
$10/$20`, `LaTeX the parser cannot read stays
text`, `no equation in code, links or URLs`, `Backspace right after gives back the typed
text`, `the rule follows its AutoCorrect switch`.
- `apps/docs/tests/document-commands.test.ts`: `Alt+= opens Insert Equation`.
