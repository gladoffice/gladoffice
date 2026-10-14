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

Applying a template to a deck (Templates panel, "Replace the whole design" or "Apply
to this page") keeps the deck's content and takes the template's design, as
PowerPoint's Designer and layouts do.

- **Content of a page:** its elements with a role, in reading order: text with its
  paragraphs, lists and inline emphasis (bold, italic, links; not fonts, sizes or
  colours), pictures with their crop focus, tables, charts, media, and collections with
  their items. Notes stay with the page.
- **Choosing a layout:** for each page, the template page with the same page role;
  otherwise the template page that best holds its content (each role's count, the
  items in its collections, the amount of text).
- **Filling:** each content element takes the place and style of the template element
  with the same role (the first title in the first title slot, and so on); a
  collection repeats the template's item design for as many items as the content has,
  reflowed in the template's grid. Text that does not fit shrinks (PowerPoint's
  shrink-on-overflow steps), computed with Pretext (`@chenglou/pretext` 1.0.0) before the
  page is drawn, then checked by the canvas's own shrink. Pictures fill their frame at
  their focus.
- **Nothing is lost:** content with no slot goes to the page's notes, and the result
  says how many elements moved there. The change is one undo step.
- **Preview:** the Templates panel can draw a template with the deck's own content.
- Acceptance: `applying a template keeps titles, body text and pictures`, `a collection
takes as many items as the content has`, `text that does not fit shrinks`, `content with
no slot goes to the notes`, `applying a template is one undo step`.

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
