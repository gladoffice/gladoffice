---
name: make-templates
description: Use when asked to create, generate or add GladOffice design templates (packages/templates) (any category — slides/presentations, websites, mobile apps, posters, social…), alone or in batches, with or without images. Covers briefs, layout JSON, AI-generated artwork, the design review with the real renderer, validation, translation rules and commits.
---

# Making design templates

All commands run from `packages/templates/` (workspace `@gladoffice/templates`). Read first: `packages/templates/AUTHORING.md` (schema, fonts, quality bar) and
`packages/templates/IMAGES.md` (artwork). They are authoritative; this skill is the workflow.

## Per template

1. **Brief** — category, language/locale, subject (diverse; avoid IT/AI seeds), audience, one
   signature element, palette from the subject's own material world, page plan (presentation 4–8
   pages, or up to 11 with pages for three, four and five entries, AUTHORING.md "Several
   layouts for one role"; website 3–4 long pages, 1440 wide, first screen 900, each page 2400–4500 tall and
   named, shared nav/footer with `link`s; mobile-app 4–5 named 390×844 screens with a linked
   tab bar — see AUTHORING.md "Websites", "Mobile apps", "Links", "Animations").
   Forbidden defaults: cream #F4F1EA + high-contrast serif + terracotta; near-black + acid
   green/vermilion; broadsheet hairline columns — unless the culture genuinely calls for it.
2. **Artwork** — write the art-direction checklist (IMAGES.md §3) per image, with its brief
   conventions: a style reference lends only its style ("take only the style, not the subject,
   pose, composition or text"); a photo turned into a drawing is redrawn from scratch, never
   textured over; cover and hero art starts from its visual metaphor. Then generate via
   the decision tree (native → API → code-art). Register every image; never inline base64. Never leave an empty picture frame
   (`"src": ""`; the validator rejects it): a library picture, a generated QR code or a shape
   (IMAGES.md, No empty frames).
3. **Layout** — write `templates/<slug>.json` (slug = `<category-prefix>-<stem>-g<N>`, next free N).
   `created` right after `id`: the current time when you first write the file, ISO 8601 UTC to
   the second (`date -u +%Y-%m-%dT%H:%M:%SZ`); never change it in later rewrites or fixes (it
   orders the Template library, newest first, and is never shown). If a batch was written
   without it, run `bun run --filter @gladoffice/templates created` before committing.
   `author` = the model actually running and its effort, `<model> <effort>` (e.g. `Claude Opus 5.5 xhigh`,
   `GPT 6.1 Sol xhigh`; a Claude model always in full, docs/spec/author-names.md; AUTHORING.md "File & identity"). Build it restylable (AUTHORING.md
   "Restylable templates"): roles on content, decoration as separate simple elements, texture
   at the bottom, palette colours only, at most three font families with fixed jobs. On a
   website, give each page a role from the website list (AUTHORING.md "Roles"), make every
   band a group with `role: "section"` and its `section` kind (`nav` first, `footer` last),
   give the page one `title`, and write `alt` in the template's language for every `picture`
   (pure decoration has no alt). Name
   what the pixels look like in two lists (AUTHORING.md "Styles and looks"): `styles`, 1–3
   style-picker ids from `styles/styles.json` (the medium or genre you drew), and `looks`,
   0–2 ids from `looks/looks.json` (layout and visual traits: `full-bleed`,
   `editorial-layout`, `still-life`…), right after `styles`. A look never goes in `styles`.
   Then the REQUIRED `uses` (AUTHORING.md "Uses"): 1–3 ids from `uses/uses.json`, what the
   template is made for, most fitting first (`cafe`, `resume`, `concert-gig`,
   `holiday-greetings`…; the validator warns about `[]`), after `occasions`/`looks`.
4. **Review** — the design review every GladOffice AI runs (`REVIEW_SHEET`, section 11 of the
   design guide in `packages/artboard/src/agent/design-guide.ts`): `node tools/render.mjs <slug>`,
   Read every PNG (`--pages 1,3` renders a subset; `--scale 0.5` makes lighter PNGs for a first
   look over all pages), and walk its design checklist and fact check, the brief from step 1
   being the user's words (sample copy you wrote for it is given). Write the one Review line,
   fix in one batch only what it names, keep a copy of the JSON before the fixes, re-render and
   look again: two rounds, and if a round made it worse, put the copy back. A fresh subagent
   without your transcript reviews better than you, if you can start one. Also judge contrast on
   images, consistency across pages and whether the art sings. Long web pages render at full
   height; also check the first 900 px alone (the gallery card).
5. **Check** — websites and mobile apps first: `bun tools/store-schemes.ts <slug>` (both colour
   schemes; again after any colour, role or deco change). For a website, review the band kinds and
   page roles with `node tools/render.mjs <slug> --roles`; every picture has its `alt`.
   Then `node scripts/validate.mjs <slug>` and `node tools/audit.mjs <slug>` both clean.
   Review every validator `semantics` finding: page roles, band order and kinds, one title,
   heading levels, picture alt text, collections and the optional article and archive pages
   (docs/spec/template-semantics.md "Checks").
   A filled path that joins shapes whose pieces run opposite ways and overlap fails
   validation (a hole where they overlap; svg-asset-library.md §13): run
   `bun tools/fix-winding.ts --write <slug>` and look at the frame again.
   Fonts must be self-hosted: a family outside `packages/fonts/hosted/manifest.json` fails
   validation. To add one, run `bun run --filter @gladoffice/templates fonts:fetch` once the template
   uses it (it downloads from Google Fonts at authoring time only; the app never does).
6. **Language** — non-English on-canvas copy and the i18n.zh/fr blocks must be native-quality;
   `i18n.zh` is ALWAYS Simplified Chinese, and so is Chinese on-canvas copy (zh-TW is
   generated). Tags and descriptions never name the copy's language ("French", its Chinese and French equivalents,
   "Traditional Chinese"; AUTHORING.md). If the session model is Fable, ALL translation and
   translation review goes to subagents with an explicit `model: 'opus'` or `model: 'sonnet'`.
