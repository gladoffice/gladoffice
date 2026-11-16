<!-- SPDX-License-Identifier: MIT -->

# TASTE.md: what makes an GladOffice template stunning

<!-- The guide for anyone making a design (not a template) is DESIGN_GUIDE in packages/artboard/src/agent/design-guide.ts (docs/spec/ai.md, Design rules). It began as a condensation of this file; since 2026-11-09 it is the design bench's arm P2 and changes through the bench (tools/design-bench), not by mirroring this file. -->

The essence of two design skills, taste-skill (Leonxlnx) and Impeccable (Paul Bakaus).
They target web front-ends. This file translates only the parts that matter for a static,
editable template: one or more fixed-size pages of text, shapes, lines and images in the
GladOffice JSON schema. Where this file and `packages/templates/AUTHORING.md` disagree on
**taste**, this file wins. AUTHORING.md still wins on **schema and validation**.

Its old "Effects toolkit" (neon glow, glassmorphism, cream paper, wide-tracked kickers)
describes the catalogue's past, not the target. Section 11 (the owner's direction of
2026-10-19: playful, hand-made and shaped) wins over the earlier sections where they meet.

## 0. The diagnosis

The catalogue has 3,369 templates. Measured problems:

- **Cream ground.** 713 have a cream or beige first page; only 75 are truly dark.
- **One display face.** The most common display face is Fraunces (171), followed by
  Space Grotesk, Archivo Black, Cormorant Garamond, Anton, Playfair Display and Bodoni Moda.
- **Recycled style words.** Template names keep reusing the same labels: neon,
  brutalist, bauhaus, chrome, deco, memphis, risograph, glass, aurora.

The two failure modes:

1. **Timid.** Big empty fields with no intent, small text, and a few coloured blocks
   ("swatch strips") instead of a picture. Clip-art built from five primitive shapes.
   No real artwork.
2. **Costumed.** Every AI tell at once: a tracked uppercase kicker above an italic serif
   headline on cream, "01 —" section numbers, "02 / 06" pagination, mono micro-labels,
   middle-dot strips, glow.

Both fail the same test: someone could guess the design from the category alone.

## 1. Read the brief, then commit (before any JSON)

Write a short brief per template (keep it in your working notes, not in the repo):

- **Design read**, one line: "Reading this as: <category> for <audience> in <place>, used
  <scene: where, when, under what light>, with a <vibe> language."
- **The rut.** Name the look this category always ships, and its predictable opposite.
  Both are banned for this template.
- **Seven worlds.** List seven concrete visual systems, artifacts, places or rituals that
  this audience knows by heart. Give one line each on why it fits, plus its ground colour,
  type voice and one signature.
  - Include the audience's graphic traditions: their notation, publications, signage,
    packaging and print.
  - The seven must span at least three material families.
  - At most one may be the subject's most literal artifact.
- **Build the candidate the slot table assigns** (`buildCandidate`), not your favourite.
  - Re-roll only on factual grounds, when that world cannot carry the subject truthfully,
    and say why.
  - Before building, take one discipline from the strongest losing candidate: a palette's
    total commitment, a grid's courage, a type scale's nerve. Never take its costume.
- **Three dials:**
  - VARIANCE 1-10: symmetric to asymmetric.
  - DENSITY 1-10: gallery-airy to packed.
  - ENERGY 1-10: calm to loud.
  - Derive them from the read, not from habit.
- **Colour strategy, before any colour.** Pick one and commit at page scale:
  - Restrained: tinted neutrals plus one accent.
  - Committed: one saturated colour owns 30-60 % of the surface.
  - Full palette: 3-4 named roles.
  - Drenched: the surface is the colour.
  - Dark ground.
- **Type pair.** One display voice with a point of view, one workhorse, and an optional
  accent. Take them from the self-hosted list, in the matching script.
- **The one signature move.** The thing someone would describe an hour later. If the
  honest answer is a mood, the concept has not committed yet.

## 2. Colour

- **Colour owns regions.** A colour should fill whole fields, not appear as confetti
  accents scattered on a neutral ground.
- **One accent, locked.** It is used identically on every page. Saturation below 80 %
  unless the world is genuinely loud.
- **Batch quotas** (the slot table enforces most of them):
  - cream or paper grounds: at most 10 % of a batch;
  - committed, drenched or dark: at least 45 %.
  - **"Warm, bookish, family or child-facing" is not a licence for cream plus serif.**
    That subject's world spans bookcloth, thread, jackets, endpapers, enamel and paint.
