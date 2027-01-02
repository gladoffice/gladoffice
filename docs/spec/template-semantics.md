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
    title), `body`, `list` (bullets, steps or short parallel lines in one box), `quote`, `attribution`,
    `stat` (a figure), `stat-label`, `date`, `time`, `location`, `cta` (a button's
    text), `caption`, `label` (any other short label), `nav` (a navigation link),
    `brand` (the name in a logo lockup or header), `contact` (address, phone, email,
    URL), `footer`, `price`, `name` (a person's name), `role-title` (a person's job
    title), `page-number`, `blank` (a write-in line of underscores, left for the reader's
    handwriting), `tag` (a tag or category chip), `author` (an article's byline name),
    `lead` (a paragraph introducing a section or an article, larger than body) and `legal`
    (copyright and small print). A calendar's or planner's day numbers are `date`s and its
    weekday letters or names `label`s; a phone status bar's clock is a `time`.
  - Media: `picture` (a photograph or illustration the user is expected to replace,
    including an empty photo frame), `logo`, `icon`, `chart`, `table`, `video`, `qr`.
    An image element also has an `alt` field (the picture's text alternative; Semantic
    websites, New fields).
  - Structure: `collection` on a group whose children repeat (cards, features, team
    members, pricing tiers, steps, agenda rows), `item` on each repeated child group.
    Inside an item, children use the roles above; they mean "the item's title", "the
    item's picture" and so on.
- **Page field `role`** (optional):
  - Decks: `title`, `section`, `content`, `two-content`, `comparison`, `picture`,
    `quote`, `stats`, `agenda`, `team`, `timeline`, `closing`.
  - Websites (one page per site page): `home`, `about`, `services`, `work`, `contact`,
    `events`, `article`, `archive`, `not-found`, `other` (`pricing` and `blog` are retired: Semantic
    websites, Page roles); a group with role `section` and a `section` field (`nav`, `hero`,
    `features`, `gallery`, `testimonial`, `pricing`, `team`, `faq`, `cta`, `contact`,
    `footer`, `intro`, `posts`, `article`, `newsletter`) marks each band of a page.
  - Apps (one page per screen): `onboarding`, `home`, `list`, `detail`, `form`,
    `profile`, `settings`, `other`.
  - Designs: optional; a single-page design needs none.
- **Slides layouts:** a text box with a `placeholder` (layouts.ts) has the role of that
  placeholder (`title`, `subtitle`, `body`, …) unless it sets its own.
- **Search.** The telling page kinds are search words of the template (its facets, `f`,
  English): the deck pages `agenda`, `timeline`, `stats`, `quote`, `comparison`, `team`;
  the site pages `about`, `services`, `contact` (`pricing` and `blog` are no longer page
  roles of a website; `pricing` stays a section kind); the site sections
  `features`, `gallery`, `testimonial`, `pricing`, `team`, `faq`, `contact`; the app
  screens `onboarding`, `profile`, `settings` (owner decision, 2026-11-09). Kinds most
  templates of a kind have, or that say nothing on their own (`title`, `content`,
  `closing`, `home`, `hero`, `nav`, `footer`, `other`…), are left out. Acceptance:
  `a template's telling page kinds are search words` (`packages/templates/src/facets.test.ts`).
- **Validator:** `role`, page `role` and `section` take only the values above; a group
  with role `collection` has at least two children with role `item`. Every template
  page has at least one element with a text or media role. A website page with a retired
  role (`pricing`, `blog`) is refused (the templates were relabelled once, 2026-11-27). The checks of a website's bands, title and
  pictures are in Semantic websites, Checks. Acceptance: `roles take only the listed
values`, `a collection holds items`.
- **Authoring:** AUTHORING.md lists the roles; new templates carry them.
  `tools/infer-roles.mjs` proposes roles for existing templates from their geometry and
  text (the largest text near the top is the title, long text is body, a large picture
  frame is a picture, groups of the same shape repeated in a row are a collection);
  a reviewer checks the render with roles drawn over it (`tools/render.mjs --roles`).
  Decoration kinds are proposed the same way (Decoration inference, below); an element
  with a `deco` kind gets no role. A calendar's or planner's grid (ten or more short texts
  in the page's usual size) gives each day number from 1 to 31 `date`, each hour
  `time` and each other cell `label`; a time at the top of an app screen (its status bar) is a `time`; a text of
  underscores only is a `blank`. A phone's status bar and home indicator are chrome and
  get no role: an id naming the status bar, battery, signal, Wi-Fi, notch or home bar,
  or saying `status` or `indicator` on an app screen's top or bottom edge. Anywhere else
  a `status` in the id names a status badge ("Shipped", "Queued"), a `label`.
  Markerless lists need at least three short, independently started lines that leave
  room in the text box; wrapped prose and display headlines remain reading text or
  titles. A prominent headline beside a large figure is chosen before the figure's
  small label. Short venue or address text near event dates, and explicit location
  prefixes or map pins, are locations; contact details and prose stay distinct.
  App screens use their page name or descriptive id, visible heading and structure (input rows,
  repeated entries, portraits or detail content); navigation links do not decide the
  screen's role. A screen without a useful signal can still be `other`.
  The command fills missing roles by default. To refresh a previously inferred corpus,
  `--authored <directory>` reads the matching templates from before automatic
  annotation. Existing roles on matching page/element ids in that source are kept
  (including nested groups); all other roles are inferred again. Every current template
  must exist in the source directory. Only `role` fields are refreshed; author-set
  `section` fields and all content, geometry and file formatting stay intact.
- Inference acceptance (`packages/templates/src/infer-roles.test.ts`): `recognizes short
parallel lines without turning wrapped prose or headlines into lists`, `keeps the
headline beside a big figure and labels the figure`, `classifies app screens from
headings and content without using navigation labels`, `recognizes event locations
without treating prose or contacts as venues`, `refreshes inferred roles while keeping
authored roles and all other bytes`, `gives a calendar grid, a status-bar clock and
write-in lines their roles, and decorated elements none`, `labels a status badge and
skips only a phone's status bar`.

## Semantic websites

Owner decisions, 2026-11-27: every website template is well semantic (HTML tags, class
names, attributes), and every website can produce a fixed set of standard pages (home, the
merged page kinds, article and text pages, list and taxonomy pages), all unified. All of it is
Alpha. This section holds the vocabulary, the labelling of the templates, the export mapping
and the validator. The standard pages, their editor and the exported project are in
[editors/website-app.md](editors/website-app.md) (Standard pages, Semantic HTML export); the
new fields are in [../format/glad.md](../format/glad.md) (App fields, Pages, Elements); the
authoring rules are in `packages/templates/AUTHORING.md` (Roles, Websites). One vocabulary
file is the source of truth: `packages/artboard/src/roles.ts`.

### What exists (measured on `next`, 2026-11-27)

The structure the owner asks for was mostly there; this work extends it instead of adding a
second system.

- **Roles existed** (Roles, above; `roles.ts`): element `role` (25 text roles, 7 media roles,
  `collection` / `item` / `section`), page `role` and `section` on a band group. In `.glad`
  they live in the `app` object (glad.md, App fields); in templates they are plain fields. The
  `.glad` reader drops role values it does not know (`gladoffice-file.ts`).
- **Corpus** (all 2,573 website templates, 7,910 pages; a script over `templates/website-*.json`):
  - 2,252 templates have 3 pages, 259 have 4, 62 have 1–2. 99 % of pages have auto layout.
  - Text roles: 269,661 of 269,723 texts carry one (99.98 %); pictures 14,942 of 15,145.
  - Exactly one `title` on 7,890 pages (13 have none, 7 two or more); the title is the largest
    title-or-heading text on 98 % of them.
  - Bands: 33,607 `section` groups on 5,544 pages (70 %). **2,366 pages (30 %) have no
    section group**: their bands are the converter's top-level frames (`home-al-3`…), easy to
    label by rule. 947 sectioned pages also hold 1,604 unlabelled top-level groups. 118
    sections lack a `section` kind. 1,006 section groups are nested (a section in a section),
    mostly in one-band pages.
  - Kinds: `features` 8,250 (the catch-all), `hero` 5,326, `nav` 4,978, `footer` 4,973, `cta`
    3,301, `gallery` 2,414, `contact` 1,472, `faq` 1,305, `pricing` 693, `testimonial` 493,
    `team` 284. The first band is `nav` on 4,785 pages; the last is `footer` on 4,931.
  - Page roles (before the merge): every page has one: `home` 2,550, `contact` 1,911,
    `services` 1,720, `other` 832, `about` 434, `work` 278, `pricing` 128, `blog` 57. The
    `blog` pages are not real post lists (a "Check-up" features page, "Notes", "Stories");
    `other` is mostly programmes, preparation, visit, review and join pages (ids `programme`
    99, `prepare` 70, `visit` 33…).
  - 23,951 `item`s in 4,887 `collection`s; 4,551 items have no title-like text.
  - Links: 67,804 to pages, 9,150 to URLs.
- **The export was not semantic.** The HTML export is the canvas renderer's markup
  (`renderPageMarkup`): every text a `div`, every picture `<img alt="">`, no `h1`–`h6`, no
  `header`/`nav`/`main`/`footer`/`section`, no list or figure markup. Semantic already: links
  and buttons (website-app.md, Semantic boxes and links) and the head tags of Website
  settings. Export mapping, below, changes the rest.
- **No alt text field** existed on picture elements. Library pictures carry their generation
  prompt in `assets/manifest.json`, the source for drafting alt text (Labelling, Alt text).
- **Precedents reused:** `keep/` (Keeping content: fill a template page's slots by role,
  repeat a collection's item design for N items, text fit) and `masters/derive.ts` (a deck's
  master and layouts derived from its own slides). A generated standard page is the same idea:
  a page derived from the template's own design by role.

### Principles

1. **A role never changes the look.** The canvas, PNG, PDF, PPTX and SVG ignore roles; the
   HTML export changes tag names and adds attributes and classes but no box (Export mapping,
   The rule). One exception, by design: a `section` group is the band that scroll motion
   measures against (parallax, scrub, reveal: `animation/timeline-build.ts`, `scrub.ts`,
   `reveal.ts`, `parallax-rate.mjs`), so labelling a page's bands makes its motion
   band-relative, as on every sectioned page (owner decision, 2026-11-27). The labelling pass
   was followed by `tools/parallax-min.mjs` on the 26 templates whose parallax then moved
   under the minimum (motion.md 6.3).
2. **One vocabulary**, `roles.ts`, shared by templates, `.glad`, the validator, keep-content,
   the agent and the exports. No parallel field: the page `role` is the page type.
3. **Store what cannot be derived; derive the rest.** Heading levels, landmarks, list
   markup, button primary/secondary, `figure`/`figcaption` and class names are computed at
   export from roles, nesting and geometry, never stored.
4. **Optional everywhere.** A user's own website without roles still exports (Export mapping,
   Documents without roles); templates are required to carry them (Checks).

### Element roles added

Existing roles keep their meaning. The additions (all optional):

| Role     | On   | Meaning                                                        | Why it is needed                                                                        |
| -------- | ---- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `tag`    | text | a tag or category chip ("Workshops", "#clay")                  | taxonomy links on articles and cards                                                    |
| `author` | text | an article's byline name                                       | `name` stays for people in team and testimonial bands                                   |
| `lead`   | text | a paragraph introducing a section or article, larger than body | today split between `subtitle` and `body`; a `subtitle` under a title is read as a lead |
| `legal`  | text | copyright and small print                                      | `<small>` in the footer; today `footer`                                                 |

Not added (derived instead): heading level, `button-primary` / `button-secondary` (from the
button's ground), `figure` (a picture with an adjacent caption), `form` (the controls of a
band), `card` (an `item`), `nav-link` (`nav`), `site-title` (`brand`), `icon-decorative` (an
`icon` outside a link is decorative).

### Section kinds

The 11 existing kinds stay. `features` stays the catch-all. Owner decision, 2026-11-27: only
four kinds are new (`intro`, `posts`, `article`, `newsletter`); `steps`, `stats`, `schedule`
and `logos` are not added, and bands that would be those stay `features`.

| Kind                                                                 | Meaning                                                                        | Exports as                                                      |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `nav`                                                                | the site header with brand and links                                           | `<header class="site-header">` holding `<nav class="site-nav">` |
| `hero`                                                               | the first band with the page's h1                                              | `<section class="hero">`                                        |
| `intro` (new)                                                        | a story, about or mission band: heading and running text, perhaps a picture    | `<section class="intro">`                                       |
| `features`                                                           | repeated offerings or points                                                   | `<section class="features">`                                    |
| `posts` (new)                                                        | the latest posts (filled from the post collection in the Astro project export) | `<section class="posts">`                                       |
| `gallery`, `testimonial`, `pricing`, `team`, `faq`, `cta`, `contact` | as before                                                                      | `<section class="…">`                                           |
| `newsletter` (new)                                                   | a band whose only form is an email sign-up                                     | `<section class="newsletter">`                                  |
| `article` (new)                                                      | the body of an article or text page                                            | `<article class="article">`                                     |
| `footer`                                                             | the site footer                                                                | `<footer class="site-footer">`                                  |

`header` is **not** a kind: the existing `nav` band is the header (renaming it would touch
4,978 bands and every keep-content rule for no gain).

### Page roles

The website page roles are `home`, `about`, `services`, `work`, `contact`, `events`,
`article`, `archive`, `not-found` and `other`. Where the corpus shows the same kind of page, roles merge:

| Role                        | Merges                                                                                    | Pages today (estimate)                            |
| --------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `home`                      | `home`                                                                                    | 2,550                                             |
| `about`                     | `about`; `other` pages about the people or the place                                      | ~470                                              |
| `services`                  | `services`, `pricing` (a price list is what is offered); `other` classes, workshops, menu | ~1,900                                            |
| `events` (new)              | `other` programme, sessions, fixtures, calendar, lineup                                   | ~250                                              |
| `work`                      | `work`; `other` collection, stories, studies                                              | ~300                                              |
| `contact`                   | `contact`; visit, join, book, tickets                                                     | ~1,950                                            |
| `article` (new, standard)   | an article or text page (website-app.md, Standard pages)                                  | 0 designed today                                  |
| `archive` (new, standard)   | the post list and its category and tag views (website-app.md, Standard pages)             | 0 (the 57 `blog` pages are relabelled by content) |
| `not-found` (new, standard) | the page an unknown address shows: `404.html` (website-app.md, Standard pages)            | 0                                                 |
| `other`                     | what fits none                                                                            | ~400                                              |

`pricing` and `blog` are **retired**: there is no alias, and every template is relabelled in
the same change: the templates were relabelled once (2026-11-27) and the validator refuses both. `services` versus
`events` and the remaining `other`s are where the rules are least sure (Labelling, Bands).

### New fields

| Where                 | Field                                                                           | Meaning                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| element (text, group) | `role` new values (Element roles added), `section` new kinds (Section kinds)    | as above                                                                                                     |
| page                  | `role` new values `events`, `article`, `archive`; `pricing`, `blog` retired     | Page roles                                                                                                   |
| image element         | `alt` (string, at most 2,000 characters; `""` = decorative)                     | the picture's text alternative; content, so a top-level field, translated with the template text             |
| page                  | `post` `{ date, author?, category?, tags?: string[], excerpt?, draft?, slug? }` | makes an `article` page a post; `date` is an ISO 8601 day (`YYYY-MM-DD`)                                     |
| document (`site`)     | `standardPages: { article?: true, lists?: true }`                               | the two switches (website-app.md, Standard pages); absent: both off; also set by the AI op `setSiteSettings` |

- **The post collection** is `postsOf(doc)` (`packages/artboard/src/site/posts.ts`): the
  `article` pages with `post`, drafts left out, newest first. `taxonomiesOf` gives the
  categories and tags the posts name. `cleanPost` keeps a well-formed `post` (it needs a
  valid `date`) and drops the rest when a file opens.
- **The switches** are `site.standardPages` (`packages/artboard/src/site/settings.ts`,
  `StandardPages`).
- **Schema: no version change (owner decision, 2026-11-27).** The fields land in schema 6.0
  before Alpha: the writer writes `minor` only when a file needs it, and these fields do not.
  No backward compatibility for the website semantics: our templates are migrated in one
  pass (2026-11-27), the retired page roles `pricing` and `blog` are refused,
  and the checks are errors once the pass has run. The template JSON schema
  (`schema/template.json`) and `gladSchema()` have the same fields.
- **Where they live (owner decision, 2026-11-27).** `role` and `section` stay in `app` (they
  are bookkeeping that keeps content); `post` and `alt` are plain top-level fields of the page
  and the image, because another program drawing the file can show them.

### How roles are set

- **Templates:** authors (AUTHORING.md, Roles) and the labelling pipeline (Labelling).
- **AI:** the agent's content ops already write roles (`agent/content.ts`); they gain the new
  values, `alt` and `post`, and `setSiteSettings {standardPages}`.
- **The user:** roles come with the template; a user's own band or text has none until set.
  Owner decision, 2026-11-27: Alpha shows or edits no role, except **Alt text** on a selected
  picture and the post fields on a post page; both the user must be able to write. There is
  no "What is this?" field and no Layers badge.

### Export mapping

Website HTML, both flow and exact layout.

#### The rule: retag, never re-box

The semantic pass runs on the rendered page after `semanticMarkup` (which makes buttons and
cards) and after the flow or responsive markup is complete. It may:

- change a node's tag (`retag`, as `semantic.ts` already does for `<a>` and `<button>`);
- add attributes (`class`, `id`, `aria-*`, `alt`, `datetime`, `aria-current`) and the skip
  link;
- add `<main>` as `display: contents` (the one wrapper, which lays out nothing).

It may not add, remove or reorder boxes: every `[data-el-id]` and `.al-in` stays where the
flow CSS expects it, so the page is pixel-identical (checked by the visual-diff harness,
Acceptance). A zero-specificity reset keeps the user agent's styles out:

```css
:where(.al-page, .artboard-page)
  :where(
    h1,
    h2,
    h3,
    h4,
    h5,
    h6,
    p,
    ul,
    ol,
    li,
    figure,
    figcaption,
    blockquote,
    address,
    cite,
    small,
    time
  ) {
  margin: 0;
  padding: 0;
  font: inherit;
  color: inherit;
  list-style: none;
  font-style: inherit;
}
```

Every element's own inline and `[data-el-id]` rules still win.

#### Landmarks

- The top-level `nav` band → `<header class="site-header">`; the group holding its `nav`
  links → `<nav class="site-nav" aria-label="Main">` (the label in the page's language from a
  small built-in table, like the menu button's "Menu"). One `banner` per page.
- Bands between header and footer → one `<main id="main">` (`display: contents`).
- The top-level `footer` band → `<footer class="site-footer">`; a group of `nav` links in it
  → `<nav aria-label="Footer">`. One `contentinfo` per page.
- An `article` band → `<article class="article">`. Every other band → `<section
class="<kind>">` with `aria-labelledby` its heading's id; a band with no heading is a `<div>`
  (an unnamed `section` is no landmark anyway).
- A skip link "Skip to content" is the first focusable element, visually hidden until focused
  (absolute, so no layout change).
- The collapsed menu (`details.al-menu`) sits inside the `<nav>` it copies.
- A page without a `nav` band or `footer` band has no header or footer landmark; the
  validator requires both on template pages (Checks).

#### Headings

- **One `h1` per page:** the `title`; with no title, the largest `heading` of the first non-navigation band
  (Leipzig's programme page: its hero `heading` at 52 px). A second `title` exports as `h2`.
- **Levels follow nesting, never size, and never skip:** a band's first heading (and any
  heading of the same size outside items) is `h2`; a heading inside an `item` is one level
  below the nearest heading above it in the band (`h3` under the band's `h2`, `h2` when the
  band has none); nested items go one deeper, capped at `h6`. Other headings of a band smaller
  than its first are `h3`.
- **Not headings:** `eyebrow` (`<p class="…__eyebrow">`), `subtitle` and `lead`
  (`<p class="…__lead">`), `stat`, `price`, `label`, and `name` (owner decision, 2026-11-27:
  a team member's name is plain text, not a heading), and footer column labels
  (`<p class="site-footer__heading">`: footers are not outlines).

#### Elements

| Role                                                    | HTML                                                                                                                                       | Class                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `title`                                                 | `h1`                                                                                                                                       | `<band>__title`                                          |
| `heading`                                               | `h2`–`h6` (Headings)                                                                                                                       | `<band>__heading`, in an item `card__title`              |
| `eyebrow`                                               | `p`                                                                                                                                        | `<band>__eyebrow`                                        |
| `subtitle`, `lead`                                      | `p`                                                                                                                                        | `<band>__lead`                                           |
| `body`                                                  | `p` (one per paragraph: the renderer's paragraph boxes retagged; the text box `div`)                                                       | `<band>__text`                                           |
| `list`                                                  | `ul`, or `ol` when numbered; its lines `li`                                                                                                | `<band>__list`                                           |
| `quote` + `attribution`/`name` in one item or group     | `figure` > `blockquote` + `figcaption` (`cite` round the name)                                                                             | `quote`, `quote__text`, `quote__cite`                    |
| `stat` + `stat-label`                                   | `p` + `p` (`dl` rejected: it needs re-boxing)                                                                                              | `stat__value`, `stat__label`                             |
| `date`, `time`                                          | `time` with `datetime` when the text parses in the page's language as a Gregorian date, else `span`                                        | `<band>__date`                                           |
| `location`                                              | `p`                                                                                                                                        | `<band>__location`                                       |
| `contact`                                               | `address` in the footer and contact bands, else `p`                                                                                        | `contact`                                                |
| `cta`                                                   | the existing `<a>` / `<button>`; primary when its ground is filled (the first filled one in a group), secondary when outlined or text-only | `button button--primary` / `button--secondary`           |
| `nav`                                                   | `a` inside the `nav`; the active one (`navState.active`) has `aria-current="page"`                                                         | `site-nav__link`                                         |
| `brand`                                                 | the existing link home                                                                                                                     | `site-header__brand`                                     |
| `caption` next to one picture in the same item or group | `figcaption`, the group a `figure`                                                                                                         | `figure`, `figure__caption`                              |
| `caption` otherwise                                     | `p`                                                                                                                                        | `<band>__caption`                                        |
| `label`, `name`, `role-title`, `price`                  | `p`                                                                                                                                        | `<band>__label`, `person__name`, `person__role`, `price` |
| `tag`                                                   | `a` to the tag page when List pages is on, else `span`                                                                                     | `tag`                                                    |
| `author`                                                | `span` (there is no author page, so no `rel="author"` link)                                                                                | `article__author`                                        |
| `legal`, `footer`                                       | `small` / `p`                                                                                                                              | `site-footer__legal` / `site-footer__text`               |
| `collection`                                            | its `.al-in` → `ul` and each `item` → `li` when every flow child is an item; else `role="list"` / `role="listitem"` on the existing nodes  | `<band>__list`, `card`                                   |
| `item` holding a post                                   | `li` > `article` (the item's own node)                                                                                                     | `card card--post`                                        |
| `picture`                                               | `img alt` (Alt text)                                                                                                                       | `<band>__picture`                                        |
| `logo`                                                  | `img alt="<brand or site title>"`                                                                                                          | `site-header__logo`                                      |
| `icon`                                                  | `aria-hidden="true"`, `alt=""`; an icon that is a link's only content names the link (`aria-label` from the target page's name)            | `icon`                                                   |
| `chart`                                                 | `figure role="img"` with `aria-label` from the chart's title and series                                                                    | `chart`                                                  |
| `table`, `video`, `qr`                                  | as exported today; `qr` has `alt="QR code: <url>"`                                                                                         |                                                          |
| no role, `deco`                                         | `aria-hidden="true"` (shapes are `div`s, pictures `alt=""`)                                                                                | none                                                     |

#### Class names

- **Scheme (owner decision, 2026-11-27: unprefixed BEM).** Block = the band kind
  (`site-header`, `hero`, `features`, `site-footer`, `article`) or a component (`card`,
  `button`, `quote`, `figure`, `tag`, `person`, `stat`); element `block__part`; modifier
  `block--variant`. Two bands of a kind on one page get `features features--2`. Only roles
  decide the names.
- Classes are **added** for people and tools reading the code; nothing in the exported CSS
  selects by them (it keeps selecting `[data-el-id]` and the `al-*` / `gl-*` classes), so a
  wrong class can never change the look.
- Ids: a band's id stays its anchor id (in-page links, fly-through stops); a heading gets
  `id="<band>-heading"` for `aria-labelledby`.

#### Alt text

- A `picture` exports `alt` from its `alt` field; empty or missing, the export falls back to
  its caption (the `figure` row above) or, inside an item, `alt=""` with the item's heading
  carrying the meaning. A `deco` picture is always `alt=""`.
- Templates: every `picture` has `alt` in the template's language, translated with its text
  (Translations; translators get it as one more string per picture). A picture in a link whose
  link has no text: its alt names the destination. A library picture without one gets its text when
  the template files are built (document-accessibility.md, Part G).
- A user's own picture: the alt is what they write (How roles are set); empty means
  decorative. **Owner decision, 2026-11-27 (Alpha):** the HTML export dialog lists pictures
  without alt text as a notice, never blocking. Documents' accessibility checks stay Beta
  (accessibility.md); this notice is the only one in Alpha. Which pictures it lists, and the
  CLI's matching warning: editors/website-app.md, Semantic HTML export, Missing alt text.

#### Documents without roles

A website page whose bands have no `section` kind gets the same rules as the labelling pass
(Labelling, Bands) at export time, in memory: top bar → header, last band with footer-like text
→ footer, other top-level frames → `section` / `div`, the largest text of the first band →
`h1`. A page without auto layout (exact export) gets the tags only, no landmark reordering:
its DOM order is the layer order, which may not be the reading order (owner decision,
2026-11-27: tags only).

### Labelling the templates

All 2,573 website templates (owner agreed, 2026-11-27), done once: a rule pass, then Dot for
the bands and page roles the rules were unsure of (3,725 bands, 638 page roles, package SB1) and
for the alt text of the 3,338 pictures without a library prompt; the one-shot tools
(`infer-sections`, `alt-texts`) were deleted after the import (2026-11-28). New templates carry
their kinds, page roles and alt text from the start (Authoring); the validator holds them to it.
`tools/render.mjs --roles` draws roles and kinds over the render.

#### Bands

1. **Find the bands.** The page's top-level groups. A group taller than 1.5 viewports holding
   several title or heading runs (the one-band pages, a minority to be measured; for example
   the `website-side-a-social` home, 1,861 px holding a title, two headings and two pictures)
   is looked into: its direct child frames become the bands (the export retags them; the data
   marks them `section`). Absolute decoration at top level stays decoration. A page with a
   fly-through keeps its stop list (the pass maps old stop ids to the new band ids, or
   skips that page). Bands that start at the same height come shortest first, so a header drawn
   over a hero precedes it. A header or footer inside a band is a band of its own:
   - the first band's outermost nested group with the `brand` and at least 2 `nav` links in the
     band's top 220 px and no `title` is the `nav` band (0.99), unless the page has a `nav`
     section already and while other content stays in the band; a first band labelled `nav`
     that holds the `title` is the hero with its header inside, so it becomes `hero` and that
     group `nav` (the only case where an authored `nav` is overridden; header texts that sit
     loose in the hero are left);
   - the last band's outermost nested group of small print and contacts (a `legal` or `footer`
     text, and only `brand`, `logo`, `contact`, `location`, `nav`, `time`, `date`, `label`,
     `caption` or `cta` besides) is the `footer` band (0.99), unless the page has a `footer`
     section already; a one-band page keeps its small print in its band.
2. **Kind by rule, first match wins, each rule with a confidence:**
   - first band with `brand` and at least 2 `nav` links in the top 220 px, or with only `nav`
     (at least 2), `brand`, `logo` and `cta` texts → `nav` (0.99); an authored `features` band
     that this rule picks is re-split to `nav`;
   - last band with `footer` / `contact` / `nav` texts and no `title` → `footer` (0.99);
   - band holding the page's `title` → `hero` (0.95);
   - a form control of kind email and at most 2 other controls → `newsletter`; other controls
     or a map / `contact` / `location` majority → `contact` (0.9);
   - items with `price` → `pricing`; `quote` + `attribution`/`name` → `testimonial`; items with
     `name` + `role-title` (+ picture) → `team`; at least 3 heading-text pairs whose headings
     end in "?" (any script's question mark) → `faq` (0.9);
   - at least 3 pictures and at most 2 texts per picture → `gallery` (0.85);
   - one heading, at most 2 body texts and a `cta` → `cta` (0.85);
   - heading + at least 120 words of body, no collection → `intro` (0.7);
   - otherwise `features` (0.6).
3. **Existing kinds are kept** unless a stronger rule (0.9 or more) disagrees; disagreements
   are listed, never silently changed. `posts` and `article` bands are not inferred: no
   existing template has one, they come with the curated and the generated pages.
4. **Page roles** from the page id and name in all template languages (a small multilingual
   word list: programme / Programm / programa and their equivalents in every template language → `events`), then the bands; `pricing`
   → `services`, `blog` → by content.
5. **Small print and leads:** a copyright line in the footer is `legal`; a `subtitle` under the
   title is read as a `lead`. A text with no role (62 texts) gets one by the existing rules.

#### Buckets (estimate from the corpus figures and a 30-template sample)

| What                                                                            | Count                       | By rules                                                                                  | To AI                          |
| ------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------ |
| Bands already kinded, kept                                                      | ~25,000                     | all                                                                                       | none                           |
| `features` bands that become `intro`                                            | 8,250 `features` examined   | all (heading + long body, no collection)                                                  | none; the rest stay `features` |
| Unkinded bands (2,366 pages without sections, 1,604 loose groups, 118 kindless) | ~13,700 bands (~5 per page) | ~90 % (header, footer, hero, cta are unambiguous)                                         | ~1,400 bands, ~800 pages       |
| Page roles (`other`, `blog`, `pricing`)                                         | ~1,000 pages                | ~75 % by id and name                                                                      | ~250 pages                     |
| Text roles                                                                      | 62 texts                    | all                                                                                       | none                           |
| `tag`, `author`, `lead`, `legal`                                                | new                         | `legal` (© lines) and `lead` by rule; `tag` and `author` appear only on new article pages | none                           |
| Alt text                                                                        | ~15,500 pictures            | drafted from the library prompt (Alt text)                                                | ~1,500 without a prompt        |

With the four new kinds only, about 800 pages go to AI for bands (the larger figure of about
2,000–2,500 pages belonged to splitting `features` into seven kinds, which was not chosen).

#### AI fallback (Dot package; Codex Sol for text-only shards)

- **What Dot gets per page:** the page render PNG (the editor's renderer, 1440 wide, bands
  outlined and numbered), the band list (`n`, element ids, y and height, the roles inside with
  font sizes and the first 60 characters of each text) and, for each ambiguous band, the
  rule's best two guesses; the vocabulary with a one-line definition and 2 examples per kind;
  the rules (`RULES.md`).
- **What Dot returns:** one JSONL line per band `{"t": "<template>", "p": "<page>", "b":
"<band id>", "k": "<kind>"}` and per page `{"t", "p", "role"}`; nothing else.
- **Import** (done, 2026-11-28): every line checked (known ids, known values), only `section`
  and `role` written, every other byte kept, like `tools/uses.mjs apply`.
- Batch: about 800 pages ≈ 3 shards of 300 pages; one Dot run.

#### Alt text

- Text-only first: for each `picture`, the library prompt (`assets/manifest.json`), the
  page's language, the nearby heading and caption → one alt line (at most 125 characters, no
  "image of") by Codex Sol in shards, as `uses` was labelled.
- Pictures without a prompt (about 10 %): Dot with the picture.
- Alt texts in template languages are new template text: the translation pipeline carries
  them (Dot for the bulk, as for other big translations).

### Checks

In the validator (`validate-rules.mjs`, `packages/artboard/src/template-rules/semantic-rules.mjs`),
on website templates, all errors since the labelling and the alt text ran over every template
(owner decision, 2026-11-27: no compatibility period; the retired page roles are refused):

- every top-level band of a website page (a group with content; a divider is decoration) is a
  `section` group with a kind;
- the `nav` band is the first band (or inside it, as a header drawn over the hero), the `footer`
  band the last; a page has a header and a footer;
- exactly one `title` per page (heading levels are derived and never skip, by construction:
  `headingLevels` in `export/html/semantic-headings.ts`);
- every `picture` has a non-empty `alt`; a decorative picture has none;
- a `collection` holds at least 2 `item`s (exists); an `item` in a `posts` band has a `heading`
  and a `date`;
- page roles come from the website list; at most one `article`, one `archive` and one `not-found` page;
- an `article` page has exactly one `article` band holding a `title` and a `body`; an
  `archive` page has one `posts` band with a `collection`.

### Authoring

AUTHORING.md's Roles and Websites sections have the new values, the band rules above (the
first band is `nav`, the last `footer`, every top-level band is a section with a kind, one
title per page), alt text in the template's language (none on decorative pictures), and
"a website may add an `article` and an `archive` page (optional)". New templates must pass
the checks above.

### Curated article and list pages

Owner agreed, 2026-11-27 (Alpha): 60–100 templates get hand-designed `article` and `archive`
pages, so the generated pages (website-app.md, Standard pages) are the floor and not the only
design.

- **Selection:** websites whose purpose naturally publishes posts: uses `creative-writing`,
  `literary-event`, `city-guide`, `travel-itinerary`, `nature-observation`,
  `nonprofit-organisation`, `awareness-campaign`, `public-health`, `cultural-festival`,
  `event-programme`, `concert-gig`, `film-screening`, `food-festival`, `farm-produce`,
  `interior-design`, `personal-portfolio`, magazine, journal, studio and restaurant styles;
  plus pages already named Notes, Journal, Stories, Updates or Zine (the 57 `blog` pages).
  Spread: at most 2 per use case and per style family, both schemes readable, at least 10
  right-to-left or CJK templates, ranked by `importance`. A list of ids goes to the owner
  before the package.
- **Dot package scope:** per template, the render of its pages, its JSON, the role-style
  summary (`roleStyles`), the article and list page rules (Checks), two reference designs we
  make first (one generated page each, as the floor to beat) and the sample content rules
  (fictional, in the template's language). Dot returns per template one `article` page and
  one `archive` page in the template's ids and fonts, with their translations in the
  template's translation languages.
- **Import:** the validator, a render review of all, and the owner sees 10.
  `tools/import-pages.mjs` takes the pages over (packages/templates/IMPORT.md, Page
  deliveries): the delivered template must be the template Dot was sent plus exactly the two
  pages, the pages' header and footer are the stored home page's bands again, and the
  translations are merged with the existing job code; a picture's translated alt is the
  `texts` key `<page>/<element>#alt` (Translations, Storage), and the page's `post` fields in
  a language are `post: { "<page id>": { author, category, tags, excerpt } }` in the
  translation file, before `source` (`applyTranslation` does not put it on the page yet).
  Acceptance (`tools/import-pages.test.mjs`):
  `accepts the base plus two pages`, `refuses another field, a changed original page, a
wrong page count or roles`, `gives the new pages the stored home page’s header and footer,
no link active`, `takes the home page’s content, keeps the lifted band’s own box and ground`
  (a nav band nested in the first hero may be lifted out), `refuses a lifted band that changes
the content or adds more than a ground`, `appends the pages and merges texts, alt texts and
post fields into the translation`, `names a text with language the delivery left out and
imports nothing of that template`.

### Decisions

Owner decisions, 2026-11-27, on the open questions; each follows the recommendation.

1. **Where the switches and the commands live.** The two switches are in File › Website
   settings, mirrored as a "Standard pages" block at the bottom of the Pages panel with a
   toggle each; "New article" is in the Pages panel's add menu; a generated page is marked
   Auto-generated and has Convert to ordinary page. Both switches default to off.
2. **Taxonomy pages** as in website-app.md, Standard pages: a design preview with sample
   posts in the editor, real pages only from posts.
3. **No role editing UI in Alpha** except Alt text on a selected picture and the post fields on
   a post page.
4. **New section kinds: the minimal set.** Only `intro`, `posts`, `article`, `newsletter` are
   new; `steps`, `stats`, `schedule` and `logos` are not added.
5. **`post` and `alt` are plain (top-level) fields**; `role` and `section` stay in `app`.
6. **No search page and no author pages.**
7. **A team member's name is plain text,** not a heading.
8. **Class names are unprefixed BEM.**
9. **The missing-alt notice** is in the HTML export dialog in Alpha.
10. **Exact-layout pages get tags only,** no DOM reordering.
11. **The 404 page** comes with Article & text pages.
12. **No Blog link is added to the designed header;** a link goes into the footer's links.
13. **The sample article is not exported.**
14. **Apps** (`kind: app`) get the same semantic export later, not now.

### Acceptance

Test names (the files are named when the tests are written). Existing ones:
`packages/templates/src/roles-validate.test.ts` (`website bands carry kinds and every content
picture has alt text`, `page roles take the merged website list`),
`packages/artboard/src/site/role-styles.test.ts` (`the post collection is the article pages
with post metadata, newest first, no drafts`), `packages/artboard/src/export/glad-files.test.ts`
(`a .glad with the new roles is schema 6.1 and keeps alt, post and the standard pages`).

Export:

- `a website export has one header, one main and one footer landmark`
- `the title is the page's only h1 and heading levels never skip`
- `a heading in a card is one level below its band's heading`
- `a collection whose flow children are all items is a list`
- `a quote with its attribution is a figure with a blockquote and a figcaption`
- `the active nav link carries aria-current`
- `decoration is hidden from assistive technology`
- `a picture exports its alt text, a decorative one an empty alt`
- `a team member's name is plain text, not a heading`
- `the HTML export dialog lists pictures without alt text`
- `semantic tags change no box: the exported page matches the canvas` (proved once, on
  2026-11-27, by a one-shot script now deleted: the website export of 40 templates, 76 pages,
  before and after the semantic pass, screenshotted in Chromium at 1440, 768 and 390 px:
  228 comparisons, 0 differing pixels; the structure test below keeps it)
- `semantic tags change no box: every data-el-id keeps its parent chain`
- `a .glad with the new roles keeps alt, post and the standard pages`

Standard pages and the Astro project: website-app.md, Standard pages.

### Risks

- **Pixel drift from tags.** A missed user-agent style (a `figure` margin, `address` italic)
  changes the look. Mitigation: the reset plus the visual-diff harness on a fixed sample at
  three widths, required before merge.
- **`display: contents` on `<main>`.** Older Safari versions dropped the landmark from the
  accessibility tree; current versions keep it. Accept, or give `<main>` no display change
  where the page root allows (it is a flex child chain).
- **Wrong kinds by rule** are invisible (no look change) and only cost semantics; the
  validator and the render overlay catch the gross ones. AI cost grows with the vocabulary,
  which is why the new kinds are four.
- **Fly-through pages' stops** change when bands are relabelled; the pass keeps a fly-through page's stop
  list (Labelling, Bands).
- **Two renderings of the article** (canvas elements in the editor, prose CSS in the Astro
  project) can drift; one `roleStyles` and a comparison test contain it.
- **Template churn.** Every website file changes once (roles, alt); translation hashes cover
  text, so only the new alt strings are new translation work. Run on a quiet day; other
  template branches merge first or rebase onto the pass.
- **Sample text in exports** could ship placeholder copy; the sample article is not exported.

## Status-bar drawing order

Phone status-bar clocks, battery and signal marks must paint above the header ground.
`tools/status-bars.mjs --findings <critic.json>` previews the mechanical repair;
`--write` applies it. Only reorder siblings: put the status-bar elements last in their parent, keeping
all element values, layout and other bytes.
Skip every template listed in `tools/status-bars-reserved.json` and ids ending in
`g32*` or `g33*`, which other jobs own. Recheck every changed template with the
validator and browser critic, and visually inspect 20 rendered samples.
The 2026-10-25 pass finds 296 phone templates with covered status-bar text, beyond
that report's summary of 260 templates; the repair also includes clocks written with
other digits or times. No affected template is in either reserved set.

Acceptance (`packages/templates/tools/status-bars.test.mjs`): `raises the phone
status bar above its header without changing content or layout`, `keeps unrelated
status badges and reserved templates untouched`, `dry run leaves the template on
disk unchanged and write fixes the rendered order`.

## Contact details are links

In website and mobile-app templates an email address or a phone number the page shows is a
link (owner decision, 2026-11-02): an address to `mailto:<address>`, a number to
`tel:<digits>` (its digits from the visible text, a leading `+` kept, an international
`(0)` dropped). A text that is essentially the contact (the address or number, with at most
a short label of two words, on one line) links as an element (`link.url`: the exporter's
`<a>` with its default hover); a contact inside a longer text links only the address or
number, as a run (`href` on the run, the only run link a template carries). A text inside a
linked group, a form field's sample value (`you@example.com` in a field, an id such as
`field-v-1` or `fld-4-ph`, a field box beside it) and a number with an extension or a range
are left alone. A number without a country code needs a cue (`call`, `Tel`, `WhatsApp`…),
a line of its own, or a separator before it at the end of its line, so postcodes, tax
numbers and dates are not dialled.

Translations keep the link: the run's words (an address or a number stays the same in
every language) are found in the translated text and linked there; a translation that
changes them keeps its text without that link (Translations, Opening a template). A
link-only change leaves every translation current: the source hashes cover the text, not
its runs.

`node tools/link-contacts.mjs [ids…] [--list <tsv>] [--write] [--report <tsv>]` applies the
rules, keeping every other byte, and a second run changes nothing. Acceptance
(`packages/templates/tools/link-contacts.test.mjs`): `an email in a sentence links only the
address, as a run`, `a text that is the address, or a short label and the address, links as
an element`, `phones with spaces, dashes, brackets and a country code normalise to digits`,
`a number without a country code needs a cue, its own line, or a phone id`, `a range or an
extension is left alone and listed`, `a form field’s sample value is not a contact to link`,
`already-linked text is untouched, and a second run changes nothing`; in
`src/translations.test.ts`, `a translated text keeps the links of its runs where their text
appears in it`; in `packages/artboard/src/export/html/html.test.ts`, `a run link is an inline
anchor around its own words`.

## Footer credit

Every website template's footer carries one ordinary text, "Made with GladOffice", that links
to `https://gladoffice.com/` (owner decision, 2026-12-08). The user edits or deletes it like any
other text: it is not locked, and nothing adds it back on save or export. Mobile-app templates
have no website footer and get none.

- **Place and look:** the last child of every page's `footer` band (id `footer-credit`, role
  `footer`, `link.url`, a `hover-underline` hover), set like the footer's copyright line, or its
  smallest text where it has none: the same family, size, weight, colour and alignment. In a band
  that stacks its content in a column it is a new line under the content, the column's full
  width (the full-width column wrapping the content when the band itself has no side padding,
  so the line keeps the content's margins and ground), with a little room below it. Nothing
  else is resized; a band that hugs its content grows by the line, and content a fixed band
  centres moves up by half of it. A
  narrow footer that cannot hold the phrase takes the short form `GladOffice`, with the same
  link. The export makes it an `<a target="_blank" rel="noopener noreferrer">` like every
  outside link.
- **Translation:** the phrase is one source string, translated once for every language a
  template is written or translated in. It is never a translation job item and never stale
  (`isFooterCredit`, `scripts/footer-credit-core.mjs`), and it does not count when a template's
  language is detected. Until the phrase is delivered every template shows the English.
  `node tools/footer-credit.mjs fill <phrases.json> --write` then writes the phrase of the
  template's own language into the template and each translation's into its file, with its
  source hash and a font where the credit's own cannot draw it.
- **Exceptions:** pages without a `footer` band get none; the hydrology symposium's fixed
  footer has no room without moving its folio, Pocket Post Parade's footer card, placed per
  device, none without overlapping its links, and Porto Neighbourhood Quay's placed footer
  none between its links and its closing rules (`NO_ROOM` in the test).
- **New templates:** `node tools/footer-credit.mjs insert <id> --write`, then
  `tools/settle-geometry.mjs <id> --write`; it lists the footers it cannot place (a row or
  fixed-height band without room) for placement by hand.

Acceptance (`packages/templates/src/footer-credit.test.ts`): `every website footer has exactly
one credit linking to gladoffice.com`, `the credit is never a translation job item or stale`,
`fill writes the delivered phrase into the template and its translations`, `a translation job
applied again keeps the filled credit`; in
`footer-credit-export.test.ts`, `the export makes the credit an outside link in a new tab`.

## JSON Schema

Architecture refactor K1, 2026-11-15: the shape of a template file is a JSON Schema
(2020-12), `packages/templates/schema/template.json`, exported as
`@gladoffice/templates/schema/template.json` for editors and outside tools.

- **What it checks.** Every top-level field a template file may carry and nothing else; the
  page fields; the fields every element type has, the element types and a group's
  `children`; `i18n` (with `zh` and `fr`), `motion`, `colorScheme`, `audio` and `captions`
  in full; the limits that need no catalogue (`created`'s form, at least 3 tags, 2 palette
  colours, 0-3 uses, 0-5 occasions, an integer `importance` 0-100, sizes of at least 50). The fields the catalogue build
  derives (`pageCount`, `scroll`, `photos`, `images`, `tr`) and `custom` (page and element)
  are listed as never present. The fields of each element type, the vocabularies
  (categories, styles, looks, uses, occasions, roles, fonts, shapes, assets) and the layout
  rules stay in the validator (`scripts/validate-core.mjs`).
- **Joined paths.** A filled path whose pieces run opposite ways where they overlap (a
  generator joined shapes of one colour without turning them) fails validation, naming the
  shape and `bun tools/fix-winding.ts --write <id>`; a delivery import repairs it first
  (svg-asset-library.md, 13, Templates refuse such joins).
- **Shape `fillRule` and `path` data.** The validator (`scripts/validate-core.mjs`,
  `shapePathProblems`) refuses any template element with a `fillRule` other than `"evenodd"`
  (the `.glad` schema's only value) or a `path` with letters that are no path command, as in `NaN`,
  naming the template's id, the element's id and the value. Acceptance
  (`src/elements-validate.test.ts`): `refuses a template with a fillRule the .glad schema does
not allow`, `refuses a template with NaN in a path`.
- **Fields the reader keeps.** The schema above does not hold each element type's own fields,
  and the validator did not either, so a delivery's group around a picture, with the picture's
  `filters`, `naturalAspect`, `flipH`, `flipV`, `shadow` or `borderColor` copied onto it, passed
  every check and then failed the round trip of `templates.integration.test.ts` (the reader
  refuses a field its model does not know: editors/design.md, The .glad file, Strict fields).
  The validator now asks the reader's own `strayField` for each template's pages
  (`tools/stray-fields-check.ts`, run by `scripts/validate.mjs`, Bun) and names each such
  field with its path; the fix is in the template (the picture inside keeps its own fields).
  The same tool reads each template as a design made from it and refuses a value the reader
  drops or resets (editors/design.md, Resets are named), which the person's first save would
  report as lost: a `strokeCap` of `"butt"` (the format says `"flat"`), a margin with one side,
  an override of an `autoLayout` the element has not got, a path with `NaN`. The correction
  writes what the drawing shows. Acceptance (`src/stray-fields-check.test.ts`): `a value the
format does not have is named with its path`, `library pictures and models are no dropped
values`. The validator hands its own templates folder to every Bun check (`TEMPLATES_DIR`), so a
  tree whose `tools/` is a link checks its own files (`the tool reads the folder TEMPLATES_DIR names`).
- **Rows in the desktop range.** Between 1024 px and the design width the padding and gaps
  shrink but fixed sizes do not (auto-layout.md, The desktop range), so a row of fixed-width
  boxes that fills a 1440 design pushes its last box past the window at 1280 (TR26, 2026-11-29).
  `tools/row-overflow.ts` (run by `scripts/validate.mjs`, Bun) lays each website page out with
  the shared layout engine at 1024, 1280 and 1366 px and names every element that runs past the
  window, or in the flow out of its auto-layout parent, further than at the design width (a
  bleed the design draws keeps its overhang and is not named; a row whose fixed texts give way
  to their longest word, as the export lets them, is not named). Widths do not depend on how a
  text measures, so the check holds for every language. The fix is in the template: the row's
  fixed boxes fill it in proportion to their design widths, capped at them (`width: "fill"`,
  `grow` and `maxWidth` the design width), so the design is unchanged and narrows evenly below
  it. A warning while the library still has such rows; an error once it has none. Acceptance
  (`src/row-overflow.test.ts`): `a row of fixed boxes that fills the design runs past the window
below it`, `boxes that fill the row by their design widths fit at every width`, `texts that
give way to their longest word keep the row in`, `a bleed the design draws on purpose is not
reported`, `only websites are checked`, `Patchwork Gye Busan fits its rows below the design width`.
- **Fill shares.** A row's fill children share its free space by `grow`, and an unset `grow`
  is 1, so a fill left without one beside a sibling whose `grow` is its design width (470)
  gets 1/471 of the space whenever the sibling's `maxWidth` does not stop it: Shuttle Index's
  hero card was one pixel wide in the editor's tablet view and 100 px in the export (2026-11-30;
  the engine's single clamp pass was fixed too: auto-layout.md, Layout engine, Container algorithm). In a row, at the
  design width and at each breakpoint (overrides applied), a fill beside a sibling whose `grow`
  is 10 or more (a design width, not a ratio such as 1.5) sets its own; the fix is in the
  template (the missing `grow` is the fill's design width). Acceptance (`src/fill-grow.test.ts`):
  `a fill at grow 1 beside a sibling's design-width grow is named`, `no website row leaves a
fill at grow 1 beside a design-width grow`.
- **Made from the types.** No schema generator is a dependency, so the schema is written by
  hand and tied to the TypeScript types the templates follow (`packages/artboard/src/types.ts`:
  `Template`, `Page`, `CanvasElement`, `DocMotion`, `ColorScheme`, `AudioClip`, `CaptionCue`,
  `CaptionStyle`): the test lists each type's keys, a type-level check fails `typecheck` when
  a list and its type differ, and the test fails when the schema's properties and a list
  differ. Two fields the files carry are missing from the types: `Template.motion` and the
  i18n entry's `source` (the source hashes, Translations).
- **Every template passes it.** Speaker notes are one string, paragraphs separated by a blank line (`\n\n`);
  a page has no `slug`, a template has no `schema` field, and an `i18n` entry holds all its
  translated tags in `tags`. The validator does not run the schema yet: it adds about
  13 s to a full run; it joins the validator later.
- **`.glad` files** have their own schema, made from the reader's gate
  (architecture.md, Site metadata: `gladSchema()`, published as `schema/glad.json`); a
  template is not a `.glad` file, so the two stay apart.

Acceptance (`packages/templates/src/template-schema.test.ts`): `the schema lists exactly the
fields of the templates' types`, `every template in the catalogue passes the schema`, `the
schema rejects what a template never carries`.

## Sizes by category

A template's `width` × `height` is a size its category allows. Most Design categories come in
many sizes (a flyer, a card, a banner) and the specs name none for them, so the validator
checks only the categories whose size the specs state (2026-12-05; before the check, seven
1:1, 4:5 and 9:16 designs sat in Presentation, a deck's 16:9 category, because the video
conversion did not look at the size of a `video` template):

| Category                                        | Sizes (px)                                           | Stated in                                                                     |
| ----------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------- |
| `presentation`                                  | 1920×1080, 1600×900, 1280×720; 1080×1920 for a phone | editors/design.md, Templates (the Slides size filter); Portrait decks (below) |
| `video`                                         | 1920×1080                                            | video.md, Sizes (a 16:9 video)                                                |
| `mobile-video`, `social-story`, `vertical-post` | 1080×1920                                            | shell.md, blank formats; the conversion's Where they go (above)               |
| `youtube-thumbnail`                             | 1280×720                                             | the conversion's Where they go (above)                                        |
| `mobile-app`                                    | 390×844                                              | AUTHORING.md, Mobile apps                                                     |
| `website`                                       | 1440×900 (the first screen)                          | AUTHORING.md, Websites                                                        |

- **The check** (`categorySizeProblem` in `scripts/validate-core.mjs`, part of
  `validateTemplate`, so the CLI, the delivery import and the catalogue tests run it): an
  error that names the size, the category and the sizes it allows. A page's own `height`
  replaces the template's for that page (the editor reads it, `pageHeight`), so every page
  of a fixed-size category is checked too: a 1920×1080 Presentation with one 1920-tall page
  opens as a square slide and is refused. A website's and an app's pages scroll, so their
  heights are any (AUTHORING.md, Websites and Mobile apps). A category the table does not
  name has no check (an own-property lookup: `constructor` is no category). `SIZE_PENDING`
  lists the templates already in the library that break it and wait for the owner, each with the
  size it has, and any other wrong size is refused there too (`a pending template may keep the
size it has, and get no other wrong one`); the corpus
  pass of `templates.test.ts` fails unless the templates that break the rule are exactly the
  pending ones, so a fixed, moved or renamed one must leave the list.
- **Portrait decks** (2026-12-30): a Presentation may be 1080×1920, a deck made to be read or
  shown on a phone. Every page keeps that size, and the deck is laid out for a tall screen (one
  idea a page, 4 to 10 pages, body text from 36 px, labels from 28), never a 16:9 deck turned on
  its side. Present, the presenter view and the exported HTML show every slide whole, on a landscape
  screen between black sides (editors/presentation.md, Presenter view), the show's toolbar at the left
  so that it covers none of the slide. What GladOffice sets itself is for a phone too (2026-12-31,
  `slideScale`): the built-in layouts, the layouts of an opened .pptx, Header and Footer and content
  written without a template take the slide's width over 900 (1920 on a wide slide), so body text is
  36 px and labels 28 on 1080, and the entries of written content stand one under the other. Handouts
  put 2 and 6 portrait slides side by side, the Word handouts keep each within three inches, and the
  slide sorter and See All Slides have narrower cells. A 9:16 design with no
  slides to go through is still a Story or a Vertical Post; a 16:9 video still becomes a 16:9
  Presentation.
- **A website's top-level height** is its first screen, 900 (decision 2026-12-30); the pages
  carry their own. Five older sites with another top-level height are in `SIZE_PENDING` until
  the template repository changes that one number (TODO.md).
- **Moving a template** to the category its size fits changes `category`, the id's category
  prefix (`quote-…`, `social-post-…`; an id keeps the `-gNNNNN` tail), the first tag (the
  category's id) and the files named by the id (`translations/<lang>/<id>.json`);
  `build-index.mjs` regenerates the catalogue, search and shelf files. A deck's page roles
  and plain transitions, added when a video became a Presentation, go with the move to a Design
  category (the conversion adds neither there).

Acceptance (`packages/templates/src/category-sizes.test.ts`): `a Presentation is one of the
three 16:9 sizes or 9:16 for a phone`, `every category the specs give a size refuses another size`, `a category's
own size in the category list is one it allows`, `a category the specs give no size has none
checked`, `a page of a fixed-size category keeps the size too`, `a category named like an Object
method is no category with a size`, `the validator refuses a template whose size its
category does not allow`; (`src/templates.test.ts`) `the templates that break their category
size are exactly the pending ones`.

## Creation time

Owner decisions, 2026-10-29: every template has a creation time, and the Template library
lists templates newest first. The time is internal metadata for ordering only. Since
2026-11-23 the library orders by importance and occasion first and by the creation time
only between equal scores (Importance and the library's order).

- **Field `created`** (top level, required), directly after `id`: the moment the file was
  first written, ISO 8601 UTC to the second (`"2026-10-29T14:03:22Z"`). The validator
  rejects a missing or malformed one (another form, fractions of a second, an offset, a
  date that does not exist). It is set once, when the file is first written: by its author
  (AUTHORING.md, File & identity), by the delivery import (`tools/import-delivery.mjs`, step
  `created`). Nothing changes it afterwards: rewrites keep it, and a template a delivery
  relays out or replaces keeps the time of the file it replaces.
- **Backfill.** `bun run --filter @gladoffice/templates created`
  (`tools/backfill-created.mjs`) fills the field where it is missing: the author time of the
  earliest commit that added the file, following renames (one `git log` pass over the
  history, a few seconds; of the `gladoffice/assets` clone once packs.json pins the templates,
  architecture.md, Large files outside git); a file not committed yet gets the current time. It never changes
  an existing value, so a second run changes nothing, and it adds one line after `id`,
  keeping every other byte. The first backfill (2026-10-29) dated each template by the
  commit that brought it in, so a batch committed together shares one time. **An in-flight
  template branch whose templates predate the field** (a pool that does not write it) runs
  the backfill before it is merged into `next`.
- **Order.** The catalogue build (`scripts/build-index.mjs`) writes `src/index.json` and the
  category files newest first, ties by file name ascending; the browser's ranking
  (Importance and the library's order) keeps it between equal scores, and the CLI's
  `design search` without a query lists in it. Home's strip pools do not follow it: within each
  preference tier they pick by file name, as before (`scripts/shelf-core.mjs`), so a new
  batch does not take over Home, and `src/shelf.json` lists its cards by file name.
- **Never shown** (owner decision, 2026-10-29). No page shows the creation time: not the
  template page (`/#/templates/<id>`), cards, captions, previews, the gallery, Home or
  exported help. The catalogue metadata the browser loads (`index.json`, `catalog/*.json`,
  `shelf.json`) leaves it out; the order is all it needs. A document made from a template
  does not take it (`docFromTemplate`; the document's own `createdAt` is its own).

Acceptance: `the validator requires created in ISO 8601 UTC to the second`, `the backfill
dates a file by the first commit that added it, through renames`, `the backfill dates an
uncommitted file now and never changes an existing created`, `the backfill adds one line
after id and keeps every other byte`, `an import keeps the created time of the template it
replaces and dates a new one now` (`packages/templates/src/created.test.ts`); `the
catalogue lists templates newest first, ties by file name`, `the catalogue metadata carries
no creation time`, `Home's pools pick by file name, not by creation time`
(`packages/templates/src/catalog.test.ts`); `the gallery keeps the catalogue order with the
interface language first` (`packages/artboard/src/gallery/filters.test.ts`); `the card never
shows the creation time` (`packages/artboard/src/gallery/TemplateCard.test.ts`); `the
template page never shows the creation time`
(`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`).

## Importance and the library's order

Owner decisions, 2026-11-23: the Template library puts the templates people most likely want
first, and a template made for an occasion rises as the occasion comes near. Everything is
computed in the browser from bundled data; nothing is sent anywhere.

- **Field `importance`** (top level, optional), directly after `created`: an integer 0-100,
  how useful and broadly wanted the template is all year round. It is evergreen: no time or
  season goes into it (the occasion boost below does that), and no author gets a bonus
  (Fable-made templates included). A template without it counts as **50**
  (`DEFAULT_IMPORTANCE`). The validator rejects anything but an integer 0-100. It is never
  shown: not on cards, the template page, previews, Home or exported help.
- **Where it comes from.** A Dot scoring package scores the catalogue and delivers one TSV
  file, UTF-8, one template per line, no header, three tab-separated columns:
  `id<TAB>importance<TAB>occasion ids`. `id` is a template id (its file name without
  `.json`); `importance` an integer 0-100; the third column the ids of the occasions the
  template fits, comma-separated without spaces, possibly empty (the line then ends with
  the second tab, or after the second column). Blank lines and lines starting with `#` are
  skipped. `node packages/templates/tools/import-importance.mjs <file.tsv>` (`--dry-run`
  only reports) checks the whole file before it writes anything: every id names a template,
  no id twice, every importance an integer 0-100, every occasion id in the vocabulary
  (Occasions); a file with any error writes nothing and names each bad line. It then sets
  `importance` (directly after `created`) and merges the occasions into the template's
  `occasions` (its own first, then the new ones, without repeats, at most 5; more than 5
  is an error of that line), keeping every other byte of the file
  (`tools/lib/json-text-edit.mjs`; a new `occasions` goes after `looks`, else `styles`, else
  `created`). A key the file names twice is edited where `JSON.parse` reads it (the last
  one), and each changed file is parsed again to check that it says what was imported.
  Run the catalogue build afterwards.
- **Catalogue.** The catalogue build carries `importance` (when the file has it) and
  `occasions` into the category metadata (`catalog/<category>.json`) and the summary
  (`src/index.json`), so the browser orders without loading a category. The summary's
  order stays newest first (Creation time); that is the tie order below. With every
  template scored, `importance` added about 24 KB Brotli to the summary (quality.md,
  Budgets: 250 KB for `index.json` and `shelf.json` together; about 214 KB before it, 248.5
  KiB after); since 2026-11-23 both files are stored in columns (architecture.md, Templates
  › Summary format), where `importance` is one array of about 10 KB.
- **Effective score** = `importance` (50 without one) + the template's **occasion boost**,
  the largest boost of its occasions (0 without any). The Template library lists templates
  by effective score, highest first; equal scores keep the catalogue order: newest first
  (`created`), then file name. The "All" view, each category and category group, the
  filters, the style picker's templates, the in-browser agent host's `templates` without a
  query and every other list built on the library's index in the browser follow it
  (`templateLibrary.index`, ranked once when the library loads; `TEMPLATE_INDEX` keeps the
  catalogue order). "My language first" and a query's relevance sit on it as they sat on
  the catalogue order. Home's strip pools (by file name) and the CLI's lists (no browser,
  no today) keep the catalogue order. The Design editor's template library, in its "All"
  view without a query, takes the categories in turn, each in this ranked order (owner
  decision, 2026-12-05; editors/design.md, Template library in the editor).
- **The introduction film first** (decision 2027-01-01). Where a person browses films without a
  query, the film "GladOffice Introduction" is the first result: in the gallery's Video group or
  one of its categories, with a kind of motion chosen (the Motion filter), and in the Video
  editor's "All" view. The other filters apply to it as to any template, and it goes before the
  reader's own language. With a query the order stays relevance, and the film is first only when
  the query asks for it: the query names it (names first, editors/design.md) in any language the
  catalogue has its name in, or has only words of its names and tags (translated ones too), at
  least one of them from a name ("product introduction"); five letters or more that begin a word
  of a name count as that word ("intro"), and a Chinese tag that holds a name's word counts whole
  (the Chinese for "product introduction"). So a subject never puts it first, not even one of its own tags ("collage",
  "app") or a word of its description. Every other list keeps
  its order: "All" in Home's gallery, Home's strip, and what agents are given (`template_search`,
  `design search`, the host's `templates`), since an agent takes the first hits as candidates for
  the user's own video. The film is named once, in
  `packages/artboard/src/gallery/introduction.ts`; a library without it lists as if the rule were
  not there. Acceptance: `the introduction film is first where films are browsed, and nowhere
else`, `a query puts the introduction film first only when it asks for it`, `a library without
the introduction film keeps its order` (`packages/artboard/src/gallery/introduction.test.ts`),
  `Video's library starts with the introduction film`
  (`packages/artboard/src/components/library/scope.test.ts`).
- **Occasion boost.** For an occasion with lead window `L` days and maximum boost `B`, let
  `d` be the whole days from the user's local today to the occasion's next start date:
  - `d > L`: 0;
  - `0 < d <= L`: `B × (1 − d/L)^1.5` (so `d = L` gives 0, half-way about 35 % of `B`);
  - the start day itself and every further day of an occasion that lasts several days
    (`days`, Occasions): `B`;
  - from the day after it ends: 0 (no tail), until the next one comes within `L`.
- **Tiers** (`tier` of each occasion, Occasions). The numbers live in one place,
  `OCCASION_TIERS` in `packages/templates/src/importance.ts`:

  | tier     | occasions                                                                                                                                                                                  | `L` (days) | `B` |
  | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | --- |
  | `major`  | Christmas, Chinese New Year, Black Friday, Cyber Monday, Thanksgiving, Eid al-Fitr, Diwali, Easter, Halloween, Valentine's Day, Mother's Day, Father's Day, New Year's Day, New Year's Eve | 42         | 40  |
  | `normal` | the other cultural, religious, commercial and seasonal days                                                                                                                                | 14         | 25  |
  | `minor`  | UN, international, awareness, fun and science days                                                                                                                                         | 7          | 12  |

- **Region.** The user's region is the region subtag of the browser's language
  (`navigator.language`: `en-CA` → `CA`), else of the interface language (`zh-TW` → `TW`),
  else none (`userRegion`). An occasion with `regions` (Occasions) is kept only there:
  elsewhere, and when the region is unknown, its boost is `B × 0.5` (`OUTSIDE_REGION`). An
  occasion with `regionDates` takes, in a region it names, only that region's date series,
  and everywhere else the series no region claims (Thanksgiving: Canada's October date in
  `CA`, the United States' November date elsewhere; Mother's Day: Mothering Sunday in `GB`
  and `IE`). An occasion with several dates a year and no `regionDates` (western and
  Orthodox Easter) takes the larger boost of its dates.
- **Deterministic.** The boost is a pure function of the occasion data, the date and the
  region (`occasionBoost`, `rankTemplates`); tests pass their own date.
- **Data.** The browser takes the occasions' tiers, fixed dates, lengths and regions from
  `src/occasion-calendar.json` (written by the catalogue build from
  `occasions/occasions.json`) and the movable dates from
  `occasions/calendars/occasion-dates-1901-2100.json`; both are bundled with the template
  library's index, not loaded apart.

Acceptance (`packages/templates/src/importance.test.ts`): `the boost is 0 beyond the lead
window and at its edge`, `the boost grows as the occasion comes near`, `the boost is full on
the day and on every day of a multi-day occasion`, `the boost is 0 from the day after an
occasion ends`, `Chinese New Year 2027 is boosted from its lunar date`, `Eid al-Fitr is
boosted from its Umm al-Qura date`, `a regional occasion outside its region gets half the
boost`, `Canada's Thanksgiving is October's, elsewhere November's`, `Mothering Sunday is
Mother's Day in the United Kingdom`, `a template with several occasions takes the largest
boost`, `the library orders by importance plus boost, ties newest first then by file
name`, `a template without importance counts as 50`, `the region comes from the browser
language, else the interface language`, `the occasion calendar is the vocabulary's`;
`the validator accepts an integer importance 0-100 only`, `a template lists at most 5
occasions` (`packages/templates/src/elements-validate.test.ts`); `the catalogue carries
importance and occasions into the summary` (`packages/templates/src/catalog.test.ts`);
`the import sets importance and merges occasions keeping every other byte`, `the import
refuses unknown ids, bad importance, unknown occasions and more than 5 occasions, and
writes nothing then`, `the import edits the key JSON.parse reads when a template names it
twice` (`packages/templates/src/import-importance.test.ts`).

## Styles and looks

A template has two lists of ids (owner decision, 2026-10-20): `styles`, the styles of the
"Choose a style" picker its artwork is in, and `looks`, GladOffice's own descriptors of its
layout, composition and visual traits. A look is not a style: the picker never offers it,
and choosing a style never sets one.

- **`styles`** lists 1-4 ids of stylepick's catalogue (`packages/templates/styles/styles.json`,
  generated by stylepick from its own data; stylepick.md §3), the picker's style vocabulary:
  media, genres and movements such as `woodcut`, `ink-wash`, `photo-editorial`,
  `linocut`. `styles/aliases.json` maps earlier free-form spellings to their ids; the
  validator rejects any other value, names the id for an old spelling and says when an id
  is a look.
- **`looks`** lists ids of the templates' own look vocabulary,
  `packages/templates/looks/looks.json` (`{ id, group, en, zh }` rows; `group` is
  `layout` or `visual`), with names in the other languages in `looks/i18n/<lang>.json`
  (`{ "<id>": ["label", "search term", …] }`): `editorial-layout`, `full-bleed`,
  `asymmetric`, `split-layout`, `typographic`, `oversized-type`, `dark-ground`,
  `still-life`… The validator accepts only those ids there.
- **The split.** Until 2026-10-20 both kinds were in `styles`, and the vocabulary held 50
  GladOffice-only ids beside stylepick's. stylepick's `data/template-id-map.json` says for
  each of them `{ "kind": "look" }`, `{ "kind": "alias", "to": "<style id>" }` or
  `{ "kind": "style" }` (a new picker style). `tools/split-looks.mjs` applies it once: it
  copies the names of the looks from the shared vocabulary into `looks/`, and rewrites
  every template: an alias becomes its target, a look moves to `looks` (written right after
  `styles`, in the file's own formatting), a style stays; no duplicates, order kept, no
  other byte changes, and a template whose ids are all looks loses `styles`. Since then
  stylepick's vocabulary holds the picker's styles only (the six new ones included, the ten
  aliases in `styles/aliases.json`), `data/look-aliases.json` maps old spellings to looks
  and `data/look-labels.json` names the looks; `looks/` stays the templates' own copy (its
  Chinese search terms are only there), and a test keeps it in step with the labels. The
  import of a delivery splits incoming `styles` the same way, old spellings of styles and of
  looks included (IMPORT.md). Tests: `template styles
come from the picker vocabulary, looks from the look vocabulary`
  (`packages/templates/src/elements-validate.test.ts`), `splits looks out of styles and maps
aliases, keeping the order and no duplicates`, `rewrites only the styles and looks members of
a template file`, `copies the look names from the shared vocabulary`, `the look vocabulary
agrees with stylepick's look labels`, `splits a delivery's styles with the repository's map and
looks`
  (`packages/templates/src/split-looks.test.ts`).
- **Classification** (2026-10-20). Every template has 1-3 styles, the most specific of the
  whole picker that its pixels show (a broad medium such as `photo-editorial` or
  `flat-vector` only when nothing more specific fits). One Codex job assigns them, for a
  delivery and for a reclassification of the library alike (`tools/delivery/jobs.mjs
prepare styles-looks`, IMPORT.md): each shard holds stylepick's style digest
  (`packages/stylepick/tools/export/style-digest.ts`: the categories with their ids, then
  `id | name | summary | keywords` per style), contact sheets of six templates (the first,
  middle and last page rendered by the editor's renderer, numbered and labelled with the
  id), the single renders, the script's evidence and `RULES.md`
  (`tools/delivery/prompts/styles-looks.md`). With `--styles-only` the looks are given as
  fixed and `merge` replaces only `styles`. `node tools/style-coverage.mjs` writes
  `tools/style-coverage.json`: per style the templates that list it (and list it first),
  per stylepick category how many of its styles have templates. Tests: `renders the first,
middle and last page and places six templates per contact sheet`, `accepts picker styles
and looks apart, at most three styles, two looks and one layout look`
  (`packages/templates/src/delivery-jobs.test.ts`), `counts the templates of every style,
first places and categories without templates` (`packages/templates/src/style-coverage.test.ts`).
- **Search in every language.** The catalogue build adds every style of the vocabulary and
  every look to the search lexicon as a concept, its English name lowercased, with its
  names in the 24 other languages of the lexicon (`styles/i18n`, `looks/i18n`; Traditional
  Chinese is generated), so a style or a look is found by its name in any language. A
  template's catalogue entry lists its style and look ids; its search data carries the
  English names of both, searched with the weight of tags (`s`). A style's aliases (its
  earlier ids, stylepick's `data/aliases.json`, hyphens as spaces) are English terms of its
  concept too (owner decision, 2026-11-09). The words of a template's styles (stylepick's
  English keywords of the style and the English words of its tags, `data/keywords/en.json`)
  are searched too, with a low weight (0.5, below on-canvas text): each category's search
  file holds them once per style its templates have (`styleWords`: style id → words), and
  a query in another language reaches them through the lexicon's concepts (the Chinese for "funny" → funny).
  A query word that names a style never matches them: a botanical style's keyword "botanical
  watercolor" would pass for the watercolor style (`a word naming a style never matches another
style's keywords`, `packages/artboard/src/search/templateSearch.test.ts`).
  Other languages' names are not copied into every template: indexing every language's
  names of each template's styles, looks and uses made the index take three to four times
  as long to build (2026-11-09: 6 s → 23 s for 11,688 templates in Bun), while the lexicon
  maps each of those names to the English name the index holds.
  With 11,688 templates (2026-11-09) the style words, the uses' own field and the page kinds
  took the category search files from 3,277 to 3,730 KiB Brotli (4,500 to 5,045 KiB gzip;
  Presentation 831 to 925 KiB, within its 1,024 KiB ceiling) and the full index's build from
  5.3 to 6.1 s in Bun. English has search terms
  beyond the name too (owner decision, 2026-10-28): `i18n/en.json` of either vocabulary
  (`{ "<id>": ["English name", "search term", …] }`; for styles stylepick's
  `data/names/en.json`, copied by `stylepick:vocabulary`) lists them, the label first, and
  the lexicon stores them as an `en` language, whose shard every query with a Latin letter
  loads (`searchCatalog`, editors.md). It needs no coverage: only the styles and looks with
  other English words have an entry (2026-11-10: 468 of the 1,106 styles, 2026-11-12: 473 of 1,111, have real everyday
  aliases there, names English speakers use for the same style; none for the rest). Tests: `a look's or a style's name in any language
finds templates with it`, `English and Chinese search terms beyond the names find the
style or look`, `a style's alias finds templates with the style` (`packages/templates/src/search.multilingual.test.ts`),
  `a style's keywords find its templates below a template that names the word`
  (`packages/artboard/src/search/templateSearch.test.ts`), `a Latin query
loads the English shard of style and look terms`
  (`packages/artboard/src/gallery/catalogSearch.test.ts`).
- **Synonym groups** (owner decision, 2026-11-10; 125 groups drafted in English and Chinese, the funny group with "humor" and "humour" added).
  A group is one idea written with interchangeable words, never broader, narrower or merely
  related ones: funny, humorous, hilarious, amusing, meme and the Chinese words for funny,
  humorous and meme (bare "comic", which means comics, and the Chinese word for scribbled
  graffiti are in none). A word of a group finds what any other word of it finds,
  in every language. The lexicon holds a group in three places:
  - the **hub**: the first word of the group that is a tag concept (shared by at least three
    templates), else the first that occurs in the catalogue's text (a concept whose words occur
    nowhere is left out of the shards, with its terms), which then becomes a concept of its own:
    `lexicon/concepts.json` and `SYNONYM_HUBS` in `scripts/lexicon-concepts.mjs`, which keeps it
    when the list is regenerated. Every word of the group in every language is a term of the hub,
    and of each other concept of the group that three or more templates carry
    (`lexicon/<lang>.json`; 2–5 words per group and language, written by Sonnet, Traditional
    Chinese generated);
  - the English words of the group are terms of every concept of the group they name (a tag, a
    style, a look, an occasion or a use) in `lexicon/en.json` (`{ "<concept>": ["English
synonym", …] }`, the same `en` shard as the English search terms above, which needs no
    coverage and whose keys need not be in `concepts.json`): "humor" and "hilarious" find the
    templates that say "funny", and "funny" finds those that say "humorous";
  - a group that is a template category (Presentation, Poster) is the category's synonyms
    (`category-synonyms.ts`), which the lexicon leaves alone; its missing Chinese words went there.

  A word the group's English words already contain is not repeated in the other languages: the
  `en` shard answers every Latin-letter query.
  **Only real synonyms** (owner review, 2026-11-10). The draft's "adult" is out of the mature
  group (it reads as 18+, and its hub "mature" is one edit from "nature"), with the words for
  "adult" in the other languages and the Chinese for "adult feel"; so are "country" (a nation, a
  music genre), "dim" (dim sum), "cold" (no cool colour), "cyber" (cybersecurity, Cyber Monday), "oils",
  "graphite" (also a colour), "OTT", "tagging", "psych", "restaurant", "company" and
  "commercial" (a venue, an organisation and an adjective are no word for food or business), with
  their translations; the slang group "cool" (rad, dope, swag, badass) is out as a whole, since the
  catalogue only has the word in its temperature sense (cool tones is a group of its own). "Simple"
  and "clean" stay for "minimal": design words for the same look. And **typo tolerance belongs to
  what the user typed**: the words of the concepts a query word stands for match as written
  (`slotQuery` in `packages/artboard/src/search/templateSearch.ts`; prefixes still match),
  so no concept word reaches another one a letter away.
  Tests: `English words reach the concept the others share: "humor" finds "funny"`, `a word that
names a concept reaches the other concepts of its group`, `Chinese words of a group reach its
concepts, also those only another word named`, `words that are no synonyms of a group stay out
of it` (`packages/templates/src/lexicon-synonyms.test.ts`), `a synonym of a word finds the
templates that say only the other word`, `the words of a concept match as written, and "adult"
is no word for "mature"` (`packages/templates/src/search.multilingual.test.ts`), `a concept's
words match as written, not within a typo` (`packages/artboard/src/search/templateSearch.test.ts`),
  `an English synonym finds a style whose words say only another word for it`
  (`apps/styles-site/tests/style-words.test.ts`).

- **In the gallery** (shell.md, Home › Templates › Gallery filters): a Style filter (the
  picker, listing the styles of the templates in scope) and a Looks filter (the looks in
  scope, several at a time). The look names come from `search/looks.<lang>.json`
  (`scripts/style-names.mjs`), fetched when the Looks filter first opens.
- **Descriptions.** Each picker style also has a two-to-three-sentence description in nine
  languages (stylepick.md 7.2, `packages/stylepick/data/descriptions/`); looks have none.

## Motions

Decided 2026-12-30: styles and looks name how a still picture looks; an animated template also has
`motions`, 0-2 ids of the kind of motion that carries it, the strongest first.

- **The vocabulary** is `packages/templates/motions/motions.json` (`{ id, en, zh, definition }`
  rows): `kinetic-type`, `line-draw`, `stop-motion`, `match-cut`, `cutaway`, `animated-map`… The
  definition tells a kind from its neighbours. A kind enters with its first film,
  made or planned. No id is also a look's; one that is also a style's (`kinetic-type`,
  `continuous-line`) has the style's names. `motions/i18n/en.json` gives every kind English
  search terms beyond its name, so that its name counts as one concept in every interface
  language. Names in other languages go in `motions/i18n/<lang>.json`, as for looks; until a
  language has them the gallery shows the English ones.
- **The field** follows `looks`. Only `video`, `mobile-video` and `social-story` templates may
  carry it (`motionProblems`, `validate-core.mjs`); a film no kind fits has none.
  `node tools/motions.mjs apply <labels.json>` writes it (`{ "<template id>": ["<id>", …] }`).
- **In the gallery** the Motion filter works as Looks does (shell.md, Gallery filters). The names are
  in the looks' label files (`search/looks.<lang>.json`), so there is no file or loader of their own.
- **Search.** As for occasions: the names are concepts of the lexicon and are searched with the weight
  of tags, so the gallery, the assistant, the CLI and the MCP server find a film by its kind.
- Tests: `motions come from the motion vocabulary, at most two, and only in the video categories`
  (`packages/templates/src/elements-validate.test.ts`), `the Motion filter shows only where templates
with motions are listed, and keeps those with any chosen one`
  (`packages/artboard/src/gallery/filters.test.ts`).

## Occasions

A template can be made for a day of the year (owner decision, 2026-10-28): a holiday, an
international or world day, a festival. `occasions` lists the ids of those days, from the
templates' occasion vocabulary, so search finds the template by the occasion's name in any
language and by its date.

- **The vocabulary** is `packages/templates/occasions/occasions.json`, one row per occasion:
  `{ id, kind, date, en, zh }` for a day with a fixed date (`date` = `"MM-DD"`, Gregorian), or
  `{ id, kind, rule, dates, en, zh }` for a movable one (`rule` = one English sentence,
  `dates` = `{ "<year>": ["MM-DD", …] }` for 2026-2030, the first day when it lasts several, two
  dates when two countries keep it on different days). `kind` is one of `un`, `international`,
  `religious`, `cultural`, `seasonal`, `awareness`, `fun`, `science`, `commercial`. A row may
  add `"humorous": true` (see Primary and secondary below). Every row has a `tier`, and some
  rows add `days`, `regions` and `regionDates`; they order the Template library (owner
  decisions, 2026-11-23; Importance and the library's order):
  - `tier`: `major`, `normal` or `minor`. `major` is the owner's list of major days
    (Christmas, Chinese New Year, Black Friday, Cyber Monday, Thanksgiving, Eid al-Fitr,
    Diwali, Easter, Halloween, Valentine's Day, Mother's Day, Father's Day, New Year's Day and
    New Year's Eve); otherwise `kind` decides: `cultural`, `religious`, `seasonal` and
    `commercial` are `normal`; `un`, `international`, `awareness`, `fun` and `science` are
    `minor`. A row moves to another tier only by an owner decision.
  - `days`: how many days the occasion lasts, counted from its date (the first day), only
    when more than one: Chinese New Year 15 (to the Lantern Festival), Rio Carnival 5
    (Friday to Shrove Tuesday), Eid al-Fitr 3, Eid al-Adha 4, Ramadan 30 (a 29-day
    Ramadan's 30th day is Eid al-Fitr, boosted anyway), Passover 8, Chuseok 3, Sharad
    Navratri 9, Diwali 3 (its date is the main day, Lakshmi Puja, followed by Govardhan Puja
    and Bhai Dooj; Dhanteras and Choti Diwali, the two days before, fall in the lead-up),
    Hanukkah 8, Rosh Hashanah 2, Oktoberfest 16, Songkran 3, Las Posadas 9.
  - `regions`: ISO 3166-1 alpha-2 codes of the countries that keep a regional occasion:
    Thanksgiving (`US`, `CA`), Chuseok (`KR`), Loy Krathong (`TH`), Enkutatash (`ET`), Rio
    Carnival (`BR`), Apple Day (`GB`), Bonfire Night (`GB`), Mother's Day in Mexico (`MX`),
    Children's Day in Japan and Korea (`JP`, `KR`), National Youth Day of India (`IN`) and
    Shichi-Go-San (`JP`). The regional additions are Tết (`VN`), Seollal (`KR`),
    Juneteenth (`US`, 19 June), Cinco de Mayo (`MX`, `US`, 5 May), Bastille Day
    (`FR`, 14 July), Onam in Kerala (`IN`) and Yalda Night (`IR`, using 21 December).
    Every other occasion is kept everywhere.
  - `regionDates`: region → index of the date series (`occasion-dates-1901-2100.json`) a
    movable occasion takes there, where countries keep it on different days: Thanksgiving
    `{ "CA": 1 }` (the second Monday of October; series 0 is the United States' fourth
    Thursday of November) and Mother's Day `{ "GB": 1, "IE": 1 }` (Mothering Sunday, three
    weeks before western Easter; series 0 is the second Sunday of May). Other per-country
    dates are added only where templates need them.

  Tests: `every occasion has a tier, and the major ones are the owner's list`, `multi-day
occasions name their length`, `regions and region dates name countries and date series`,
  and `regional occasions have their dates, regions and names in every lexicon language`
  (`packages/templates/src/occasions.test.ts`). The first 366 entries give each day, including
  29 February, its default occasion (the most international, best known, not political one;
  owner rules in TODO.md and `plans/366-days.md`). Further fixed-date and movable occasions
  follow those defaults. `occasions/i18n/<lang>.json` (`{ "<id>": ["name", "search term", …] }`)
  names them in the other lexicon languages; `en.json` and `zh.json` add search terms (other
  names, same-day observances) to the vocabulary's names, as for looks. The names are
  translated by Codex Sol (AGENTS.md, Who does what); Traditional Chinese is generated.

- **Dates.** A fixed-date occasion is found by its date as people type it in each language:
  `12-25`, `12/25`, `25/12`, `25.12.`, `Dec 25`, `December 25`, `25 décembre`,
  `12월 25일`… These forms are not translated: `scripts/occasion-names.mjs` writes them from the
  date with the runtime's locale data (`Intl.DateTimeFormat`: the numeric, short and long
  month-day forms of each lexicon language, plus `MM-DD`), as search terms of the occasion in
  every language. Movable occasions have no date terms (their date changes every year).
- **Movable dates, 1901-2100** (owner decisions, 2026-11-01). `occasions/calendars/` holds
  compact tables and their decoders (`src/calendars/*.ts`): the Chinese lunisolar calendar
  1901-2100 (`chinese-lunar-1901-2100.json`: month lengths and leap months by the GB/T 33661
  rules, verified day by day against the Hong Kong Observatory tables, whose files are not
  shipped), the official Umm al-Qura calendar 1356-1500 AH, 1937-2077
  (`hijri-umalqura-1356-1500.json`, from the KACST converter; no Hijri dates outside it), and
  the dates of 39 occasions (`occasion-dates-1901-2100.json`): 32 in every year
  1901-2100 (the Chinese festivals, Qingming and the solstices, the Islamic and Jewish feasts,
  Easter western and orthodox, Thanksgiving of the United States and Canada, Mother's Day
  of the United States and of the United Kingdom, Cyber Monday (the Monday after the United
  States' Thanksgiving, added 2026-11-23), Tết (the Chinese New Year's date rule for this
  catalogue), Seollal (the first day of Korea's lunisolar year, calculated in Korea time),
  Onam (Thiruvonam in the Malayalam month of Chingam, calculated for Thiruvananthapuram
  by `plans/calendars/scripts/onam.py` and encoded by the shared calendar generator)
  and the weekday rules) and seven from official lists and their calendars, each only in the years that can
  be established reliably (owner rule, 2026-11-01: accuracy before coverage; a year without a
  date is `_`, so an occasion's first year is its "since"): Holi, Diwali (Lakshmi Puja),
  Sharad Navratri (Ghatasthapana) and Makar Sankranti 1901-2100 from a drik panchang for New
  Delhi (Lahiri ayanamsa; the day-selection rules are in `plans/calendars/scripts/hindu.py`
  and agree with every Government of India list 2008-2027 for Holi and Diwali; for Makar
  Sankranti the panchang's observance day, which the Government lists' conventional
  14 January does not always follow); Loy Krathong 1914-2100 from the Thai lunar calendar's
  year types (MyHora tables; every official date 2012-2026 matches), without the nine years
  whose extra month is in doubt (1944, 2042, 2061, 2066, 2074, 2077, 2082, 2085, 2096); Vesak
  on the date the United Nations lists (one date a year, owner rule: the most international
  date), 2003-2026 where a UN document gives it, no later years until the UN publishes them;
  Earth Hour on WWF's dates, 2007 (the first, Sydney) to 2030 (WWF's published list). The
  vocabulary's `dates` agree with the data in every year up to an occasion's last year in it.
  The 24 solar terms 1901-2100 on China Standard Time days (`solar-terms-1901-2100.json`, one
  digit per term and year over each term's earliest day of the month, about 5 KB, 0.6 KB
  compressed; for the style site's calendar) come from ahcal in the same historical mode as the
  lunar data and agree with the Hong Kong Observatory tables on all 4,800 terms; the one
  near-midnight term where the computation and the tables fall on two days (1979's Major Cold,
  23:59:55 CST on 20 January by ahcal and by the Swiss Ephemeris) keeps its published day, 21
  January (`plans/calendars/scripts/solar-terms.mjs`).
  Each table has test vectors (`occasions/calendars/vectors/`). Tests:
  `the Chinese lunisolar calendar matches its vectors both ways`, `the Umm al-Qura calendar
matches its vectors both ways and has no dates outside 1356-1500`, `the movable occasion
dates match their vectors and the vocabulary`, `the solar terms match their vectors and no other
day is a term day`, `the seven occasions from official lists start in
their first year and leave doubtful years out`, `Tết shares the Chinese New Year date rule,
Seollal uses Korean dates, and Onam follows Kerala's calendar`
  (`src/calendars/calendars.test.ts`).
- **Templates.** `occasions` (after `motions` or `looks`) lists 0-5 ids (owner decision, 2026-11-23; it
  was 0-2); the validator accepts only ids of the vocabulary. A template made for an occasion lists it; an existing template that fully
  fits an occasion gets it too instead of a new template. Midsummer festival templates use
  `summer-solstice`; an incidental mention of a holiday does not qualify.
- **Primary and secondary** (owner decisions, 2026-10-29). Every occasion has one primary
  website: a mainstream style that most people would expect for that day, fitting its theme
  and culture, not sombre on a festive day and not playful on a solemn one. Novelty styles
  (`"novelty": true` in the style vocabulary, `stylepick.md` §3) and joke looks are the primary
  only on a humorous occasion (`"humorous": true` in `occasions.json`: April Fools' Day, Lost
  Sock Memorial Day, Dance Like a Chicken Day, Tell a Joke Day, International Strange Music
  Day, International Talk Like a Pirate Day, Festivus). On other occasions they, and other
  styles that miss the day's theme or culture, make only secondary templates of the same
  occasion. The production rows record the role (`occasionRole: primary|secondary`), and
  `packages/templates/occasions/primaries.json` (`{ "<occasion id>": "<template id>" }`) names
  each occasion's primary website in the repository (the style site's Today's style reads
  it; styles-site.md). When the catalogue has no matching website, Tết, Seollal, Juneteenth,
  Cinco de Mayo, Bastille Day, Onam and Yalda Night use a related existing website for the
  day's theme. Its template tags still describe its own subject. Tests:
  `marks the humorous occasions, which may take a novelty style as their primary website`,
  `every occasion names its primary website, with related websites for the new regional occasions`
  (`packages/templates/src/occasions.test.ts`).
- **Pictures and motif of an occasion template** (owner decisions, 2026-10-30). A style's
  showcase pictures (`asset:<style>--still.webp`, `--scene`, `--person`) are never the first
  picture of a page (the hero) and are used further down only where they truly fit. The hero
  picture shows the occasion's own subject. Every occasion template carries at least one
  graphic motif of its own occasion drawn with shapes and lines, not baked into a picture
  (olive branches for World Olive Tree Day, circles and arcs for Tau Day).
- **Search.** As for styles and looks: the catalogue build adds every occasion to the search
  lexicon as a concept (its English name lowercased) with its names, search terms and date
  terms in every language, and a template's search data carries the English names of its
  occasions with the weight of tags (`s`). The catalogue entry lists the ids (`occasions`).
  A query word that is a date the lexicon knows searches for its occasions only, not for its
  digits and characters, which every dated template contains (`templateSearch.ts`, `slot`).
- Tests: `the occasion vocabulary has a default for every calendar day and valid movable dates`
  (`packages/templates/src/occasions.test.ts`), `template occasions come from the occasion
vocabulary` (`packages/templates/src/elements-validate.test.ts`), `writes the date of an
occasion as each language writes it` (`packages/templates/src/occasions.test.ts`), `an
occasion's name in any language and its date find its templates`
  (`packages/templates/src/search.multilingual.test.ts`), `regional templates and Midsummer
celebrations are grouped by what they are made for` (`packages/templates/src/catalog.test.ts`).

## Uses

What a template is made for (owner decision, 2026-11-01; Alpha): a wedding invitation, a café
website, a résumé, a quarterly review. `uses` lists the ids of those use cases, from the
templates' use vocabulary, so the gallery's Use filter (shell.md, Home › Templates › Gallery
filters) and search find the template by its purpose in any language.

- **The vocabulary** is `packages/templates/uses/uses.json`, one row per use case:
  `{ id, group, en, zh, definition }` (`definition` = one English sentence saying what it
  covers; 293 use cases on 2026-11-02, 334 since the review of 2026-11-04 below). `group` is one of the 15 groups of stylepick's style
  `uses` (`packages/stylepick/data/taxonomy.json` › `uses`: business, education, children…),
  in that file's order; the group names come from there in every interface language
  (Traditional Chinese generated). Holidays and other days of the year are `occasions`, not
  uses, but greeting someone for one is a use (owner decision, 2026-11-02):
  `holiday-greetings` (group `festival-holiday`) is a card or post sent to family, friends or
  customers for a holiday or festival; the day stays the template's occasion (a Diwali card is
  `occasions: ["diwali"]`, `uses: ["holiday-greetings"]`). `fun-and-memes` (group `personal`,
  beside the other things people post for themselves, such as `motivational-quote`) is jokes,
  memes and light-hearted social posts; `comedy-show` (culture-arts) stays the live
  performance. **Sports** (owner decision, 2026-11-02) is the 15th group, in the vocabulary and in
  stylepick's style `uses` alike: sports club or team, match day and fixtures, league or
  tournament, run/ride/swim race, sports camp and coaching, fans and supporters, season stats
  and rosters, fitness challenge, sports awards, sports day, and `gym-fitness` and
  `workout-plan` (moved from wellness-beauty, ids unchanged). There is no sport field:
  the sport itself (football, chess, esports…) is an ordinary tag, searchable in every
  language through the lexicon's concepts. `uses/i18n/<lang>.json` (`{ "<id>": ["name", "search term",
…] }`) names them in the other lexicon languages; `en.json` and `zh.json` add search terms
  to the vocabulary's names, as for looks and occasions. The names are translated by Codex
  Sol (AGENTS.md, Who does what); Traditional Chinese is generated. A use case's id never
  equals a group id.
- **The review of 2026-11-04** (owner decision, 2026-11-04, from the use-case review of
  2026-11-03): 45 use cases join, four leave (334).
  - **Splits** of broad use cases, by Codex Sol's reading of every template row:
    `repair-workshop` (mending, repair and upcycling classes and repair cafés, from
    craft-workshop, hobby-club, adult-course, neighbourhood-event and environmental-action),
    `career-preparation`, `financial-education`, `event-planning` (organisers' plans,
    budgets and checklists, apart from the programme an audience reads), `music-listening`
    and `home-planning`. `art-class` (painting, drawing and other visual-art lessons) is split
    from `craft-workshop`, which keeps hands-on craft making (ceramics, textiles, paper,
    printmaking, woodwork); `music-lessons` keeps music only, art goes to `art-class` and dance
    to `dance-classes`.
  - **Additions** for purposes the vocabulary missed: `dance-classes`, `photography-course`,
    `karaoke-night`, `pregnancy-announcement`, `resignation-letter`, `reference-letter`,
    `family-tree`, `business-anniversary`, `coaching-service`, `print-shop`,
    `video-production`, `sponsorship-proposal`, `customer-onboarding`, `survey-feedback`,
    `customer-testimonial`, `order-booking-form`, `contract-agreement`, `business-budget`,
    `work-timesheet`, `staff-rota`, `job-interview`, `workplace-policy`,
    `standard-operating-procedure`, `giveaway-contest`, `student-progress-report`,
    `individual-learning-plan`, `assessment-rubric`, `permission-form`, `experiment-report`,
    `wellness-retreat`, `patient-intake`, `emergency-preparedness`, `petition-campaign`,
    `property-inspection`, `service-availability-notice`, `personal-health-tracker`,
    `equipment-rental`, `complaint-resolution`.
  - **Merges:** `kids-birthday-party` into `birthday-party` (any age; the age is a tag),
    `artist-portfolio` into `personal-portfolio`, and `tech-startup` and `corporate-website`
    into `company-profile` ("Company profile and website", the owner's Chinese name). A merged id is
    removed from the vocabulary and every template that carried it is relabelled to the
    target in the same change; there are no aliases, so the validator rejects the old id like
    any unknown one.
  - Other candidates were mapped to existing use cases whose definitions were widened
    (trade shows, wine tastings, quiz nights, open mics, language exchanges, charity walks,
    volunteer days, fitness classes, hackathons, flea markets, storytimes, escape rooms), and
    31 groups of neighbouring use cases got definitions that say where one ends and the next
    begins. Broad use cases that serve one purpose stay one use case, their subjects being tags
    (handmade-maker, project-proposal, nature-observation, travel-itinerary, walking-club,
    creator-channel, awareness-campaign).
- **A style's uses and a template's uses** differ: a style's `uses` (one of the 15 groups) say
  what a look suits, a template's `uses` say what this template is for. Only 38 % of the
  templates' first use case falls in a group their styles list (2026-11-01), so the one is
  never derived from the other.
- **Templates.** `uses` (after `occasions`, else after `looks`, else after `styles`) lists 0-3
  use-case ids, the most fitting first, and is required. Every template has at least one use
  (owner decision, 2026-11-02; all 10,775 since that day): `[]` is valid but the validator
  warns about it (`no-uses`), so a new import cannot bring the gaps back. The validator
  rejects a missing `uses`, more than three ids, repeats and ids outside the vocabulary. Label the purpose, not the subject
  or the look: a café website is `cafe`, a chef's résumé is `resume`, a jazz-night poster is
  `concert-gig`. Sports use cases apply when the template is for a sports purpose (a club's
  site, a match-day poster, a race sign-up), not when a sport is only in a picture.
- **Labelling.** The author writes `uses` when making a template. A batch without them (a
  delivery, an older branch) is labelled by Codex: `node tools/uses.mjs prepare --ids <file>
--out <dir>` writes shards of 400 templates (name, category, description, tags, occasions,
  compact JSONL), the vocabulary as text and the rules (`tools/delivery/prompts/uses.md`);
  a Codex run per shard writes `output.jsonl` (`{"id", "u": [ids]}`); `node tools/uses.mjs
apply <output.jsonl>…` checks every line (known template, known ids, at most three) and
  writes `uses` into each template in the file's own formatting, changing nothing else. The
  library was labelled this way on 2026-11-01 (Codex `gpt-6-astra` xhigh, 27 shards). A
  shard row carries the template's current `uses` as `x` when it is relabelled, so correct
  labels are kept (the sport templates were relabelled this way on 2026-11-02). The last 67
  templates without a use were labelled on 2026-11-02 once `holiday-greetings` and
  `fun-and-memes` existed (Codex `gpt-6-astra` xhigh, with page text and thumbnails).
- **Search.** As for occasions: the catalogue build adds every use case to the search lexicon
  as a concept (its English name lowercased) with its names and search terms in every
  language, and a template's search data carries the English names of its use cases in a
  field of their own (`u`), with the weight of tags (owner decision, 2026-11-09; before, they
  were folded into the descriptions, `d`), so a use case's name in any language finds its
  templates as well as a tag does: the lexicon maps the name to the English one the index
  holds. The catalogue entry lists the ids (`uses`). Acceptance: `a use case's name in any
language finds its templates` (`packages/templates/src/search.multilingual.test.ts`), `a
use case's name ranks its templates like a tag, above a description` (`packages/artboard/src/search/templateSearch.test.ts`).
- **In the gallery** the names come from `search/uses.<lang>.json`
  (`{ "groups": { "<group>": "name" }, "uses": { "<id>": ["name", "<group>"] } }`, English
  where a language has no name), fetched when the Use filter first opens or an address names
  a use.
- Tests: `template uses come from the use vocabulary, 0-3 and required`, `a template without
a use case is a no-uses warning` (`packages/templates/src/elements-validate.test.ts`), `every use case has a group of the
style taxonomy, a definition and names in every lexicon language`, `a relabelling shard sees the uses a template carries now`, `writes uses after the
last of occasions, looks and styles in the file's own formatting`, `apply rejects unknown
templates and ids and more than three uses`, `merged use cases are gone and the validator
rejects them: <merge>` for each merge
  (`packages/templates/src/uses.test.ts`), `a use
case's name in any language finds its templates` (`packages/templates/src/search.multilingual.test.ts`),
  `the catalogue carries uses and the gallery's use names per language`
  (`packages/templates/src/catalog.test.ts`).

## Visual styles

Owner decision, 2026-10-20 (the stylepick plan, step 3): a pure engine
(`packages/stylepick`, its own spec) rewrites element values by their role or decoration
kind. Since the later decision of 2026-10-20 the editors change **one design item at a
time** (editors/design-styles.md, Changing design items) rather than a whole style. These are the
fields the engine reads and writes; the renderers draw them (editors/design-formatting.md, Drawn and
compound lines).

- **Document field `design`** (optional): `{ items, version, photoColour? }`, the option
  id of each design item the user chose (`colour`, `fonts`, `lines`, `shapes`, `icons`,
  `charts`, `photos`, `motion`; only those chosen), the item data's version, and
  `photoColour: true` once photos take the palette's colour. Absent: "As designed", the
  template's own values. A template's `styles` and `looks` (Styles and looks, above) are a different
  thing.
  **Migration:** the old field `style` (`{ id, items, version, photoColour? }`, a whole
  style with an option for each of eleven items) becomes `design` when a `.glad` file
  loads (`parseGladOfficeFile`): its items without `texture`, `ornaments` and `layout`,
  its version, and `photoColour: true` when it was true; then `style` is dropped (also when
  malformed). A file that has both keeps its `design`. The old `stylePictures` is
  dropped. Acceptance: `an old style record loads as design items`
  (`packages/artboard/src/export/gladoffice-file.test.ts`).
- **Document field `template`** (optional, a string): the id of the template the document
  was made from (`docFromTemplate`), or whose design it last took whole (Use the
  template's sample content, Apply to every page keeping content, the AI's
  `apply_template`); a template applied to one page or added as pages leaves it. The
  Design panel's "Back to the template's design" re-applies it (editors/design-styles.md, Changing
  design items). A `.glad` file
  keeps it and drops one that is not a non-empty string; PPTX export leaves it out.
- **Decoration kinds:** an element without a `role` may say what decoration it is with
  `deco`: `ground`, `accent`, `card`, `divider`, `border`, `ornament-line`, `connector`,
  `ornament`, `texture` or `drawing` (part of an illustration: chart strokes, icon strokes,
  seams drawn as lines; a style never restyles it, so every part of one drawing carries it,
  axes and dots included). An ornament piece says its kind with `ornamentKind`
  (`corner`, `divider`, `sticker`, `edge`, `frame`), only with `deco: 'ornament'`. A
  texture is a full-bleed element with `deco: 'texture'` at the bottom of the page (no
  page field). An element never has both `role` and `deco`; one with `deco` is still
  decoration for Keeping content. `deco` is optional for now: the validator requires it
  on decoration once every template is annotated.
- **Partly restylable templates** (owner, 2026-10-21): a template whose decoration or
  texture is painted into a picture (paper grain or pencil strokes inside an
  illustration, a frame around an empty middle, a texture or ornament drawn as a
  picture) is listed in `packages/templates/partly-restylable.json` (template id →
  reason, in id order). Changing its design items (colour, fonts, lines…; editors/design-styles.md,
  Changing design items) changes its elements, never what is in the picture, so that
  part keeps its look. Whole-style restyling is gone: the mark says only that. Two
  sources fill it: the "not fully restylable" list of a Dot delivery report (its Chinese
  heading is in `tools/import-delivery-core.mjs`), which the import's `restyle` step
  adds with the reason `Dot: …` (IMPORT.md), and every template that uses a picture the image library
  leaves out as a frame, texture or ornament (`assets/library-exclude.json`, IMAGES.md
  §12), which the import's `library` step adds with the picture and why. A reason
  already there is kept. The validator (`scripts/validate.mjs`, full run) fails when
  an id is not a template, a reason is empty, the ids are out of order, or a template
  with such a picture is not listed. Nothing reads the mark yet; a hint where design
  items are changed (the Design panel, editors.md) or a gallery card could read it once
  the catalogue carries it. Acceptance: `partly restylable marks name existing
templates, each with a reason`, `a template with a decoration picture must be marked`,
  `a delivery's list joins the marks, earlier reasons kept`
  (`packages/templates/src/partly-restylable.test.ts`).
- **Drawn and compound lines:** shapes and lines take `strokeKind` (`hand-drawn`, `yarn`,
  `stitch`, `chalk`, `woodcut`, `brush`, `crayon`, and the realistic kinds
  `machine-stitch`, `sashiko`, `back-stitch`, `darning`, `topstitch`, `saddle-stitch`,
  `stem-stitch`, `cross-stitch`, `blanket-stitch`, `jute`, `cotton-cord`, `braid`, `wire`,
  `beads`, `chain`, `zipper`) with `strokeParams` (`wobble`, `pressure`, `grain`,
  `taper`, `segment`, each 0–1); dash patterns stay in `strokeStyle` (the realistic
  kinds ignore them and the compound type; the validator warns). How each kind looks, what each parameter does and how the exports draw
  them: editors/design-formatting.md, Drawn and compound lines. Lines take `strokeCompound` as shapes do
  (editors/design-formatting.md, Shape outline), and PowerPoint's `cmpd` on a line's `a:ln` exports and
  imports as it.
- **Custom properties:** `custom` lists the top-level properties of an element the user
  set by hand (`fill`, `stroke`, `strokeWidth`, `fontFamily`, `color`, `animation`,
  `filters`, `recolor`, `radius`, `shadow`…; `runs` when they formatted part of a text);
  a style leaves them as they are. A property joins the list, once, when an edit changes
  its value; the look counts (`LOOK_KEYS` in `utils/custom.ts`: colours, fills, outlines
  and drawn lines, opacity, fonts and text formatting, corners, masks, shadows and
  effects, animations, photo filters and recolour, a shape's adjustments (`adjust`), an
  icon (`generated`: any change to it, so later styles leave that icon alone entirely),
  a chart's look (`chart`: its options and series colours, not its data or titles) and
  its cells' look in a table (`rows`: fills, borders, vertical alignment and text
  formatting, not text, sizes or added rows and columns)), never place, size, text,
  picture source or crop. It is recorded where the editor commits element edits (every
  panel, toolbar, keyboard command, adjustment handle and Format Painter goes through the
  store's `updateElements`, a table cell's text box included, which marks the table's
  `rows`, and the in-place text editor through `setEditedText`), and for each
  element an AI design op (`design_apply`, `gladoffice design apply`) names. Applying a
  template, keeping content, themes (also the AI's `applyTheme` and `restyle_design`),
  Recolor, Animate All and new elements record nothing. What a PowerPoint deck brings
  was set by hand in PowerPoint: its import marks `animation`, `animations`, `filters`
  (other than neutral) and `recolor` on the elements that have them.
- **Page `custom`** lists what the user set on a page by hand: `transition`, recorded
  when they set a transition, its duration or Apply to All in the Animate panel or
  through the AI's `setTransition` op (`setTransition` and `transitionToAll` in
  `animation/effects.ts`), and on import when a PowerPoint slide has one; and
  `background`, recorded when they set the page's fill or picture or Apply to All in
  Format Background, or through the AI's `setFill` (with `page`) and `setBackground`
  ops (`setBackgroundFill`, `setBackgroundPicture` and `copyBackground` in
  `utils/background.ts`). Reset Background takes `background` off again. Keeping content
  carries a page's transition and its background (fill and picture) only with their
  marks.
- A template never carries `custom` on an element or a page (the validator rejects it;
  Save as template drops it).
- **Files:** a `.glad` file keeps all these fields and drops malformed ones on load. They
  are GladOffice's own: PPTX export leaves out `deco`, `ornamentKind`, `custom` and
  `design`.
- **Validator** (`validate-rules.mjs`, shared by templates and documents): `deco` and
  `ornamentKind` take only the values above, `ornamentKind` only with `deco: 'ornament'`,
  never `deco` with `role`; `strokeKind`, `strokeParams` (all five, each 0–1) and
  `strokeCompound` only on shapes and lines; a document's element and page `custom` are
  lists of names and its `design` has items (design item → option id) and a version (the
  validator still checks the old `style` until packages/templates moves to `design`); a
  template carries no `custom` (`validate-core.mjs`). A line's `strokeStyle` is `solid`,
  `dashed`, `dotted` or `dash-dot`.
- **For the style engine:** the DOM-free entry `@gladoffice/artboard/model`
  (`packages/artboard/src/model.ts`) exports, besides the types and the lists above,
  `ELEMENT_ROLES` and `ElementRole` (`roles.ts`), `NEUTRAL_FILTERS` (`types.ts`),
  `LOOK_KEYS` (`utils/custom.ts`) and `LUCIDE_STROKE` (`icons/lucide-stroke.ts`, a module
  without runtime imports that the icon loader re-exports). Acceptance: `model entry
carries what the style engine reads` (`packages/artboard/src/model.test.ts`).
- Acceptance: `deco, ornament kinds, custom properties, drawn lines and the style survive
saving`, `malformed style fields are dropped on load`
  (`packages/artboard/src/export/gladoffice-file.test.ts`), `a drawn line kind draws its
plain stroke until drawn kinds are drawn` (`export/svg.test.ts`), `a property set in a
panel joins the element's custom list once`, `moving, sizing, content and derived syncs
record nothing`, `a font, a colour or formatting part of a text records it`, `animations
and photo filters and recolour set by hand are custom`, `a look pasted on a group marks
its children`, `a template, a theme or Recolor records nothing`, `duplicating, copying,
grouping and ungrouping keep the style fields`, `an AI design edit counts as an edit by
hand`, `an AI theme records nothing, nor does a new element`, `a page transition set
by hand is custom`, `a hand-set icon, chart, table cell or shape adjustment is custom`,
  `a chart's data and a table's text and rows record nothing`, `a page background set by
hand is custom`
  (`packages/artboard/src/utils/custom.test.ts`), `decoration kinds take the listed
values, an ornament kind only on an ornament`, `an element with a role has no decoration
kind`, `drawn lines and compound lines on shapes and lines`, `custom properties never
appear in a template; a document may carry them`, `the validator lists the same style
values as the document model`, `a page's custom marks are checked like an element's`,
  `lines take every dash style the editor draws`
  (`packages/templates/src/roles-validate.test.ts`), `animations, picture looks and
transitions from PowerPoint count as set by hand`
  (`packages/pptx-artboard/tests/import.test.ts`),
  `compound lines and style fields round-trip through PowerPoint`
  (`packages/pptx-artboard/tests/lines.test.ts`).

### Light and dark (owner decisions, 2026-10-28 and 2026-11-01)

Website and mobile-app templates export a light and a dark scheme (editors/design-styles.md, Light and dark
colours). The engine reads a template's roles from the colours its elements use by role and
decoration (stylepick.md 5.10), so a text's `role` and a panel's `deco` decide which colour
of the other set it takes. Since 2026-11-01 every website and app template stores both
schemes, written out like a design tool's variable modes:

- **`colorScheme`** (top level, last key): `light` and `dark` (the eight roles, lowercase
  `#rrggbb`), `shown: "dark"` for a template designed dark, and `map`, the other set's colour
  of every page, element and kind (`schemeColourMap`, editors.md, Written out). The sets are
  the template's own when it stores them, else stylepick's `schemeOf` (what the editor's
  design service works out for a template without one); the map is always worked out from
  the template as it stands. A template whose every colour keeps its place has no `map`.
- **Written by a tool.** `bun tools/store-schemes.ts [ids…]` (`tools/schemes-core.ts`) writes
  it after the last key, the sets on one line each and the map one line per element, every
  other byte kept; it is deterministic and idempotent (a fresh template is not rewritten).
  `--check` writes nothing and lists the templates whose stored scheme is missing or differs
  from a fresh computation (exit 1). A change to a template's colours, roles or decoration
  runs it again; the delivery import does (`tools/import-delivery.mjs`, step `schemes`, after
  `deco`). The map is never edited by hand: a scheme that reads badly is fixed in the
  template's own colours, roles or decoration, or in its stored sets, and the tool run again.
- **Validator** (`validate-core.mjs`, `colorSchemeProblems`): an **error** when a website or
  app template has no `colorScheme`, or any template's is malformed (a role missing or not
  lowercase `#rrggbb`, `shown` other than `"dark"`, a map key that is not one of the
  template's page or element ids, a kind other than `text`, `fill` and `panel`, a pair that is
  not `#rrggbb` to `#rrggbb`). An error, not a warning, as every other field a template must
  carry (`created`, roles): the tool writes it in a second, so nothing waits on a person.
  Whether the map is fresh is the tool's `--check` and the test suite's
  (`packages/templates/src/schemes.test.ts`), not the validator's: it needs the engine.
- **Translations** are untouched: they carry texts, fonts and sizes by element id, never
  colours, and the source hashes cover texts only.
- **Readable in both.** A text that fails AA in a scheme (the website QA scan, quality.md) is
  fixed per template later; the batch fixes nothing by hand.

Acceptance (`packages/templates/src/schemes.test.ts`): `the tool writes the scheme and its
map after the last key, keeps every other byte and is idempotent`, `a template that stores
its sets keeps them; only the map is worked out again`, `the validator requires a
well-formed stored scheme on website and app templates`, `every website and app template
stores a well-formed scheme`, `every stored colour map is what the tool works out now`;
`a document made from a template keeps its colour scheme, the map under the new page and
element ids` (`packages/artboard/src/utils/scheme.test.ts`); `a colour the written map does
not hold is worked out as before (an element added after it was written)`
(`packages/artboard/src/export/html/scheme.test.ts`).

### Sound and captions (video templates, 2026-11-12)

A template of a video category (`video`, `mobile-video`, `social-story`) may carry the
sound and captions a video document has (video.md, 1, Templates with sound and captions),
top level, after `pages`:

```json
"audio": [
  { "id": "music", "track": "music", "src": "", "piece": "classical-bach-air", "name": "Air",
    "start": 0, "duration": 15000, "offset": 0, "volume": 0.6, "fadeIn": 500, "fadeOut": 1500,
    "loop": true },
  { "id": "whoosh", "track": "sfx", "src": "whoosh", "name": "Whoosh", "start": 2000,
    "duration": 600 }
],
"captions": {
  "cues": [{ "id": "cue1", "start": 0, "end": 2500, "text": "First line\nsecond line" }],
  "style": { "font": "Inter", "size": 0.05, "color": "#ffffff", "background": "plate",
    "position": "bottom" }
}
```

- **`audio`**: any number of clips (no product limit; the validator stops at 10,000 as a
  guard against a corrupt file), each with a unique non-empty `id`, `track` `music`, `sfx`
  or `voice`, a `name`, `start` (ms, ≥ 0) and `duration` (ms, > 0), and optional `offset`
  (ms, ≥ 0), `volume` (0 to 1), `fadeIn` and `fadeOut` (ms, ≥ 0), `rate` and `loop`. Its
  source is one of three, never bytes:
  - a music library piece: `piece` its id (the library's catalogue, video scores included)
    and `src` `""`;
  - a built-in sound's id in `src` (`packages/music-core/src/sfx/groups.ts`);
  - a **synthesized sound** on the `sfx` lane: `synth` holds one recipe as data
    (`{ recipe, params?, seed, gainDb, pan? }`, video.md, 1, Audio tracks; the recipes and
    their ranges in sound-effects.md, Recipes) and `src` is `""`.
    A clip has no `score`: a template names library music by its id only, so it follows
    library updates; a document made from it stores the score (video.md, 1, Score snapshot).
- **Music and effects only from our own sources** (owner decision, 2026-11-25, reversing
  the sound file of 2026-11-21): a template's music is music-library pieces (clips naming
  a piece id, with their cut, volume and fades) and its sound effects are clips on the
  `sfx` lane (synthesized recipes or built-in sounds). No template stores recorded audio:
  an MP3, M4A, WAV, Ogg or any other `asset:` file, a data URL or an address in `src` is
  an error, so every sound in a template stays editable (each effect its own clip) and
  can be swapped for another piece. A score composed for one film enters the music
  library as a video score (music-library.md, Video scores) and the template names it.
  - **SR2 split** (2026-11-25): the 206 templates whose audio the SR1, SR2 and two own
    imports of 2026-11-21 had replaced by one mixed `asset:<id>.mp3` were rebuilt from
    the deliveries' parts: the score (`score.gladmusic`, the development JSON read with the
    music-core reader of 3e0c913d07^ and written as schema 2) joined the
    library as a video score, the template's music lane plays it (split where the mix had a
    deliberate silence, faded where the mix faded) and each effect of `sfx-only-ops.json`
    is one `synth` clip at the place its op put it. Five keep their effects but not their
    SR2 score (owner decisions, 2026-11-25): `story-tidewater-album-release-g35048` plays
    `light-electronic-06` "Kites of Glass" again (as before SR2 D05: 20.357 s at volume 0.7,
    a 1.6 s fade out), `video-how-a-battery-stores-energy-g35211` the new piece
    `light-electronic-21` "Tines Over Still Water" cut to the film, and
    `video-how-soap-lifts-grease-g35210` (its score did not convert),
    `video-how-a-vaccine-trains-your-body-g35217`
    and `video-kitchen-before-and-after-g35281` their pieces of before SR2. Ferro Light's effects
    (an Opus demo's, not Dot's) were rebuilt from the generator its session log kept, as its
    scratch folder was gone; the reverb sends of five of its sounds are dropped (a clip
    carries no reverb tail), as Handful's one. The MP3s in the packs
    `img-20261121sr1-01.tar`, `img-20261121ta-01.tar`, `img-20261122fcm-01.tar` and
    `img-20261121sr2*-01.tar` are no longer used (asset cleanup).
