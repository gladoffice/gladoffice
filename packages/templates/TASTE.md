<!-- SPDX-License-Identifier: Apache-2.0 -->

# TASTE.md: what makes a GladOffice template stunning

<!-- Designs that are not templates follow DESIGN_GUIDE (the file design-guide.ts under packages/artboard/src/agent/, documented under Design rules in docs/spec/ai.md), which is kept in step with the design bench, tools/design-bench. -->

This file serves the people and agents who build GladOffice's template catalogue: pages of a fixed size made of text, shapes, lines and images, written in GladOffice's template JSON. Each must look designed by a person for one subject, not put together from a kit. On taste, this file overrides `packages/templates/AUTHORING.md`; on schema and validation, AUTHORING.md overrides this file. Where section 11 (owner direction of 2026-10-19: playful, hand-made and shaped) meets an earlier section, section 11 wins. The catalogue used to lean on an "effects toolkit" look (frosted glass, neon glow, wide-tracked kickers, cream paper); that look is where the catalogue has been, not where it is going.

## 0. Diagnosis: where the catalogue drifts

Counting the catalogue's 3,369 templates exposed its habits:

- **First pages.** Only 75 were truly dark, against 713 with a beige or cream ground.
- **Display type.** Fraunces was the most used display face (171 templates). Space Grotesk was second, Archivo Black third, Cormorant Garamond fourth, Anton fifth, Playfair Display sixth and Bodoni Moda seventh.
- **Names.** The same style words kept turning up in template names: aurora, glass, risograph, memphis, deco, chrome, bauhaus, brutalist, neon.

Weak templates fail in two ways. A **timid** template leaves areas empty for no reason, keeps its text small, fills picture spots with coloured blocks and makes clip art from primitives. A **costumed** template piles up every machine-made cliché together. One question exposes both: does the category by itself predict the design? If "tech pitch deck" or "wedding invitation" tells you what it looks like, it is not done.

## 1. Write the brief before any JSON

Each template gets a brief, kept in your working notes and never committed to the repository. Its parts, in this order:

1. **Design read** in one line: the category, the audience, the place, a scene (where, when, in what light) and the vibe. For example: "Poster for a Saturday repair café, retired engineers and students, a church hall at 10 am in flat winter light, practical and warm."
2. **Rut and mirror.** Note the default look for this category and the look its plain inversion produces. Both are banned.
3. **Seven candidate worlds** known by heart to the audience, each on one line giving why it fits, its type voice, its ground colour and a signature. Count the audience's own graphic traditions among them (their posters, labels, forms and maps). The seven cover three or more material families (paper and print, textile, metal and enamel, wood, signage, screen, food, plants and so on), and no more than one is the subject's most literal artefact.
4. **Build the candidate assigned by the slot table** (`buildCandidate`). A re-roll needs a factual reason (the world contradicts the subject, or the audience would not recognise it), written down.
5. **One discipline borrowed from the second-best candidate**: its grid, its numbering, its captions or its colour logic, never its costume.
6. **Three dials from 1 to 10**, set from the read: VARIANCE (symmetric to asymmetric), DENSITY (airy to packed), ENERGY (calm to loud).
7. **Pick the colour strategy first** (one of the five in section 2), and only then any colour value.
8. **A type pair** chosen from the fonts GladOffice hosts itself, in the script the template needs: a display face with a clear character, a workhorse text face, and an accent face if wanted.
9. **The signature move**: what a viewer will remember.

## 2. Colour

The design guide's colour rules hold here: a single strategy for the whole page (dark ground; drenched; committed, with one saturated colour across 30-60 % of the area; restrained, tinted neutrals plus one accent; a full palette of three or four roles), colour in fields not confetti, one locked accent, saturation held under 80 % except in loud worlds, and the same exclusions (a gradient in place of a picture, pure #000000, glow, neon or cyan on near-black, the violet or indigo of stock UI kits, gradients from purple to blue, brass with beige, espresso with clay or oxblood).

Per-batch quotas (mostly enforced by the slot table; check the rest by hand):