7. **Ship** — orchestrator only: `node scripts/build-index.mjs` → `node scripts/validate.mjs` →
   `bun run --filter @gladoffice/templates test` → `bun run --filter @gladoffice/templates typecheck` → commit (one commit per template or per small batch). New or changed pictures are not committed: `bun run assets:pack` pins them in `packs.json` (IMAGES.md, Pictures outside git). Once `packs.json` has a `templates` snapshot, the templates are not committed here either: `bun run assets:edit templates` before step 1, `assets:save` and `assets:pack --snapshot templates` here (tools/packs/README.md).

## Video templates (`video`, `mobile-video`, `social-story`)

Motion is designed, not generated. Read TASTE.md §15 (plan, principles, density, photos,
realism, anti-patterns) and AUTHORING.md "Motion recipes for video" (recipes and traps) before
the layout.

- **Brief, before any JSON** (TASTE.md §15, Plan): the treatment (subject, world, carrier,
  signature shot, ending that echoes the opening); the shot table (per shot: beats, object,
  verb, camera, words, cause of the cut out), linted (shots 1.5-4 s, camera kinds, text-led
  share, 3-5 kinds of transition, no crossfade); the beat map from the music's bpm with one
  acceleration and one breath. Each scene's motion brief starts with its subject and verb
  ("the pan tips onto the hob"), then its one phrase of 1-5 words; no headline + subline stack
  before the end card, something turns in at least half the shots, the end card never
  freezes (TASTE.md §15, rules 10-14). Plan room for the user's own footage, screenshots, lower thirds
  and captions where the template is about their material (recipe 22).
- **Build** from a script: `at` on every step, times from `beatsToMs` (`tools/lib/beats.mjs`),
  the recipes' camera, dive, wipe, cut-out, montage and word-swap patterns, and the traps'
  workarounds. Never run auto-animate on it.
- **Review** in step 4, against the plan: frame strips every 300-500 ms and from 0.2 s before
  to 0.2 s after every cut (`node tools/render.mjs <slug> --time <ms,…> --pages <n>`), the
  still at rest, `gladoffice design check <file.glad>` (it reports motion problems for videos),
  then one MP4 export for the final check (AUTHORING.md, Review: frame by frame). The
  reviewer is a fresh subagent that sees only the plan (treatment, shot table, beat map) and
  the sheets, never your transcript or the JSON; it writes notes as `time · where · problem →
change`, worst first, and you fix only what it names. A scene that would pass as a slide (a layout
  of text and pictures with no acting subject) is redone, not polished.
- **Photo cut-outs:** a design gesture works (depth parallax with the camera, text behind the
  subject, wipe or mask, a gentle breathe or pop, breaking out of the frame, a chosen collage or
  sticker look on a flat ground, a product on a clean ground); a fake physical event does not (a
  boat sailing with no wake or bob, a duplicate showing, mismatched light or grain, halos).
  Fake physics needs footage or a drawn subject (AUTHORING.md recipe 12).
- **Drawn subjects:** name the illustration style before drawing (editorial line art,
  technical/isometric, naive children's only when chosen) and follow AUTHORING.md recipe 28
  (stroke-weight hierarchy, proportions and view, detail, no wobbly primitives).
- **Variety across a batch:** the recipes are a vocabulary, not a formula. Vary the subject,
  camera language, transition kinds, palette and pacing per film and per style; no two
  templates in a batch share a shot sequence or a signature move (compare the shot tables before
  building). The cold reviewer also flags a film that "looks like the reference demo" (the
  screenshot + cursor software demo) or like another template of the batch.

## Batches

Pre-assign the whole slot table (category × language × subject × angle) yourself, weighting
categories by popularity (social, story, presentation, youtube, resume, logo…). Only spawn
subagents when the user has OK'd it; each subagent owns whole templates and never runs
build-index. Reconcile against `ls` + validator, not agent reports. Add new templates to
`src/featured.json` only when they are among the best in their category.
