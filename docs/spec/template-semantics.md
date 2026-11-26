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
    handwriting). A calendar's or planner's day numbers are `date`s and its weekday
    letters or names `label`s; a phone status bar's clock is a `time`.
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
- **Search.** The telling page kinds are search words of the template (its facets, `f`,
  English): the deck pages `agenda`, `timeline`, `stats`, `quote`, `comparison`, `team`;
  the site pages `about`, `services`, `pricing`, `blog`, `contact`; the site sections
  `features`, `gallery`, `testimonial`, `pricing`, `team`, `faq`, `contact`; the app
  screens `onboarding`, `profile`, `settings` (owner decision, 2026-11-09). Kinds most
  templates of a kind have, or that say nothing on their own (`title`, `content`,
  `closing`, `home`, `hero`, `nav`, `footer`, `other`…), are left out. Acceptance:
  `a template's telling page kinds are search words` (`packages/templates/src/facets.test.ts`).
- **Validator:** `role`, page `role` and `section` take only the values above; a group
  with role `collection` has at least two children with role `item`. Every template
  page has at least one element with a text or media role. Acceptance: `roles take only
the listed values`, `a collection holds items`.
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
  history, a few seconds); a file not committed yet gets the current time. It never changes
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
  no today) keep the catalogue order.
- **Occasion boost.** For an occasion with lead window `L` days and maximum boost `B`, let
  `d` be the whole days from the user's local today to the occasion's next start date:
  - `d > L`: 0;
  - `0 < d <= L`: `B × (1 − d/L)^1.5` (so `d = L` gives 0, half-way about 35 % of `B`);
  - the start day itself and every further day of an occasion that lasts several days
    (`days`, Occasions): `B`;
  - from the day after it ends: 0 (no tail), until the next one comes within `L`.