- No more than 10 % of a batch on cream or paper grounds.
- At least 45 % committed, drenched or dark.
- Subjects that are warm or bookish, or about families or children, look past cream to the rest of their world: bookcloth, embroidery thread, dust jackets, endpapers, enamel, poster paint.

Contrast: body text needs 4.5:1 against whatever really sits behind it; large text, meaning roughly 24 px bold or 32 px and above, needs 3:1. Scrims under text on photos run between .35 and .7 opacity. On a colour field, secondary text takes its colour from that field's hue.

## 3. Type

The guide's type rules apply (steps of about 1.3x, three levels, weights that jump, headlines of three lines at most, emphasis inside the family, no orphan words). For templates, add:

- **Tracking** for huge display text: between -0.01 and -0.03; going past -0.04 is never allowed. Capitals get slight positive tracking; scripts get none.
- **Overused faces**, each needing a written reason as display: Anton, Syne, Outfit, Inter as display, Bodoni Moda, DM Sans, Instrument Serif, Montserrat, Plus Jakarta Sans, Fraunces, Poppins, Cormorant Garamond, Space Grotesk, DM Serif Display, Archivo Black, Playfair Display.
- **No repeats.** A batch of ten never uses one display face twice.
- **Serifs** need a world that is genuinely a publication, a manuscript, editorial or heritage, and the brief says which.
- **Native scripts** are chosen by character: Mincho or Gothic for Japanese, Kufi or Naskh for Arabic, looped or loopless for Thai. Never a Latin fallback, never a missing glyph. CJK display: leading 1.3-1.4, no tracking. Letter-spacing is never added to Arabic, Persian or Urdu.
- **Minimum sizes for templates.** Slides 1920 wide: 20 px minimum, with body text at 28-36 px. Social at 1080 wide: 22 px minimum. Pages at print size, 794-816 px wide: 11 px minimum.
- **Labels beside a value.** A label that names the big number beside or under it (a stat label, "Water" next to "280 mm", the caption under a card's figure) is at least 28 px scaled to the page (28 × the short side / 1080: 28 px on a slide, 21 on A4), and its value is at least 1.4 times the label. All labels of one style on a page (same font, size, weight and colour) share one size: grow the whole set or none of it, so a row of cards never differs from card to card. Websites and mobile apps follow the web type scale (AUTHORING.md) instead. `node tools/label-sizes.mjs scan` finds the labels that break it, and `floor` raises them: the labels to the floor, their values to 1.4 times it, and every page that would then break (an overlap, an overflow, a new line break) put back as it was (owner decision, 2026-12-07). The validator warns (`label-size`) about every set under the floor unless `tools/accepted-label-sizes.json` lists it with its reason; that list only shrinks.

## 4. Composition

The guide's composition rules apply (thesis on the first page, one dominant element, the frame filled, empty space as a deliberate shape, spacing that groups, no nested cards or icon-card rows, asymmetry except for the formal kinds, grid cells equal to content). Add:

- **Blur test.** Squint at the render or scale it to 10 %: you should read the primary element, then the secondary, then the groups, in that order.
- **Margins.** One margin system per template, 6-8 % of the page width.
- **Decks.** Six slides use four or more layout families. No run of three image and text splits; neighbouring slides never repeat a layout. After a dense slide comes a quiet one. The final slide is a real close.

## 5. Images

- **Every template ships a real `asset:` image**, at minimum one; decks, websites and apps need two or more.
- **Sources.** Generate them with the native image tool or with `tools/images/gen.mjs`; real code art comes from `tools/images/art.mjs`. Either way, apply IMAGES.md §6 and §3 (the six lines of art direction).
- **No pictures assembled from primitives.** Geometry is fine when the subject is geometry (a tiling pattern, a chart, a seal).
- **No fake product screenshots** made of grey rectangles. Use artwork instead, or, where the user will plainly supply their own picture (a team photo, a property, a product shot), a photo frame left empty (`"src": ""`). Empty frames are a template convenience only; the design guide's no-empty-frame rule applies to finished designs.
- **A single visual language** in each template: photographs throughout, or drawings by one hand.
- **One signature image**, boldly composed, with clear space kept for the headline and described in the prompt ("clear sky in the upper third for a headline").
- **Never put** words, real people, real brands or the style of a living artist into an image.

## 6. Copy

Copy does half the selling. "Saturday Repair Café, St Aidan's Hall, 10:00-13:00, bring one broken thing" reads as a real event; "Event Title Here" sells nothing.

- **Invented but plausible**: prices, handles, addresses, venues, names, and dates in 2026-2027, each local to the template's language and place.
- **No filler or stock names**: no lorem ipsum, no Jane Doe, no Acme, no "Your Company".
- **Concrete verbs.** Avoid: elevate, unlock, empower, seamless, cutting-edge, revolutionise, next-level, world-class, curated, effortless.
- **No clipped two-fragment slogans** ("Bold ideas. Real results.").
- **No fake precision** ("97.3 % happier customers") unless it is visibly labelled as an example.
- **One register** across the template, formal or friendly, not both.
- **Proofread on the render.** Before calling a template finished, read each visible string again on the rendered pages.

## 7. Banned tells (default bans; the brief may earn one back in writing)

Everything on the guide's list applies: emoji as icons; backgrounds of blobs or waves; an icon next to each heading; cards with rounded corners and a coloured left edge; strips of words such as "BRAND. MOTION. SPATIAL."; tags or pills placed over photos; text turned sideways, hairline grids, crosshairs and status dots; strips of middle dots (one dot a line at most); dashes between phrases in Latin text (Japanese `―` and Chinese `——` stay); version marks such as BETA or v2.0; page counters like `02 / 06`; numbered section stamps like `01 —` unless the order matters; kicker or eyebrow labels used as decoration; long-shadow 3D, glow and frosted glass, unless the world literally is that. No style effect goes over text.

Template additions:

- Photo-credit captions used as decoration ("Photo: Studio North, 2026" on an image that has no credit to give).
- Swatch strips: rows of empty coloured blocks that show the palette instead of using it.

The template schema cannot express gradient text, so it never appears.

## 8. Slides

Category `presentation`.

- **Format.** 1920 x 1080, or 1080 x 1920 for a deck read on a phone (one idea a slide, body text from 36 px), with 6-8 slides (outside 4-8 the audit warns; a portrait deck may have 10). Like any story, the deck has a beginning, a middle and a close.
- **Speaker notes.** Each slide carries `"notes"`: 2-4 sentences, written in the language of the deck. They travel to PowerPoint, so write them to be spoken.
- **Builds and transitions.** A click build belongs only where the speaker reveals points one by one. Each deck keeps to one transition family, `push` or `fade`, at 400-700 ms.
- **What survives in PowerPoint.** The template schema has no tables, so grids are made of lines and text. Stay with images with crop, lines with caps, library shapes, solid and gradient fills, and text with per-run styles.
- **Charts** are data marks drawn to true proportion and labelled. Decorative shapes that merely look like charts are not allowed.
- **One clear job a slide**, and text boxes with spare room, since a real user's sentence will run a little longer than the sample.
- **Second mass.** As in the guide, every slide carries a drawing, chart, mock object, poster-scale number or colour field with content beside its title.

## 9. Graphic design for every other category

- **Thumbnail first.** Gallery visitors decide at thumbnail size, so headline and main image have to stay readable 300 px across.
- **Native sizes** are listed in `src/categories.ts`; respect the safe areas of each format. For stories and reels, no key text in the bottom 300 px or top 220 px. YouTube thumbnails: 3-5 huge words at high contrast.
- **Websites and mobile apps**: pages, navigation, tab bars and links as AUTHORING.md describes; composition as section 4.
- **Logos** as in the guide: a single idea, taken from construction geometry, negative space, two fused metaphors, the product's action or a meaningful monogram. Mark and wordmark; the mark holds at 48 px.
- **Résumés and documents** carry real structure and real-length content (a résumé with four dated roles, a report with a contents page and a figure), and typography does the work of decoration.

## 10. Check in bounded rounds

1. **Build completely.** Every page, every string, every image in place before the first render.
2. **Render and look.** Open every PNG, at full size and at thumbnail size.
3. **Fix in one batch.** Collect every defect from the look, then fix them together.
4. **Re-render once, then stop.** Two look rounds at most; a third round usually trades one fault for another.
5. **Fresh reviewer.** Hand a new subagent the brief, the renders and this file, but not the working transcript; it names the three weakest things in each template.

Would a scroller stop for it? Does it contain the subject, or only the category? Would the category alone have predicted it? A yes to the last question sends you back to section 1.

## 11. Playful, hand-made and shaped (owner direction, 2026-10-19)

The 5,718-template catalogue reads as competent but uniform: too professional, too
serious, too rectangular. Measured on 2026-10-19:

- 12,521 of 12,939 pictures (96.8 %) are plain rectangles; 139 are circles, none is an
  organic shape.
- About 10 % of templates use a hand-drawn face; Xiaolai SC (a Chinese hand) is used by
  none.
- Few templates are casual, cute or funny, even for parties, children, pets or friends.

Aim for templates people want to use for the fun parts of life, and for surprising,
divergent ideas in the serious ones.

**Quotas for every batch of 30 new templates** (where the category allows; record misses
and why in the delivery report):

- **Register:** at least 10 are casual, cute, warm or humorous (birthdays, kids' parties,
  pets, school, clubs, cafés, small shops, friends, family, hobbies), including some in
  business categories (a playful café menu, a doodled workshop flyer, a kawaii app).
- **Shaped pictures:** at least 60 % of the templates that carry pictures cut at least one
  of them to a shape (AUTHORING.md, shaped pictures): circles and ellipses (`radius`) or
  organic outlines (`mask`), or place an object as a cut-out (§14; 2026-10-21: masks only
  for photographs and scenes, never around an object with its own outline). Examples: a résumé portrait in a soft ellipse with a white
  border on a wavy colour band; two photos cut into interlocking blobs with a drawn leaf
  crossing the seam; a night-club poster with its photo in a circle inside a thin gold
  ring with two sparkles.
- **Hand-drawn type:** at least 8 use a hand-drawn face from AUTHORING.md (Hand-drawn and
  playful) for the display line or the whole design, in the template's own script.
- **Doodle and line artwork:** at least 8 use doodled, crayon, marker, coloured-pencil,
  continuous-line, kawaii or bold-cartoon artwork. Examples: a birthday invitation in
  bright scribbled balloons and a smiling cake, stars and squiggles scattered around a
  hand-lettered message; a pet-sitting logo of a cat and a dog in thick black marker lines
  with red hand lettering and a small heart.

**How to make them:**

- Doodles are artwork: generate them (transparent PNG or code-drawn SVG with a wobbly,
  hand-made line), never assemble them from library primitives. Scattered stickers (stars,
  sparkles, squiggles, arrows, hearts, confetti) are welcome as such artwork; §5's ban on
  primitive pictures still applies to shapes pretending to be drawings.
- Colour: bright and cheerful where the subject is (several saturated hues on white or a
  pale ground is fine here); §2's limits on cream grounds still hold.
- Centred stacks are natural for invitations, kids' posters and greeting cards (§4).
- Pick 1-3 styles first (`styles/styles.json`; byeskills' generation prompts in the
  handoff) and write their medium, line and colour into every image prompt, together with
  the style's `avoid` list. Then put exactly those ids in `styles` (`sticker-bomb` for
  scattered stickers), and the look `shaped-pictures` in `looks` when the layout uses it
  (AUTHORING.md, Styles and looks).
