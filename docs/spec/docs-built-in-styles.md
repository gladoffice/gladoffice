<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs built-in styles

The Home style gallery always offers Word's built-in Quick Styles, whether or not
the open document defines them (owner decision, 2026-11-09). A new document, a
document from another program and a document opened from Markdown or HTML show
the same set; nothing depends on the gallery's width beyond the existing overflow
rules (`docs-style-gallery-reachability.md`).

## The set

One table of definitions, as data, lives in `apps/docs/src/renderer/style-gallery.ts`
(`BUILT_IN_STYLES`). It uses Word's style ids and names, so a saved DOCX maps to
Word's own styles, and Word's `w:uiPriority` for the order. Values are Word's
Office theme defaults; Code and Inline Code use Word's built-in HTML styles.

| Shown as          | Word id            | Word name         | Type      | Order |
| ----------------- | ------------------ | ----------------- | --------- | ----- |
| Normal            | `Normal`           | Normal            | paragraph | 0     |
| No Spacing        | `NoSpacing`        | No Spacing        | paragraph | 1     |
| Heading 1–6       | `Heading1`–`6`     | heading 1–6       | paragraph | 9     |
| Title             | `Title`            | Title             | paragraph | 10    |
| Subtitle          | `Subtitle`         | Subtitle          | paragraph | 11    |
| Subtle Emphasis   | `SubtleEmphasis`   | Subtle Emphasis   | character | 19    |
| Emphasis          | `Emphasis`         | Emphasis          | character | 20    |
| Intense Emphasis  | `IntenseEmphasis`  | Intense Emphasis  | character | 21    |
| Strong            | `Strong`           | Strong            | character | 22    |
| Quote             | `Quote`            | Quote             | paragraph | 29    |
| Intense Quote     | `IntenseQuote`     | Intense Quote     | paragraph | 30    |
| Subtle Reference  | `SubtleReference`  | Subtle Reference  | character | 31    |
| Intense Reference | `IntenseReference` | Intense Reference | character | 32    |
| Book Title        | `BookTitle`        | Book Title        | character | 33    |
| List Paragraph    | `ListParagraph`    | List Paragraph    | paragraph | 34    |
| Caption           | `Caption`          | caption           | paragraph | 35    |
| Inline Code       | `HTMLCode`         | HTML Code         | character | 99    |
| Code              | `HTMLPreformatted` | HTML Preformatted | paragraph | 99    |

Equal orders sort by name, as in Word. Heading 3–6, Caption and the two code
styles are listed even though Word hides them until used. The document's other
quick styles (its own `w:qFormat` styles) join by their `w:uiPriority`, as before.

A document's own definition of a built-in (matched by Word's name, so a localized
id such as `berschrift1` counts, or else by id) wins: its card previews and applies
that definition. A built-in the document lacks previews the table's definition.
Applying it, from the gallery, the Styles pane or a shortcut, first adds the
definition through the style definition upserts (the Styles dialog's path, saved
with the document), then applies the style id. Undo removes the formatting, not
the definition, as in Word. Normal is never added; without a default paragraph
style the paragraph loses its style.

The blank template (`packages/docx-engine/src/blank.ts`) also defines Caption,
HTML Preformatted (Consolas 10 pt, light grey shading) and HTML Code (Consolas
10 pt), so new documents and documents converted from Markdown or HTML carry them.

A list item made in the editor names no style until the document is saved, which gives it List
Paragraph; the page spaces it as that style from the start (`spaces a list item made here as the
list style its save gives it`, `apps/docs/tests/doc-style-css-spacing.test.ts`).

The Styles pane lists the same set under Recommended and adds the missing
built-ins to All.

