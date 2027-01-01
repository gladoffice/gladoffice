// SPDX-License-Identifier: Apache-2.0

/** the in-app `design_check` input (the MCP tool takes a file, a page and an overlay directory) */
export const DESIGN_CHECK_INPUT = {
  type: 'object',
  properties: {
    pages: {
      type: 'array',
      items: { type: 'integer', minimum: 0 },
      minItems: 1,
      description: '0-based (default: all)',
    },
    overlay: { type: 'boolean', description: 'issues boxed on pictures' },
  },
} as const

/** `guide check`: what each check means and how to fix it */
export const CRITIC_GUIDE = [
  "design_check: the validator verdict (errors, warnings) plus the critic's issues: {n, check, severity, page, ids, box [x,y,w,h] page px, message, fix, ops?}. ops, where given, are design ops that fix the issue and bring no new one. Run it before calling a page done; fix errors and warnings, read infos. overlay: true returns each page with issues drawn with rulers and every issue boxed and numbered (red error, orange warn, blue info).",
  'overflow: fixed-height text taller than its box, a no-wrap line wider than its box, a word stacked a letter or two a line (error), a word wider than its box (warn). Grow the box, shorten, or lower fontSize (measure_text first).',
  'off-page: text past the page edge (error). Move it inside.',
  "overlap: text over text (error from 20 % of the smaller), texts whose lines touch (warn), text hidden under a shape drawn above it (error). A list reaches to its bullets at the box's left. Text on a shape, card or ground is fine.",
  'crossing: a line, rule, connector, outline, dot or shape edge through or touching a text, over or behind it (error). End the line before the label, move the dot beside it, or move the text; a pill, bubble or card behind the text that holds it, an underline and a page ground are fine.',
  'leftover: a note to the maker on the page ("insert photo", "picture frame", "placeholder", an image prompt, lorem ipsum) (error). Write content.',
  'letter-spacing: over 0.5 em (warn): letterSpacing is in em, a share of the font size (0.1 = 10 %), not px.',
  'text-on-picture: text on a busy picture with no scrim (warn); "not measured" (info) where pixels are not available. Add a translucent shape between, move the text to a calm area or give it a shadow.',
  'contrast: WCAG AA against the real ground: 4.5:1 body, 3:1 large (24 px, 18.7 px bold; slides measured at 1280 wide, a portrait slide at 400). Below 2:1 is an error.',
  'small-text: slides 24 px at 1920 wide (20 px captions, footers, dates, page numbers), a portrait slide 36 px at 1080 wide (28 px), web 14 px (12 px small roles), phone 12 px (11 px), a design 12 px × the short side / 1080.',
  'orphan: one word or one CJK character alone on the last line (warn on titles and headings). Widen the box by the px the fix names, or shorten.',
  'kinsoku: CJK line starting with closing punctuation or small kana, or ending with opening punctuation. Usually a manual line break; remove it.',
  'misaligned: edges or centres of nearby elements 1 to 4 px apart. Move the named element by the named px (or apart by 8 px or more).',
  'uneven-gaps: 3+ similar items in a row or column with unequal gaps. The arrange op with the named gap fixes it.',
  'empty-area: a large empty region while the rest is crowded. Spread or rebalance the content.',
  'hollow-box: a card or box with only a short heading, mostly empty, or empty beside cards that hold text (warn). Shrink or remove it, let the rest share the space, or enlarge its real facts; never invent text to fill it.',
  'fonts: more than 3 families on a page. colors: more than 4 colour families (info; more than 5 warn); a spectrum or data palette is declared with a line "palette spectrum" or "palette data" in the page\'s notes (setNotes). off-page, overlap and crossing count only what clips leave visible.',
  'empty-frame: a picture frame with no picture (warn). Put a real picture in it, or remove it and carry the page with type, colour or pattern; keep it only where the user asked for a frame.',
  'unlinked-page: a page of a website or app that no link on another page points to (warn; the first page is exempt). Link it from the navigation in the batch that adds it: copy a nav link with addElement and setLink {"id": <the copy>, "link": {"page": <the page id>}}, and from the footer nav when there is one.',
  'not-responsive: a website page without auto layout (info): a phone shows the whole page drawn small. makePageResponsive {"page": n}.',
  'form-unsent: a website page with form controls (not a calculator: number inputs beside a calculated result) while the site has no form address, so the exported form sends nothing (warn). setSiteSettings {"form": {"action": "https://…" or "mailto:…"}}. cta-no-target: a button (role cta) with no link, exported as a button that does nothing (warn). setLink to a URL, a page, or a section of its own page ({"page": <page id>, "element": <section id>}).',
  "style (in the app): an element that uses what the document's style never uses: a design item's option, a gradient, a shadow, a glow, rounder corners or a colour family (warn). Apply the fix it names: the style's own option (restyle_design) or the plain edit.",
  'tic: a habit of machine-made pages (info): a small label over the heading on three pages and half of them or more, one word of a heading recoloured, a chain of middle dots ("A · B · C"), an arrow ending a button. What the user wrote or asked for stays.',
  'stretched: a picture drawn out of its aspect (warn 5 %, error 15 %). upscaled: drawn larger than its source by 1.5× (3× error; slides with the long side at 1920). Use a larger picture or show it smaller.',
].join('\n')