- Divergent thinking: for each brief, write one unexpected idea (an unusual crop, a
  character, a pun, a material, a scale jump) and use it unless it hurts legibility.

## 12. Lines, edges, light depth and luxury (owner direction, 2026-10-19)

Plain hairlines and flat rectangles everywhere make a catalogue monotonous. Vary them.

- **Lines are a design choice.** Besides solid rules, use dotted and dashed lines, the
  native drawn kinds (`strokeKind` on a line or a shape's outline: `hand-drawn`, `yarn`,
  `stitch`, `chalk`, `woodcut`, `brush`, `crayon`, and the realistic thread, cord and
  hardware kinds from AUTHORING.md › Realistic lines; never a path drawn to look like them),
  a dotted trail of small circles, and curved paths. Pick by subject (stitch and yarn for
  crafts, kids and textiles; dotted trails for travel and journeys; hand-drawn and crayon
  for casual and hand-made designs; chalk for menus and classrooms; brush and woodcut for
  ink, print and folk styles) and keep one or two line kinds per template.
- **Edges and borders:** paper edges (torn, deckled, scalloped), fabric edges, lace and
  ornamental borders, double rules, corner flourishes. Generated or code-drawn artwork for
  anything detailed (lace, flourishes, torn paper); shapes for simple ones
  (`scalloped-edge`, `wave`, `frame-border`, a double stroke).
