<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Design, animation and video export

Part of [editors.md](../editors.md).

### Emphasis and exit animations (Slides P2)

- **Effects:** entrance (fade, fly in from four sides, zoom, wipe, typewriter, count up), emphasis
  (`pulse`, `spin`, `grow` (Grow/Shrink), `teeter`) and exit (`disappear`, `fade-out`,
  `fly-out-down`, `fly-out-up`, `fly-out-left`, `fly-out-right`, `wipe-out`,
  `zoom-out`, `shrink-turn`), plus play, pause and stop for media. The effect's name says
  its kind (`animationKind`).
- **Several effects on one element (Add Animation):** `animation` is the first effect;
  `animations` holds the others, each with its own trigger, order, delay and duration.
  `effectsOf(el)` lists them all; every consumer (timeline, PowerPoint, HTML) uses it.
- **Playing:** an element starts hidden when its first entrance or exit in play order is
  an entrance; an emphasis, a loop or a motion path that starts before that entrance plays
  on the hidden element (2026-11-15: before, any first effect that was not an entrance
  showed it from the start, so a video title with a keyframes drift from the scene start
  was drawn in full before its letters rose). The end state after `finish` follows the
  last entrance or exit the same way. An emphasis plays and returns to the element as it
  is; an exit plays and leaves the element hidden. Acceptance (`animation/motion.test.ts`,
  `animation/player.test.ts`): `an element with an entrance is hidden until it, whatever
effect starts before it`. Grow/Shrink returns to its size at the end (PowerPoint
  keeps the grown size; approx). The player finds an element by comparing its id, so an
  id from a file never becomes part of a selector. Every effect is a module of the motion
  engine (docs/spec/motion/build-foundation.md, 9.6): the timeline compiles it into keyframes and the
  player plays them as Web Animations on one clock, in the show, the canvas preview and
  the HTML export alike; two effects running at once on one element both play.
- **Animate panel:** the selected element's effects as a list (kind, effect, trigger,
  duration, delay; remove); Add Animation appends an effect of any kind. The page's
  sequence moves a step up or down together with the steps that play with it (one click
  reveals the steps sharing an order), past the neighbouring group. Picking an effect
  previews it on the canvas; a new preview, or closing the pane, ends the one playing,
  and the preview's keyframes go with the pane. The effect picker, its parameters and
  the transitions are described in Animate panel below.
- **PowerPoint:** emphasis and exit effects map to the engine presets (pulse 26, spin 8,
  grow 6, teeter 32; disappear 1, fade out 10, fly out 2, wipe out 22, shrink and turn
  30, zoom out 23) and come back as the same effects.
- **Acceptance:** `an element's effects play in order: entrance, emphasis, exit`,
  `emphasis and exit effects round-trip through PowerPoint`, `an element id with quotes or
brackets still animates`, `add animation lists several effects on one element` (E2E),
  `moving a step keeps the steps one click reveals together`, `closing the pane stops its
canvas preview and leaves no style behind`.

### Animate panel (Design and Slides)

Owner request, 2026-10-22: every effect and transition of the motion engine
(docs/spec/motion.md, section 2 as built in 9.6 to 9.10) can be picked in the Animate panel,
with a name, a one-line description, a live preview and its parameters.

- **One catalogue** drives the panel: `packages/artboard/src/animation/catalogue.ts`, a
  typed module next to the registry (`effects/index.ts`, `effects/transitions.ts`). It is
  not `data/motion-effects.json`: that file is auto-animate v2's view (kind, default
  duration, fallback) and also lists effects that are not built. A row is

  | Field                    | What                                                                                                                                                                                                                                                                                                                  |
  | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `id`                     | the registry id                                                                                                                                                                                                                                                                                                       |
  | `group`                  | where the picker lists it: `entrance`, `text`, `emphasis`, `exit`, `loop`, `material` (material and assembly), `data` (charts and data), `humour`, `web` (Scroll & hover: the scroll effects, hover effects, the press, the marquee and the axis lens), `path` (motion paths), `media`, `camera` (page), `transition` |
  | `label`                  | the English label, an i18n key of the artboard dictionary (`i18n/en.ts`)                                                                                                                                                                                                                                              |
  | `description`            | one line, also an English key                                                                                                                                                                                                                                                                                         |
  | `preview`                | the sample the preview plays it on: `shape` (default), `text`, `number`, `lines` (paragraphs), `stroke` (an outlined shape), `bar`, `chart`, `none` (scroll effects: they need a scrolling viewport, which Present has)                                                                                               |
  | `only`                   | element types it applies to (text effects: `text`; chart effects: `chart`); absent: any                                                                                                                                                                                                                               |
  | `params`                 | the parameters the panel shows, each with its control and English label: `range` (min, max, step, unit), `choice` (values with labels), `toggle`, `color`, `text`; defaults come from the registry, never from the row                                                                                                |
  | `categories`, `triggers` | overrides; by default both follow the registry kind (below)                                                                                                                                                                                                                                                           |

  Adding an effect is one row plus its English keys (label, description, any new
  parameter or option label) and English placeholders in the other dictionaries.

  A direction option's label names the side the movement starts from, as PowerPoint's
  do: a wipe and a wipe out both show From left, From right, From top, From bottom (a wipe
  out's `to: left` covers the element starting at its left edge; motion/effects.md 2.1, owner
  decision 2026-11-14). An effect that moves the element towards a side says so in its
  own name (Fly out to left).

- **Scope by document category.** The category is the gallery category of the template
  the document was made from (`doc.template` in the template index), else the document
  kind: a deck is a presentation, a website a website, an app an app, a design whose pages
  have times (`advanceAfter`) a video, any other design a design.

  | Category       | From templates                                                                                                                                                         | Triggers offered                                   |
  | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
  | `presentation` | presentation                                                                                                                                                           | With the page, On click, Loop                      |
  | `website`      | website                                                                                                                                                                | When scrolled into view, Loop, On hover, On scroll |
  | `app`          | mobile-app                                                                                                                                                             | With the page, On hover                            |
  | `video`        | video, mobile-video, social-story                                                                                                                                      | With the page, Loop                                |
  | `design`       | social-post, banner, invitation, card, announcement, quote, poster, flyer, infographic, photo-collage, youtube-thumbnail, logo (docs/spec/motion/auto-animate.md 7.13) | With the page, Loop                                |
  | `print`        | every other category (the print and document ones, docs/spec/motion/auto-animate.md 7.6)                                                                               | none                                               |

  By registry kind, an effect suits: entrances and emphases every category but print
  (emphases also loop); exits presentations, videos and designs; loops presentations,
  websites, videos and designs (not apps, motion/camera-and-web.md 6.8); hover effects websites and apps;
  scroll effects websites; motion paths and media commands presentations, videos and
  designs; camera moves presentations, videos and designs (never websites, motion/camera-and-web.md 5.1);
  transitions presentations, videos, designs and apps, and on websites only the kitsch
  family's (motion/build-foundation.md 9.5, decision 5). Rows narrow this where the spec does
  (`cursor-trail` websites only; `bar-race` videos and presentations) or widen the
  triggers (`wordart-bounce` and `stuck-progress` also loop). The picker lists the
  effects whose triggers include the chosen one and that apply to the selection's types.
  A print document shows a short note instead of the list, with "Show effects anyway"
  (the design scope for the rest of the session). An effect a document already has is
  listed under its element whatever the scope.