- **`captions`**: `cues`, each with a unique `id`, `start` and `end` (ms, `end` at least
  200 ms after `start`, cues in order and not overlapping) and `text` (at most 500
  characters, `\n` breaks a line); `style` optional, as video.md, 10 has it (`font` a
  hosted family, `size` 0.02 to 0.12, `color` `#rrggbb`, `background` `plate`, `outline` or
  `none`, `position` `bottom` or `top`).
- **Validator** (`validate-core.mjs`, `soundProblems`): an error when a template of another
  category has `audio` or `captions`, or when either is malformed as above.
- **Translations** carry the cue texts by cue id (`captions`, Translations, Storage),
  next to the element texts; a cue without a translation stays in English.

Acceptance (`packages/templates/src/sound-validate.test.ts`): `the validator accepts sound
and captions on video templates only`, `the validator rejects bytes in a template's audio`,
`the validator rejects malformed clips and cues`, `the validator rejects recorded audio files
in a template's audio`, `the validator accepts synthesized effects on the sfx lane only`,
`the validator takes more than 64 clips`, `every synthesized effect of a template is a valid
recipe` (audio-core's `validAudioSynth`, the file reader's check).

### Design templates from video templates (owner decisions, 2026-11-15 and 2026-11-16)

The video templates made before the motion guidance (TASTE.md §15) become ordinary Design
templates with light motion (2026-11-16: the Design editor has the Animate panel,
auto-animate and video and GIF export, and most Design templates carry entrance
animations); the Video library later keeps only templates made under the new guidance. The
conversion is programmatic and cheap: a template is never redone by hand. After a
20-template pilot the owner approved the run over every old video template (2026-11-16),
some of them becoming slides. The 15 step-6 templates (redone or made under the new
guidance, `tmpl/video-v2-int`) and later new-standard ones are not converted and stay in
Video. Once the converted templates are on `next`, the old ids leave the video categories
(their files are removed; each converted template's `from` names its old id; nothing was
published, so no redirects).