- **Light depth, never real 3D:** a few elements that seem to have thickness: a paper
  corner curling up, a note or card overlapping another with a soft shadow, tape strips,
  layered paper-cut flowers and leaves lifting slightly off the page, a sticker with a
  white border and a shadow. Shadows stay soft and short (blur 8-24 px, offset 2-12 px, a
  warm dark at 15-30 % alpha), all falling the same way. Use it where paper, crafts,
  scrapbooks, notes or stationery suit the subject; not on every template.
- **Luxury invitations:** the catalogue needs bright, opulent, elegant A4 invitations: a
  vivid gilded ornamental border (bright yellow gold with highlights, not a dull brown
  gold and not the black-and-gold scrapbook look), a flourished script or high-contrast
  serif title, fine patterned ornament, generous centred layout; light depth optional.
  Every batch with invitations includes at least one until the catalogue has a dozen.

**Quotas for every batch of 30** (with §11's; record misses in the delivery report): at
least 6 use a line other than a plain solid rule or a non-rectangular edge or border; at
least 4 use light depth.

Recipes for all of these are in AUTHORING.md (Lines, edges and depth).

## 13. Timelines

Timelines are everywhere (deck timeline pages, website history and about sections, app
progress and onboarding, infographics, whiteboards, résumés, social posts), and in the
catalogue nearly all are the same: a thin straight rule with small dots and three or four
text columns, or a table. Use the whole range:

1. **Alternating rail:** one rail, nodes on it, labels alternating above and below.
2. **Winding path:** an S-curve, snake or loose irregular dotted path that the nodes sit on,
   numbered or iconed circles at the stops.
3. **Chevron band:** a row of bold chevrons or arrow blocks, one period each, with notes
   above and below.
4. **Gradient year band:** one thick band divided into segments that step through a
   colour ramp, years on the band.
5. **Badge row:** coloured year badges or pills on a dotted line, an icon or small picture
   under each, then a short text.
6. **Vertical spine:** a central vertical line with cards alternating left and right, or a
   left spine with dates and notes for a phone screen or a résumé.
7. **Picture timeline:** photos or illustrations (shaped or round) as the nodes, captions
   under them, for histories, family albums and portfolios.
8. **Staircase or mountain:** steps rising to a goal; milestones on a climbing path.
9. **Card chain:** cards for each phase linked by curved arrows, for a process or a plan.
10. **Roadmap road:** a road or river drawn as artwork winding across the page with stops.
11. **Hand-drawn:** a marker or pencil line, hand-lettered years, doodled icons and arrows
    on paper or a grid; the same layouts in a sketched hand.
12. **Calendar strip or Gantt:** bars on a time grid for schedules and project plans.

In a batch, no two timelines use the same pattern, and the thin-rule-with-dots look is at
most one in four. Give the nodes something to hold (a number, an icon, a year, a small
picture) and let the line carry the subject (a thread for a craft fair, a flight path for
travel, a vine for a garden).

## 14. Cut-outs and crops (owner direction, 2026-10-21)

The owner's review of the catalogue: many pictures sit in a circle although the picture
already shows a framed or shaped object ("a circle around a square frame": a crate, a
darkroom tray, a bowl on a plate-coloured ellipse); some crops cut the subject (a heron's
head cut off by a cover band); and many show objects on a coloured ground close to the page
colour behind them (a red table photographed for a red slide, a blue wall on a blue banner),
which reads as a smudged rectangle. In short: many pictures should be cut-outs.

1. **An object picture is a cut-out.** When the subject is one object or a small group (a
   crate of produce, a bowl, a tray, a ring box, tools, a plant, an animal, a building
   model), generate it isolated on a plain ground and place it on the page as a cut-out: a
   transparent picture standing directly on the page (IMAGES.md, Cut-outs), not a rectangle
   or circle of its own ground. A cut-out counts as a shaped picture for §11's quota.
2. **No mask around an object that has its own outline.** A circle, ellipse or shape mask
   (or a circle or ellipse shape behind the picture) is for photographs and scenes where
   the shaped crop is the design intent: a portrait, a landscape, a place, a texture. Never
   around a frame, tray, plate, bowl, box, tile, book, card or any object whose outline is
   the subject.
3. **The subject stays inside the crop, with a margin.** Heads, beaks, hands, wing tips,
   the rim of a bowl and the top of a building keep at least 5 % of the frame clear on
   every side. A wide cover slot cuts a tall subject: check the crop at the slot's aspect
   (`cropX`/`cropY`), and when the subject cannot fit, use a cut-out or another picture.
4. **No near-same ground.** A picture whose ground is close to the colour beside it on the
   page (CIE ΔE under about 20) is a mistake: either cut the object out, or make the
   contrast deliberate (a clearly different tint or value, a border, a full-bleed panel).
   A ground that matches exactly is fine only when nothing in the picture shows where it
   ends (no texture, no shadow, no light falloff).
5. **Cut edges are hidden.** Where the picture's own edge cuts through the object (a ribbon
   or a table running out of the frame), that edge lies on the page edge or under a band,
   or fades out.
