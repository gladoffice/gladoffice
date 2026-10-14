<!-- SPDX-License-Identifier: Apache-2.0 -->

# Template semantics, translations and keeping content

Owner decisions, 2026-10-14 (TODO.md, the item on template semantics and translations): every template element says
what it is, so a template can be applied to existing content (as PowerPoint applies a
layout or a theme) and its text can be shown in the reader's language. Order of work:
roles (this file, Roles), Slides keeps content (Keeping content), template text
translations (Translations).

## Roles

A role names what an element is for, not how it looks. Elements without a role are
decoration: applying another template replaces them.

- **Element field `role`** (optional, on every element type), one of:
  - Text: `title`, `subtitle`, `eyebrow` (kicker above a title), `heading` (a section's
    title), `body`, `list` (bullets or steps in one box), `quote`, `attribution`,
    `stat` (a figure), `stat-label`, `date`, `time`, `location`, `cta` (a button's
    text), `caption`, `label` (any other short label), `nav` (a navigation link),
    `brand` (the name in a logo lockup or header), `contact` (address, phone, email,
    URL), `footer`, `price`, `name` (a person's name), `role-title` (a person's job
    title), `page-number`.
  - Media: `picture` (a photograph or illustration the user is expected to replace,
    including an empty photo frame), `logo`, `icon`, `chart`, `table`, `video`, `qr`.
  - Structure: `collection` on a group whose children repeat (cards, features, team
    members, pricing tiers, steps, agenda rows), `item` on each repeated child group.
    Inside an item, children use the roles above; they mean "the item's title", "the
    item's picture" and so on.
- **Page field `role`** (optional):
  - Decks: `title`, `section`, `content`, `two-content`, `comparison`, `picture`,
    `quote`, `stats`, `agenda`, `team`, `timeline`, `closing`.
  - Websites (one page per site page): `home`, `about`, `services`, `work`,
    `pricing`, `contact`, `blog`, `other`; a group with role `section` and a
    `section` field (`nav`, `hero`, `features`, `gallery`, `testimonial`, `pricing`,
    `team`, `faq`, `cta`, `contact`, `footer`) marks each band of a page.
  - Apps (one page per screen): `onboarding`, `home`, `list`, `detail`, `form`,
    `profile`, `settings`, `other`.
  - Designs: optional; a single-page design needs none.
- **Slides layouts:** a text box with a `placeholder` (layouts.ts) has the role of that
  placeholder (`title`, `subtitle`, `body`, …) unless it sets its own.
- **Validator:** `role`, page `role` and `section` take only the values above; a group
  with role `collection` has at least two children with role `item`. Every template
  page has at least one element with a text or media role. Acceptance: `roles take only
the listed values`, `a collection holds items`.
- **Authoring:** AUTHORING.md lists the roles; new templates carry them.
  `tools/infer-roles.mjs` proposes roles for existing templates from their geometry and
  text (the largest text near the top is the title, long text is body, a large picture
  frame is a picture, groups of the same shape repeated in a row are a collection);
  a reviewer checks the render with roles drawn over it (`tools/render.mjs --roles`).

## Keeping content

Applying a presentation template to a deck keeps the deck's content and takes the
template's design, as PowerPoint's Designer and layouts do. The code is
`packages/artboard/src/keep/`.

- **The choice:** an empty deck, or one of empty placeholders, takes the template whole,
  as before; designs, websites and apps keep today's three choices ("Replace the current
  page", "Add as new pages", "Replace the whole design"). A deck with content asks how
  to use a presentation template (Templates panel, "Use this template"):
  - "Apply to every slide" (the default), hint "Keeps your content": every slide is
    redesigned with its own content.
  - "Apply to this slide", hint "Keeps your content": the current slide only.
  - "Add as new pages": the template's slides with their sample content, after the
    current one (unchanged).
  - "Use the template's sample content", hint "Replaces every slide" (or the size it
    changes to): the old "Replace the whole design".
- **Roles at apply time:** an element's or page's own `role` wins; a Slides placeholder
  has its placeholder's role. A page that carries no element roles has them inferred
  (`keep/infer.ts`, to be replaced by the templates' own roles): the largest text in the
  upper two thirds is the title, the text right below it the subtitle, a list or long
  text body, other text a label; pictures (also empty frames) are pictures; tables,
  charts and media their own roles; a group of two or more like groups is a collection
  of items; a template's first page is its cover. On a template page every text is a
  slot, so no sample copy survives; shapes, lines, icons, fields and slide-master shapes
  are decoration. On a page with roles, elements without one are decoration.
- **Content of a page:** its elements with a role, in reading order (top to bottom,
  then left to right): text with its paragraphs, list levels and inline emphasis (bold,
  italic, underline, links; not fonts, sizes or colours), pictures with their crop
  focus, tables, charts, media, and collections with their items. Notes, transitions,
  comments, hidden state, name and the page id (links and sections) stay with the page.
- **Choosing a layout:** for each page, the template page with the same page role when
  both roles are the pages' own; otherwise the template page that best holds its
  content: each role's count (a role filled by a related one, such as a list in a body
  slot, counts a little less), the items in its collections, how far its text would
  shrink in the room its slots have, minus text left over (more than any shrink) and
  slots left empty, with a small bonus for an inferred page role that matches, for the
  first and last page, and a small cost for using a template page again. A template
  page may be used for several pages; the deck keeps its order and size (template
  pages are laid out to fit it).