- **Where they go.** The 9:16 videos (`mobile-video-*`, `story-*`) go to a new Design
  category, **Vertical Post** (`vertical-post`, 1080×1920; its Chinese name is the owner's, in the artboard `zh` dictionary), apart from Social
  Post and from the Video editor's Story; it is not a video category, so its templates open
  in Design (`apps/web/src/template-counts.ts`, the artboard's `utils/pages.ts`). The 16:9
  videos (`video-*`) with 2 or more good pages (below) become **Presentation** templates in
  Slides at 1920×1080, whatever their content (owner, 2026-11-16); one left with exactly one
  good page goes to YouTube Thumbnail (1280×720, the same aspect) as that single page, like
  every YouTube Thumbnail template (`presentationLike` in the tool). A `video` template that is not 16:9
  never becomes slides or a thumbnail (2026-12-05): 1080×1920 goes to Vertical Post, 1080×1080
  and 1080×1350 to Social Post, each at its own size with no deck page role or fade added (a role the source page carries is
  a content role and stays); any
  other size (4:3, 21:9) is skipped with the size in its reason, as is any result whose size
  its category does not allow, a page's own height included and before the id is looked at, so a
  taken id never turns a skip into an error (Sizes by category, above; `categorySizeProblem`: a
  16:9 video of 2 or more good pages in a size a Presentation does not hold). A category without templates (Vertical Post until the conversion runs) has no catalogue file: the gallery and Home leave it out (`catalogCategories`, `packages/artboard/src/gallery/catalogSearch.ts`). Acceptance (`catalogSearch.test.ts`): `leaves out a category without templates, so All never loads its missing catalogue`.
- **The moment.** Each page becomes the frame in which every element has arrived and the
  composition is complete: the motion checker's last arrival of the scene (`lastArrival`,
  `video/motion-check.ts`: the end of the last entrance, or the last element's time start),
  or later when something leaves before the scene's last second (a burst, a caption
  replaced by the next, an intro line that exits): then the last such leave (its time's
  `end`, or the end of a step that takes it out, `leaving` in `video/motion-steps.ts`); at
  the latest the scene's last ms. A leave in the scene's last second is its way out (an
  outro) and does not count. What the player draws at the moment decides what stays: an
  element outside its time or after its exit is left out; every other element stays as
  written (its rest state, the static exports' final state, motion/principles.md 1.6).
- **The layout at rest.** The page as it stands at the moment is the design's resting
  layout: it reads as a still with every animation at rest, and page order is kept.
- **Light motion kept.** An element whose own `animation` is an entrance (`animationKind`,
  `animation/effects.ts`) keeps one entrance, simplified to the Design editor's presets:
  `scale-in` for effects that pop, zoom, stamp, slam, drop, flip or bounce in; `wipe` for
  reveals, wipes and drawn strokes; `rise` for text effects and anything that slides or
  flies in; `fade` for the rest. The entrances play automatically in the order the source
  started them (its compiled run times), one after another 80 ms apart (at most 1,800 ms
  for the whole stagger, so the page settles within the Design intro budget), each 500 ms
  (`rise` and `wipe` 600 ms), without the source's parameters, easing, split or sound. The
  template keeps its `motion.family` only.
- **What goes.** Every element's `animations` (exits, loops, emphasis and paths that only
  make sense in a video), an `animation` that is not an entrance, and `time`, `depth` and
  `camera`; each page's `advanceAfter`, `duration`, `transition`, `transitionSound`,
  `camera` (camera moves and whole-page pushes) and `notes` (beat and breath marks); the
  template's `motion` other than its family, `film`, `audio` and `captions` (music, sound
  and caption tracks), and the captions in its translations; `model3d` elements (3D) and
  short-lived particles (elements left out at the moment).