6. **Shadows.** A photographed cut-out may take one soft shadow in the page's light
   direction so it does not float; flat illustrations usually take none.

**Picture prompts.** For an object meant as a cut-out, write in the prompt: "Isolated
object, centred, at least 12 % empty margin on every side, on a plain flat #RRGGBB
background, no cast shadow on the background, no floor line, no table edge, no vignette, no
frame or border, nothing touching or cut by the image edge." Pick the ground far from the
object's own colours and from the page colour (mid grey `#808080` for white or pale objects,
light grey `#E6E6E6` for dark ones): white objects on white grounds cut out worst. Where the
image tool can, ask for a transparent background instead. For a scene meant for a shaped
crop, write "for a circular crop: the subject inside the central 60 %, nothing important near
the corners". For any picture, name the slot's aspect and where the page crops it, and ask
for the subject to sit fully inside that crop with margin.

## 15. Motion in video (2026-11-14; motion craft round 2026-11-15)

The first video templates were "usable, but entirely slideshow animation": one entrance per
element, then a frozen hold, then a transition. A film moves all the time and every move has
a job. The second round's diagnosis: each scene was a frame (a layout or a photo) that filled,
held and got replaced; a film is a world a camera travels through, where every cut is caused by
something on screen. This section is the taste; AUTHORING.md, Motion recipes for video, is how
to build it. It applies to `video`, `mobile-video` and `social-story` templates.