- **Tiers** (`tier` of each occasion, Occasions). The numbers live in one place,
  `OCCASION_TIERS` in `packages/templates/src/importance.ts`:

  | tier | occasions | `L` (days) | `B` |
  | --- | --- | --- | --- |
  | `major` | Christmas, Chinese New Year, Black Friday, Cyber Monday, Thanksgiving, Eid al-Fitr, Diwali, Easter, Halloween, Valentine's Day, Mother's Day, Father's Day, New Year's Day, New Year's Eve | 42 | 40 |
  | `normal` | the other cultural, religious, commercial and seasonal days | 14 | 25 |
  | `minor` | UN, international, awareness, fun and science days | 7 | 12 |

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
- **Templates.** `occasions` (after `looks`) lists 0-5 ids (owner decision, 2026-11-23; it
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

- **`audio`**: at most 64 clips, each with a unique non-empty `id`, `track` `music`, `sfx`
  or `voice`, a `name`, `start` (ms, ≥ 0) and `duration` (ms, > 0), and optional `offset`
  (ms, ≥ 0), `volume` (0 to 1), `fadeIn` and `fadeOut` (ms, ≥ 0) and `loop`. Its source is
  either a built-in sound's id in `src` (`packages/music-core/src/sfx/ids.ts`) or a music
  library piece: `piece` its id (`packages/music-library/library/catalog.json`) and `src`
  `""`; or the template's own **sound file** (below). No bytes: a data URL, an address
  or any other `asset:` in `src` is an error.
  A clip has no `score`: a template names library music by its id only, so it follows
  library updates; a document made from it stores the score (video.md, 1, Score snapshot).
- **Sound file** (owner decision, 2026-11-21): a template may carry its own pre-mixed sound
  (a composed score with its sound effects, mastered to about -16.8 LUFS) as one file
  beside its pictures, never as bytes in the JSON: one `music` clip whose `src` is
  `asset:<file>.mp3` (no `piece`), its other fields as any clip's. The file lives in the
  pictures' folder, `assets/img/` (name a lowercase slug, by convention the template's id:
  `<id>.mp3`), so it travels as a picture does: in the `img` pack (`bun run assets:pack`),
  copied with the pictures into the template site's `img/` or onto the picture site its
  name gives, and resolved by `pictureUrl` (`resolveAssetRefs` points the clip at it, and
  drops the clip when the file cannot be named). It is not a picture: it has no record in
  `assets/manifest.json` or the image library. It is GladOffice's own work (composed and
  synthesized with our tools); a sound from elsewhere follows assets-sources.md.
  - **Format: MP3**, LAME VBR V2, 44.1 kHz stereo (`ffmpeg -i mix.wav -c:a libmp3lame
    -q:a 2 -ar 44100 <id>.mp3`): on the Ferro Light mix (2026-11-21) it kept the master's
    -16.8 LUFS within 0.1 LU at 610 KB for 24 s, where CBR 160 and 192 kbps cut the bright
    top and lost 0.6 and 0.4 LU. A mix V2 cannot keep (loudness more than 0.1 LU off the
    master, or a true peak above -2 dBTP) is encoded at V0 instead (`-q:a 0`), when that
    passes and stays under the cap (coordinator decision, 2026-11-21: SR2's brightest mix
    lost 0.2 LU at V2 and none at V0, 586 KB for 18 s). Every browser's `decodeAudioData` and `<audio>` decode
    MP3 (Opus in WebM or Ogg is not decoded by every Safari the app supports), the app's own
    music already reaches documents as MP3 (library pieces, `music render`), and the MP4
    export decodes every clip and encodes AAC (or Opus) from the samples, so the stored codec
    never reaches an export. About 25 KB a second: a 30-second film is about 750 KB.
  - **Applying** a template takes the file as it takes library music (video.md, 1): fetched
    on use, only when the template has one (nothing in any first open), and put into the
    document as an ordinary clip whose `src` is the file's bytes as a `data:audio/mpeg` URL,
    so a saved video stays self-contained; the CLI reads it from the template library's
    `assets/img/`. A file that cannot be fetched leaves the clip out, as a piece that cannot
    be rendered ("The music could not be added."; the CLI warns `music_missing`).
  - **Reverted** (owner decision, 2026-11-25, after listening): `story-tidewater-album-release-g35048`
    plays the library piece `light-electronic-06` "Kites of Glass" again, as before SR2 D05 (the
    clip of 20.357 s at volume 0.7 with a 1.6 s fade out); SR2's MP3 for it is unpinned from
    `packs.json` and stays only inside its pack.
  - **Import** of a delivery of re-scored templates (a `master.wav` and the `.glad` per
    template): `packages/templates/tools/import-sound.mjs`, one command a batch
    (`tools/README-sound-import.md`; tool tests `replaces every old clip with the one sound
file, changing nothing else in the file`, `a film made from the template is untouched whatever
its ids; a moved element is not`, `an encoding passes within 0.1 LU, -2 dBTP and the size cap;
V2 is tried before V0`, `tools/import-sound.test.mjs`). It holds a template whose film
differs from the template outside the audio, whose MP3 drifts more than 0.1 LU from the master
or peaks above -2 dBTP, or that fails the sound checks or makes its translations staler.
  - **Checks** (`soundProblems`): at most one sound file a template, on the music lane; the
    name a slug ending `.mp3`; the file in `assets/img/` (when the catalogue holds the
    pictures), an MP3 (an ID3 tag or an MPEG audio frame first) of at most
    `ASSET_LIMITS.soundBytes` (1,500,000 bytes, about 60 s). It does not count towards the
    template's picture total (`templateBytes`). A template without one works as before.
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
`the validator rejects malformed clips and cues`, `the validator accepts one sound file on the music lane`, `the validator rejects
a missing, misnamed, second or oversized sound file`; (`packages/templates/src/assets-runtime.test.ts`)
`a template's sound file points at its picture URL`; (`packages/artboard/src/utils/template-sound.test.ts`)
`a template's sound file is taken with its bytes, as library music is`;
(`packages/cli/tests/design-video.test.ts`) `apply-template puts a template's sound file
into the video with its bytes`.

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
  every YouTube Thumbnail template (`presentationLike` in the tool). A category without templates (Vertical Post until the conversion runs) has no catalogue file: the gallery and Home leave it out (`catalogCategories`, `packages/artboard/src/gallery/catalogSearch.ts`). Acceptance (`catalogSearch.test.ts`): `leaves out a category without templates, so All never loads its missing catalogue`.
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
- **Identity.** A new id: the category prefix (`vertical-post-`, `youtube-`, `presentation-`) and the source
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
with one good page is a single-page YouTube Thumbnail`, `an empty first page is dropped and the rest kept`, `entrances become staggered Design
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
  an element with a role or a `deco` keeps it, and an unsure one gets nothing.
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
kinds and keeps its own`, `an imported chart line drawn in segments is a drawing`.

## Keeping content

Applying a template to a document with content keeps the content and takes the
template's design, as PowerPoint's Designer and layouts do: a presentation template on a
deck, and (2026-10-15) a design template on a design, a website template on a website,
an app template on an app. The code is `packages/artboard/src/keep/`; Slides, Design and
Website & App share it.

- **The choice:** an empty document, or a deck of empty placeholders, takes the template
  whole, as before. A template of another kind than the document (a website template on
  a design, an app template on a website) keeps today's three choices ("Replace the
  current page", "Add as new pages", "Replace the whole design"). A deck with content
  asks how to use a presentation template (Templates panel, "Use this template"):
  - "Apply to every slide" (the default), hint "Keeps your content": every slide is
    redesigned with its own content.
  - "Apply to this slide", hint "Keeps your content": the current slide only.
  - "Add as new pages": the template's slides with their sample content, after the
    current one (unchanged).
  - "Use the template's sample content", hint "Replaces every slide" (or the size it
    changes to): the old "Replace the whole design". It is marked as destructive the same
    way (owner decision, 2026-11-10): its label and border take the danger colour, not a
    filled red button, in both themes; "Apply to every slide" keeps its look
    (`a destructive choice that is not the default shows the danger colour without a fill`).
  - "New file" (owner request, 2026-11-21), right below it: see below.
- **The choice in Design and Website & App:** a design, website or app with content asks
  the same about a template of its kind:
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
  App, Video) the dialog's last choice, directly below the one that replaces the whole
  document, opens the template as a new document in a new tab, as New from template makes
  it (`docFromTemplate`, through the host's `openNew`), in the language chosen in the
  dialog; the open document is left as it is. The new tab is "Untitled …" of its kind,
  never the template's name, and its first save suggests its first page's title
  (shell.md, Names never come from a template; owner decision, 2026-11-25). Applying a
  template in any of these ways never renames the document. A video template's library music is
  rendered into the new file first. Without a host that opens new documents the choice
  is not offered. Tests: `New file opens the template as a new document and leaves this