- **Pages and skips.** A page is good when it keeps at least 2 top-level elements (a group
  counting as one, as the validator counts them) and no element left out covered 40 % of
  the page or more; every other page is dropped, the first one too (2026-11-16: the rest
  is kept when at least one good page remains). The template is skipped (not converted,
  listed with the reason) when no good page remains, or when it is an asset pack: its id,
  name or tags name lower thirds, caption bars or a transition, title or overlay pack.
- **Slides.** A Presentation keeps 1920×1080 (no scaling). Its entrances are the same
  presets (a deck's automatic entrances). Each page gets a deck page role: its own when it
  is one (`DECK_PAGE_ROLES`), else `title` for the first page, `closing` for the last and
  `content` between. A page whose source had a transition gets a plain `fade` of 600 ms,
  the others none. Notes are left out (they held beat marks).
- **What stays.** Text, pictures, colours, element and page roles, `palette`, `styles`,
  `looks`, `uses`, `occasions`, `lang`, `created` and `author` (the design was made then,
  by that model), the `i18n` entries and the translation files (`translations/<lang>/`),
  with the keys of left-out elements removed.
- **Scaling.** A 16:9 video (1920×1080) is scaled uniformly to 1280×720 with the editor's
  resize (`resizeDocument`, `utils/resize.ts`: positions, sizes, type, strokes, radii,
  shadows, runs and groups' children by 2/3); translation `sizes` are scaled by the same
  factor. The converter reports every reading text (a text with a role, or any text not
  marked `deco`) that ends up below 14 px.
- **Identity.** A new id: the category prefix (`vertical-post-`, `social-post-`, `youtube-`, `presentation-`) and the source
  id without its own prefix (`story-`, `mobile-video-`, `video-`, or its category's id, such as
  `social-story-`; a few old ids have none); an existing id is an
  error, never overwritten. `from` (after `id`) holds the source template's id. The English
  name loses a trailing video word (`Reel`, `Video`, `Clip`, `Story`, `Short`, `Shorts`,
  `Intro`, `Opener`, `Teaser`, `Trailer`, `Prologue`) so it reads as a design; the English
  description's video words become design words (`intro` → `opening`, `shot` → `photo`,
  `sequence` → `layout`, `frame` → `panel`, `scene` → `page`, `video`, `clip` and `reel`
  → `design`), matching case; the other languages follow in the translators' pass; the English tags lose the video-category tags (`video`,
  `mobile-video`, `mobile video`, `social-story`, `social story`, `story`, `reel`, …) and
  start with the new category's id; an `i18n` tags list drops its first tag where the
  English list started with the category (the lists are aligned). The changed name and
  tags make the `i18n` entries stale (Source hashes): the delegated translators bring them
  up to date, as for any fixed English. Motion words left in the name, description or tags
  (`animated`, `plays`, `loop`, …) are listed for the same pass.