**Plan** (written in the brief before any JSON)

1. **Treatment**, five lines: the subject; the world it happens in; the carrier (one object or
   shape the eye follows across the cuts: a pan, a cursor, a sun disc); the signature shot (the
   one move people remember); how the ending echoes the opening.
2. **Shot table**: per shot its time in beats, the object (a noun you can point at, never
   "title" or "background"), what it does (a verb; "appears" and "fades in" are not verbs),
   the camera, the words on screen, the cause of the cut out. Lint it:
   - shots 1.5-4 s (warn over 6 s, fail over 8 s); a 20 s film has 6-10 shots, not 4-5 scenes;
   - at least 4 kinds of camera move in a film, never the same one on 3 shots in a row;
     neighbours differ in direction, light or geometry;
   - at most 30 % of the shots led by text, and neither the first nor the last (the end card
     excepted);
   - 3-5 kinds of transition, at most a third plain cuts, no crossfade between two shots.
3. **Beat map**: every cut, landing and hit on a beat index from the music's bpm; one
   **acceleration** (shots halving on the beat before the payoff) and one **breath** (a
   0.3-0.75 s hold just before it, then the payoff at full speed).

**Principles**

1. **Shots, not scenes.** 1.5-4 s each, with motion inside. Nothing on screen holds still for
   more than 1.5 s outside the breath and the end hold: if the type has landed, the camera, a
   layer behind, the subject or a counter moves.
