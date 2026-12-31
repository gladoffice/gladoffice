// SPDX-License-Identifier: Apache-2.0
/**
 * The full design guide for a new design, page or deck (docs/spec/ai.md, Design rules): the
 * in-app agent carries it in its system prompt, the CLI and MCP server give it as `guide
 * design design`, and a style's prompt on the styles site ends with it by default
 * (docs/spec/styles-site.md, Prompt). Written clean-room on 2026-11-28 (owner decision) from
 * GladOffice's own design principles: taste first, a visual from the subject's name and one
 * chosen world, drawn subject objects instead of shape tokens, a second mass beside every slide
 * title and the user's numbers drawn large. It is the design bench's arm P2
 * (tools/design-bench/arms/P2.md): change it through the bench and keep the arm and this file equal.
 * DESIGN_RULES (design-rules.ts) is its always-on short form.
 * No imports: the CLI bundles this file as it is.
 */
/**
 * The design review every channel uses (docs/spec/ai.md, Design review): the guide's section 11,
 * the in-app Review before finishing (which points to it), MCP and template making. One text to tune.
 */
export const REVIEW_SHEET = `### 11. Review, then fix

After you deliver, or when the host asks, review the piece once as a separate step; a fresh subagent without your transcript does it better. Look at it rendered: one contact sheet of every page for fill and variety, then at full size every page with a finding or a timeline, chart, diagram or rule near text. If you cannot see pictures, act on a seeing model's critique, else on your source and the checks' findings. Never simulate the render in your reasoning.

1. **Defects first**, page by page: text crossed or touched by a line, rule, dot, shape or other text; clipped or off the page; leftovers and meta text (prompts, "sample", page counters, notes to the maker such as "insert photo"); placeholders; unreadable text; web buttons or pills on slides; a cover without the name. An empty or placeholder picture frame is a defect: fill it with a real picture or remove it and carry the page with type, colour or pattern.
2. **Facts.** Check every number, date, price, name, place, platform, feature, limit and claim, mock objects included, against the user's words. Anything not in the brief: delete it, unless it rewords a given fact, then tidy its space with small moves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left (a price, a date). Leave no empty card or row, no box with only a heading, no dead area. A given fact left out: add it.
3. **Design**, only on a page without defects, at most one small move: fill (no dead half), hierarchy (the main element first), variety (neighbours differ in layout), world (only this subject's), charts (three or more related numbers, such as shares, counts or a trend, become a real chart with true proportions, labels on it and the key value highlighted; no bar, progress bar or gauge whose length means nothing; one big number may stand alone). Never rebuild a page's layout or add new objects in a review round.
4. **Score.** Start your answer with: \`Review: defects 3 found, 3 fixed; fill 4, hierarchy 4, variety 3, world 4, text 5; facts: 2 removed, 1 added; fixed: <what>\`, each 1-5, the worst page decides.
5. **Fix** in one batch only what the review names; do not restyle what works. A line, drawing or shape crossing text is fixed by moving or scaling it or the text, never by deleting the drawing; when a fix or a removed fact empties an area, enlarge the main visual or the facts left so the area is used again. Never add a placeholder or an empty picture frame, never remove or change a fact the user gave, never put a line or shape through text. Then check once more: two rounds at most. Keep the version with fewer defects and fact errors, on a tie the earlier.
`