Names follow Word's localized built-in names (`styleLabel`, keys
`ribbonStyle*` in `packages/docs-core/src/i18n/ribbon`). `styleLabel` is the one
helper for a style's shown name: the gallery, the Styles pane, the style menu, the
Style dialog (its name box starts with the shown name; an untouched name is not
written, so a built-in keeps Word's name) and the multilevel list dialog's style
list. Besides Word's names it maps the plain names other programs give the same
styles: Code, Inline Code and Note (`ribbonStyleNote`). Hyperlink and TOC 1–9
(Word's `toc 1`–`toc 9`), listed under All, are localized like Word does
(`ribbonStyleHyperlink`, `ribbonStyleTocN`). These three keys are English in every
language until the translator fills them.

## Style menu

Right-clicking a style card in the Home gallery (in the ribbon row or the expanded
gallery) or in the Styles pane opens the same menu (owner request, 2026-11-10):
Modify…, Update to match selection, New style…. One component
(`apps/docs/src/web-svelte/StyleMenu.svelte`) holds the menu and its Style dialog for
both. The menu key and Shift+F10 on a focused card open it below the card; it takes
focus, arrows move through it, and Escape closes it and returns focus to the card
(in the expanded gallery Escape closes the menu first, then the gallery). It does
not open where the card's style cannot apply (a paragraph style in a header,
footnote or text box) or the document is read-only.

Keyboard: Ctrl/⌘+Alt+1, 2, 3 apply Heading 1–3 and Ctrl/⌘+Alt+0 Normal, adding a
missing heading definition the same way. Word's Ctrl+Shift+N (Normal) is not
used: browsers reserve it for a new (private) window.

Not done, because the definition upsert in the engine cannot write them: a
definition added on first use has no paragraph borders (Intense Quote), no
character spacing (Title, the references, Book Title), no `w:uiPriority`,
`w:semiHidden` or `w:link`. The blank template carries these where Word has them.

## Markdown and HTML

The Markdown and HTML conversions map these styles where the format has the
element. HTML import goes through the Markdown import (`html-import.ts`), and
Save As HTML is the Markdown export as a page, so the Markdown rows hold for both.

| Word style                                  | Markdown       | HTML (Save As and Export)       |
| ------------------------------------------- | -------------- | ------------------------------- |
| Heading 1–6                                 | `#` … `######` | `h1` … `h6`                     |
| Quote, Intense Quote                        | `>`            | `blockquote`                    |
| Code (`HTMLPreformatted`)                   | fenced block   | `pre` > `code`                  |
| Inline Code (`HTMLCode`)                    | `` `code` ``   | `code`                          |
| Emphasis, Subtle Emphasis, Intense Emphasis | `*text*`       | `em`                            |
| Strong                                      | `**text**`     | `strong`                        |
| Book Title                                  | —              | `cite` (Export HTML only)       |
| Title, Subtitle, Caption                    | —              | `p class="title"` etc. (Export) |

Code paragraphs (2026-12-24): every export and the assistant's reads ask `isCodeParagraph`
(`@gladoffice/docs-core/code-paragraph`). It knows the Code style, the code styles of other
programs by their name (Pandoc's Source Code, LibreOffice's Preformatted Text, Code, Code Block …;
the whole name, so that Unit Code is none) and the look the assistant's `<pre>` has: its box and,
throughout, its font, as a grey box alone is how people set off a remark. A paragraph that holds
more than text (a picture, a formula) is no code, whatever its style. The
consecutive paragraphs of a code style are the lines of one block, with their indentation and all consecutive blank lines in Markdown. A
paragraph with the assistant's look is a block of its own. Word has no place for a fence's
language, so it does not come back. A code paragraph the assistant writes anew keeps the look of
its style. Acceptance: `packages/docs-core/tests/code-paragraph.test.ts` and
`a fenced block of Markdown comes back from Word as it was, indentation too`
(`packages/cli/tests/docx-html.test.ts`).

The CLI exports the Inline Code style inside links and emphasis too
(`inline code keeps its text and enclosing link through Word`).

Markdown import gives a block quote's paragraphs the Quote style, a code block
the Code style and inline code the Inline Code style, keeping the direct
formatting the Markdown session draws them with (left bar and indent for a quote,
now left-aligned without the style's right indent; Consolas and shading for code),
so a Markdown document keeps its layout, its quotes take the Quote style's italic,
and it saves as DOCX with Word's styles. The Markdown session's own block
commands set and clear the same styles. Consecutive Code paragraphs of a Word
document export as one fenced block.

## Acceptance criteria (test names)

- `the gallery always offers Word's built-in styles in Word's order`
- `a document's own built-in definition wins over the default one`
- `applying a missing built-in style adds its definition first`
- `heading shortcuts add a missing heading definition`
- `the blank template defines Caption, Code and Inline Code`
- `built-in style labels follow Word's localized names`
- `the gallery and the Styles pane show Caption, Code, Inline Code and Note in the interface language`
- `the Styles pane shows Hyperlink and TOC 1-9 in the interface language`
- `Docs Svelte Styles gallery right-click opens the Styles pane menu`
- `Docs Svelte Styles gallery menu opens from the menu key and Shift+F10`
- `Docs Svelte Styles pane menu opens from the menu key and Shift+F10`
- `built-in previews show each style's look`
- `Markdown import maps quotes, code blocks and inline code to Word styles`
- `Markdown commands set and clear the Quote and Code styles`
- `Markdown export maps Word styles to quotes, fences, inline code and emphasis`
- `HTML export maps Word styles to blockquote, pre/code, em, strong and cite`
- Browser: `Home gallery offers Heading 1-3 and adds a missing style on first use`
- Browser: `Home gallery right-click opens the style menu and Escape returns focus`