- **Banned as defaults** (a brief may earn them back by naming why):
  - purple-to-blue gradients;
  - cyan or neon on near-black;
  - zero-offset glow on text or shapes;
  - beige + brass/clay/oxblood + espresso;
  - pure `#000000`;
  - gradients as a substitute for a picture.
- **Contrast.**
  - Body text needs at least 4.5:1 against what is really under it.
  - Large text (about 32 px and up, or bold 24 px) needs at least 3:1.
  - On a coloured field, derive secondary text from that hue, never a generic grey.
  - Text on a photo sits on the photo's quiet area or on a scrim (opacity .35-.7).

## 3. Type

- **Scale.**
  - Each hierarchy step is at least 1.3×, and the cover is often 2-3×.
  - Control hierarchy with size, weight **and** colour together.
  - A headline breaks into at most 2-3 lines. If it needs 4, the font size is the error.
  - Tracking: tight on huge display (-0.01 to -0.03), never below -0.04, and never on
    script faces.
- **Reflex faces.** Every model reaches first for:
  - Fraunces, Playfair Display, Cormorant (Garamond), Instrument Serif, DM Serif Display;
  - Space Grotesk, Inter as display, DM Sans, Outfit, Plus Jakarta Sans, Syne,
    Montserrat, Poppins;
  - Bodoni Moda, Archivo Black, Anton.

  Using one as the display voice needs a reason no other face could satisfy.
  - "Books want a serif" and "tech wants a mono" are exactly the associations to break.
  - Never reuse a display face within the same batch of ten.

- **Serif is not the default for "premium".** Use it when the world is genuinely
  editorial, heritage, publication or manuscript, and name why this serif fits.
- **Emphasis stays in the family.** Emphasise a word with the italic or bold of the same
  family, never by dropping in a different font.
- **Mono is for code, data and measurements**, never a costume for "technical".
- **Native scripts.**
  - CJK, Thai, Arabic, Devanagari, Hebrew and Greek text uses a face from that script's
    list.
  - Pick the one whose character matches the world: Mincho vs Gothic, Kufi vs Naskh,
    loopless vs looped Thai.
  - Never a Latin fallback. No tofu, ever.
- **Minimum sizes.**
  - Slides (1920 wide): no text under 20 px; body 28-36 px.
  - Social (1080): no text under 22 px.
  - Print-size pages (794-816 wide): no text under 11 px.

## 4. Composition

- **Thesis, not header.** The first page (cover, poster, first screen) is a thesis.
  Demonstrate the subject at the scale it has in life.
- **One dominant move per page.** Support it with material, type and space; everything
  else holds still at real reading size. A second element competing at the same scale
  is shouting. Busy is louder, not bolder.
- **Squint test.** Blur it, and you should still see the primary element, the secondary
  element and the groups, in order.
- **Spacing.** Tight inside groups, generous between groups, more space above a heading
  than below it. Use one margin system (6-8 % of width) and align to it.
- **Lazy containers.** Cards are the lazy container. Never nest them. Never use a row
  of 3+ identical cards (icon + heading + text) as a structure. Group with proximity,
  one hairline or a colour field instead.
- **Anti-centre bias.**
  - Centred stacks are fine for manifestos, invitations and certificates, where the
    message is the design.
  - Elsewhere, use asymmetry: a split field, an offset column, a horizon line, a diagonal,
    or an oversized glyph as the anchor.
- **No empty cells.** A grid has exactly as many cells as there is content.
- **Decks.**
  - Use at least 4 different layout families across 6 slides.
  - Never 3 image/text splits in a row, and never two consecutive slides with the same
    layout.
  - A dense slide earns a quiet one.
  - End on a real close (an ask, a contact, a date), not "Thank you".

## 5. Images: author the assets, never substitute chrome

- **Real artwork.** Every template ships at least one real `asset:` image; decks, websites
  and apps ship at least two. Generate them (native image tool, or `tools/images/gen.mjs`),
  or draw real code art (`tools/images/art.mjs`). Follow IMAGES.md §3 (the six art
  direction lines) and §6.
- **No primitive pictures.**
  - Never build a picture out of primitive shapes: a fish from a blob and a triangle,
    a spool from rectangles.
  - Geometry is fine when it is geometry: rules, frames, data marks, a seal, a pattern
    field from the region's print tradition.
- **No fake UI.** Never fake a product screenshot out of rectangles. Use artwork, or an
  empty photo frame (`"src": ""`) where the user obviously brings their own picture.
- **One visual language per template.** Same light, medium and grade on every page.
- **The signature image.** At least one with a bold composition: extreme top-down, vast
  negative space, macro texture, cutaway or diorama. Leave the negative space where the
  type goes, and say which side in the prompt.