- **Picker** (selection): "Starts" picks the trigger first (the current effect's trigger;
  a trigger the effect does not allow only changes the list until an effect is picked, and
  an edit of the effect keeps that list, while removing an effect ends it:
  `a trigger being browsed survives an edit, and another effect or an undone trigger shows its own`,
  `AnimatePanel-actions.test.ts`).
  Then a search box and the grouped list: Recently used (the last eight effects picked
  anywhere, `localStorage['gladoffice.artboard.motionRecent']`, ignored where storage is blocked),
  then the groups in the order of the table above. Search matches the label and the
  description in the UI language and in English and the id, every word of the query,
  accents and case ignored. Each entry is a button with its label; hovering or focusing it
  shows its description and plays it in the preview at the top of the list: one small
  sample page (the row's `preview`) rendered by the page renderer and played by the same
  engine (`buildTimeline`, `artboardPlayer`) with the motion setting applied, again
  600 ms after each run ends (loops and camera moves run 3 s, at most 2.4 s a period),
  one at a time, stopped when the pointer or focus leaves or
  the pane closes. Picking an entry applies it to the selection (one undo step), records
  it as recent and previews it on the canvas as before.
- **Where the picker sits** (owner-approved fix, 2026-11-26; the list is about 120 names
  tall, and Duration, the parameters and Preview used to sit under all of it): with an
  effect being edited, the panel is, top to bottom: the element's effects, Add animation,
  Starts, Sequence, **Duration and Delay, Sound, the effect's parameters and Preview**, then
  a **Change effect** button (`data-change-effect`, `aria-expanded`) that opens the search
  box and the grouped list below it. The list is not drawn while it is folded; it folds
  again after a pick and when another element or another effect of the element is
  selected. With nothing chosen yet, or while Add animation is pressed, the picker is open
  at once, as before, and there are no parameters.
- **Custom motion in the list** (owner-approved fix, 2026-11-26): picking Custom motion
  (`keyframes`) from the list made an empty step and replaced the element's entrance, since
  its keyframes come from a template, an import, the video's keyframe lane or the AI. The
  list therefore offers it only while the effect being edited is itself a Custom motion
  step (so it shows as the current one); never for a new effect, for Add animation or for
  an element whose step is another effect.
- **Names by content** (owner-approved fix, 2026-11-26): the list of an element's effects
  and the page's list name a Custom motion step by what its keyframes do
  (`animation/step-name.ts`): a step with a 3D turn (an `rx` or `ry` other than 0, 12.13 of
  motion/custom-motion-extras.md) is **3D turn**, any other is Custom motion; its kind is
  Entrance when its opacity starts at 0.1 or less and ends at 0.9 or more, Exit when it
  starts at 0.9 or more and ends at 0.1 or less, else Emphasis. A template's turning-in
  title reads "Entrance: 3D turn", not "Emphasis: Custom motion". Every other effect keeps
  its registry kind and its label.
- **Parameters** of the selected effect: Duration and Delay, Sequence for text boxes with
  several paragraphs, then the row's parameters (direction first). A parameter equal to
  the registry default is removed from `params`; every change is one undo step and
  previews the effect on the canvas. A Custom motion step with a 3D turn shows **Turn**,
  **Depth** and **Hinge** as its parameters (motion/custom-motion-extras.md 12.13), and
  Card flip adds **Depth** (its perspective, a multiple of the card's size, default 4).
- **Page transitions:** the same picker over the transition rows (no trigger): each entry
  is a thumbnail of two pages, the new one standing at 45 % of the transition, which plays
  in full on hover or focus; then Duration, the transition's own options (motion/build-flagships.md 9.20:
  `fade` through black, the side `wipe`, `push`, `cover` and `uncover` come from,
  `shared-axis`'s axis; a default is written as nothing, a new duration keeps them, another
  transition drops them), Advance after, Apply to all pages and Rehearse timings as before. **Camera:** the page's camera move (None, Drift, Push in, Pull out,
  2.5D parallax) with its amount and direction, in the categories that have one.
- **Animation for viewers** (owner request 2026-10-22; motion/build-policy-and-hovers.md 9.27): the page view
  ends with the document's motion policy in every category but print, four radio
  choices: No animation, No animation, keep hover effects (owner request 2026-11-03),
  When the viewer's system allows it (the default), Always animate, each with one line
  saying what it does. A choice is one undo step and is
  stored in `doc.motion.policy`; the HTML export, Present, the show and the PowerPoint
  export play by it (video and GIF keep their motion).
- **Icon** (owner request 2026-11-10): Sparkles means AI only; animation uses the
  running-figure icon (a figure running with speed lines, drawn like lucide: 24 × 24,
  stroke 2, round caps; `components/ui/animate-icon.ts`, Apache-2.0, our own) on the left rail's
  Animate tab and the Auto-animate button. Other controls never borrow Sparkles either:
  Effects uses lucide `Blend`, and the Elements panel's featured icons offer `Rainbow`
  instead. Acceptance (`apps/web/tests/sparkles-ai-only.test.ts`): `no lucide sparkle icon
is imported outside the AI controls`, `the featured icons of the Elements panel offer no
sparkle`, `the Animate tab draws the running figure`; E2E `animate-panel.spec.ts`: `the
Animate tab and Auto-animate show the running figure`.
- **Lazy:** the picker, the parameters, the previews and the thumbnails are one chunk the
  panel imports when it first shows; the catalogue and the labels ship with the editor.
- **Keyboard:** the list is one tab stop; arrow keys move between entries, Home and End
  go to the first and last, Enter or Space picks, Down from the search box enters the
  list. Colours come from the theme tokens.
- **Translations:** the labels and descriptions are English keys; the other dictionaries
  carry English placeholders until they are translated (`tools/i18n-untranslated.mjs`).
- **Acceptance** (`animation/catalogue.test.ts`, `AnimatePanel.test.ts`, E2E
  `animate-panel.spec.ts`): `every registered effect, camera move and transition has a
catalogue row`, `every catalogue row names a registered id`, `every label, description
and parameter label is an English key`, `catalogue parameters exist in the registry with
values of their type`, `websites offer scroll and hover and no click steps`, `videos
offer no click`, `print documents show a note instead of the list`, `the picker lists
only effects that allow the chosen trigger`, `the category comes from the template, else
the document kind`, `search matches the UI language and English`, `recent effects come
first`, `search, preview, apply, change a parameter and undo` (E2E), `the transitions
picker previews and applies a transition` (E2E); (`AnimatePanel-3d.test.ts`) `the
parameters and Preview sit above the folded list`, `Change effect opens the list and a pick
folds it`, `Custom motion is offered only to a Custom motion step`, `the list names a 3D
entrance by its content`.

### Auto-animate (Design and Slides)

Owner request, 2026-10-21: one choreographer gives a page good entrance animations, the
way the hand-made reference template (`presentation-tidal-marsh-restoration-report-g2262`)
has them. The Animate panel's Auto-animate this page / all pages and the command
palette's Auto-animate all pages run it; `packages/templates/tools/auto-animate.mjs`
runs it on templates (AUTHORING.md, Auto-animate).

- **v2** (docs/spec/motion/auto-animate.md, 7.10): `choreograph` in
  `packages/artboard/src/animation/choreograph.ts` builds on this function (its optional
  `notes` map says what each animated element is in its unit) and picks the effects by
  the template's motion family, its looks and its pages' content; the template tool runs
  it with `--v2`. The Animate panel still runs v1.
- **Function:** `autoAnimate(page, mode, size, index, previous)` in
  `packages/artboard/src/animation/auto.ts`, pure (a new page, the input unchanged).
  `index` is the page's place in the document and `previous` the page before it. Effects
  are only `AnimationEffect`s and `TransitionEffect`s PowerPoint export already writes
  (count up exports as a fade, Count up below).
- **Modes** (`modeForKind` gives the editor's: deck, site, app, design):
  - `presentation`: title and structure with the slide, data groups on clicks.
  - `video` (video, mobile video, story templates): everything with the page, page
    transitions and each page's time.
  - `web` (websites): everything with the page; the HTML export plays each element as it
    scrolls into view (`trigger: 'auto'` on a website, Websites below), so its sequence is
    not squeezed into a budget. Cards, items and headings rise (fly up), a picture on one
    side of the page flies in from it.
  - `app` (app screens): quiet: every effect a fade of 400 ms at most, delays shortened,
    screens fade into each other (300 ms); the tab bar and the status bar's clock stay.
  - `intro` (designs: social posts, banners, invitations, cards, announcements): a short
    sequence (2.5 s at most), no transitions.
  - `logo`: the mark's pieces appear together (a single piece zooms, several fade,
    600 ms), then the words; 1.5 s at most.