- **Filling:** each content element takes the place and style of the template element
  with the same role (the first title in the first title slot, and so on; a text takes a
  slot of a related role, such as a label, when that saves it a large shrink). A text
  takes the slot's style and the first sample paragraph's spacing; a list keeps its
  bullets or numbers. A collection repeats the template's item design for as many items as the
  content has (the template's own items first, then copies of the first), reflowed in
  the template's grid and scaled down when a row would leave the page. A table, chart or
  video takes a slot of its role, else a picture slot's box. Template decoration stays
  as it is; unused text, chart, table and collection slots are removed, an unused
  layout placeholder stays empty (its prompt shows), and an unused picture keeps the
  template's artwork (an empty frame is removed).
- **Text fit:** a filled text box may grow down to the next element below it (or the
  bottom of the panel or page it sits on). Text that still does not fit shrinks:
  PowerPoint's shrink-on-overflow steps (`text/autofit.ts`), the largest step whose
  height fits computed with Pretext (`@chenglou/pretext` 1.0.0, loaded only when a
  template is applied, after the template's fonts) before the page is drawn; the box
  becomes `autofit: 'shrink'` with that `fontScale` and `lnSpcReduction`, and the
  canvas's own shrink checks it once when the page is first shown.
- **Pictures** cover their frame at their focus (the centre of what the original crop
  showed).
- **Nothing is lost:** text with no slot goes to the page's notes; a picture, table,
  chart or video with no slot stays on the page at its own size (moved inside the page
  when it was outside). The toast says how many items moved to the notes and how many
  kept their size. The change is one undo step.
- **Preview** (not yet): the Templates panel can draw a template with the deck's own
  content.
- Acceptance (`packages/artboard/src/keep/*.test.ts`,
  `packages/artboard/src/components/panels/templates.test.ts`,
  `e2e/web/slides-keep-content.spec.ts`): `applying a template keeps titles, body text
and pictures`, `a collection takes as many items as the content has`, `text that does
not fit shrinks`, `content with no slot goes to the notes`, `applying a template is one
undo step`, `a page takes the template page with its own role`, `a deck with content
is asked whether to keep it`, `a deck with only empty placeholders takes the template
whole`, `applying a presentation template keeps a deck's content`
  (E2E).

## Translations

Template text is shown in the reader's language when the template has a translation
for it; otherwise in the template's own language.

- **Languages:** English, French and Simplified Chinese are translated; Traditional
  Chinese is generated from Simplified Chinese with OpenCC at build time
  ([i18n.md](i18n.md)). A template is not translated into its own language.
- **Storage:** `packages/templates/translations/<lang>/<template id>.json`, one file per
  template and language, outside the template JSON so the catalogue stays small and a
  reader downloads only their language:
  `{ "texts": { "<page id>/<element id>": "…" }, "fonts": { "<page id>/<element id>":
"<family>" }, "sizes": { "<page id>/<element id>": <font size> } }`. `texts` holds every
  text element with a role, and every other text a reader reads (decoration that is a
  word stays as it is only when it is not language: a monogram, a number). `fonts` is
  set where the element's family has no glyphs for the translation's script (a Chinese
  translation of a Latin-font template takes the GladOffice CJK family of the same
  category: serif, sans or display). `sizes` is set where the translation would not
  fit at the original size.
- **Opening a template** in a language with a translation applies it: the texts
  replace the elements' text (a right-to-left paragraph setting is dropped with the
  text it described), then the fonts and sizes. The gallery and the Templates panel
  draw thumbnails the same way.
- **Making translations:** `tools/translations.mjs extract <ids>` writes the texts to
  translate with each element's role and box size; translators (Sonnet subagents,
  AGENTS.md) write the translation files; `tools/translations.mjs check <ids>` renders
  every translated page and reports text that overflows its box, which is then
  shortened or given a `sizes` entry.
- Acceptance: `a template opens in the reader's language`, `a template without a
translation opens in its own language`, `a Chinese translation of a Latin-font
template uses a CJK font`, `translated thumbnails`, and the check reports no overflow
  for the shipped translations.