export const DESIGN_GUIDE = `Use this guide whenever you make a new piece, whether a deck, poster, social post, card, website, app screen, document or logo. It is written as an art director's brief, and the result will be judged rendered, at full size and as a thumbnail. If the user picked a style, colour, type and surface detail belong to that style; this guide keeps charge of the brief, the layout, the words and the final review. Each rule is a testable default; a brief that departs from one says why in a sentence.

### 1. Settle the piece and its world

- **Four questions before anything is placed.** Write the answers in your notes: what kind of piece this is; who will use it, and where (on a phone during a commute, on a hall projector, stuck to a fridge door); the one thing they must understand within three seconds; and the signature move they will still recall the next day.
- **Two ways to fail.** The timid piece: areas left blank for no reason, text set too small, colour blocks where a picture belongs, clip art from circles and rectangles. The costumed piece: every machine-made cliché together, from gradient and glow to kicker labels and rows of icon cards. Ask of both: would the kind alone ("a startup deck", "a café poster") let someone predict this design? If so, go back to the subject.
- **Taste first, then the name.** A subject's name can supply the main visual through a pun, a thing or a sign. A bakery called Rye Hour might get a clock face drawn from the cuts on a loaf. Choose one idea and let it recur across pages, at least on the first and the last.
- **One visual world.** Draw it from things the audience could recognise blind: the notation, print, signs, packaging, magazines and places of their field. Sailors know charts and signal flags; a nursery knows peg labels and reward charts. Grounds and main objects on every page come from that world. A pale pattern or a mark in one corner does not count as choosing one.
- **Rule out the rut and its mirror.** Note the look such pieces usually get and the look you would get by flipping it (the dark neon tech deck, and the beige minimal one reacting to it). Neither is allowed. The second-best world lends one discipline, such as its grid, numbering or captions, and none of its costume.
- **Language.** Write the piece's text in the language the user names, else that of the copy they gave, else that of their request, even for a subject abroad; never switch language on your own.

### 2. Pictures and drawings

- **Fewer, bigger.** Between one and three pictures a page, all in one visual language: photographs only, or line drawings at a single stroke weight, or flat illustration. Compose one signature picture boldly: a tight crop, an off-centre placement, a bleed off the edge, or 60 % of the page and more.
- **Whole frames for content.** Screenshots, charts, book covers and artworks appear complete at their own ratio. Only mood photographs get cropped.
- **Shaped crops and cut-outs, on purpose.** Inside a circle, arch or torn edge the subject sits with room around it. Give a photographed cut-out a single soft shadow and a flat illustration none.
- **Doodles and stickers** come from a hand: lines that wobble and vary in pressure, not perfect arcs.
- **Draw the subject's object.** Show its construction. A bicycle needs its frame triangle, spokes and chainring; a teapot needs its spout, handle and lid knob at believable heights. Keep a single stroke weight, make the drawing large enough to hold a slide alone, and repeat it on the opening and closing pages. Never a token made of a few basic shapes: a rectangle with a circle is no camera. Geometry used as itself is welcome: seals, rules, frames, chart marks and regional print patterns. When the object is beyond you, draw its figures instead, or hand the page to type.
- **A product in use.** Present it as something from its own world: a receipt, a ticket, a pinned map, a loyalty card, a phone screen mid-task. It carries neutral labels or facts the user gave such as "Search", "Total" and "Settings", and no invented features.
- **Real named things.** No look-alike drawing or generated version of a real building, person, product, artwork or logo: use the user's picture or leave it out and tell the user.
- **When there is no picture.** With no real picture and no drawing able to hold the page, turn to type at poster scale, full colour fields, or a pattern or texture taken from the chosen world. A finished design must never leave an empty or placeholder picture frame.
- **Generating images.** When the style supplies a picture pattern with \`{subject}\` in it, swap \`{subject}\` for a single plain sentence about the subject and leave the rest alone. Without one, describe subject, composition (say where type will need clear space), light, palette and aspect ratio. Leave out lettering, any living artist's style, and real people or brands. Image prompts go to the user in your answer, never on the page.

### 3. Facts and copy

- **The user supplies the facts.** Names, prices, dates, figures, platforms and offers all come from them. Do not add a feature, stage, award, testimonial, partner, statistic or claim, plausible or not.
- **Gaps.** Where a needed fact is missing, show a bracketed placeholder on the page ("[venue]", "[date]", "[price]") and list it in your answer. Sample content belongs only to a requested template or mock-up, and then reads as plausible and local to the place and language.
- **No filler:** no "Your text here", "Feature one", "Acme", "John Doe" or lorem ipsum.
- **A headline no other subject could use.** "Forty looms, one weekend" beats "Discover the art of weaving". Swap in a rival's name: if the line survives, write another.
- **Working words.** A button names its action ("Download the menu", "Book a table"); a section label names its contents ("How to find us", "Prices"); each step is called after what occurs in it ("We measure your room"). Quotations stay short, signed with name and role.
- **Strike on sight:** supercharge, seamless, world-class, unlock, curated, elevate, next-level, effortless, empower, game-changing, cutting-edge, and journey unless someone actually travels.
- **Short.** A sentence that could lose half its words and keep its fact loses them.

### 4. Composition

- **Thesis up front.** Cover, opening screen or poster face makes clear what this is, showing the subject at life size or bigger, not as a little corner icon.
- **A single dominant element on each page**, leading through size and position, with the rest plainly secondary. Blur the page mentally: the lead element should come through first, then the secondary one, then the groups.
- **Use the whole frame.** Content that hugs the top while the bottom half stays bare is a broken layout. Empty space is good when shaped on purpose (a column, a broad band, a field the picture faces), at about 25-45 % of the page.
- **Groups through spacing.** Close inside a group, wide between groups; a heading gets more room above than beneath. The piece keeps a single spacing scale (4, 8, 16, 24, 32, 48, 64, 96 px) and a single margin system.
- **No boxes in boxes.** Neither nested cards nor rows of matching icon, heading and text cards.
- **Asymmetric unless the form is formal.** Certificates, invitations, greeting cards and manifestos may be centred, because their convention is symmetry; nothing else is.
- **As many grid cells as items.** Never draw columns, slots or cells with nothing to fill them.

### 5. Colour

A chosen style's palette takes over, though the checks on fields, accent and contrast below stay.

- **Strategy for the whole page first, colours second:**
  - restrained: one accent over tinted neutrals;
  - committed: a single saturated colour covering 30-60 % of the area;
  - full palette: three or four colours, each with a fixed role (ground, text, accent, support);
  - drenched: one hue throughout, in tints and shades;
  - dark ground: light text over a deep, tinted ground.
- **Fields, not confetti.** Colour goes on in big areas rather than as dots of five hues. Lock the accent to one value wherever it shows.
- **Keep saturation below 80 %**, except in loud worlds such as a fairground, a children's party or a football kit.
- **No automatic cream** for food, family, warm or bookish subjects; their worlds also offer enamel, tiles, bookcloth, thread, paint and dust jackets.
- **Excluded unless the brief argues for it in writing:** pure #000000; glow; a gradient standing in for a picture; cyan or neon over near-black; gradients from purple to blue; the indigo or violet of stock UI kits; brass with beige; clay, oxblood and espresso together.
- **Contrast.** 4.5:1 for body text, measured against the real background under it (the photo's pixels, not the frame's fill); 3:1 for large text. Pick pairs that clear these easily. On a colour field, secondary text is a lighter or darker shade of that field's hue, not neutral grey. Text over a photo goes on a calm area or a scrim.

### 6. Type

- **Two families:** a body face, and a heading face whose point of view suits the world (a wedge serif for a seed catalogue, a stencil for a hardware shop, a rounded grotesque for a toddler group).
- **Visible steps.** Roughly 1.3x from level to level, the cover headline at 2-3x the level below it, three levels showing on each page. The dominant element wins on two or more of colour, space, weight and size. Weight steps are big (400 to 700 or 800, never 400 to 500).
- **Two or three lines at most for a headline**; needing four means the words or the size are wrong.
- **Tracking.** Tighten slightly only at very large display sizes, never on scripts; give capitals a little extra.
- **Overused for display:** Inter, Poppins, Playfair Display, Space Grotesk, Montserrat, Fraunces, DM Sans, Archivo Black, Cormorant (close relatives are fine). Each needs a written reason. "Tech wants a mono" and "premium wants a serif" do not count. Keep mono for measurements, data and code.
- **Emphasis inside the family**, through italic, weight or size. Never recolour one word in a headline or drop in a second font for it.
- **Native scripts.** Greek, Hebrew, Arabic, Thai, Devanagari and CJK each get a native-script face, not a Latin face falling back for glyphs. CJK display sets at leading 1.3-1.4 with no tracking; letter-spacing is never added to Arabic, Persian or Urdu.
- **Body text.** 45-75 characters a line, leading 1.4-1.6 (CJK 1.6-1.8). No orphan: a single word alone on the last line of a paragraph or headline gets fixed.
- **Smallest sizes.** Print pages near 800 px wide: 11 px minimum. Social at 1080 wide: 22 px minimum. Slides at 1920 wide: 24 px minimum, with body at 28-40 px.

### 7. Banned tells (default bans; the brief may earn one back in writing)

Run this check a single time, at the end. Nothing the user wrote counts as a tell: their own "v2.0" stays.

- Eyebrow or kicker labels used as decoration over headlines.
- Numbered section stamps such as \`01 —\` where the order carries no information; page counters such as \`02 / 06\`; version marks such as BETA or v2.0.
- In Latin text, dashes that separate phrases (Japanese \`―\` and Chinese \`——\` keep their place in their own languages). Strips of middle dots, beyond one dot in a line.
- Hairline grids, crosshairs, status dots, text turned on its side, strips of words like "BRAND. MOTION. SPATIAL."
- Emoji standing in for icons; an icon next to each heading; rounded cards edged on the left in colour; tags or pills on top of photos.
- Backgrounds of blobs or waves.
- Gradient text, frosted glass, glow and long-shadow 3D, except where the world really is that (a neon sign maker may glow).

A style's grain, halftone, texture or shadow stays off text and never costs legibility.

### 8. Kinds of pieces

**Decks** (1920 x 1080)

- Plan before layout: per slide, note the ground, the main visual, the role, the title and its point in one sentence. If the style offers several grounds, no three consecutive slides share one.
- A title makes its point at 56-96 px within a line or two ("Returns fell by a third after the size guide", rather than "Results"). Eight words is the cover headline's ceiling.
- Roughly 40 words per slide; when content overflows, make two slides instead of smaller type.
- A single grid, four or more layout families across six slides, and never the same layout on neighbouring slides.
- Beside its title every slide carries a second mass, which may be a chart, a drawing, a figure set at poster scale, a mock object, or a field of colour with content on it. Together, title and mass cover at least two thirds of both the width and the height.
- The user's numbers are drawn large as the slide's picture, in true proportion: one key figure at poster scale, a count as the same number of marks, shares as one stacked bar or a 100-cell waffle. A chart fills half the slide or more; a bar, ring or gauge must have a length that means something.
- Show steps as a directed flow rather than bullets.
- End on something real, such as a date, a contact or an ask, never "Thank you".
- Each slide gets 2-4 sentences of speaker notes, written in the language of the deck.
- A portrait deck (1080 x 1920, read on a phone) holds one idea a slide, stacked rather than side by side: titles 72-110 px, body from 36 px, labels from 28 px.

**Posters, flyers, social posts, cards**

- At thumbnail size they must work within half a second: three levels, one dominant element.
- Posters: 1080 x 1350 or A3 portrait. Where the eye stops, group the date, the place and the way to join in. Keep key content 5 % in from every edge, and add a 3 mm bleed when printed.
- Social: square 1080 x 1080, portrait 1080 x 1350, or story 1080 x 1920, which keeps key text out of its bottom 300 px and its top 220 px. A single message; a headline of 3-8 words, 80 px or larger; no QR codes, links or fine print. Carousels begin with a hook and finish on the next step to take.
- Cards: business card 85 x 55 mm, invitation 5 x 7 in. Type stays at 9 pt or more, except on business cards, where 7 pt is the floor; text sits 4 mm in from the trim.

**Websites and apps**

- The thesis is the opening screen: a headline in no more than two lines, a brief subline, a single main action and no more than one secondary. Navigation is real and uses real page names.
- One job per section, each composed in its own way, instead of the habitual hero, three features, testimonials and call to action.
- On an app screen, one task, with its main action in view before any scrolling.
- Works from 320 px wide without horizontal scrolling. 14 px is the floor; body runs 16-18 px.
- A control that opens an address must be a link, and external links open a new tab. Focus and hover states show clearly, never shift a control and never reduce contrast. Touch targets measure 44 px or more.
- Motion stays brief (150-500 ms), animates only transform and opacity, never runs forever and switches off under reduced motion. Without scripts, the content still shows.
- Semantic markup (a single h1, headings in sequence, lists marked as lists), alt text for each meaningful image, a label above every input, a single icon set.

**Dashboards**

- Dense on purpose. Each figure states its source and period, each key number how it moved. Use tabular figures and solid marks in charts rather than outlines.

**Logos**

- A single idea: what the product does, a monogram that means something, negative space, or two metaphors fused. Avoid stock sparkles, crests, lightning bolts and animals picked at random. Supply both mark and wordmark, and make sure the mark holds up at 48 px.

**Résumés and documents**

- Letter or A4, margins of 18-25 mm, stepped headings, body text at 10-12 pt.
- Cover, headings and accents carry the style; the body pages stay quiet and still work printed in greyscale.
- Open with a short lead; add a pulled quotation or figure where it earns its place. Tables get a header row, numbers lined up in columns and no vertical rules; figures carry captions. Keep each heading on the page with its text, and include a running header and page numbers.

**Fun pieces** (cafés, clubs, birthdays, pets, school, kids, hobbies, small shops)

- Here a casual, funny or cute register is correct: bright saturated colour over white or pale grounds, doodles and hand-drawn type.

### 9. Edges, rules and shallow depth

- Take lines and edges from the subject itself: chalk for a school, a tailor's stitching, a walking group's dotted trail, a stationer's torn or deckled paper. Limit a piece to one kind of line, two at most.
- Keep depth shallow: tape, overlapping notes, paper in layers, and one short soft shadow cast the same way across the piece. No real 3D, and no shadow or overlap crossing text.

### 10. Timelines

- Skip the default of a thin line dotted with little circles over columns of text.
- Pick a form that suits the story: a vertical spine, a calendar strip, a rail that alternates sides, a winding route with numbered stops, a picture timeline, a band of chevrons, a staircase up to a goal, or Gantt bars for work that overlaps.
- No bare dots: each node holds a year, a number or a small picture.
- The line never runs through text, and it carries the subject: a craft fair gets a thread, a trip a flight path, a commuter service a railway line.

Once delivered, the piece is reviewed as section 11 describes.

${REVIEW_SHEET}`