one unchanged` (`packages/artboard/src/components/panels/templates.test.ts`).
- **From the template library** (owner decision, 2026-11-21): a template chosen in the
  library that the Templates panel's Open template library opens (libraries.md, 5) is used
  exactly as the panel's tile is: the same dialog with the same choices for the same
  editor and document, and the same code (`useLibraryTemplate`), its Language list
  starting at the language the library's preview chose. The shell's own Overwrite current /
  New question is not asked for it. Tests: `a template from the library offers the
Templates panel's choices: a deck with content and a video`
  (`packages/artboard/src/components/panels/libraries.test.ts`).
- **A video** (owner decision, 2026-11-21) never keeps content: another video template's
  scenes, timing and music do not fit the user's. Its dialog has only "Replace the whole
  design" (the default) and "New file" (video.md, 1).
- **The template's language** (owner request, 2026-11-02): the choices that bring the
  template's own text in ("Replace the current page", "Add as new pages", "Replace the
  whole design", "New file", and in a deck "Add as new pages" and "Use the template's sample
  content") come with a Language list right above them, grouped with them under a
  divider. It is the preview's list (shell.md, Preview language; `templateLanguages`):
  the template's own language marked "(original)" (both Chinese scripts for a Chinese
  template), then its translations; it starts where the preview does
  (`defaultTemplateLanguage`: the interface language when the template has it, else
  its own; from the template library, the language its preview chose). The chosen
  language decides the text those choices bring in: the template is loaded in it
  (`fetchTemplate`, cached like the tiles') before it is applied. The choices that keep the user's content ("Apply to every page/slide", "Apply to this
  page/slide") take only the design, so no language control sits with them, and none
  is drawn above them: nobody should think it changes their own text. A template in one
  language shows that language as plain text in the same place; a template whose
  language is unknown (`und`) with no translations shows nothing. An empty document,
  which takes the template whole without asking, takes it in the panel's language, as
  the tile shows it. Tests: `the Use this template dialog offers the template's
languages above the choices that bring its text in`, `a template in one language
names it without a list`, `applies the template in the chosen language`
  (`packages/artboard/src/components/panels/templates.test.ts`), `Replace the whole
design brings the template's text in the chosen language` (E2E,
  `e2e/web/apply-template-language.spec.ts`).

- **The template's style** (owner decision, 2026-10-25): applying to every page (or
  slide) keeping content makes the template the document's design, the same way as the
  AI tool `apply_template` and the CLI's `design apply-template` ([ai.md](ai.md),
  apply_template): the document records the template (`template`) and drops the design
  items chosen for its old design (`design`, and in a deck the theme they wrote), so
  every page shows the template's fills, fonts and colours. All of them, and "Back to
  the template's design", go through one function (`keepInTemplate`,
  `packages/artboard/src/utils/take-template.ts`). Applying to one page only keeps the
  document's record.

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
  carried from the user's page.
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
  place of the template page's own (`Header and Footer boxes are not content: they stay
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
  picture) stays with its mark; otherwise the template page's background wins. A page of
  text with no slot (Nothing is lost) always takes the template page's background, which
  its text style was made for.
  On the user's page a text without a role still counts when it has a letter in it (a
  text box added to a design that came from a template), with the role inferred as on a
  page without roles; a text of digits or signs only (a calendar's day numbers, an
  ampersand) stays decoration. On a template page, elements without a role are
  decoration.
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
  `recolor`); otherwise the frame's stay.