- **Duplicates.** Each converted template is compared with the Design templates of its
  category and the nearby ones (Presentation, Social Post, Poster, Flyer, Announcement, Quote, Banner,
  Card, Invitation, Infographic, Photo Collage, YouTube Thumbnail, Vertical Post): the
  share of shared words in the on-canvas text (Jaccard of the word sets) and the shared
  pictures. 0.5 or more of the words, or a shared picture with 0.3 or more, is a likely
  duplicate. Of a likely duplicate pair one is kept (owner, 2026-11-16): the remake when one
  is a remake of the other (`remakes.json`, `remakes/`), else the more complete one (more
  pages, then more pictures, elements and text); the other is not converted and leaves the
  Video library like the rest. A pair whose designs clearly differ may keep both by the
  owner's call (the two "We do not remember days" quote cards).
- **The tool.** `node tools/video-to-design.mjs <source id…> [--out <dir>] [--report
<file>]` writes the templates (default `templates/`) and their translation files, and a
  JSON report per template: the moment of each page, the elements left out, the pages
  dropped, the entrances kept, the small texts, the motion words and the closest Design
  templates, or the reason it was skipped. The pure functions are in
  `tools/video-to-design-core.mjs`. A run into the package marks the converted templates that use a painted frame, texture or
  ornament picture as partly restylable (`partly-restylable.json`), as their sources were.

Acceptance (`packages/templates/tools/video-to-design.test.mjs`): `a vertical video becomes
a Vertical Post with a from link and no video motion`, `a 16:9 video with 2 or more
good pages becomes a Presentation with deck page roles and plain transitions`, `a 16:9 video
with one good page is a single-page YouTube Thumbnail`, `a video that is not 16:9 never
becomes a Presentation: it goes to the category its size fits`, `a video of a size no Design
category fits is skipped with the reason`, `an empty first page is dropped and the rest kept`, `entrances become staggered Design
presets`, `a page with fewer than 2 elements is dropped`, `a template without a good page or an
asset pack is skipped`, `a landscape video becomes a YouTube
Thumbnail scaled by two thirds`, `an element outside its time at the moment is left out`,
`an element after its exit is left out`, `the name, description and tags read as a design`,
`translations follow the template, without left-out elements or captions`, `an existing id
is never overwritten`, `similar on-canvas text is a likely duplicate`; (`src/template-schema.test.ts`)
`the schema lists exactly the fields of the templates' types` (with `from`).

## Decoration inference

Owner decision, 2026-10-20 (the stylepick plan, step 4): every decoration element of the
templates gets its `deco` kind, proposed by rules and checked by a reviewer where the rules
are unsure; PowerPoint imports and older documents get the confident ones when opened.

- **`inferDeco(page, context) → Map<id, { deco, ornamentKind?, confidence, reason }>`**
  (`packages/artboard/src/template-rules/infer-deco-core.mjs`, pure, no Node or DOM: the
  design editor's model with the validator; the template tools reach it through
  `tools/infer-deco-core.mjs`). `context` gives the page's width and
  height and, for templates, what the manifest says about an `asset:` picture (its kind,
  prompt and description). It looks at elements with neither `role` nor `deco`; a
  `confidence` of 0.7 or more is confident. In page order (later is in front), the
  rules, first match wins:
  - **Groups:** a group holding any content (an element with a role, or a text with a
    letter or digit) gets nothing; its children are looked at one by one. A group made of
    decoration only is one piece: it gets the kind (an ornament, or the kind its id names)
    and its children get none.
  - **Text** is content and gets nothing, unless it is only ornament signs (✦ ❦ ✿ ★ …):
    an ornament (a `divider` when it is wider than three times its height or sits between
    rules, a `corner` in a page corner, else a `sticker`). Text without a role is listed
    for a role instead.
  - **Pictures** need what the manifest says, else they stay unsure: a full-page picture
    at the bottom whose kind is texture or pattern, or whose words say paper, grain,
    linen and the like, is a `texture`; a picture whose words or id name a corner, a
    frame or border, a divider or flourish, an edge strip, or a sticker, badge or stamp is
    an ornament of that kind (a border picture at an edge is an `edge`, around the page a
    `frame`); a long strip along a page edge is an ornament `edge`; a small cut-out is a
    `sticker`, less sure.
  - **Lines:** an arrow cap or a bound connector makes a `connector`, so does an id naming
    a route, rail, link or leader, a line whose two ends meet two different elements (not
    text), or a straight rail with three or more like nodes centred on it; a slanted line
    with an end on an end of another slanted line (a polyline drawn in segments: a chart
    line, a tick, a fold) is a `drawing`; any other line is a `divider` (unsure when
    slanted). A pen stroke from the Draw tab (`ink`) gets nothing.
  - **Shapes:** a filled shape covering the page (97 % of it, or 85 % touching three
    edges) is the `ground`, and so is a translucent or gradient shape over most of a
    picture holding no content (a scrim). `frame-border` is a `border`. An open drawn
    `path` with a stroke is an `ornament-line` (a `connector` when its id names a route,
    trail, rail or arrow). An outline without fill is a `border` (an ornament sign's shape
    outlined is a `sticker`). A shape behind content (one or more content elements in
    front of it, each at least 60 % inside it) is a `card`, or an `accent` when it backs
    one short text (a button, a chip, a tag; not a band from edge to edge) or an icon. A
    thin bar (at most 6 px or 1 % of the page, six times longer than thick) is a
    `divider`, or an `accent` along a page edge or as a progress track. Arrow and chevron
    shapes are `connector`s (an `accent` when they sit on a button). Ornament shapes
    (stars, sparkles, hearts, flowers, leaves, bursts, seals, suns, quote marks …)
    smaller than 4 % of the page that stand alone (not one part of a drawing made of
    shapes) are ornament `sticker`s (`corner` in a corner); `scalloped-edge` or `wave`
    along an edge is an ornament `edge`; any other filled shape is an `accent`. A shape
    with neither fill nor outline (a link target) gets nothing.
  - Unsure results (below 0.7) and elements no rule places are reviewed with the page's
    render (`tools/render.mjs --deco`); content that lacks a role gets none and is listed.
- **`tools/infer-deco.mjs`** mirrors `infer-roles.mjs` (its options are listed in the
  file). It fills missing `deco` (and `ornamentKind`) only where confident or decided,
  right after each element's `id` in the file's own spacing, never re-serialising the
  JSON; a value an author set is kept. `--decisions <file>` takes reviewed values, keyed
  `"<template>/<page id>/<element id>"`, each `"<deco>"`, `"ornament/<ornamentKind>"` or
  null for none; `--unsure <file>` writes the unsure ones for review; and
  `--authored <directory>` refreshes inferred values, keeping those present in the
  matching templates from before automatic annotation.
- **`tools/render.mjs --deco`** draws each decoration kind as a labelled outline, as
  `--roles` draws roles.
- **Imports and older documents:** opening a PowerPoint deck or a `.glad` file fills `deco`
  where the inference is confident (`fillDeco`, `packages/artboard/src/utils/deco.ts`);
  an element with a role or a `deco` keeps it, and an unsure one gets nothing. A page with prints
  (Keeping content, Samples) came after the kinds: opening writes nothing into it.