2. **Land, then hold.** An arrival finishes and stays dead still. For text, hold means the
   phrase holds while the subject keeps moving: continuous motion comes from the subject, the
   camera and the world behind, never from a title that floats or breathes.
3. **Ease by role.** `reveal` for arrivals, `glide` for the camera and anything that travels,
   `leave` for exits, which are 40-50 % shorter than the entrance. `overshoot` and the springs
   only for small objects (a dot, a pin, a pill), never for a block of text.
4. **Overlap.** Letters 24 ms apart, words 60 ms, lines 90 ms, list items 80-120 ms. The next
   element starts when the one before is 30-50 % done, not after it ends.
5. **Every cut has a cause.** A shape of the next scene's colour grows over the frame (a match
   cut), the camera pushes through an object, a cut-out sweeps the frame, a bar or disc of the
   palette wipes, or the cut lands on a beat. Use three to five kinds of cut in a film, no
   crossfade between two worlds, and a plain hard cut at most at a third of the seams.
6. **Cut on the beat, change the layout on the bar.** Scene lengths, cuts and the moments
   things land come from the music's bpm, never from round numbers.
7. **Type is the hero.** One huge word per beat beats a paragraph. Three to seven words a
   shot. Names by letter, lines by word, statements by line. A line holds 0.5 s plus 0.3 s
   per word after it lands (Chinese, Japanese, Korean: 1.5 s plus 1 s per 4.5 characters).
8. **Reveal as the story names it.** Spread a scene's builds over its first two thirds. If
   everything is on screen in the first quarter and then freezes, it is a slide.
9. **Restraint.** One signature move per scene and at most two supporting ones.
10. **Film a subject, not a page** (Remotion study, 2026-11-15: an acting drawn subject in 63 %
    of the frames of the motion-led pieces, none in ours). Every shot names its subject (one
    drawn object, pictogram, product cut-out or simple character per film: the carrier) and its
    verb (flies, tips, fills, pours, stacks, spins). A shot whose only actor is text is a slide.