- **No text inside images**, no real brands or real people, no named living artist's
  style.

## 6. Copy: the template sells itself through its words

- **Real-sounding fiction.**
  - Invented but plausible names, venues, dates in 2026-2027, addresses, handles and
    prices, local to the language and place.
  - Never Lorem, John/Jane Doe, Acme, Nexus or SmartFlow.
- **Concrete verbs.** Ban elevate, seamless, unleash, next-gen, revolutionize, empower,
  supercharge, cutting-edge, world-class and game-changer.
- **No aphoristic cadence** ("Not a tool. A partner." / "X. No Y.").
- **No fake precision** (99.99 %, 4.1×) unless it is a labelled example.
- **One register per template.**
- **Self-audit.** Re-read every visible string. Rewrite anything grammatically broken,
  vague, cute-but-wrong, or "an LLM trying to sound thoughtful". A boring true sentence
  beats a clever false one.

## 7. Banned tells (default bans; the brief may earn one back in writing)

**Decorative labels**

- A small tracked-uppercase **kicker/eyebrow** above a headline. Delete it and let the
  headline speak.
- **Section numbers** ("01 —", "001 · Capabilities") unless the sequence itself is
  information (steps of a recipe, a real agenda).
- **Pagination labels** ("02 / 06").
- **Version stamps** ("v2.0", "BETA").

**Punctuation**

- **Em-dash and en-dash** as separators in Latin text. Use a period, comma, colon,
  parentheses or a line break. Ranges use a hyphen.
  - Chinese "——" and Japanese "―" are normal punctuation and stay.
- **Middle-dot strips** ("A · B · C · D"): at most one dot per line.

**Decoration**

- **Decorative status dots**, crosshair or hairline grids drawn "to feel designed",
  rotated vertical text, and decoration word strips ("BRAND. MOTION. SPATIAL.").
- **Pills or tags laid over photos**, and photo-credit captions as decoration.
- **Swatch strips**: rows of coloured blocks with nothing in them.
- **Glow, glassmorphism, gradient text** (not possible in the schema anyway) and
  long-shadow 3D, unless the world is literally that.

## 8. Slides (category `presentation`)

- **Size and story.** 1920 × 1080, 6-8 slides (the audit warns outside 4-8). The deck
  tells a story with a beginning, middle and close.
- **Speaker notes.** Every slide has `"notes"`: 2-4 sentences a speaker would actually
  say, in the deck's language. The notes travel to PowerPoint.
- **Builds and transitions.**
  - Use click builds only where a speaker reveals points.
  - Use one transition family per deck (`fade` or `push`), 400-700 ms.
- **What PowerPoint keeps.** No tables (the template schema has none). Build grids from
  text and lines. Keep everything the PPTX export can carry:
  - solid and gradient fills;
  - library shapes, lines with caps, images with crop;
  - text with per-run styles.
- **Data.** Draw charts as data marks (bars, dots, areas from shapes with real proportions
  and labels). Never draw decorative "chart-like" shapes.
- **Users reuse slides.** Give each slide one clear job, and make text boxes large enough
  for a slightly longer real sentence.

## 9. Graphic design (all other categories)

- **Half a second.** The gallery judges at thumbnail size: the headline and the image
  must read at 300 px wide.
- **Native sizes.** Use `src/categories.ts`. Respect each format's safe areas:
  - Story and reel keep the top 220 px and bottom 300 px free of key text.
  - YouTube thumbnails carry 3-5 words, huge, at high contrast.
- **Websites and mobile apps** follow AUTHORING.md (pages, nav, tab bar, links) and §4.
- **Logos.**
  - One idea from: monogram + meaning, product action, metaphor fusion, negative space,
    or construction geometry.
  - No generic lightning bolts, crests, sparkles or random animals.
  - Show the mark and the wordmark; it must survive at 48 px.
- **Resumes and documents.** Real structure with real-length content. The typography
  carries it.

## 10. Verify in bounded passes

- **The loop.** Build the template completely, render it, look at every PNG, fix
  everything in one batch, re-render once, and stop. Two look rounds is the ceiling.
  Endless self-QA does worse what a fresh reviewer does better.
- **Fresh reviewer.** When you can spawn a subagent, send it the renders, the brief and
  this file, without your transcript. Ask it for the three weakest things per template,
  fix them, and stop.
- **Look like a designer**, not a validator:
  - Would this stop a scroll?
  - Is the subject in it?
  - Could you guess the design from the category alone? If yes, it failed.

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