- **Animations:** the animations a user set by hand (entrance, emphasis, exit and motion
  path effects, `animation` and `animations`, with their timing and play order; the
  element's `custom` has `animation` or `animations`) go to the element that receives
  its content and replace the slot's. Otherwise the slot's stay, so applying template A
  and then B gives B's animations. The `custom` marks of what is carried come along.
  Tables, charts and media are kept whole, so theirs stay too.
- **Nothing is lost:** in a deck, text with no slot goes to the page's notes. Designs,
  websites and apps show no notes, so there, when it is three texts or more or 300
  characters or more, it goes to a new page right after the page it came from (less
  made junk pages of one line, 2026-11-05: it stays in the notes and is reported as
  `unplaced`, for the AI to place or name; `a design's content goes into a design
template; a little overflow is reported, not a page`). The new page: the template page's background, one text box with the text in reading
  order (one paragraph per line of it) in the style of the template page's first body
  text (else its first text), inside a margin of 6 % of the width. A website's page grows
  from the window height to hold it; a fixed page (a design, an app screen) keeps its size and the box
  shrinks (Text fit). A picture, table, chart or video with no slot stays on the page at
  its own size (moved inside the page when it was outside). The toast says how many
  items moved to the notes or how many pages were added, and how many objects kept their
  size. The change is one undo step.
- **Sections:** a website page is matched as a whole (its page role, else the best
  fit above); inside it, content fills the slots in reading order, so the first
  heading and body go to the template's first band. Matching `section` bands by their
  kind waits for templates that carry them (none does yet).
- **Preview:** the Templates panel's tiles show each template as it is, its first page
  with its own sample content ("Replace the whole design" gives the same), unless the
  user switches them to their content (owner decision, 2026-10-31). A two-part switch at
  the top of the panel, "Preview: Template | My content", chooses; it shows only when
  the current page has something to keep for a template in the panel's scope (the page
  holds content and the panel lists templates of the document's kind, not in Slide
  Master view), that is, exactly when the two previews would differ. The choice is
  remembered in this browser (`localStorage['gladoffice-template-preview']`, `content`
  or `template`, read and written in try/catch). With "My content", where applying a
  tile's template would keep content (the document holds content and the template is of
  its kind) the tile draws the current page's own content laid out in the template (the
  first redesigned page, at the document's size), in Slides, Design and Website & App
  alike. Text keeps its full size in the thumbnail (no Pretext); a change to the page
  redraws the tiles after a short pause. Other tiles show the template's first page.
  With "Template" no keep-content preview is computed at all. Clicking a tile opens the
  same "Use this template" choice either way.