- Acceptance (`packages/templates/src/infer-deco.test.ts`,
  `packages/artboard/src/utils/deco.test.ts`): `a page-filling shape is the ground and a
translucent shape over a picture is a scrim`, `a shape behind content is a card and
behind one short text an accent`, `lines are dividers, connectors or rails`, `slanted
lines joined end to end are a drawing`, `outlines are borders and open paths ornament
lines`, `ornament shapes, signs and pictures get their ornament kind`, `a full-page
texture picture at the bottom is the texture`, `text and groups holding content get no
decoration kind`, `writes decoration kinds into either file layout without changing
anything else`, `keeps authored kinds and applies reviewed decisions`, `refreshes
inferred kinds while keeping authored ones`, `an import gets only confident decoration
kinds and keeps its own`, `an imported chart line drawn in segments is a drawing`, `a page with
prints gets nothing`.

## Named fields

Design of 2027-01-01, for after 1.0.0-alpha.1; nothing of it is built. A form that asks "Who
receives it? What for? When?" and fills a certificate needs a template that says which text is
the recipient. Roles are not enough: a certificate has a `name` for the recipient and one for
each signer.

**One idea: a field is a name in double braces, and it stands in one of two places.**

- In a text, as today: `Dear {{Name}}`. It is filled where it stands.
- New: as the **layer name** of a text element (`name`, which every element may have since the
  first format). A text whose layer name is `{{Recipient}}` and nothing else is that field as a
  whole; its text is the sample, "Camila Torres", so the template still looks finished in the
  gallery and in every language.

What follows from it:

- **No format change.** Every version reads and saves a layer name. A version that does not know
  named fields shows a layer called `{{Recipient}}` and an ordinary text. A new element property
  would be dropped or refused there, and a list of fields beside the pages would point at
  elements that are copied, deleted and translated without it.
- **The name outlives the filling.** After `{{Name}}` in a text is filled, the field is gone; a
  layer name stays, so the form can be opened again and a value corrected.
- **Translations need nothing:** they replace an element's text by its id, never its name. Field
  names are English in the file; the known ones are shown in the interface language, and a name
  that is not known is shown as it is.
- **Names match as `merge` and Bulk create match them:** trimmed, without regard to case
  (`MERGE_FIELD`, `@gladoffice/platform/text`). Two elements of one name take the same value (a
  title and its shadow).
- **Lists** use merge's dotted names ([cli-merge.md](cli-merge.md), Repeating table rows):
  `{{Items.Name}}`, `{{Items.Price}}`, `{{Jobs.Employer}}`. The nth `{{Items.Name}}` in reading
  order belongs to entry n. The price of entry 5 carries the same name as every other price, so
  nothing in the file is numbered. Entries a page has no place for are reported, never dropped
  silently; the texts of places left over are removed, and so are groups left empty (Keeping
  content, Groups left empty).
- **The role stays** and says what kind of thing the text is; the field says whose.
- Morph pairs elements by layer name first (`animation/morph.ts`), and the HTML export writes
  layer names. Named fields are therefore for designs; a deck gets them only after its Morph
  transitions are checked.

**The names** are few, so that one table fills many templates: `Title`, `Subtitle`, `Date`,
`Time`, `Place`, `Address`, `Price`, `Contact`, `Email`, `Phone`, `Website`, `Organiser`,
`Message`, `Small print`; certificate `Recipient`, `Award`, `Reason`, `Signers.Name`,
`Signers.Role`; invitation `Names`, `Host`, `RSVP`; menu `Items.Name`, `Items.Text`,
`Items.Price`, `Hours`; résumé `Name`, `Job title`, `Profile`, `Jobs.Role`, `Jobs.Employer`,
`Jobs.Dates`, `Jobs.Text`, `Education`, `Skills`. A text that holds two facts ("Saturday 9 May,
10:30") is one field, named by the first; the form shows the sample, which says what goes in.

**Who uses it**, all through one module beside Bulk create's `pageFields` and `fillFields`
(`packages/artboard/src/utils/bulk.ts`), which learns to read layer names as well:

- Bulk create: a column `Recipient` fills the named text; a template needs no preparation. Its
  toolbar button still shows only for `{{…}}` in a text, else it would show on every template.
- The assistant: an op `fillFields {page?, values}`, one undo step. The page summary already
  carries layer names, so the model sees the fields without a new tool.
- CLI and MCP: `merge` takes a `.glad` design with the `--data` it takes today: an object fills
  it, an array of records makes a page each. Names nothing matched are reported as now.
- Keeping content does not change: filling makes a text the user's, as any edit does (Samples).

**What the user would see** (a proposal; no interface is decided). Use this template opens the
design as today. Where the template has named fields, a panel beside the page lists them in
reading order, each with the sample as its grey placeholder; what is typed appears on the page at
once. An empty field keeps its sample, and the panel says how many samples are left. Closing it
loses nothing, and the File menu opens it again. Templates without named fields show no panel.

### Finding the fields of existing templates

A script read the role, id, words and place of every text and proposed a field. It was written on
60 templates of the five kinds and then left unchanged for a new random draw of 60, 12 a kind
(event posters: posters with a date or time and a place). Every proposal was read by one reader,
from the texts and not from pictures. 3 of the 60 had been seen before the rules were written.

| Kind         | Fields | Wrong     | Templates with a fact missed | Templates all right |
| ------------ | ------ | --------- | ---------------------------- | ------------------- |
| Invitation   | 86     | 6 (7 %)   | 4 of 12                      | 4 of 12             |
| Certificate  | 93     | 6 (6 %)   | 8 of 12                      | 1 of 12             |
| Event poster | 93     | 3 (3 %)   | 7 of 12                      | 4 of 12             |
| Menu         | 170    | 11 (6 %)  | 10 of 12                     | 2 of 12             |
| Résumé       | 140    | 17 (12 %) | 12 of 12                     | 0 of 12             |
| Together     | 582    | 43 (7 %)  | 41 of 60                     | 11 of 60 (18 %)     |

Wrong: the field's name says something the text is not. Missed: a fact of the sample (a signer, a
dish's description, a job) is in no field, so it would stay on the user's page. `Details` and
`Small print` counted as right, although they say little.

- **A guess at the moment of use is out.** Four templates in five would leave a stranger's signer
  on a certificate or put a name where the course belongs, and the user would have to check
  every field.
- The misses are mostly in the data, not in the rules: names with the role `heading` or `label`,
  ids such as `text14`, dish descriptions that are `label`s, whole menus and careers in one
  text. More rules would mend some and break others.
- Equal prices were joined as one field, which shifted the prices after them. Without numbers in
  the names (Lists, above) that fault cannot happen; it is counted as found.
- Not measured: the other kinds, and whether a render would change a judgement.

**So the names are written into the templates once, and checked.** The script proposes; a model
reads each template's texts with its picture and confirms, corrects and adds; a check refuses a
`{{…}}` name outside the list, a certificate without `Recipient` or an invitation without `Date`,
and a list whose entries do not line up. Order: certificates (139) and invitations (221), where a
form helps most and the texts are few; then event posters (132); then menus (141). Résumés (246)
come last or never: half their content is lists inside one text, and the assistant or typing on
the page serves them better. New templates of these kinds carry the names from the start
(AUTHORING.md, when this is built).

**Order of work:** the module with Bulk create, the op and `merge`; the names in the certificates;
then the panel. The first two help without the panel: a table of names fills any certificate.

Acceptance, when built: `a text whose layer name is a field takes the column's value`, `a field
can be filled again after it was filled`, `two texts of one field take the same value`, `the nth
price belongs to the nth dish, equal prices too`, `entries without a place are reported`, `a
template with named fields opens in the version before them and keeps them when saved`, `the Bulk
create button shows only for fields in a text`, `merge fills a .glad design`.

## Keeping content

Applying a template to a document with content keeps the content and takes the
template's design, as PowerPoint's Designer and layouts do: a presentation template on a
deck, and (2026-10-15) a design template on a design, a website template on a website,
an app template on an app. The code is `packages/artboard/src/keep/`; Slides, Design and
Website & App share it.

- **The choice** (owner decision, 2026-12-05: on the preview page, no dialog): the template
  library's preview page, opened from an editor (design.md, Template library in the
  editor), shows the choices directly in place of its "Use this template" button
  (`templateChoices`, `packages/artboard/src/components/library/choices.ts`; each button
  carries `data-template-choice="<id>"`, its hint under its label; Enter takes the default).
  An empty document, or a deck of empty placeholders, keeps the one "Use this template",
  which takes the template whole (all its pages), as from Home. A template of another kind
  than the document (a website template on a design, an app template on a website) offers
  "Replace the current page", "Add as new pages", "Replace the whole design" and "New
  file". A deck with content offers, for a presentation template:
  - "Apply to every slide" (the default), hint "Keeps your content": every slide is
    redesigned with its own content.
  - "Apply to this slide", hint "Keeps your content": the current slide only.
  - "Add as new pages": the template's slides with their sample content, after the
    current one (unchanged).
  - "Use the template's sample content", hint "Replaces every slide" (or the size it
    changes to): the old "Replace the whole design". It is marked as destructive the same
    way (owner decision, 2026-11-10): its label and border take the danger colour, not a
    filled red button, in both themes; "Apply to every slide" keeps its look
    (`the destructive choice is never the default, in every kind`, `choices.test.ts`; the
    choice dialog's own rule, used elsewhere: `a destructive choice that is not the default
shows the danger colour without a fill`, `OverlayHost.test.ts`).
  - "New file" (owner request, 2026-11-21), right below it: see below.
- **The choice in Design and Website & App:** a design, website or app with content is
  offered the same for a template of its kind:
  - "Apply to every page", hint "Keeps your content" (the default; only when the
    document has more than one page): every page is redesigned with its own content.
  - "Apply to this page", hint "Keeps your content" (the default with one page).
  - "Replace the current page", "Add as new pages" and "Replace the whole design" with
    the template's sample content, as before.
  - "Replace the whole design" is marked as destructive (owner decision, 2026-11-09): its
    label and border take the danger colour, not a filled red button, in both themes
    (`a destructive choice that is not the default shows the danger colour without a fill`).

  - "New file" (owner request, 2026-11-21), right below "Replace the whole design":
    see below.

  The document keeps its size: the template is laid out to fit it, as "Add as new
  pages" does (a website's long pages keep their proportion to the window height).

- **New file** (owner request, 2026-11-21): in all four editors (Design, Slides, Website &
  App, Video) the last choice, directly below the one that replaces the whole
  document, opens the template as a new document in a new tab, as New from template makes
  it (`docFromTemplate`, through the host's `openNew`), in the language the preview
  shows; the open document is left as it is. The new tab is "Untitled …" of its kind,
  never the template's name, and its first save suggests its first page's title
  (shell.md, Names never come from a template; owner decision, 2026-11-25). Applying a
  template in any of these ways never renames the document. A video template's library music is
  rendered into the new file first. Without a host that opens new documents the choice
  is not offered. Tests: `New file opens the template as a new document and leaves this
one unchanged` (`packages/artboard/src/components/panels/templates.test.ts`).
- **Entry points** (owner decisions, 2026-11-21 and 2026-12-05): every way into a
  template from an editor ends on the same preview page with the same choices and the same
  code (`useTemplate`, `packages/artboard/src/components/panels/templates.ts`): the rail's
  Templates button, the Design panel's Change layout, an empty state's Choose a template,
  Open template file… (File menu), and a template the shell sends in insert mode
  (libraries.md, 5), which opens the editor's library on that template's preview in the
  language the shell's preview chose. It is refused (the shell opens the template apart)
  when the template is not in the editor's library, and in Slide Master view. Tests: `a
deck with content sees the five choices on the preview page`, `a design with content sees
its choices and a video its two`, `the destructive choice is never the default, in every
kind`, `an empty document keeps Use this template, which takes the template whole`
  (`packages/artboard/src/components/library/choices.test.ts`), `the preview page shows the
choices instead of Use this template`
  (`packages/artboard/src/components/library/TemplateLibrary.test.ts`), `a template from the
shell's library opens on the editor's preview page`
  (`packages/artboard/src/components/panels/libraries.test.ts`).
- **A video** (owner decision, 2026-11-21) never keeps content: another video template's
  scenes, timing and music do not fit the user's. Its preview page offers only "Replace
  the whole design" (in the danger colour, not the default) and "New file" (video.md, 1).
- **The template's language** (owner request, 2026-11-02; on the preview page,
  2026-12-05): the preview's Language list (shell.md, Preview language;
  `templateLanguages`: the template's own language marked "(original)", then its
  translations; it starts at `defaultTemplateLanguage`, the interface language when the
  template has it, else its own) decides the text that the choices bringing the
  template's own text in bring ("Replace the current page", "Add as new pages", "Replace
  the whole design", "New file", in a deck "Add as new pages" and "Use the template's sample
  content", and Add this page): the template as the preview shows it, in that language. The
  choices that keep the user's content ("Apply to every page/slide", "Apply to this
  page/slide", Use this layout on the current page) take only the design. Tests: `applies
the template in the language the preview shows`
  (`packages/artboard/src/components/library/TemplateLibrary.test.ts`),
  `Replace the whole design brings the template's text in the chosen language` (E2E,
  `e2e/web/apply-template-language.spec.ts`).
- **One template page** (owner decision, 2026-12-05): on the preview page opened from an
  editor, every page of the template (its thumbnail in the page strip, shown for a
  one-page template too) has two buttons:
  - **Add this page** (`data-template-page-add`): that page with its sample content, in the
    preview's language, laid out for the document's size with fresh ids, goes after the
    current page; when the current page is empty (a slide with only empty placeholders;
    any other page with no elements; never a page with speaker notes, comments, a
    background picture, a print texture (grain) or a background the user set, which would be
    lost, nor a generated
    standard page) it replaces it, and the links, sections and custom shows of that page go to
    the new one; it keeps an id of its own, which says that its notes are samples (Samples). It
    becomes the current page. The page it goes after is
    the one shown when the button was pressed, whichever page is shown when its pictures
    have loaded; only that template page's pictures are fetched and kept in the document
    as data (`inlineTemplatePage`, the agent's path too). Its links to the template's other
    pages go to the document's page of the same name, else they are dropped (never a link
    to nowhere). A text editing, crop or Edit Points left open is ended first, so the
    page is its own undo step (`endGestures`, `packages/artboard/src/store/end-gestures.ts`,
    which the agent's one-page call runs too). After the preview's language changes, the
    buttons wait for that language's text; a translation that did not load is never taken
    for that language (the loader marks a translation with its `lang`; a template that says
    none is in English), not even over the page drawn before the switch (the preview says "Could not load template" with Retry, as any
    template that did not load).
  - **Use this layout on the current page** (`data-template-page-layout`; only where the
    template keeps content: a template of the document's kind, never in a video): the
    current page is redesigned in that template page, keeping its content (Filling,
    Nothing is lost; the page choice is that page instead of the best fit), as "Apply to
    this page" does; it keeps the document's record. The redesigned page keeps the
    source page's identity (`identity`, `keep/apply.ts`): a website post stays a post (its
    role and `post`, a draft too), a hidden page stays hidden. The page after it, for what
    had no room (Nothing is lost), is hidden after a hidden slide; in a website it is a draft, kept
    out of the export, when the source is a draft or hidden
    (`hidden` is a slide's, skipped only in a deck's show and export: design-slides-more.md,
    Schema 3), and a plain page after a published post, so blog
    lists never show the post twice. The template page's own
    responsive layout (`autoLayout`, `responsive`) comes with it. A generated standard page
    is never redesigned (convert it first): one guard, `layoutRefused`
    (`keep/template-page.ts`), for the editor's Use this layout and Apply to this page and the
    agent's and CLI's call.
    Each is one undo step and closes the library; Add this page says "Page added" with Undo
    on the toast. The code is `packages/artboard/src/keep/template-page.ts`
    (`addTemplatePage`, `layoutPage`, `templatePageStep`; the keep option `layout`) and
    `packages/artboard/src/utils/empty-page.ts` (`isEmptyPage`, `isEmptyDeck`), shared with
    the agent's `apply_template` `templatePage` and the CLI's `design apply-template
--template-page` (agent-editors.md, One template page). Tests: `Add this page inserts after
the current page or replaces an empty one`, `Use this layout on the current page keeps its
content in the chosen template page`, `an empty deck is one slide of empty placeholders`,
    `a slide with speaker notes or comments is not empty: the page goes after it`, `Use
this layout keeps a website article as a post, so a draft stays out of the export`, `a
link to another template page goes to the document's page of that name, else it is
dropped`, `a background the user set is content: that slide is kept and the page goes after
it`, `links, sections and custom shows follow a replaced empty page to the new one`, `sample
notes that came in place of an empty slide are still samples, and go with the next template`, `a generated page
is never replaced nor redesigned`, `an empty draft article is not replaced: the page goes after
it and the export still skips the draft` (a website article is never empty: its post holds
    the date, tags and draft mark), `every page Use this layout makes of a draft stays a
draft, so the HTML export holds none of its text`, `a published post's spill page is a plain
page, so blog lists never show the post twice`, `a hidden page's spill page stays out of
the HTML export, as a draft's does`, `Use this layout keeps the template
page's responsive layout`, `names the template page range`
    (`packages/artboard/src/keep/template-page.test.ts`), `each template page offers Add
this page and Use this layout, one undo step each`, `Add this page fetches only that
page's pictures and goes after the page it was asked on`, `a crop left open never
swallows the template page's undo step`, `the editor's Use this layout refuses a generated
page, as the agent's call does`
    (`packages/artboard/src/components/panels/templates.test.ts`), `Add this page puts that
template page after the current one, in one undo step`, `after a language switch the page
buttons wait for that language, never the one before`, `My content shows the page at the
document's size, not the template's`
    (`packages/artboard/src/components/library/TemplateLibrary.test.ts`), `a translation that
did not load is never taken for that language, and Retry loads it`, `a language switch that
fails shows Retry, even over the page drawn before`
    (`packages/artboard/src/gallery/TemplateLinkPreview.test.ts`), `a French request answered in
English fails and is never cached, so a later try loads French`
    (`packages/artboard/src/gallery/templateCache.test.ts`).

- **The template's style** (owner decision, 2026-10-25): applying to every page (or
  slide) keeping content makes the template the document's design (the AI tool
  `apply_template` and the CLI's `design apply-template` refuse a document with content
  since the Alpha trial of 2026-12-11: [ai.md](ai.md), apply_template): the document records the template (`template`) and drops the design
  items chosen for its old design (`design`, and in a deck the theme they wrote), so
  every page shows the template's fills, fonts and colours. All of them, and "Back to
  the template's design", go through one function (`keepInTemplate`,
  `packages/artboard/src/utils/take-template.ts`). Applying to one page only keeps the
  document's record.