11. **No slide stacks in video** (the decisive measure: text blocks in 0 % of the motion-led
    pieces' frames, in 58 % of ours). One phrase of 1-5 words on screen at a time, at one size;
    supporting facts go into the picture as a small tag on the subject. A headline with a
    subline only on the end card, and only while something there keeps moving.
12. **Something turns** in at least half the shots: a tilted arrival (−8° to 0° with
    `settle`), a tip, a spinning prop, a 2-4° roll of the camera group.
13. **Cross, then land.** Travel crosses 40-70 % of the frame with `glide` (`linear` for
    streams, conveyors and flights); arrivals land with `settle` or `reveal`; `overshoot` and
    the springs only where an object lands.
14. **Never freeze the end.** The end card holds at least 2 s and stays alive: the subject
    drifts 1-2 % or turns 1-3°, or the ground shifts; nothing still for more than about 1.2 s.

**Density**

- One hero move per shot; secondary moves 50-70 % as far and 100-200 ms later; with three or
  more elements, at most a third in motion at once.
- Inside every held shot one continuous in-world action (water, a sail, light moving, the
  camera's next move under way), never a decorative loop.
- A long move either crosses in one `glide` (rule 13) or goes hold, glide, hold; `linear`
  only for a stream, a conveyor or a flight, never for a title sliding at one speed.
- **Ken Burns is texture, never a shot's idea.** A uniform slow push over a whole shot reads as
  a slideshow, and a slow creeping scale late in a shot is a named tell. A camera move has a
  reason (the detail the words name, the next object, a reveal) and changes speed.

**Photos**

- A photo is a place to enter, not a slide to zoom: push to the detail the words name, glide
  to reveal, dive through a window or doorway in it, or let a cut-out of it act (it lifts off,
  becomes the next shot's foreground or wipes the frame).
- Text behind the subject: plate, title, aligned cut-out. The cut-out never moves more than
  3-4 px against its own plate (the subject is still in the plate).
- Photo cut-outs: a design gesture works, a fake physical event does not (owner, 2026-11-15,
  after the Golden Coast v2 boat). The test: does the move read as a design gesture or as a fake
  physical event? Good: depth layers whose parallax moves with the camera; text behind the
  subject; the subject as a wipe or mask; a gentle scale breathe or pop; the subject breaking
  out of its frame or photo border; a cut-out on a flat colour, graphic or illustrated ground
  (collage, sticker or magazine style, chosen on purpose); a cut-out product on a clean ground.
  Bad: a cut-out pretending to move physically in its own photo world (a boat sailing, a car
  driving, a person walking) with no wake, bob, shadow or motion blur; a cut-out moved off its
  plate so that the original subject or a duplicate shows; a cut-out transplanted onto a photo
  whose light, perspective or grain does not match; halo or jagged edges. Fake physics needs
  footage or a drawn subject. `design check` warns `cutout-travel` (a warning, never an error)
  when a cut-out travels more than about 3 % of the frame diagonal against its plate: look at it
  with this test.
- Montage grammar: on rhythmic music one photo per strong beat in a burst, neighbours
  conflicting in direction or light; on calm music longer shots, each with a real move.
- Resolution honesty: library photos are 1536 px wide; keep a photo's scale under about 1.15
  and dive into shapes, cut-outs and mattes, not into photo pixels.

**Drawn subjects** (owner verdict on the water-cycle trial, 2026-11-15: line drawings that look
like a child drew them): name the illustration style (editorial line art, technical or
isometric, naive children's) and hold it; one stroke-weight hierarchy; real proportions in one
view; enough detail to read as the object; no wobbly primitives unless the style asks for them
(AUTHORING.md recipe 28).

**Realism** (owner feedback on the trial travel film, 2026-11-15: a low-resolution photo next to
a crisp vector sun, a boat rushing in too fast)

- One grade and grain for the whole film: the same filters on every photo, one grain if any.
- No crisp vector shape over a soft photo: draw it soft, match its texture, or leave it out.
- Heavy things move slowly and land hard; light things rise and hang.
- A fast move needs blur (a blur peak at its middle keyframe, or a transition with blur).
- Be honest about text and photos: at best they make well-paced animated slides. Real motion
  comes from a subject that moves (line drawings, exploded parts) or from real footage;
  explainers use an animated SVG illustration, and video templates leave room for the user's
  own footage (AUTHORING.md, recipe 22).

**Anti-patterns** (each one marks a slideshow)

- The same entrance on every element, or `fade` and `rise` on everything.
- Everything lands in the first 1.5 s, then nothing moves until the cut.
- Scenes of one layout each, filled, held and replaced; no carrier across the cuts.
- A headline over a subline (a slide's text stack) before the end card; shots with no
  acting subject; nothing turning in the whole film; a frozen end card.
- A slow push over every photo, or over every shot, as the camera.
- A crossfade between two different worlds; a transition picked at random from the
  catalogue; a different transition at every seam.
- Floating, bobbing or pulsing titles; loops on type.
- Every scene the same length, or cuts that ignore the music.
- A blur or overshoot on everything, so it stops meaning speed or impact.
- A cut-out faking a physical move in its photo (a duplicate showing, no wake or shadow); a photo
  zoomed past its pixels.
- Auto-animate's output shipped as the video's motion (AUTHORING.md, Motion recipes for video).