- **Kept:** an element that already has an effect keeps it and is left out; the new
  effects play after the page's highest order. A page's own `transition` and
  `advanceAfter` are kept. What the page before shows in the same place (the same id, box
  and text or picture: a recurring brand or header) stays as it is.
- **Never animated:** hidden and master elements; footers and page numbers; faint
  elements (opacity under 0.35); decoration of kind `ground`, `texture`, `border`,
  `ornament`, `ornament-line`, `connector` and `drawing`, and decorated pictures (unless
  the decoration moves with a card, is part of a logo's mark or is a timeline's rail,
  below); a shape that is a backdrop (it covers 40 % of the page or more, or touches two
  page edges: scrims, panels, bands); a shape that is neither a rule nor a card (tiny
  ornaments, accents).
- **Units:** what plays as one step.
  - A _card_: a shape (deco `card`, `accent` or none) that is not a backdrop and holds
    content (an element with a role, a text, a picture or a group whose centre lies in its
    box, above it, at most 1.25 times its size: a frame or an echo behind a picture
    counts). Everything above it whose centre lies in its box moves with it: its
    decoration plays with the card (same effect, same start), its content follows in
    reading order, 100 ms apart. A card of words is a data group; a frame round a picture
    plays as the picture.
  - A _stat group_: a figure (role `stat`, or a short countable text at least 4.5 % of the
    page height that is mostly its number, with no role or role `label`, `heading`,
    `subtitle` or `eyebrow`) and the nearest `stat-label`, `label` or `caption` just below
    it, above it or beside it. The label fades in (500 ms) 300 ms after the figure.
  - A _caption_ follows the picture, item or card it sits under or over (300 ms after);
    a chart's small value and axis labels (`stat`, `label`, `caption`, `date` under 6 % of
    the page height) follow their bar. A large picture plays first, so its caption is read
    in its place.
  - A _collection_: each `item` group plays as one unit, in reading order. Other groups
    play as one unit; `section` groups (websites) are read through.
  - A _timeline_: a rail (a line, or a shape at least 8 times longer than thick, 40 % of
    the page's width or height or more; parallel rails in its band go with it) with three
    or more nodes along it (elements whose centre lies in the rail's band, clustered by
    position). The rail draws on (wipe 1200 ms; a vertical rail fades, 800 ms, as there is
    no downward wipe), then the nodes appear one by one along it (zoom 400 ms for shapes
    and pictures, fade 400 ms for text; a node's parts together), each node's labels (the
    content nearest that node across the rail, within 30 % of the page) fading in right
    after it. Timelines play with the page in every mode.
- **Effects by role and size:**
  - Pictures (`picture`, `video` and role-less images): covering 85 % of the page or more
    fade (1400 ms); a full-width band (90 % of the width) wipes (1400 ms); one on a side
    edge at least 60 % of the page high flies in from that side (1000 ms) on the first
    page and every other page after it (always on the web), and zooms (1000 ms) on the
    others; 15 % of the page or more zooms (1000 ms); smaller ones zoom (700 ms). Charts
    wipe (1000 ms), tables fade (600 ms), logos and QR codes fade (500 ms), icons fade
    (400 ms).
  - Text: `title` flies up (900 ms on the first page or a `title` page, 700 ms
    elsewhere); `subtitle`, `body`, `list` and role-less text fade (600 ms), `quote` fades
    (900 ms); a figure counts up (1200 ms) when its number is 10 or more or has decimals,
    else a `stat` flies up (600 ms); `cta` zooms (500 ms); every other role fades
    (500 ms). A role-less text is the title when no text has that role and it is the
    page's largest, at least 1.6 times its median size.
  - Rules (a line, or a shape at most 12 px across and 6 times longer; 24 px long at
    least): horizontal ones wipe (1200 ms from half the page width, 700 ms from 8 %),
    shorter ones fade (400 ms); vertical ones fade (500 ms).
  - Cards, items and other groups fly up (600 ms) in presentations, videos and websites
    and fade (500 ms) elsewhere.
- **Order:** large pictures (15 % of the page or more, a card holding one, a logo's mark)
  first, the largest first, 200 ms apart; then every other unit in reading order. Reading
  order cuts the page recursively at its empty gaps at least half as wide as the widest,
  across (bands, top to bottom) or down (columns, left to right; right to left when most
  of the page's letters are in a right-to-left script or its paragraphs are right to
  left), whichever gap is wider. Two columns whose blocks alternate from top to bottom (a
  zigzag) read top to bottom. Blocks that cannot be cut: a lower one first where they
  overlap, then side by side across (a rule first, an axis before its bars), else top to
  bottom.
- **Delays** (from the previous step's start): 300 ms after the last large picture; 250 ms
  after a title; 200 ms after a card, stat group, item or timeline; 120 ms between units
  in the same band; 150 ms otherwise. The page's sequence (later paragraphs of By
  Paragraph builds included) ends within the mode's budget (3 s; 2.5 s for an intro,
  1.2 s for an app, 1.5 s for a logo): longer ones have their delays scaled down (40 ms
  at least).
- **Clicks** (presentations only; never on a `title` or `section` page): cards of words,
  collection items and stat groups whose figure has role `stat` and is at least 6 % of the
  page high are data groups. Two or three on a page are revealed one click each; four or
  more, one click per band when that makes three clicks or fewer; otherwise they play
  with the page. A page never has more than three clicks.
- **By paragraph** (presentations only): a bulleted or numbered text (`list`, or a text
  with list style) of two to five paragraphs builds by paragraph (fade, 400 ms each); with
  three or fewer and no data group waiting for a click, point by point on clicks.
- **Transitions and time:** a presentation or video page without a transition gets one:
  the first page fades (900 ms), then pages alternate push and fade (700 ms). A video
  page gets `advanceAfter` = the end of its sequence + reading time (250 ms a word of the
  page's text, 2.5 s at least and 8 s at most), rounded to 100 ms.
- **Websites:** the HTML export already plays each element's `auto` effect when it
  scrolls into view (an `IntersectionObserver`, delays capped at 400 ms); present mode
  and the editor play them with the page. Hover effects and parallax are for the motion
  engine (TODO.md).
- **Acceptance** (`packages/artboard/src/animation/auto.test.ts`): `auto-animate shows
large pictures first, then the text in reading order`, `auto-animate never animates
backgrounds, textures, footers or tiny ornaments`, `auto-animate moves a card's contents
with the card`, `auto-animate keeps a number and its label together and counts the
number up`, `auto-animate reads columns right to left on a right-to-left page`,
  `auto-animate draws rules on with a wipe`, `auto-animate reveals two or three data
groups one click each in a presentation`, `auto-animate keeps a page at three clicks or
fewer`, `auto-animate builds a bulleted list by paragraph in a presentation`,
  `auto-animate plays everything with the page in a video and times the page`,
  `auto-animate alternates fade and push transitions and keeps a page's own`,
  `auto-animate keeps the page's sequence within three seconds`, `auto-animate draws a
timeline's rail, then its nodes one by one with their labels`, `auto-animate leaves what
the page before shows in the same place`, `auto-animate keeps existing animations and
does not change its input`; and (`packages/templates/src/auto-animate.test.ts`)
  `auto-animate gives the reference template a choreography like its own`, `the
auto-animate tool writes animations without reformatting the file`, `the auto-animate
tool skips templates that already have animations`, `the auto-animate tool takes
transitions off print-first templates`.

### Count up (Design and Slides)

Owner request, 2026-10-21: a figure's number rolls from 0 to its value while it plays.

- **Effect `count-up`** (an entrance): the element fades in quickly while the first
  number of its text counts from 0 to its value with the step's easing (the element's own,
  else the effect's default `classic`, which eases out: fast, then settling;
  motion/effects.md 2.1), sampled each frame. The value at a time is a function of that time alone (`countUpAt(text, t)`
  in `animation/countup.ts`), so an export can seek to any frame; at the end the text is
  exactly its own again. Default duration 1200 ms.
- **What counts:** the first number of a text of 24 characters or fewer, or of a longer
  text that opens with it ("45-minute sample programme"; docs/spec/motion/build-flagships.md, 9.24). Everything
  around it stays as written (prefix, suffix, units: `$3.2M`, `12.5%`, `+48`, `3.5×`);
  the number keeps its decimals, its separators and their grouping (`1,234`, `1 234`,
  `12,34,567`) and its digits' script (Arabic-Indic, Devanagari, Thai, full-width…) while
  it counts. Never counted (the text simply fades): years (four digits from 1800 to 2199
  without a separator, a currency sign or a percent or multiplier sign), dates, times,
  phone numbers, version numbers, ranges (`2019–2026`), ordinals (`3rd`) and ranks
  (`#1`).
- **Playing:** in the show, the canvas preview and the HTML export (the timeline carries
  the frames, so the exported player stays self-contained). With reduced motion the
  figure fades in over 200 ms with its final number (docs/spec/motion/principles.md, 1.5).
- **PowerPoint:** PowerPoint has no count up; it exports as a fade, with the export notice
  that typewriter effects get, and comes back as a fade.
- **Animate panel:** Count up is in the picker's Charts and data group (Animate panel).
- **Acceptance** (`animation/countup.test.ts`, `player.test.ts`, pptx-artboard
  `export.test.ts`): `count-up keeps the number's prefix, suffix, separators and
decimals`, `count-up keeps non-Latin digits in their script`, `count-up never counts
years, dates, times, phone numbers, versions or ranges`, `count-up is a function of time
and ends on the original text`, `count-up plays in the show and the HTML export`,
  `count-up shows the final number with reduced motion`, `count-up exports to PowerPoint
as a fade`.

### Animated presentations (Beta)

A slide may play on a clock like a video scene and stop at pause points (TODO.md, Animated
presentations, step 1; 2026-12-30). Decks only; the Video editor's timeline, stage and edits
are used as they are, and load when such a slide is first shown.

- **The file.** A page's `timeline`: `{length, segments: [{start, notes?}]}`
  (docs/format/glad.md, A slide's timeline; `.glad` minor 1, written only when a page has
  one). A segment ends at the next one's `start`; every `start` after the first is a pause
  point. `animation/slide-timeline.ts` holds the rules (`fitTimeline`, `pausesOf`, `stopsOf`).
- **Playing.** `buildTimeline` plays such a page as a video's scene (docs/spec/video.md, 1):
  element times count, a click step plays in its place in the order, an effect a click on an
  element starts too, and a clip without commands plays from when it shows. `sceneLength` is the timeline's length.
- **On and off.** Animate panel, page view: **Timeline** (a toggle). On (`toTimeline`): every
  step takes its start as `at`, and each click becomes a pause point where the build before it
  ends (a by-paragraph build: one step for each paragraph). Off (`toClicks`): each pause point
  becomes a click again, but for one nothing starts after before the next: a click needs an
  effect. Either is one undo step.
- **The panel** under the canvas is the Video timeline with the current slide as its one
  scene: ruler, element rows, keyframes, snapping, zoom, playing. It has no scene strip,
  captions or audio lanes: a slide's sounds are its media elements and its effects' sounds.
  Nor does it split a clip; a clip trimmed by its left edge plays trimmed in the show and in
  MP4, and from its start in HTML and PowerPoint.
  One more button adds a pause point at the playhead, or removes the one there; the marks on
  the ruler are dragged, and a click on one moves the playhead to it. The preview plays
  through pause points. A pause point keeps 100 ms from its neighbours and from the ends.
- **The show** (Present and both windows of presenter view), one `SlideClock`
  (`components/show/slide-clock.ts`): it plays to the next pause point and waits there, the
  whole slide standing still (loops and clips too; background music plays on), just before what starts at that moment.
  Forward while it plays jumps to the pause point and waits (option A); forward while it
  waits plays on; after the last segment it leaves the slide. Back shows the pause point
  before, waiting; before the first one it is the previous slide. Coming back to a slide shows
  its end. At the end loops go on. **Advance after** counts at each stop. Reduced motion
  keeps every start, so pause points still reveal what they did.
- **Notes.** `notes` of a segment, beside the slide's own. The notes pane shows a field for
  each segment, named by its start, once there is a pause point; presenter view lists them
  under the slide's notes, the one playing (or waiting at its end) highlighted and in view.
- **HTML and PowerPoint** get the slide as `toClicks` makes it: a click for each
  pause point, an element that comes or goes during the slide fading in at once or
  disappearing. In PowerPoint a clip playing over a pause point is
  paused there and goes on after the click, and a motion path is two, up to the pause point and
  from there. What they cannot do is named: any other effect still running at a pause
  point runs on there, in HTML a clip and a motion path too, a pause point nothing starts after is none, and PowerPoint has no segment
  notes, which join the slide's notes (`PowerPoint leaves out: Timeline`).
  The exported HTML page (`export/html/shells.ts`, `data-pauses`) goes to and fro as the show
  does: forward (a click, a key, a swipe) while something still comes in shows it at once and
  waits there, Back shows the pause point before, waiting, and before the first one the previous
  slide; coming back to a slide shows its end. After Back a clip that was playing by that pause
  point plays on, and one that started later waits to start again.
- **MP4, WebM, GIF, APNG and WebP** (2026-12-31; `export/video/pause-holds.ts`) hold the
  picture at each pause point, just before what starts there: loops and clips stand still,
  background music plays on. The hold is as long as the document's recorded talk stood there;
  without one, the slide's **Advance after**; else the time to read what came since the pause
  point before: 1.5 seconds, a second for every four words or seven CJK characters and two for a
  chart, at most 12 seconds. A deck made a video document (docs/spec/video.md, Presentations as
  videos) has the same holds; there an effect still running at a pause point runs to its end and
  loops go on. A clip's fades run on its own time, from its start to its end or a Stop, as in the
  exported HTML page: one that a pause point, a Pause or the end of a segment's own video cuts goes
  on after it (`export/video/pause-holds.test.ts`). HyperFrames has no word for the middle of a
  fade: there a clip fades in in its first part and out in its last.
  The preview under the canvas, HyperFrames and Remotion play straight through.
- **A video as a presentation** (2026-12-31): each scene becomes a slide with a timeline and no
  pause point; the person places them (docs/spec/video.md, Videos as presentations).
- **PowerPoint, a clip for each segment** (`export/pptx-clips.ts`): where an effect other than a
  motion path runs over a pause point, loops, or has no PowerPoint preset, clicks cannot carry the slide. The Export dialog
  names those slides and offers them **As video clips**, off until chosen; `convert --to pptx`
  names them (`slides_beyond_clicks`) and takes `--exact` (MCP `exact`). Such a slide is one MP4
  for each segment (`exportVideo` with `part`: 1080 px on the short side, 30 fps, with its sound),
  over each other at the slide's size, the poster its first picture. The first plays with the
  slide; a click shows and starts the next. The slide keeps its background, transition with its
  sound, and notes, its segments' joined; the first clip's alternative text is the slide's text
  and the `alt` of what shows on it. Nothing on it can be edited, its links and click triggers stop
  working, and the file grows by about 1 MB for every ten seconds; the dialog and the CLI say so.
  While the clips are made only Cancel stops the export, as for a video. A sound that
  runs over a pause point stops there and goes on after the click. A browser that writes no MP4
  makes no file. Not offered for a deck with a recorded talk or a fly-through, which time the slides
  themselves. Acceptance (`pptx-clips.test.ts`): `only a slide whose timeline clicks cannot carry is
offered as clips`, `a slide becomes a clip for each part, and a click shows and starts the next`,
  `PowerPoint gets the clips with their clicks`, `a browser that writes no MP4 makes no file`;
  (`pause-holds.test.ts`) `its clock runs already as it starts, and its last picture is the one
before the pause point`, `a sound goes on where the part before left it, and one that is over is
not heard again`; (E2E `video-export.spec.ts`) `a slide clicks cannot carry goes to PowerPoint as
clips`.
- **AI, CLI and MCP:** `setSlideTimeline` (page, length or null, segments, element times);
  `design read` gives the page's `timeline`. Steps are placed with `at` of `addAnimation` and
  `setAnimation`.
- **Budget:** 900 lines with tests, no new dependency.
- **Acceptance:** `a slide's clicks become pause points and come back as clicks`, `a
by-paragraph build becomes a step for each paragraph`, `a timeline from a file is fitted or
dropped`, `a file with a slide timeline is minor 1 and any other minor 0`; (`slide-clock.test.ts`)
  `it plays to the next pause point and waits`, `forward while it plays jumps to the pause
point`, `back shows the pause point before`; (E2E `slide-timeline.spec.ts`) `a pause point
stops the show until a click, and Back returns to it`, `an exported web page waits at a pause
point, and Back returns to it`; holds (`export/video/pause-holds.test.ts`) `it holds for the time to
read what came since the pause point before`, `the recorded talk says how long it stood there, and
a slide with Advance after its time`, `the picture holds just before what starts there, and what
follows comes later`, `music plays on over a pause point, a clip stands still and a sound comes
with its step`; HTML (`export/html/runtime.test.ts`) `a pause point waits for a key, and Back goes
to the one before`, `a key while it plays goes to the pause point and waits there`, `a clip that was
playing by the pause point plays on after Back`; (E2E `video-export.spec.ts`) `a slide's pause
point holds the picture in the MP4`.

### Video and animated GIF export (Design and Slides)

Owner request, 2026-10-21 (research `anim-in-gladoffice.md`, motion/build-foundation.md 9.1 item 5): a
deck, a design or a video template exports as a video or an animated GIF that plays what
the show plays.

- **Where:** the Export dialog of decks and designs (not websites and apps) has two more
  formats, **Video** (MP4 or WebM, chosen in the dialog; MP4 first) and **Animated GIF**,
  whose Export as also writes **APNG** (an animated PNG: full colour and alpha, larger) and
  **WebP** (an animated WebP: full colour, smaller; offered only where the browser can
  encode WebP frames: its page canvas and its `OffscreenCanvas` both write `image/webp`, not
  Safari and not WebKitGTK 2.52, whose `convertToBlob` writes a PNG; `export/video/webp-probe.ts`,
  2026-12-02; Batch convert's WebP there is refused before it starts as not offered,
  `unsupported`), with the GIF's options (owner decision, 2026-11-12).
  Options: resolution (720p or 1080p: the short side of the frame, the long side follows
  the page's shape; designs also have **Page size**, the page's own pixels capped at
  3840 × 2160), frame rate (30 or 60 fps; a GIF 10 or 15 fps), seconds per page (3, 5, 8
  or 10 s, default 5) for pages without a time of their own, and Pages (all or the
  current page, as the other formats). The dialog shows the length and frame count; a GIF
  above 15 MB (estimated) warns that a video is much smaller.
- **What plays** (`export/video/plan.ts`): the pages in order (hidden slides skipped),
  each from its automatic sequence. A page with **Advance After** (`advanceAfter`, Slide
  timings) plays as the show plays it: its first click build when its time has passed
  and its automatic sequence has ended, each further build (and then the next page)
  after the time again, never before the build before it has ended. A page without one
  plays its click builds as if clicked at a fixed interval, each one second after the one
  before has ended, and lasts the seconds per page or, when its animations take longer,
  until 1.5 s after the last one ends. The next page's transition plays over the end of
  the page before, whose clock runs on under it; `random` picks from the page's seed (the
  show's rule, motion/principles.md 1.7) and Morph plays as a fade (the notice says so). The first
  page exported plays no transition. Loops, the camera and count ups play as in the
  show; the frame for time `t` is a function of `t` alone (`samplePage` and
  `sampleTimeline`, motion/principles.md 1.7), so the same document always gives the same frames.
  A page's last frame before a cut, and the video's last frame, show the page at its end
  (1 µs before it, inside its elements' time windows) rather than up to a frame before it,
  so a dive that covers the frame as the scene ends covers the frame that is shown
  (2026-11-15; before, a 2,880 ms scene at 30 fps ended on its 2,867 ms state). A page
  that a transition follows runs on under it as before. Acceptance
  (`export/video/plan.test.ts`): `the last frame before a cut shows the scene at its end`.
- **Element times** (docs/spec/video.md, 1): every element's time window applies in the
  export exactly as in the preview, whatever its kind (text, shape, picture, group, SVG
  asset, clip) and however short the window: the frame at `t` draws an element only when
  `start ≤ t < end` (`shownAt`), the rule the preview's player and `render --time` use,
  and the document the export reads is the one the preview shows, also after it has been
  saved and opened again (2026-11-17). Acceptance (`export/video/time-windows.test.ts`):
  `two texts in disjoint windows: each frame draws only the text whose window it is in`,
  `a video read from its file draws a text with a window shorter than 100 ms only inside
it`, `a shape, a picture, a group and an SVG asset follow their windows as texts do`;
  E2E (`e2e/web/video-export.spec.ts`): `texts in disjoint time windows export to MP4
one at a time`.
- **Reduced motion does not apply:** the exported video is the full motion whatever the
  Motion setting or the system preference (motion/principles.md 1.5); a viewer's player is in
  charge of a video, not ours.
- **Frames** (`export/video/layers.ts`, `scene.ts`, `draw.ts`): each page is mounted once
  with the renderer every export uses and split into layers in paint order: the background
  and the still elements between animated ones, and every animated element, paragraph
  of a By Paragraph build, chart part, moving part (`data-motion-part`: tape, a route's
  follower, a sheen, a picture inside its frame) or camera layer on its own (an animated
  group carries its children). A picture that moves inside its frame (Ken Burns, a pan or
  zoom of the `picture` part, motion/effects.md 2.4) is drawn from one picture of it clipped to its
  frame, when the frame is a plain rectangle without a shadow; a rounded, circular or
  masked frame or a shadow keeps it captured frame by frame.
  Each layer is rasterised once through the PNG export's path (the page's DOM as SVG, then
  a picture; fonts and pictures as the PNG has them), cropped to what it draws; a hand-drawn
  boil's once per filter frame. A frame
  is drawn by compositing the layers with the sampler's numbers for that time
  (motion/principles.md 1.7), nested targets multiplied out:
  - moves, scale, squash and stretch (`squash`, `sx`, `sy`) and turns about each target's
    transform origin (its effect's `origin`, else the renderer's); 3-D turns (`rx`, `ry`)
    are drawn flat, the turned axis shrinking by the cosine, without perspective, and the
    notice names those effects and transitions;
  - inset, circle and polygon clips in the target's own box; a spotlight (`spot`) and a
    material reveal's generated mask frame (`mk`, drawn from the same mask engine) as soft
    masks;
  - the canvas filter for blur, brightness, grayscale, sepia, saturate, contrast and hue,
    and drop shadows for a lift, a misregistered plate pair and a glow (in the element's
    colour); a page shake moves the whole page.
    **Canvas filters without the browser's** (2027-01-02, `export/video/canvas-filters.ts`):
    WebKit has none (Safari 26). There `contextOf` (`run.ts`) gives each context of the export a
    `filter` of its own, and a picture drawn with one goes through a small WebGL2 pass: a colour
    matrix for each colour function, a Gaussian blur (wider than 8 px: on the picture made
    smaller) and a drop shadow, in the order of the string, then onto the frame with the
    context's clip and blend. The film's grade and bloom, a light field's blurs and a living
    picture's adjustments take the same way. Only `drawImage` is filtered, the one call the
    export uses filters with. The module loads only where a 2D context has no `filter`; other
    browsers keep their own. WebKit on Linux has WebGL on the page and not in a worker: there the
    page draws the frames in the worker's place (`knows whether filters can be drawn here: by the
browser, or through WebGL2`). Where WebGL2 is missing on both, or its context is lost, the
    picture is drawn without its filter and the notice says what is missing and which browsers
    draw it
    (`no-filters`; `run.test.ts`: `says so once a picture needs one, and draws it without`,
    `hands a picture with a filter to the pass, until restore takes the filter back`,
    `a picture the pass cannot draw is drawn without its filter, and said`, `reads every filter
the export writes`);
  - generated pieces (dots, sparks, paper, leaves, petals, bubbles and ghost copies) drawn
    beside their element from their own frames.

  **Groups as one picture** (2027-01-01, `export/video/nest.ts`). CSS puts an element's
  filters, clip, masks, opacity and blend, in this order, on the finished picture of all that
  is in it. So a target is drawn on a canvas of its own first, and its look put on that
  picture, when
  - several pictures (or an element and its pieces) lie in it and it blurs or casts a shadow,
    or two of them meet and it has a soft mask, is see-through or has any filter;
  - one picture lies in it, the target blurs or casts a shadow, and the picture is clipped,
    masked or see-through inside it (a clip that covers its box, or has a crop or filters of
    its own, is cut at its box as in the player);
  - it is see-through and the picture casts a shadow, its own or that of a target inside it
    (Chromium fades a picture before its canvas filter);
  - it is clipped or animated and a blended element lies in it (motion/masks-blend.md 10.2).

  In every other case the looks are multiplied out onto each picture, which costs no canvas.
  Filters apply innermost first, each length scaled by its own target and what is around it,
  not by what is in it; a shadow's offset turns with its target. The canvas holds only the box
  the group covers, the trails of what moves in it, and what lies outside the frame as far as
  the blur reaches, and serves every frame. A motion-blurred run lies wholly in a group or
  holds all of it. A frame the player shows (`sampled`) has its groups' looks in it already and
  stays outside. Not done: a blur under an unequal scale is equally wide both ways; a still see-through group around moving children still fades each of them.
  Acceptance (`export/video/nest.test.ts`): `a group's blur goes over the clip inside it`,
  `one picture takes the looks of all its groups where the order does not show`, `several
pictures in a group are blurred, faded and masked together, else drawn apart`, `see-through parts that do not meet are faded apart,
without a canvas`, `filters
apply innermost first, each as long as its own target is large`, `a shadow does not show through
the fading picture that casts it`, `a blended element mixes
inside an animated group only`, `a motion-blurred run does not leave the group it starts in`,
  `a motion-blurred run does not end inside a group it did not start in`, `a blended picture
that fades under its shadow is not motion-blurred`, `a colour filter goes on the finished picture
of parts that meet`, `a shadow falls in its element's own directions, turned with it`, `a
group's canvas holds the trails of what moves in it`,
  `nested groups are drawn inside out, each filter once`, `what lies outside the frame is
blurred into it`, `a run inside a group is drawn on its canvas, a run around a group once`;
  `e2e/web/video-look.spec.ts` (render harness): `the video export draws a group as the
browser does: blur over inner clips, fades and blends as one`.

  Text effects are drawn from pictures of the text taken once (`export/video/glyphs.ts`,
  2026-11-12: they were captured frame by frame, the slowest part of a
  video's export. Measured on the mobile-video template, 720p at 30 fps, before: its
  five tracking-in titles and one text rise took 109 captures, 0.26 s each in Chromium
  (28 of the export's 34 s) and 0.55 s in Firefox (60 of 84 s); after: the whole export
  18 s in Chromium (0.10 s a frame, was 0.19) and 40 s in Firefox (0.23, was 0.47)).
  A segmented effect whose segments only move, turn, scale and fade (text rise, text pop:
  lines, words or graphemes, each on its own clock) has its text wrapped as the player wraps
  it and captured a few times, each time with a group of segments whose pictures never meet
  shown (at twice the output size, so that a piece moved or scaled by a fraction of a pixel
  looks like the player's text); each segment is then cut out and moved by its own frame (the sampler's timing and
  easing, `segmentFrames`), inside its line's clip when the effect clips; a segment only
  moved lands on whole pixels as the browser puts moved text (the nearest pixel in Blink,
  the one below in Gecko). In Gecko, which draws scaled text crisper than a scaled
  picture of it, segments that scale or turn (text pop) stay captured. Tracking in has
  each grapheme captured once at a wide letter spacing (in four groups, by line and place)
  and set, frame by frame, where the browser lays it out at that moment's spacing: the
  layout is measured, not captured, so line breaks and alignment follow the player's. Each
  grapheme's place in the picture is measured with the capture's own wrappers in place:
  WebKit shapes every inline box on its own, so wrapping a grapheme moves it by up to about
  2 px (kerning lost at the box edge), while Blink shapes across them (WebKit E2E,
  2026-11-14: SSIM 0.98 before). A count up is drawn the same way (2026-11-16,
  motion/effects.md 2.1): each grapheme of its text captured once, and each digit of its
  script it does not show at rest captured once from the text with its number written in
  that digit, then each frame's graphemes set where the browser lays out that frame's
  number. The
  text element's own moves, fade and clips are drawn as for any layer. This holds for an
  unturned text element (it and its groups without a rotation) whose effect has no other
  piece (character strips, a caret, overlays, a mask); the rest stay captured frame by frame.
  A text whose layer is captured frame by frame at any moment one of these effects plays
  (another step of it, such as a sheen or a line drawn under it, or a light sweep over its
  group, while it plays or waits) is captured for these effects too: the player's picture
  carries every effect, the glyphs only their own (code review 2026-11-13, B1).

  **Capture extent and scale** (`export/video/capture.ts`, pro-motion item 2, 2026-11-14).
  Before 2026-11-14 every layer was captured clipped to the page at the output size, so a
  camera move lost whatever rested outside the page (blank panels, a clipped disc) and a
  zoom drew an enlarged bitmap (a soft dive). Now each layer's picture is planned from the
  frames the export draws (every frame time of the page, through the same sampler):
  - **Extent:** a moving layer is captured over its own drawn box (the rendered nodes'
    boxes, 64 px of overscan around them for shadows, strokes and glows; a stroke that
    reaches farther out of its box widens it by its reach, 2026-12-31: a ring 1,700 px thick
    round a dial was cut 26 px short of the page's edge), cut to the part
    any frame shows: the page mapped back through the layer's matrix at each frame, plus
    the overscan. A layer resting partly or wholly outside the page is captured in full
    where a camera or its own move brings it in; the background and still layers keep the
    page. A layer that waits outside and that no frame brings in has no picture and is not
    drawn (2026-12-31: each took a page of pixels before, so a family of forty parts beside
    the page passed the page cap below, every layer was shrunk under it, and then each was
    captured again for every frame it was on, 66 captures a frame). Each page is drawn clipped to its own rectangle, as the player clips it. Text
    drawn from its glyphs (a per-letter, per-word or per-line entrance, tracking in) is
    captured over the same part, so a letter resting off the page comes in with its camera
    (2026-11-15; before, its pictures were cut to the page and "Ferro" rose without its F).
  - **Scale:** a layer is captured at the largest scale its steps and its groups' steps
    reach on screen (the matrix's largest stretch, never below the output size), so a
    push-in or a moderate zoom stays sharp at no cost per frame.
  - **Cap:** a layer's picture is at most 16,777,216 px (4096 × 4096) and 16,384 px a side,
    and a page's pictures (a boil's copies included) at most 67,108,864 px
    (256 MB); over the page cap the largest zooms are lowered first, then every layer
    alike. A huge or hostile element therefore costs at most the cap, whatever its size.
  - **Deep zoom:** where a layer is on screen at more than 1.15 × the scale its picture
    was captured at (a camera diving 30-40× into a dot, a word or a chart point; every
    layer of a page far over the page cap), those frames get a picture of their own
    (`LayerMeta.deep`): the layer at rest, only the part the frame shows (with 64 px of
    overscan around the page) at the scale it shows it, itself within the layer cap. While
    the layer's place, boil frame and captured colour hold still, one picture serves the
    hold, though it fades or its stroke draws on. The picture is
    placed, faded and clipped by the frame's own op, as every other is; it is not
    motion-blurred. Video clips, 3D clips and animated SVG pictures are not re-captured, and
    text while it is drawn from its glyphs keeps its pictures at twice the output size.
    - Until 2026-12-30 these frames were captured as the player shows them, so two clocks
      placed one layer. The browser reckons an animation's progress in seconds, so a step
      that falls on a frame could come out just before it (0.3 s / 6 s × 40 is under 2)
      where the sampler has it on it: the player's picture still had the drawing outside
      the page, and a held picture kept it out for the whole hold. And a frame beside such
      a window had no move to blur from: its shutter opened on an op without its matrix,
      which smeared the layer off the page for that frame. The player's captures were slow
      too: one frame of a map film at 1440p with 56 of them took 43 to 58 s on a busy
      machine, 1.5 s from the layers at rest (the CLI stops an export after 120 s without a
      new frame).
  - **Cost** (measured 2026-11-14, 1080p at 30 fps, Chromium on the dev server, the same
    machine and load): the kinetic-intro proof reel 315 s before, 293 s after; the
    data-explainer reel 906 s before, 791 s after (no growth beyond noise: the page-sized
    captures became captures of each layer's own part, which offsets the dive's frames).
  - **Clone cost** (2026-11-21, `video-new-years-eve-party-g35341`): a capture clones only
    the elements its layer paints and the groups that hold them; the elements hidden in it
    (absolutely placed, so leaving them out moves nothing) are not cloned. Before, every
    capture cloned the whole page with each style computed, about 1 s a capture on a page
    of 147 elements, so its scene took minutes to open and the CLI export stopped at its
    first frame ("no progress for 120 s"). Acceptance (`export/video/layers.test.ts`): `a
layer's capture leaves out the elements that paint nothing in it`.
  - **Style sandbox loaded first** (2026-11-22): modern-screenshot reads each tag's default
    styles in a sandbox frame it makes on first use and fills through `srcdoc`. Firefox swaps
    in the `srcdoc` page about 0.3 s later, and for a moment that page has no body, so a
    capture that first meets a tag then failed ("l.body is null"); since captures clone one
    layer at a time, a later layer's new tags always came after that. A page's capture
    contexts get a sandbox whose page has loaded before the first capture. Acceptance
    (`export/video/layers.test.ts`): `a capture's style sandbox is handed over only once its
page has loaded`.
  - **Photos decoded as they are drawn** (2027-01-02): a capture is an SVG picture with the
    page's `<img>`s in it. WebKit starts to decode such a photo when the SVG is first drawn
    and leaves it out of that drawing; modern-screenshot draws again 100 ms later, which on
    a busy computer is now and then too early, and the photo was missing from the whole
    scene. The captured copies say `decoding="sync"`, and the first drawing has them. The
    PNG, JPEG and PDF page pictures do the same. Acceptance: `a layer's photos are decoded
as its picture is drawn` (`export/video/layers.test.ts`), `a photo in a page picture is
decoded as the picture is drawn` (`export/rasterize.test.ts`).
  - Everything stays in `export/video`, loaded only on export.
  - **Acceptance** (`export/video/capture.test.ts`): `a layer resting outside the page is
captured in full`, `a layer's capture scale is the largest scale its steps and its
groups' steps reach, within the cap`, `a deep zoom captures the visible part at the
frame's scale`, `a text drawn from its glyphs is captured where its frames bring it in`,
    `the capture never exceeds the pixel cap`, `a page's pictures stay
within the page cap, the largest zooms lowered first`, `a deep zoom held still is
captured once`, `over the page cap, a change that falls on a frame is drawn on that
frame`, `the frame beside a deep zoom is blurred along its own move`, `the frame times of a page are
the ones the export draws`, `a stroke that reaches past the overscan is captured whole`,
    `layers waiting outside the page take no pixels from the ones on it`, `a layer without a
picture is not drawn, its pieces are`.

  What one picture cannot carry (text segments and character strips, overlays, a style
  moved to its own value, a stroke drawn along its length that the compositor does not
  stroke itself (below), an outline morph, a text mark,
  any frame field the compositor does not know) is drawn as the live player shows it: while
  such an effect plays, its layer is captured frame by frame from the mounted page with the
  player's `seek` at that time (the planned clicks played on its clock), so it looks as the
  show does. No wall clock is involved; the page transitions are drawn from their own
  keyframes (`transitionFrame`, origin included), Morph alone as a fade.

  **Strokes drawn on natively** (`export/video/stroke-plan.ts`, `export/video/
stroke-draw.ts`; motion craft round 2, 2026-11-16). A Draw on or Route draw step on a
  plain shape is no longer captured frame by frame: the compositor strokes its outline
  itself. Before, every frame of a drawing stroke was a DOM capture, about 80 % of the
  export of a line-drawing explainer (6 s a frame under load). The shape's geometry and
  paint are read once from the model (`LayerMeta.vector`): its outline in its box's px
  (`strokeRoute`, the flips applied by the compositor), or, for an outline of several
  pieces, each piece (motion.md 9.7, Stroke length); each stroked path's length is the one
  the player cuts its dash by (`StepPart.len`); the stroke colour, width, cap and join, the
  fill colour and rule, the element's opacity. Each frame the layer's picture is replaced
  by one drawn on a canvas of the same size and place as the picture captured at rest
  (so the capture's scale and extent rules hold): the fill at the `fill` part's opacity,
  then each path stroked with the player's dash (`len`, `2 × len`, offset
  `1.01 × len × (1 − draw)`) and miter limit 4, then the element's opacity over the whole.
  The layer's moves, opacity, clips, filters, masks and motion blur are drawn as for any
  layer. While none of the parts plays (before the step, after it), the captured picture
  is drawn.
  - **What qualifies:** a shape with a solid colour stroke or
    none and a solid colour fill or none, no drawn line kind (`strokeKind`), compound
    line, gradient outline, preset line of its own of several pieces (brackets; an arc's
    one-piece line is stroked, its pie filled), shaded parts,
    bevel, picture, pattern or shader fill, shadow, soft edge or reflection (a glow is drawn:
    ElementNode's two drop shadows of half its size, as canvas shadows under what is drawn), no
    effect that draws parts inside it (tape, sheen, hover fill, boil, carve; Route draw's
    follower is a layer of its own and is fine), not the ground of a button's hover fill,
    and not inside a group with a draw scale. The step's parts other than the compositor's
    own are `stroke` (only `draw`), `fill` (only `fill`) and `piece-k` (only `draw`), each
    stroked part with its length (a line without end caps carries its route's length like a shape; a part without a length, such as a route the renderer cannot measure, stays captured). Since 2026-11-18
    (video gaps) also a line or straight connector with a solid colour, a plain solid
    stroke (no dash style, compound or drawn kind), no end caps and nothing above around
    it (a plain line at least its stroke width plus 2 px high, as LineBody draws it
    unstretched), stroked with butt caps (round joins on a connector); a draw range
    (motion/build-foundation.md, Draw range: `drawFrom`) and a stroke fade
    (design-formatting.md, Stroke fade) are drawn as the canvas draws them.
  - **Still captured frame by frame:** everything else above, lines and connectors with
    arrowheads, dashes or elbow and curved routes (drawn by their own renderer), Draw on of any
    other element (a wipe, drawn natively as an inset clip already). In a deep zoom the
    stroke is painted at the size of the frame's own picture.
  - **Tolerance:** the native and the captured frames of the same moments agree to SSIM
    ≥ 0.98 over the drawing (E2E with the render harness, Chromium): canvas 2D and SVG
    rasterise the same path, width, caps, joins and dash with the same antialiasing
    model, but not bit for bit (the edge coverage of a curve flattened differently differs
    by under one grey level on most edge pixels, and the dash's cut end can fall a
    fraction of a pixel apart). Measured 2026-11-16 in Chromium, where both go through
    Skia: SSIM 1.0000 at every moment for the open curve, the half-size curve, the filled
    outline, the pieces and the Route draw, 0.9993 to 1.0000 for the flipped, turned and
    faded shape; the bound leaves room for Gecko and WebKit, whose SVG and canvas
    rasterisers differ.
  - **Cost:** a frame of a drawing stroke is one clear and one path draw on a canvas the
    size of its picture, instead of a seek and a capture of the mounted page. Measured
    2026-11-16 (Chromium, the app's MP4 export on a dev server, 1080p30, the film look and
    motion blur on, a loaded machine): the first 5 s of the water-cycle line explainer (34
    Draw on strokes, 150 frames) spent 597 s in captures and took 819 s before, 87 s and
    393 s after (load 37-44 after, 22-37 before, so the gain is understated); the frames
    of the two agree to SSIM 0.9994 (lowest frame 0.995, the encoder's noise). The whole
    21.6 s film (648 frames) now exports in 558 s. What still captures there: its text
    blur and text pop titles.

- **Video and audio elements:** a video clip with a Play command shows its own frames from
  that moment (decoded with WebCodecs; Pause holds the frame, Stop goes back to the
  poster); a clip that cannot be decoded shows its poster and the notice says so. Their
  sound is in the video's sound track with every other sound of the document: see
  docs/spec/video.md, section 4 (Sound in the preview and in the export).
- **Encoding** (`export/video/encoder.ts`): WebCodecs through Mediabunny (MPL-2.0, used
  unmodified; its LGPL MP3 and AAC encoder packages are not used) writes MP4 with H.264
  when `VideoEncoder.isConfigSupported` accepts it, else WebM with VP9, AV1 or VP8; a
  WebM request tries those first and MP4 after. When the chosen container cannot be
  written the other one is, and the notice says so. Without WebCodecs, the browser's
  MediaRecorder records the frames in real time (MP4 or WebM, whatever it records; the
  progress says it is real time). Without either the dialog says the browser cannot
  export video. Before its first probe the export asks a media element what it plays
  (`canPlayType`): on 2026-11-13 Linux WebKit browsers (WebKitGTK and WPE, such as
  Epiphany) answered no to every `VideoEncoder.isConfigSupported` until their media stack
  had started; WebKitGTK 2.52.6 answers right on the first call (2026-12-02), and the
  harmless wake-up stays for older versions. On Linux WebKit the codecs are the system's
  GStreamer elements: a stock desktop has VP8/VP9 and Opus only, so MP4 needs the
  distribution's GStreamer "bad" plugins. AV1 is not a useful
  fallback there: stock Ubuntu has no AV1 encoder, libaom's encodes at about 1/8 of H.264's
  speed, and WebKitGTK plays neither WebCodecs AV1 nor its own AV1 MP4. GIFs are palette-quantised per frame (gifenc, MIT), loop forever, and
  merge identical frames into one longer frame. An APNG or animated WebP is written by our
  own writer (`export/video/animated-image.ts`, loaded only for those formats) from the
  browser's own PNG or WebP encoding of each frame (`convertToBlob`, `toBlob`): an APNG
  from the frames' PNG chunks with `acTL`, `fcTL` and `fdAT` (delays in frames over the
  frame rate), a WebP as a RIFF with `VP8X`, `ANIM` and one `ANMF` per frame around each
  frame's `VP8`, `VP8L` or `ALPH` data (durations in ms, rounded so they add up to the
  length); both loop forever and merge identical frames, like a GIF, and have no sound
  (the notice says so). No encoder is bundled (no x264, OpenH264, fdk-aac or
  ffmpeg.wasm), and the encoder code is loaded only when a video, GIF, APNG or WebP is
  exported. The desktop app is Chromium (Electron) and writes H.264 itself on every system,
  Linux included ([desktop-electron.md](../desktop-electron.md#video-codecs)).
- **Responsive and bounded:** the frames are composited and encoded in a worker on an
  `OffscreenCanvas` where the browser has both (the page asks the main thread for each
  page's layers, one page ahead); otherwise on the page, yielding between frames. Frames
  stream into the encoder (its back-pressure is awaited), so memory holds at most three
  pages' layers and the encoded file. The Export button becomes a progress bar with
  "Frame n of total" and Cancel, which stops the export and saves nothing.
- **Browsers:** Chromium (Chrome, Edge), Firefox desktop, Safari 26 and Linux WebKit
  browsers encode with WebCodecs; others record with MediaRecorder or are told they cannot.
- **Acceptance** (`export/video/*.test.ts`; E2E `e2e/web/video-export.spec.ts`):
  `a deck's timeline becomes frame times: auto, timed clicks, fixed-interval clicks,
transitions`, `the seconds per page apply only to pages without their own time`,
  `the same document gives the same frames twice and out of order`, `a frame composites
the sampler's numbers`, `the encoder is MP4 H.264 when supported, else WebM, else
MediaRecorder, else none`, `the encoder probe wakes the media stack first`, `a deck
exports to video in Linux WebKit` (E2E), `a GIF merges identical frames and loops`, `an APNG has a frame
per change with its delay, loops and keeps the size`, `WebP is offered only where the page
canvas and the OffscreenCanvas both write WebP` (`webp-probe.test.ts`), `an animated WebP has a frame per change
with its duration, loops and keeps the size`, `an animated deck exports to APNG and animated
WebP of the planned length` (E2E), `a 3-slide animated
deck exports to MP4 and WebM with the planned duration, frame count and the sampler's
frames` (E2E), `a mobile-video template exports to video` (E2E), `Cancel stops a video
export and saves nothing` (E2E), `a frame draws filters, polygon clips, soft masks, pieces and
squash as the sampler says`, `3-D turns are drawn flat and named`, `every transition is drawn
from its keyframes`, `an effect one picture cannot carry is captured as the player shows it`
  (E2E), `a picture moving inside a plain frame is drawn from one picture, clipped to its
frame`, `a text effect is drawn from its glyphs while it plays, not captured frame by
frame`, `a text's glyphs give way to the player's picture while a captured effect overlaps
them`, `pieces of text are captured in groups whose pieces never meet`, `text rise by
line drawn from its glyphs matches the frames captured as the player shows it` and the
  same for text rise by word, text pop by word and tracking in (E2E with the render
  harness, `e2e/web/video-glyphs.spec.ts`: SSIM ≥ 0.99 over the text at five moments),
  `a plain shape's drawing stroke is drawn by the compositor, not captured`, `a stroke the
compositor cannot draw stays captured as the player shows it`, `a drawing stroke's draw
op carries each part's draw and the fill`, `a drawing stroke is painted with the
player's dash at its length, its fill at the fill's opacity` (`export/video/
stroke-draw.test.ts`) and `a plain shape's stroke drawn on natively matches the frames
captured as the player shows it` for an open curve (also at half its page size), a
  closed filled outline, an outline of several pieces, a flipped and turned shape and a Route draw (E2E with the render
  harness, `e2e/web/video-strokes.spec.ts`: SSIM ≥ 0.98 at five moments).