- **Samples** (2026-12-24): what is the template's and what is the user's is written down
  when a template comes in, never guessed later. Every way in (New from template, "Use this
  template", "Replace the …" and "Add as new pages", Add this page, a kept page's own design,
  the agent's and the CLI's calls), and what a style adds to a page (a texture, the ornaments
  of Start blank), gives each element and page the id
  `<10 random characters>_<7 characters>` (`sampleId`, `packages/artboard/src/utils/sample.ts`).
  The last seven are a print of the element: of every field it has, in one order, but the look
  and place that a template, another page size, a style or the editor's drawing writes itself
  (`LOOK`, one list), so a new field is covered from its first day; for a page, of its notes. An
  element is a **sample** while its print still fits (`isSample`); everything else is the user's.
  - A sample that was only moved, resized, turned, recoloured, set in another font or given
    another shape, animation or picture filter is still the template's: its design goes with the
    template. Anything else changed, a link on one word, a form field's name, an alt text, makes
    it the user's. The print leaves out a link to a page, plain runs that repeat the
    text, and what a style or the app itself writes (an ornament's and a texture's picture, an
    icon's drawing, a field's and a formula's result).
  - To open a file, look at its pages and save it is no edit: what the editor works out then is
    not written into a page with prints (decoration kinds) or is on the list (a text's height, a
    picture's proportions). The test opens templates and things of a person in the real editor
    twice and compares every print (`what opening a file and drawing it write is never an edit`,
    `mount.test.ts`).
  - A copy or paste of an element, a new element, a changed text or picture, and anything in a
    file of no template (a PowerPoint file, a document of blank pages) are the user's, also when
    the words are the template's. A copy of a page (Duplicate page, a page pasted in another
    document) holds the same samples as its original.
  - An id of any other form, or one whose print does not fit, is the user's: a file written by
    hand or a chance likeness loses nothing. A file from before 2026-12-24 has no prints, so all it
    holds is kept, its old samples too.
  - The ids are ordinary ids (glad.md): versions before this one open, keep and save them.
    Links, animations, triggers, comments, masters and custom shows name an element by its whole
    id, as before.
- **Roles at apply time:** an element's or page's own `role` wins; a Slides placeholder
  has its placeholder's role. A page that carries no element roles has them inferred
  (`keep/infer.ts`, to be replaced by the templates' own roles): the largest text in the
  upper two thirds is the title, the text right below it the subtitle, a list or long
  text body, other text a label; pictures (also empty frames) are pictures; tables,
  charts and media their own roles; a group of two or more like groups is a collection
  of items; a template's first page is its cover. On a template page every text is a
  slot, so no sample copy survives; shapes, lines, icons, fields and slide-master shapes
  are decoration. On a page with roles, elements without one are decoration. A `blank`
  is the form's design, as decoration is: it stays on a template page and is not
  carried from the user's page while it is a sample. A hidden element is no slot.
- **Groups left empty:** a template group whose slots all went (unused sample text) goes
  too, innermost first: a group needs children (`a group whose sample texts all went
goes too`; websites written with `write_content` had 9–11 such schema errors). A group
  that held text or pictures and is left with only its decoration (a section's
  background band, a card's fill, divider lines) goes too, while a group that never held
  any stays (`a group left with only its background goes too`; a website written with
  `write_content` was a stack of empty colour bands, 2026-11-05).
- **Template links:** a filled text takes the content's link; the template's own web, mail
  or phone link (`{url}`) goes with its sample text, while links to its pages stay
  (`a filled text drops the template's own web or mail link`; a thank-you slide mailed
  the template's address).
- **Header and Footer boxes** (`TextElement.footer`: the date, the footer text, the slide
  number; PowerPoint's `dt`, `ftr` and `sldNum` placeholders import as them) are not
  content: no slot takes them, and the redesigned page keeps the source page's boxes in
  place of the template page's own, unless they are samples (`Header and Footer boxes are not content: they stay
on the page, the template keeps none`). Before (2026-11-05) an imported deck's footer
  text was matched as a label or subtitle, took a heading's or body's slot and pushed the
  body text into a small one.
- **Content of a page:** its elements with a role, in reading order (top to bottom,
  then left to right): text with its paragraphs, list levels and inline emphasis (bold,
  italic, underline, links; not fonts, sizes or colours), pictures with their crop
  focus and zoom, tables, charts, media, and collections with their items; each with
  the animations, and a picture with the filters and recolour, the user set by hand
  (`custom`, Visual styles). Notes, Advance Slide timing, comments, hidden state, name
  and the page id (links and sections) stay with the page; so does a transition the
  user set by hand (the page's `custom` has `transition`), with its mark. Otherwise the
  template page's transition (or none) wins. In the same way a background the user set
  by hand (the page's `custom` has `background`: its fill and its picture, or no
  picture) stays with its mark; otherwise the template page's background wins. The page
  after it (Nothing is lost) takes the template page's background, which its text style was
  made for.
  On the user's page a text of the user's without a role still counts, with the role inferred
  as on a page without roles (a text box added to a design that came from a template). On a
  template page, elements without a role are decoration.
- **Text copies** (2026-10-20): a shadow or outline of a text is drawn as a second text
  box with the same words a few pixels off. A text without a role (and not a
  placeholder) is a copy of a text with one when, at page coordinates, both have the same
  words (trimmed) and the copy is offset from it by less than 3 % of the page and less
  than half the larger box, on each axis (infer-roles' rule, which gives the role to one
  of the two; with several such texts the nearest one is the original). Either may be in
  front: in many templates the role is on the shadow behind. `textCopies(page, size)`
  (`keep/copies.ts`, exported from `@gladoffice/artboard/model`) maps each copy to its
  original, so that applying a style (Visual styles) can give a copy its original's
  font. On the user's page a
  copy is not content: it is not carried as a text box of its own. On a template page a
  copy follows its original: it takes the original's new text in its own style, keeps
  its offset from the original and the original's change of height and fit (`autoHeight`,
  `autofit`, `fontScale`, `lnSpcReduction`), and is removed with an unused original.
  An unused layout placeholder's copy is emptied with it. Copies inside a collection's
  items are not followed (no template has one).
- **Choosing a layout:** for each page (a slide, a design page, a website page, an app
  screen), the template page with the same page role when both roles are the pages'
  own (a site's `contact` page takes the template's `contact` page); otherwise the template page that best holds its
  content: each role's count (a role filled by a related one, such as a list in a body
  slot, counts a little less), the items in its collections, how far its text would
  shrink in the room its slots have, minus text left over (more than any shrink) and
  slots left empty, with a bonus for a page made for as many entries (ai.md, Several layouts
  for one page role), a small bonus for an inferred page role that matches, for the
  first and last page, and a small cost for using a template page again. A template
  page may be used for several pages; the deck keeps its order and size (template
  pages are laid out to fit it).
- **Filling:** each content element takes the place and style of the template element
  with the same role (the first title in the first title slot, and so on; a text takes a
  slot of a related role, such as a label, when that saves it a large shrink; the user's own
  text takes any plain text slot before it leaves the page, but none half too small for it
  unless it is the title). The user's content fills the slots first; samples of the old
  template only hold their places in the order. Where the old page still showed sample words, the
  page is not finished: slots nothing took show the new template's samples, and a
  collection keeps its cards. On a finished page they go, as below. The element in the slot is
  the user's own: it keeps its id, role and layer name, so that the next template finds it again. A text
  takes the slot's style and the first sample paragraph's spacing, and keeps its own direction: text that runs the other
  way than the sample stands at the other edge, unless centred or justified; a list keeps its
  bullets or numbers. A collection repeats the template's item design for as many items as the
  content has (the template's own items first, then copies of the first), reflowed in
  the template's grid and scaled down when a row would leave the page: beside the
  template's own items or under all of them, never over one, also where the items of a row
  stand at different heights (`more items than a staggered grid has stand beside or under
its own, never over them`, `keep.test.ts`). What lies beside its
  cards, such as a heading, is content of its own, and its place there a slot. A table, chart or
  video takes a slot of its role, else a picture slot's box. Template decoration stays
  as it is; unused text, chart, table and collection slots are removed, an unused
  layout placeholder stays empty (its prompt shows), and an unused picture keeps the
  template's artwork (an empty frame is removed). In a design, website or app the shape
  right behind an unused text goes with it when it holds nothing else (a button, a tag:
  it holds the text's box, is at most six times its area, and no other element's centre
  lies on it); a deck keeps the template's shapes.
- **Text fit:** a filled text box may grow down to the next element below it (or the
  bottom of the panel or page it sits on). Text that still does not fit shrinks:
  PowerPoint's shrink-on-overflow steps (`text/autofit.ts`), the largest step whose
  height fits computed with Pretext (`@chenglou/pretext` 1.0.0, loaded only when a
  template is applied, after the template's fonts) before the page is drawn; the box
  becomes `autofit: 'shrink'` with that `fontScale` and `lnSpcReduction`, and the
  canvas's own shrink checks it once when the page is first shown.
- **Pictures** cover their frame at their focus (the centre of what the original crop
  showed) and keep their zoom: `cropScale`, the picture's size over the size that just
  covers its box (a PowerPoint stretch crop counts as the zoom it showed), at least 1 so
  the picture still covers the new frame (the zoom is part of the picture's content).
  Its filters (brightness, contrast, saturation, blur, greyscale, sepia, hue) and its
  recolour come with it when the user set them by hand (its `custom` has `filters`,
  `recolor`); otherwise the frame's stay. So do a text's colour, font, weight, italic, underline
  and strike set by hand; a colour that cannot be read on the new page (under 3:1) gives way.
- **Animations:** the animations a user set by hand (entrance, emphasis, exit and motion
  path effects, `animation` and `animations`, with their timing and play order; the
  element's `custom` has `animation` or `animations`) go to the element that receives
  its content and replace the slot's. Otherwise the slot's stay, so applying template A
  and then B gives B's animations. The `custom` marks of what is carried come along.
  Tables, charts and media are kept whole, so theirs stay too.
- **Nothing is lost** (2026-12-24, `keep/rest.ts`): what the user made is in the document
  once after every change of template: on the page, or on one page after it, never in the notes.
  - **Drawings travel as they are:** the user's shapes, lines, freehand drawings, icons,
    equations, sounds, fields, and groups with a turn, an opacity or an animation of their own
    or with nothing in them that has a role. An edited template title grouped with a drawing
    still fills the new title slot (`a grouped template title replaces the sample title once`).
    A group made entirely from elements the user created
    keeps its name and members together even when a member has a role
    (`a named group stays together when a member has a role`). Drawings keep their look,
    animation and arrangement, including the words and pictures without a role on them. A hidden element
    stays hidden on the page. A filled shape or a texture over the whole page (the old
    background) is hidden: the template's shows. A frame drawn round the page is not.
  - **A link the user put on a group** that is taken apart, their own or a card of the template,
    goes to the words, pictures and other content in it that have none, which are the user's then.
    Where all have one, the first of the template's, or with a link to a page, takes it. A group
    with nothing but drawings leaves it to them.
  - **Content with no slot** is a text in the style of the template page's first body text
    (else its first text), or the picture, table, chart, video or collection as it was. A
    collection takes a slot only when every part of its cards finds a place in the new cards.
  - All of it stays on the page when all has room there at its own size, first at its own
    place, covering nothing; a page laid out automatically has no free place. Else all of it
    goes to **one page after the page**, on the template page's background: drawings first,
    then the content in a column inside a margin of 6 % of the width. A website's page grows to
    hold it; on a fixed page the content shrinks, to half at most, and only then everything. A
    page on which no content found a slot is that page itself, without the template's empty frames.
  - Text and lines that cannot be read on the new ground (under 3:1) take a text colour of the
    template page.
  - **The page after it** has the id `<page id>_rest_` and a print of what the user has on it:
    its name, notes and comments, and each of their elements without its look and place. While
    it still follows its page and the print fits, the next change of template takes the two as
    one page again, so templates in turn never add a second one, and A, then B, then A gives
    A's page back. Links to it go to where its content went. Once the user writes on it, adds or
    deletes something, or moves it, it is a page of theirs like any other.
  - A document with nothing of the user's on any page takes the new template whole, with its
    samples and its number of pages.
  - Sections and custom shows follow, page by page: a new page takes the place of the one that
    was there, and a page added after it comes into the shows with it. When there are fewer pages
    than before, a section that began on one that went begins on the next page left in it, or goes.
  - The toast says how many pages were added and how many drawings and objects kept their
    size. The change is one undo step.
  - **write_content** ([ai.md](ai.md)) lays out written text, not a page of the user's: in a deck
    text with no slot goes to the page's notes; in a design, website or app, when it is three
    texts or more or 300 characters or more, it goes to such a new page as one text box, and
    less stays in the notes and is reported as `unplaced`, for the AI to place or name
    (`a design's content goes into a design template; a little overflow is reported, not a page`).
- **Sections:** a website page is matched as a whole (its page role, else the best
  fit above); inside it, what was in a band goes first to the template's band of the same
  `section` kind, whatever its place on the page (2026-12-30): each item, in reading order,
  to a free slot of its own or a related role there. Bands of a kind the template does not
  have, and what their band had no slot for, then fill the free slots in reading order, as
  does the content of a page without bands.
- **Preview:** the library's cards show each template as it is, its first page with its
  own sample content (owner decision, 2026-10-31). The preview page opened from an editor
  (owner decision, 2026-12-05: the switch moved there from the Templates panel) has a
  two-part switch, "Preview: Template | My content" (`data-template-preview`), above its
  facts; it shows only when the current page has something to keep for this template
  (the page holds content and the template is of the document's kind, not in Slide Master
  view, never in a video), that is, exactly when the two previews would differ. The choice
  is remembered in this browser (`localStorage['gladoffice.artboard.templatePreview']`,
  `content` or `template`, read and written in try/catch). With "My content" the large
  page shows the current page's own content laid out in the template page chosen in the
  page strip (what Use this layout on the current page gives, at the document's size), in
  Slides, Design and Website & App alike; the strip's thumbnails stay the template's
  pages. It is laid out and measured as the change itself, so the two are the same. With "Template" no keep-content preview is
  computed at all. The choices are the same either way.
- Acceptance (`packages/artboard/src/keep/*.test.ts`,
  `packages/artboard/src/components/panels/templates.test.ts`,
  `packages/templates/src/keep-copies.integration.test.ts`,
  `e2e/web/slides-keep-content.spec.ts`, `e2e/web/design-keep-content.spec.ts`):
  `a design keeps its content in a design template`, `a write-in line stays the
template's design`, `what was in a website band goes to the
template's band of the same kind`, `a website page takes the template
page with its own role`, `text with no slot in a design goes to a new page`, `a
website page grows to hold the text with no slot`, `a fixed page shrinks the text with
no slot`, the tests of `keep/samples.test.ts` (Samples, Nothing is lost) and, with random
  edits on real templates in three languages, five templates in turn and back,
  `packages/templates/src/keep-own.integration.test.ts`, `a text box added to a page with
roles is kept`, `a text copy is matched to the original with the same words nearby`,
  `a copy on the user's page is not content`, `a copy takes its original's new text and
keeps its own style and offset`, `a copy shrinks and grows with its original`, `a copy
goes with its unused original`, `a template's title shadows follow the user's title`
  (real templates), `every text copy in the templates has an original`, `a design with
content sees its choices and a video its two`
  (`packages/artboard/src/components/library/choices.test.ts`), `applying a
template to one page of a design is one undo step`, `a button keeps its backing when
its text is filled`, `the preview page draws a template page with the page's own content`
  (`packages/artboard/src/components/panels/templates.test.ts`), `applying a design template keeps a design's content` (E2E),
  `applying a website template keeps a site's content` (E2E), `applying a template keeps titles, body text
and pictures`, `a picture keeps its zoom, and the filters and recolour set by hand, in
its new frame`, `a picture shown smaller than its box covers the new frame`, `content
keeps the animations set by hand; others take the slot's`, `a design keeps its
animations set by hand and its picture zoom in a design template`, `a page keeps the
transition set by hand; otherwise the template page's wins`, `a page keeps the
background set by hand; otherwise the template page's wins`, `a collection takes as many items as the content has`, `text that does
not fit shrinks`, `content with no slot stays where there is room for it, and never goes to
the notes`, `a table, chart or video with no slot keeps its own size`, `applying a template is one
undo step`, `a page takes the template page with its own role`, `a deck with content
sees the five choices on the preview page`, `an empty document keeps Use this template,
which takes the template whole` (`choices.test.ts`), `applying to every slide keeping content takes the
template's style, not the old design items`, `applying to this slide keeping content
keeps the design items`, `keeping content in a template on every page takes its style
and drops the old design items`, `applying a presentation template keeps a deck's content`
  (E2E).

## Reading order of right-to-left templates

A website or app template in a right-to-left language (Arabic, Hebrew, Persian, Urdu: the
language its HTML export takes) is exported with `dir="rtl"` and laid out right to left in
the editor (auto-layout.md, Principles 1). Its auto-layout rows store their children in
**reading order**: the first child is drawn at the right. So the brand starts a header at
the right, the navigation and a tab bar run from the home page leftwards, a heading stands
right of (and on a phone above) its body, numbered steps count up from the right, and a
screen reader reads the page as it is seen. A translation into a left-to-right language
(English, French …) reads the same array from the left, so it needs no layout of its own.
Absolutely placed children keep their drawn places (their constraints are physical).

Some rows had been stored hand-reversed (drawn left to right as they should look, then
mirrored again by the export). `tools/rtl-reading-order.mjs` finds them from what their
children say: the brand at one end, links to the template's pages in page order, a heading
next to its body, numbering (1 2 3, ١ ٢ ٣), a figure before its label, ids the author
numbered (card0 card1; not the converter's `-al-` ids). A row whose signals all say
reversed gets its flow children in reverse, their side margins and the row's side padding
swapped, so the spacing stays as drawn, mirrored (absolute children keep their places in the
paint order); a footer whose brand starts it but whose links run backwards turns only its
links round; a row with no signal, signals both ways, or children pulled over each other by a
negative side margin (a composition, not a sequence) stays. A breakpoint `order` of its own
keeps its sequence unless that sequence reads reversed too. Run with `--rtl` (every
right-to-left template) and `--write`; then `settle-geometry.mjs` on the changed templates
and the translation fit check. On 2026-11-02 it reordered 506 rows in 83 of the 113
right-to-left templates. By hand: the header of absolutely placed page links of
website-tel-aviv-balcony-listening was mirrored (home at the right), and the phone header
brand of website-beirut-walk-and-zine fills what its menu button leaves (a fixed brand had
pushed the button past the window's edge).

Side insets are start and end (auto-layout.md, Right-to-left pages mirror every
inline-direction spacing; owner, 2026-11-02): a padding's or margin's `l` is the right of a
right-to-left page. Until then they were physical, and the converter had stored the insets of
the templates it turned to auto layout on a right-to-left page as drawn. So on 2026-11-02 the
`l` and `r` of every padding and margin (and their breakpoint overrides) of 105 of the 113
right-to-left templates were turned round (2,483 insets in 103 files), which leaves each of
them laid out exactly as before at 1440, 768 and 390 px. The other 8 had been written left to
right (their brand or headings touched the window's right edge, the start gutter on the left),
so they were left as stored, settled again, and now read as the mirror of their left-to-right
design: website-beirut-play-yard, website-between-shade-and-square,
website-cairo-three-session-anchors,
website-courtyard-measure-notes, website-haifa-frame-context-site,
website-marrakech-pattern-prompts, website-marrakech-shared-table-planning,
website-muscat-outdoor-palm-notebook; in website-beirut-play-yard the call to action's
absolutely placed ground moved to the right with its label. `website-qa.mjs` lists a text
left flush to the window as `rtl-edge` (quality.md).
Acceptance (`src/rtl-reading-order.test.ts`): `right-to-left rows are stored in reading
order`, `a hand-reversed row is turned into reading order, absolute children kept in place`,
`a breakpoint's own order keeps its sequence`; E2E (`e2e/web/rtl-reading-order.spec.ts`): `an
Arabic template's export has the brand at the right and its DOM order is its reading
order`.

## Translations

Template text is shown in the reader's language when the template has a translation
for it; otherwise in the template's own language.

- **Languages:** English, French, Simplified Chinese, Spanish, Japanese and Korean are
  translated (Spanish, Japanese and Korean since 2026-10-15, owner decision);
  Traditional Chinese is generated from Simplified Chinese with OpenCC at build time
  ([i18n.md](i18n.md)). A reader gets the translation of their UI language: `en`, `fr`,
  `zh`, `zh-TW`, `es`, `ja`, `ko` each map to the translation of the same name. A
  template is not translated into its own language (the catalogue's detected `lang`;
  `zh` for both Chinese scripts; a Japanese template is `ja`, a Korean one `ko`, a
  Spanish one `es`, see Source language). Readers of any other UI language (German,
  Portuguese, …) see the template's own text. Acceptance: `a Spanish, Japanese or Korean
reader gets the translation of their language`, `extracts Spanish, Japanese and Korean
jobs, never for a template already in that language`.
- **Source language:** the index, extraction and Chinese-script checks use the same
  template-level detector. An authored `lang` wins (regional tags use their base
  language, so `ja-JP` is `ja` and `zh-TW` is `zh`). Otherwise, Japanese kana,
  including half-width kana, identify Japanese even when greatly outnumbered by
  kanji. Kanji and kana count together when comparing Japanese with other scripts in
  bilingual copy. Japanese-specific kanji/forms or a Japanese font on Han text also distinguish
  Japanese from Chinese; the hosted font manifest supplies the font's script. A Japanese
  font has the `japanese` subset and no Chinese one: a pan-CJK family (GladOffice WenKai
  GB, Resource Han Rounded CN) draws Chinese as well and says nothing (2026-10-22; 45
  Chinese templates set in them had been taken for Japanese, given a `zh` copy of their
  own text, which was removed, and no Japanese translation).
  Japanese fonts on Latin text and shared CJK punctuation alone do not identify
  Japanese. Short kana and kanji labels are translatable text, not Latin monograms.
  Extraction reads the template itself, so an outdated index cannot suppress a job.
  Acceptance: `recognizes Japanese with sparse kana and Japanese kanji forms`,
  `uses declared language and Japanese fonts on Han text`, `keeps short Japanese
labels in translation jobs`, `extracts Japanese sources even when the catalogue says
Chinese`, `the catalogue identifies the Kanji-heavy Japanese templates`.
- **Storage:** `packages/templates/translations/<lang>/<template id>.json`, one file per
  template and language, outside the template JSON so the catalogue stays small and a
  reader downloads only their language:
  `{ "texts": { "<page id>/<element id>": "…" }, "fonts": { "<page id>/<element id>":
"<family>" }, "sizes": { "<page id>/<element id>": <font size> }, "source": { "<key>":
"<hash>" } }` (`source`: Source hashes, below). Keys name a page
  and an element in it, also an element inside a group (element ids are unique within
  a page, groups' children included, so no two elements share a translation; the
  validator rejects a repeated id. Acceptance: `element ids are unique within a page,
groups included`). Picture alternatives use `<page id>/<element id>#alt` in `texts` and
  `source` and fall back to the authored alt when the key is absent, with pending counts
  in `status` and new or changed keys in `stale`. The job item for each non-empty alt has the
  note “image text alternative, <= 125 characters” (acceptance: `extracts an image alt
with its own key and instructions for the translator`, `opens a template with the
translated alt from its language pack`, `keeps an image alt as written when the
translation has no alt key`, `a new or changed image alt is stale until its job is applied`).
  The words of a table (its cells) and of a chart (categories, series names, chart and axis
  titles) are `texts` too (decision 2026-12-31), under `<page id>/<element id>#<hash>`, the
  32-bit FNV-1a hash of the source word in 8 hex digits (`idHash`). So a key does not depend
  on the row or column: adding, moving or changing other cells leaves it, and a word that
  stands several times in one table or chart is translated once. A changed word has a new
  key: it is stale as `new` and shown as written until translated, never with another cell's
  words. Only words with language get a key; numbers, amounts and codes stay as they are. The
  job item is a text's, with `role` `cell` or `chart` and the room of the cell (a chart word:
  one line of the chart's width, a category its share of it). `fonts` works as for texts: a
  cell's font is set on its runs, a chart's on the whole chart. A translated cell keeps its
  paragraph settings and the run settings its whole paragraph shares (alignment, bold,
  colour). These words have no `sizes` and no fit check, and a row does not grow with them:
  the translator keeps to `maxChars`. A reader ignores a key it does not know, so older files
  and older builds stay valid. Size budget: 120 lines of code without tests.
  Acceptance (`src/table-translations.test.ts`): `a table's cells and a chart's words are job
items, numbers are not`, `a cell's key stays when other cells change or rows move`, `a
template opens with its cells and chart words translated, each cell in its own look`, `a cell
of several looks keeps what all its runs share`, `translated cells and chart words take a
font that draws them`, `a changed cell is stale until its job is applied`, `zh-TW converts
the cells and chart words`, `a translation without cell keys leaves the table as written, an
unknown key is ignored`.
  A post's words are `post`, by page id: `{ author?, category?, tags?, excerpt? }` (its
  `date` is a day, never translated); a field the translation lacks stays as written, and
  zh-TW converts zh's (acceptance: `a template with a post opened in another language shows
the translated post fields`).
  `texts` holds every text a reader reads: every text element
  with a role, and every other text with language in it. Text with no language content (numbers, dates,
  prices, e-mail and web addresses, handles, one- or two-letter monograms) stays as it
  is, and so does a translation that came out the same as the source (a brand name).
  `{{placeholders}}` stay verbatim. When the translator keeps every text as it is (a
  template whose words are a brand, figures and names), `texts` is empty: the file
  records that the template stays in its own text in that language (with its `name` in
  that language, if any), so it is not extracted or counted as untranslated again
  (owner decision, 2026-10-25; the French and Spanish runwell thumbnail is one).
  Acceptance: `a job whose texts all stay is recorded with empty texts and its name`.
  `fonts`, `sizes` and `turns` are optional and follow the
  rules below; they are written by the tool, never by a translator.
  A video template's caption cues (Sound and captions) are translated too: `captions`
  (optional, after `texts`) maps a cue's id to its text in that language,
  `{ "captions": { "<cue id>": "…" } }`, with the same rules as `texts` (only cues with
  language, a cue kept as it is left out, `\n` line breaks and `{{placeholders}}` kept);
  their source hashes are under `cue:<cue id>`. Extraction (`translations.mjs extract`,
  `jobs.mjs prepare tr` and its shards, `--stale` too) gives each cue with language a job
  item `{ "key": "cue:<cue id>", "role": "caption", "text": "…", "lines": n }` (no box);
  `apply` (and `jobs.mjs merge tr`, which runs it) writes it into `captions`, merging a
  stale job's cues into the stored ones; `stale` lists a changed or new cue under its
  `cue:` key. A cue id the template does not have is
  an error (`captionProblems`, the shipped-translations test and `apply`). Captions wrap
  at the frame, so they have no box: no `fonts`, `sizes` or fit check for them (the
  caption's own font stack draws every script, video.md, 10).
  Acceptance (`src/translations.test.ts`): `a template opens with its caption cues in the
reader's language, a cue without a translation in English`, `the translation jobs carry
the caption cues and apply them`, `shipped translations name existing caption cues`
  (`captionProblems`); (`src/translation-sources.test.ts`) `a changed caption cue is
stale`.
  `name` (optional) is the template's name in that language where the template's own
  `i18n` has none (Spanish, Japanese, Korean; templates carry `i18n` names for French
  and Chinese only); opening the template names the document with it. Card titles in
  those languages, and in Traditional Chinese (generated from `i18n.zh`), come from
  small names files, one per category and language (`catalog/<category>.<lang>.json`,
  `{ "<id>": "name" }`, about 5–27 KiB Brotli each; 2026-10-19): a category's metadata
  stays the same size for every reader, and only the reader's language is fetched,
  with the category and again after a language switch. Home's shelf candidates carry
  these names in their `i18n`. Tests: `cards show names in the reader's language from
the catalogue's names files` (`packages/templates/src/gallery.integration.test.ts`),
  `names in a reader language come from the category's names file`
  (`packages/templates/src/template-site.test.ts`).
- **Source hashes and stale translations** (owner decision, 2026-10-31): a translation
  file records the source it was made from, so a later fix of the template's own text
  marks exactly the translations it outdates. `source` (last in the file) maps every item
  the translation covers to a short hash of its source: each text key of the job (every
  text with language, the ones kept as they are included) to the template's own text it
  was made from, and `name`, `description` and `tags` (where the file holds them) to the
  template's English `name`, `description` and `tags` (one per line), and each caption
  cue it covers, as `cue:<cue id>`, to the cue's English text. The hash is the
  first 8 hex digits of the SHA-256 of the text (`sourceHash`,
  `scripts/translation-sources.mjs`), like the music library's names. The map lives in
  the translation file, one line per item: a fixed source string changes one line per
  language, adds no files, and languages applied in parallel never write the same file.
  The shards leave it out, so a reader downloads nothing more. zh-TW is generated from
  zh and has no map of its own: it is stale where zh is.
  - Every writer records it from the source the translation was made from, never from
    the template as it is now: `translations.mjs apply` (and `jobs.mjs merge tr`, which
    runs it) hashes each job item's `text`; a re-applied job keeps the hashes of the
    name, description and tags it does not carry. `tools/import-delivery.mjs` keeps the
    hashes a Dot delivery brings and gives a delivered translation without them the
    hashes of the delivered template's text (the delivery's source: the template is new
    in it), so older delivery formats still import. A writer outside the repository
    that merges single texts (Dot's `apply_texts.mjs`) sets `source[key]` to
    `sourceHash(item.text)` for each item it writes, or uses `apply` with a `stale` job
    (below); one that does not leaves the item stale, never wrongly current.
  - An item is **stale** when its recorded hash differs from the hash of the template's
    text now (`changed`), or when a text with language has no recorded hash (`new`: a
    text added after the translation; a file with no `source` at all counts every item
    as `new`). A recorded key whose element is gone is not stale; `apply` drops it.
  - `node tools/translations.mjs stale [ids…] [--lang <l>] [--json]` lists the stale
    items (template id, language, key, reason) with a count per language.
    `node scripts/validate.mjs` prints the same counts as a warning and passes, since
    fixing the English is legitimate; with `--strict` stale items fail it.
  - `extract --stale` (and `node tools/delivery/jobs.mjs prepare tr --stale`, ids from
    `--ids` or every template) writes jobs of exactly the stale items: `"mode": "stale"`,
    each item with `stale` (`changed` or `new`) and, for a changed text, `previous` (the
    translation now stored) as context. `apply` merges a stale job into the existing
    file: the job's texts replace or join the stored ones (a text kept as it is leaves
    `texts`), fonts are chosen again for those texts only, their sizes go, and their
    hashes are recorded; every other text, font, size, name, description and tag stays.
    A `description` item is a sentence; a `tags` item holds one tag per line.
  - **Metadata in the template's own `i18n`** (owner decision, 2026-10-31): the name,
    description and tags a template carries in `i18n` (French and Chinese in every
    template; Spanish, Japanese, Korean and a few other languages in some) are
    translations of its English `name`, `description` and `tags` as well, and record their
    source the same way, in the entry itself: `i18n.<lang>.source`, last in the entry, on
    one line, holding the keys the entry holds
    (`"source": {"name":"<hash>","description":"<hash>","tags":"<hash>"}`, about 80 bytes
    per language). `i18n.en` is the English itself and records none. A value that is
    still an `EN: ` placeholder (Pending catalogue metadata, below) records none and is
    not stale: it is pending. Every tool above covers them, in every language an `i18n`
    holds: `stale` and the validator report them as `i18n.name`, `i18n.description` and
    `i18n.tags` (the keys of a translation file's own metadata stay `name`, `description`
    and `tags`; a template may have both, and each is checked against the English);
    `extract --stale` and `prepare tr --stale` put them in the stale jobs (in a language
    outside the six translated ones, and in the template's own language, the job holds
    only these items); `apply` writes each into the template's `i18n.<lang>` with its hash,
    changing no other byte of the template file. `jobs.mjs merge tags-i18n` records the
    hash of the English tags the job was made from. `tools/import-delivery.mjs` keeps the
    hashes Dot's templates bring; an entry without them gets the delivered template's
    English (a relaid template keeps our hash for each item whose value Dot left as it
    was), so older delivery formats still import. A writer outside the repository that
    changes an `i18n` value records its hash or leaves the item stale. The builds strip
    `i18n.<lang>.source` from the template files they serve (`writeTemplateFiles`,
    `apps/web/config/template-site.ts`), so a reader downloads nothing more.
  - The baseline (2026-10-31) recorded the hashes of the then current sources in every
    translation file, and in every `i18n` entry of every template;
    `node tools/translations.mjs baseline [ids…] [--lang <l>]` records them in a file or
    an entry that has no `source` yet, and never changes one that has.
  - Acceptance (`src/translation-sources.test.ts`): `a translation records the English
it was made from`, `changing the English marks that item stale in every language`,
    `re-translating the item clears it`, `the baseline marks nothing stale`, `metadata in
the template's i18n records the English it was made from`, `changing the English name
marks the i18n names stale in every language`, `re-translating i18n metadata clears it
and changes no other byte`, `the baseline covers i18n metadata`; (`src/import-delivery.test.ts`)
    `import from a Dot delivery records the delivery's English source`, `import from a Dot
delivery records the English of the template's i18n`; and
    (`apps/web/tests/template-site.test.ts`) `the template files a build serves carry no
i18n source hashes`.
- **zh-TW** is generated, not stored, with the interface's converter (`tools/zh-tw.mjs`:
  OpenCC `cn` → `twp` and its Taiwan overrides, so “” becomes 「」; docs/spec/i18n.md).
  Acceptance: `zh-TW uses the interface converter: Taiwan corner quotes and spreadsheet
words`.
  - A template with a `zh` translation: its texts converted, its `sizes` kept, each
    family that lacks Traditional glyphs replaced (Fonts, below).
  - Either kind of generated translation also carries the template's `name`,
    `description` and `tags` from `i18n.zh`, converted (Languages of a template, below).
    Acceptance: `a generated zh-TW translation carries the name, description and tags
in Traditional Chinese`.
  - A template written in Simplified Chinese: its own texts converted where OpenCC
    changes them, with the same font rule, and its name from `i18n.zh` (the generated
    translation then carries `"name"`).
  - **zh-TW sizes:** where a generated text still does not fit in its Traditional
    family, `check --lang zh-TW --fix-sizes` stores zh-TW's own sizes, same steps and
    floor as `sizes`, in `translations/zh-TW/<template id>.json` as `{ "sizes": { … } }`
    (nothing else lives there: texts and fonts stay generated). The generated
    translation takes them over the zh `sizes` (the smaller of the two, should zh
    shrink later), for both kinds of template above. The
    tool stores only sizes that differ from the zh ones, and `apply` of a zh job drops
    a zh-TW size whose zh text changed or went away. Acceptance: `zh-TW sizes of its own
apply over the zh sizes`, `re-applying a zh job keeps zh-TW sizes only for unchanged
texts`.
  - A Chinese template is written in Simplified Chinese (owner decision, 2026-10-22), so
    a Traditional Chinese reader always gets the generated text and a Simplified Chinese
    reader never sees Traditional characters. Which script a Chinese text uses is decided
    by OpenCC: Simplified when converting it to Traditional changes more characters than
    the reverse. Its Chinese texts are set in families with Simplified glyphs (the
    fonts manifest's `chinese-simplified`); a Traditional family is replaced by the zh
    font table (Fonts, below), whose exceptions keep a family's design where a hosted
    Simplified sibling exists (Noto Sans TC → Noto Sans SC, LXGW WenKai TC and Iansui →
    GladOffice WenKai GB, Chiron GoRound TC → Resource Han Rounded CN). Its `i18n.zh`
    is Simplified too. `scripts/validate.mjs` rejects a Chinese template whose text is
    Traditional or whose Chinese text is set in a Traditional-only family. The 125
    templates first written in Traditional Chinese were converted once with OpenCC
    (`twp` → `cn` with Taiwan phrases, then `hk` → `cn`): canvas texts, page names and
    notes, and `i18n.zh`. Acceptance: `every Chinese template is written in Simplified
Chinese, in families with Simplified glyphs`, `a Simplified Chinese template gets a
generated zh-TW translation`.
  - Japanese originals never enter Chinese-script conversion. A Japanese template
    gets zh-TW only from an actual `zh` translation; without one, a Traditional
    Chinese reader sees its original Japanese text and fonts. Shard generation and
    `check` select the same sources from existing translation files and templates,
    including Simplified Chinese originals, without relying on the index's `lang`
    or `tr` or treating a zh-TW size file as translated text. Acceptance: `Japanese
originals never generate zh-TW without a zh translation`, `zh-TW source selection
uses templates and zh translations instead of catalogue metadata`, `a Traditional
Chinese reader sees a Japanese template in its converted zh translation` (E2E; every
    Japanese template has a `zh` translation since 2026-10-15).
- **Pending catalogue metadata** (owner decision, 2026-10-31): a template committed
  English first carries its English name, description and tags in `i18n.fr` and
  `i18n.zh`, each string prefixed `EN: `, until a translator replaces them. Its id is
  then listed in `translations/pending-meta.json` (a sorted JSON array of ids), and
  `scripts/validate.mjs` rejects a template with an `EN: ` string anywhere in its
  `i18n` that the list does not name, and a listed id whose template has no such string
  left (or no longer exists), so the list shrinks as translations land and never goes
  stale. `node scripts/pending-meta.mjs add <ids…>` lists templates committed English
  first; `node scripts/pending-meta.mjs prune` drops the ids whose metadata is now
  translated (the `tags-i18n` merge of `tools/delivery/jobs.mjs` prunes its own ids); a
  tool that writes translated `i18n` runs `prune` after it. The translation job fills the
  name and the description: `extract` / `jobs.mjs prepare tr` put a pending `name` or
  `description` of the target language's `i18n` in the job as an `i18n.name` or
  `i18n.description` item (the English as its text), `apply` writes each into the
  template's `i18n.<lang>` with its hash, and `merge tr` runs `prune`; the pending tags
  are the `tags-i18n` job's (search words, not a translation). Acceptance
  (`packages/templates/src/pending-meta.test.ts`): `rejects an EN: placeholder in a
template not listed as pending`, `rejects a pending-meta entry whose template has no
placeholder left`, `the pending-meta list names exactly the templates with EN:
placeholders`; (`src/translation-sources.test.ts`) `a translation job fills a pending
name and description in the template's i18n`.
- **Catalogue:** `scripts/build-index.mjs` lists the languages each template has a
  translation for in its index entry, `"tr": ["en", "fr", "zh", "zh-TW"]` (left out
  when there is none). The loader fetches a translation only when the catalogue lists
  it, so a gallery never asks for files that do not exist. Rebuild the index after
  adding translations.
- **Languages of a template** (2026-10-22, for the template page's language menu):
  `templateLanguages(meta)` (`scripts/translations-core.mjs`, exported by the package)
  lists the languages a template can be shown in, from its catalogue entry: its own
  language first (`lang`, unless it is undetermined; it may be one no reader language
  translates into, such as German, and then shows the original), then every language of
  `tr` in the order of `READER_LANGS`; a template written in Chinese is `zh` and has
  `zh-TW` in `tr`. That `zh-TW` is the template's own text converted, not a translation:
  where the interface marks the original language, a Chinese template's original is both
  Simplified and Traditional Chinese (owner decision, 2026-10-30; shell.md, Preview
  language). For each of them, `loadTemplate(id, lang)` returns the
  template in that language (its texts, fonts and sizes, from which previews are drawn)
  with `name`, and `i18n[lang]` holding the name, description and tags in that
  language: English is the template's own fields; French and Chinese its `i18n`;
  Traditional Chinese the generated translation (above); Spanish, Japanese and Korean
  their translation file, which holds `name` and may hold `description` and `tags`
  (until translators add them, English stands in). Card names in every language come
  from the catalogue as before. Acceptance: `lists a template's own language first, then
its translations`, `a loaded translation carries its name, description and tags in
i18n`.
- **Metadata languages** (owner decision, 2026-10-22): every template is shown in the
  reader's language, so its tags and descriptions, in every language, never say which
  language its own text is written in: no tag that only names a language or a script
  ("French", "français", "Traditional Chinese", "Hangul", or the Chinese word for French), no "French-language",
  "in Spanish", "en japonais" or "a French(-language) poster" in Chinese in a description. A template whose subject
  is a language keeps them: a language lesson, class, school or tutor, a script's
  letters or calligraphy (language-learning tags, or `LANGUAGE_SUBJECTS` in
  `tools/lang-mentions.mjs`). A nationality adjective that names a culture stays
  ("Japanese food", "Chinese New Year", the poster school "affiche polonaise"); a bare "Japanese" tag stays only when it is
  not the template's own language and its Chinese tags do not name the language
  (the word for the Japanese language). `tools/lang-mentions.mjs` reports what is left and, with `--write`, removes
  what reads well without it; a description that needs rewording goes to a translator.
  Acceptance: `template tags never name the template's language`, `descriptions never
say Traditional or Simplified Chinese`, `removes a language from tags and descriptions
and keeps a language subject`.
- **Shards:** neither site may hold one file per translation (each holds at most
  20,000 files; architecture.md, Templates), so `scripts/build-translations.mjs` packs
  each language's translations, zh-TW generated on the way, into 256 shards,
  `generated/translations/<lang>/<xx>.json` (`{ "<template id>": <translation> }`, `xx`
  the two hex digits of the template id's 32-bit FNV-1a hash modulo 256; about 15
  templates each). Git ignores `generated/`. A reader still downloads only their
  language, and a gallery of many templates fetches fewer files. The bundled build
  imports a shard on demand; the template site serves them as
  `translations/<lang>/<xx>.json`. The script runs before the web build and the dev
  servers (a Vite plugin, also when a translation changes), and on its own with
  `bun run --filter @gladoffice/templates translations:build`.
- **Fonts:** a translation keeps each element's family when that family draws the
  translated text, and otherwise names one in `fonts`, chosen from a fixed table
  (`scripts/translations-core.mjs`, `FONT_MAP`) by the family's own category in the
  fonts manifest (`sans`, `serif`, `display`, `handwriting`, `mono`), with a few named
  exceptions (heavy display faces, rounded faces, a family's own Latin or CJK sibling):

  | Target     | A family needs replacing when it lacks          | sans          | serif          | display               | handwriting      | mono                |
  | ---------- | ----------------------------------------------- | ------------- | -------------- | --------------------- | ---------------- | ------------------- |
  | zh         | `chinese-simplified`                            | Noto Sans SC  | Noto Serif SC  | ZCOOL QingKe HuangYou | Ma Shan Zheng    | Noto Sans SC        |
  | zh-TW      | `chinese-traditional`                           | Noto Sans TC  | Noto Serif TC  | Noto Sans TC          | LXGW WenKai TC   | Noto Sans TC        |
  | en, fr, es | `latin` (and `latin-ext` for letters beyond it) | Source Sans 3 | Source Serif 4 | Archivo Black         | Caveat           | IBM Plex Mono       |
  | ja         | `japanese`                                      | Noto Sans JP  | Noto Serif JP  | Dela Gothic One       | Klee One         | Noto Sans JP        |
  | ko         | `korean`                                        | Noto Sans KR  | Noto Serif KR  | Black Han Sans        | Nanum Pen Script | Nanum Gothic Coding |

  Spanish letters (á é í ó ú ü ñ ¿ ¡) are in the `latin` subset; only letters beyond it
  (a Polish or Czech name) need `latin-ext`. Japanese and Korean have the same kinds of
  exceptions as Chinese: heavy single-weight faces take Dela Gothic One (ja) or Black
  Han Sans, condensed ones Do Hyeon (ko); rounded faces Zen Maru Gothic (ja), Gowun
  Dodum or, for playful ones, Jua (ko); light or geometric display faces the sans;
  display faces with serifs the serif; Chinese brush faces Yuji Syuku (ja) or Nanum
  Brush Script (ko); pixel faces DotGothic16 (ja) or Fusion Pixel 12px (zh, which zh-TW
  keeps, as it draws Traditional characters; Latin translations take Pixelify Sans for it;
  fonts.md, The pixel Chinese family); and a family's own sibling for
  another CJK language (Noto Sans SC → Noto Sans JP, IBM Plex Sans JP → IBM Plex Sans
  KR, LXGW WenKai TC → Klee One, its source design). A Japanese or Korean family keeps a
  translation it draws. Acceptance: `a Japanese or Korean translation takes a face of
its kind with kana or hangul`, `a Spanish translation keeps a Latin family that draws
its letters`, `a Chinese translation draws pixel faces in Fusion Pixel 12px`.

  For English, French and Spanish, a family made for Chinese, Japanese or Korean text is
  replaced too even though it has Latin glyphs, so a translated CJK template takes a
  Latin face of the same kind (Noto Sans CJK's Latin is Source Sans, Noto Serif CJK's is
  Source Serif). Text in another script kept from the source (an Arabic name, Thai
  words, Greek letters, Arabic-Indic digits) keeps the family: its characters draw in
  the script fallback (fonts.md, Script fallback). For zh-TW, a text without Chinese
  characters (a name kept in Latin letters) keeps any family that draws it, usually the
  one the zh translation chose: there is nothing Traditional to draw, and its fit was
  checked in zh. ZCOOL QingKe HuangYou becomes WDXL Lubrifont TC, the same condensed
  design with the same advances (a full-width Traditional face would need a third more
  room). Acceptance: `zh-TW keeps the zh family for a text without Chinese characters`,
  `zh-TW draws ZCOOL QingKe HuangYou text in its condensed Traditional match`. Weights
  stay; a family without the
  element's weight draws the nearest one.

- **Sizes:** `sizes` is set where the translation does not fit at the original size:
  PowerPoint's shrink steps (`text/autofit.ts`), 92.5%, 85%, 77.5% and 70% of the
  original, never smaller. On website and app pages with `autoLayout`, fit means the
  actual HTML export at 1280, 768 and 390 px has no horizontal overflow, text past the
  viewport or text clipped by a box (owner decision, 2026-10-25). Text may grow taller
  than its stored box or the source: flow grows with its content. Shorten a failing
  translation first, keeping meaning, house style and placeholders; only then change
  its size. Absolute-layout pages keep the height and word-width checks below.
  Text that still does not fit at 70% is shortened by the
  translator; a text that cannot be shortened enough (a name kept in Latin letters) is
  left out of the translation, in every language, so that box shows the original.
- **Opening a template** in a language with a translation applies it: the texts
  replace the elements' text and the caption cues' (a cue the translation lacks stays
  in English) (a right-to-left paragraph setting is dropped with the
  text it described; a run's link stays on its words where the translation carries them:
  Contact details are links), then the fonts and sizes; a text given another font also takes the
  nearest weight that font has, for its styled runs too, since a browser thickens a face with
  no bold and dense characters fill up (`a text given another font takes the nearest weight the
font has`, `src/translations.test.ts`); the document is named with the
  template's name in that language. Alignment and layout stay as designed, except for
  stacked vertical boxes (below). The gallery,
  the editor's template library and their previews draw thumbnails the same way, and draw them
  again in the new language when the UI language changes. The shell's template preview
  can choose another of the template's languages; its Use this template then opens
  the design in that one (shell.md, Home › Templates › Preview language).
- **Stacked vertical boxes in Latin languages** (2026-11-01): CJK templates often set a
  vertical line as a narrow box with one character per line, a stacked vertical box (two
  lines or more, each a single character or blank (a gap), one at least Chinese, Japanese
  or Korean, in a box taller than wide). A Latin translation written as short words, one to a line, may still
  fit that column (`Old\nCities\nTour`) and keeps it. The fit check counts a Latin word
  the browser breaks across lines in such a box (`a\nm` for `am`, `Tit` and `.`), which
  the word-width estimate can miss by a fraction of a pixel, as a word wider than the
  column. Where a word is wider than the
  column, `check --fix-sizes` in en, fr or es turns the box instead of breaking the word:
  it adds the key to the translation's `turns` (a list of keys, written by the tool, never
  by a translator, like `sizes`), then shrinks the size as for any text if the turned
  box still overflows (below). `applyTranslation` turns a listed box a quarter: the same centre, width
  and height swapped, `rotation` + 90°, the height fixed (`autoHeight: false`) and the
  lines centred across it (`verticalAlign: 'middle'`), so the translation runs top to
  bottom along the original column like a book spine, its own line breaks kept. Every
  renderer and export draws a rotated box, so no new text property is needed, and the
  template is unchanged. In a turned box no word or line may be longer than the column,
  and its lines, centred across the column, may be at most twice the column's width
  thick (half a column of room on each side), never measured against the source's
  column of characters; past either limit the size shrinks. Whether the lines clear
  their neighbours is checked by eye in the renders; a text that does not stays out of
  the translation, as any text that cannot fit. A
  text re-translated later loses its turn with its sizes, and the next check decides
  again. Acceptance: (`src/translations.test.ts`) `a Latin translation of a stacked
vertical box runs along the column, turned a quarter`, `a stacked vertical box stays a
column unless its translation turns it`, `re-translating a turned text drops its turn,
other turns stay`, and `shipped translations name existing texts, …` (a turned key is a
  stacked vertical box with a Latin translation); (`src/translation-fit.test.ts`)
  `fix-sizes turns a stacked vertical box whose Latin word is wider than the column`,
  `the fit check flags a Latin word broken across lines in a stacked vertical box`.
- **Making translations** (`tools/translations.mjs`; AUTHORING.md, Translating):
  - `extract <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko --out <dir>` writes one job file per
    template that is not in that language and has no translation yet (`--all` includes
    those): `<dir>/<id>.<lang>.json`, `{ id, sourceLang, targetLang, name, category,
items: [{ key, text, role?, boxWidth, boxHeight, fontSize, lines, maxChars }] }`.
    `lines` is how many lines the box holds at its size, `maxChars` a rough capacity
    of the box in the target language (its width over the script's average advance,
    times `lines`: 1 em for Chinese and Japanese, 0.9 em for Korean, whose word spaces
    are narrower than its syllables, 0.55 em for Latin, 0.68 em in capitals).
    Where the template has no name in the target language (`i18n`; English is the
    template's own `name`), the job ends with an item `{ key: "name", text, lines: 1,
maxChars }` for its name; `apply` stores its translation as the translation's
    `name`. Acceptance: `a job asks for the template's name where the template has none
in that language`, `a box holds about as many Japanese characters as Chinese, Korean a
little more`. `--batch k/N` takes every N-th template of the sorted ids from the
    k-th on, so N translators can each take one batch.
  - Translators (Codex `gpt-6.1-sol` at xhigh, AGENTS.md) add `translation` to every item.
  - A zh, ja or ko translation without its own script (Chinese: Han; Japanese: kana or
    kanji; Korean: hangul) that keeps a name, address or handle in its own letters
    stores the original text, punctuation and spacing included (no Chinese commas
    inside Latin text). Acceptance: `a name or address kept in a zh translation keeps
its original punctuation`, `a name kept in Latin letters in ja or ko keeps its
original punctuation`.
  - **Checks** (`itemProblems`), for every item: translated, `{{placeholders}}` as in
    the source. A handle, domain or e-mail address kept as it is passes the script
    checks. Then by target:
    - en, fr, es: Latin letters present (a short Greek word or symbol may stay); no
      kana or hangul, and no Han unless the source has Han.
    - zh, ja, ko: a translation of a longer text (more than three words, or more than
      six CJK characters) that changed it has its own script (above): "no Chinese",
      "no Japanese", "no Korean".
    - zh: no kana or hangul. ja: no hangul, and a text of more than eight Han
      characters without kana is not kept as it is (Chinese left untranslated). ko: no
      kana, no Han (Chinese and Japanese names are written in hangul).
    - es: every `?` and `!` has its opening `¿` and `¡`.

    An item the check flags in this way (a romanized name, a reformatted date, a
    Korean lesson that keeps its letters, a brand with `!`) goes back to the
    translator, who either translates it or confirms it with `"confirmed": true` on the
    job item; a confirmed item skips the script checks of its target (own script,
    foreign scripts, `¿ ¡`), nothing else. Acceptance: `checks placeholders and the
target script`, `checks the Spanish, Japanese and Korean scripts`.

  - **Typography** (`polish`, applied to every stored text and name; a text kept as
    it is stays exactly the source's):
    - zh: no space between CJK and Latin, digits or placeholders; “ ” ‘ ’ quotes.
    - ja: the same spacing; corner quotes 「」, nested 『』 (from “ ”, ‘ ’ or straight
      double quotes in text with Japanese), with no space around them. Full-width 、。！？： are the translator's
      job: a `.` or `,` next to kana may be a URL, a decimal or a time.
    - ko: Korean puts spaces between words and uses Western punctuation, so spacing
      stays as written; quotes are “ ” ‘ ’ (from 「」『』 or straight double quotes in
      text with hangul).
    - es: quotes « » (the RAE's first choice; nested “ ”), from straight double quotes;
      `¿ ¡` are checked, not inserted.
    - en, fr: as written.

    Acceptance: `a Chinese translation has no space between CJK and Latin and quotes
with “”`, `Japanese, Korean and Spanish translations take their own spacing and
quotes`.

  - A text that mixes the target script with another one kept from the source
    (Chinese with Arabic, Thai or Devanagari) is stored like any other: the family and
    the script fallbacks draw it together. Only a script neither has would make the box
    show the original. Acceptance: `a text mixing scripts is kept and drawn with the
script fallbacks`.
  - `apply <dir>` checks each job (the checks above) and writes the translation files with
    their `fonts`; a job whose texts all stay writes one with empty `texts`.
    Updating text keeps the existing name, description and tags; a name supplied in
    the job replaces the stored name. Acceptance (`src/translations.test.ts`):
    `reapplying a text job preserves catalogue metadata when opening the template`.
  - `check <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko|zh-TW` renders every translated page
    with the editor's renderer. Absolute-layout pages report text taller than its
    box (and than the original text) or with a word wider than the box. Website and app
    pages with `autoLayout` instead measure the actual export at all three widths,
    using the flow checks above, including unchanged text displaced by a translation.
    Horizontal swipe rows are allowed, as in the auto-layout done-check.
    `--fix-sizes` never shrinks flow text merely for growing taller. It
    gives overflowing texts `sizes` in the steps above (for zh-TW, its own sizes) and
    reports what still overflows; `--shots <dir>` keeps the renders. It measures every
    text the translation changes: its text, family or size (not caption cues: they have
    no box and wrap at the frame). It runs one browser for all
    the ids it is given.
    Acceptance (`src/translation-fit.test.ts`): `auto-layout translations grow without
shrinking in website and app exports`, `translation fit checks every export width and
reports clipped or offscreen text`, `fix-sizes repairs horizontal overflow in auto-layout
exports`, `absolute-layout translations keep the original height limit`.
    **Collisions** (2026-11-01): on absolute-layout pages a translated text that stays
    inside its own box can still run into a picture or into another text (a title
    that wraps onto its subtitle, a line under a cut-out). `check` also renders the
    source and reports a translated text whose ink (its line boxes, a sixth of their
    height off the top and bottom) reaches past the source's and covers more of the
    box of a shown shape (not a drawn path), line, chart or table (4 px wider all
    round), the opaque parts of a shown picture (alpha 50% or more, on a 96-column
    grid, turned with the picture), or another text's ink, than in the source (a
    picture or shape over half the page is a background and never counts; an overlap
    less than a quarter of a line deep is a near miss): more than 1% of its own ink area more (or a tenth of the other text's),
    counted where the other element is and where it was, so a text is not blamed for
    a neighbour that moved into it (`runs into <ids>`). A text set on another element
    by design (half its ink or more on it in the source) never counts. `--fix-sizes` steps such a text down like an overflowing one; when 70%
    does not clear the collision, the text keeps its size and the collision is reported
    (a layout or wording fix). Auto-layout pages are not checked this way: their sections grow
    with their content. Acceptance (`src/translation-fit.test.ts`): `the fit check
flags a translated text that runs into a picture or another text`.
    **Films** (2026-11-20): the paused page a film's check renders stacks every element
    of the scene at its resting place, also those the film shows one after the other, so
    it reported collisions no viewer sees. On a film page (a `video`, `mobile-video` or
    `social-story` template, a page whose motion runs without clicks) `check` also plays
    the source with the show's own player and notes the elements on screen every 500 ms of
    the automatic run and at its end. A paused-page collision counts only between elements
    on screen together at one of those moments; the others are dropped, and the check's
    line counts the texts this clears (`n paused-frame overlap(s) dropped`). A page with
    click steps keeps the paused page's rule. Acceptance (`src/translation-fit.test.ts`):
    `a film counts an overlap only between elements on screen together`, `the fit check of
a film ignores texts the film never shows together`.
    **Accepted overlaps** (2026-11-21): an overlap accepted as the design (a title
    on a backdrop band, a legend over soft glows, an overlay meant to cover a text) is
    listed in `packages/templates/tools/accepted-overlaps.json`, one entry per template
    id, text element id and the elements it may cover (`with`), the languages it holds
    for and one line of reason. `check` drops those elements from that text's collisions
    in those languages; a collision with any other element, or in another language, is
    still reported. The language `source` stands for the template's own text: the
    text-breaks scan and repair (`tools/text-breaks.mjs`, `tools/text-fix.mjs`) skip an
    overlap listed for it, whichever of the two texts is named first (a ghost numeral behind
    its heading, stacked photo cards, an accent copy of a wordmark). Templates are never
    changed only to satisfy the check, and the check gets no heuristic for these cases.
    Acceptance (`src/translation-fit.test.ts`): `an accepted overlap is skipped and an
unlisted one still fails`, `the text-breaks scan skips the overlaps accepted for the source
text`, `accepted overlaps name existing templates and elements`
    (`scripts/text-breaks-core.test.mjs`): `a pair the design accepts is left out, whichever
way it is listed; other pairs stay`.
    Exported CTA copies report their original element's key too. Acceptance:
    `exported CTA copies report their source text`.
    Every auto-layout page is checked, including pages whose text stays unchanged
    (the export's language belongs to the whole document). Acceptance:
    `auto-layout fit checks pages with unchanged text`.
- Acceptance: `a template opens in the reader's language`, `a template without a
translation opens in its own language`, `a Chinese translation of a Latin-font
template uses a CJK font`, `translated thumbnails`, `zh-TW is generated from the zh
translation`, `a Simplified Chinese template gets a generated zh-TW translation`,
  `shipped translations name existing texts, hosted fonts that draw them, and sizes no
smaller than 70%`, `shipped zh-TW sizes name existing texts of a template with zh-TW, no
smaller than 70%`, `a translated text without a font of its own needs one that draws it`, `the
stored translations of a template are checked in every reader language, zh-TW sizes too` (the
  validator's own check, on named templates and on a full run), and `check` reports no overflow
  for the shipped translations.

The 2026-10-26 library pass found further export layout failures. They remain check
failures for the layout follow-up in `TODO.md`.
Batch 1 repairs the template JSON itself: text and panel widths follow their available
space, rows wrap when needed, text panels grow with their content, and placement works
in either reading direction. Copy, translation records and type sizes stay unchanged.
Acceptance (`src/translation-fit-overflow-1.test.ts`): `overflow batch 1 layout regressions keep
source and English text inside their HTML exports`. The batch report records the source and every
shipped translation at 1280, 768 and 390 px.

The overflow batch 2 layout pass repairs 36 websites (the ids are in
`src/overflow-2.test.ts`) in template JSON only.
Content, translation records and type sizes stay unchanged; wrapping, flexible
widths and content-sized groups keep the source and every shipped translation
readable at 1280, 768 and 390 px. Acceptance:
`overflow batch 2 source text fits every export width: website-halka-muslin-tide-g30275`
(`src/overflow-2.test.ts`; the parameterized case covers all 36 report ids), followed by the translation-fit checker for each shipped
language. The report names any layout that still needs a redesign.

The fourth repair batch keeps the existing copy, type sizes and visual treatment.
Reading groups fill their available columns, wrap when necessary and grow with text;
navigation and footer placement must work in either reading direction. Acceptance
(`src/translation-fit.test.ts`): `repaired websites keep source and translated text
inside every export width`.

Layout repairs preserve copy and type sizes: reading groups fill their available
width, rows wrap or distribute space, and text grows with its content. Absolute
decoration must not determine a reading group's minimum width or placement in a
different writing direction. Acceptance (`src/translation-fit.test.ts`): `shipped
layout repairs keep source and translated exports readable at every width`.