- Acceptance (`packages/artboard/src/keep/*.test.ts`,
  `packages/artboard/src/components/panels/templates.test.ts`,
  `packages/templates/src/keep-copies.integration.test.ts`,
  `e2e/web/slides-keep-content.spec.ts`, `e2e/web/design-keep-content.spec.ts`):
  `a design keeps its content in a design template`, `a write-in line stays the
template's design`, `a website page takes the template
page with its own role`, `text with no slot in a design goes to a new page`, `a
website page grows to hold the text with no slot`, `a fixed page shrinks the text with
no slot`, `a text box added to a page with
roles is kept`, `a text copy is matched to the original with the same words nearby`,
  `a copy on the user's page is not content`, `a copy takes its original's new text and
keeps its own style and offset`, `a copy shrinks and grows with its original`, `a copy
goes with its unused original`, `a template's title shadows follow the user's title`
  (real templates), `every text copy in the templates has an original`, `a design with content is asked whether to keep it`, `applying a
template to one page of a design is one undo step`, `a button keeps its backing when
its text is filled`, `a tile draws the template with the
page's own content`, `tiles show the template as it is until the user switches to their content`,
  `the preview switch shows only when the page has something to keep`, `the preview
switch remembers the last choice` (`TemplatesPanel.test.ts`), `applying a design template keeps a design's content` (E2E),
  `applying a website template keeps a site's content` (E2E), `applying a template keeps titles, body text
and pictures`, `a picture keeps its zoom, and the filters and recolour set by hand, in
its new frame`, `a picture shown smaller than its box covers the new frame`, `content
keeps the animations set by hand; others take the slot's`, `a design keeps its
animations set by hand and its picture zoom in a design template`, `a page keeps the
transition set by hand; otherwise the template page's wins`, `a page keeps the
background set by hand; otherwise the template page's wins`, `a collection takes as many items as the content has`, `text that does
not fit shrinks`, `content with no slot goes to the notes`, `applying a template is one
undo step`, `a page takes the template page with its own role`, `a deck with content
is asked whether to keep it`, `applying to every slide keeping content takes the
template's style, not the old design items`, `applying to this slide keeping content
keeps the design items`, `keeping content in a template on every page takes its style
and drops the old design items`, `a deck with only empty placeholders takes the template
whole`, `applying a presentation template keeps a deck's content`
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
groups included`). `texts` holds every text a reader reads: every text element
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
  Contact details are links), then the fonts and sizes; the document is named with the
  template's name in that language. Alignment and layout stay as designed, except for
  stacked vertical boxes (below). The gallery,
  the Templates panel and their previews draw thumbnails the same way, and draw them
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
    still reported. Templates are never changed only to satisfy the check, and the check
    gets no heuristic for these cases. Acceptance (`src/translation-fit.test.ts`): `an
accepted overlap is skipped and an unlisted one still fails`, `accepted overlaps name
existing templates and elements`.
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
smaller than 70%`, and `check` reports no overflow for the shipped translations.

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
