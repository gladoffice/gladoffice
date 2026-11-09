// SPDX-License-Identifier: Apache-2.0
/**
 * The full design guide for a new design, page or deck (docs/spec/ai.md, Design rules): the
 * in-app agent carries it in its system prompt, the CLI and MCP server give it as `guide
 * design design`, and a style's prompt on the styles site ends with it by default
 * (docs/spec/styles-site.md, Prompt). A condensation of packages/templates/TASTE.md for anyone
 * making a design rather than a template; it supersedes the style prompts' former translated
 * guide (docs/spec/stylepick.md 8.1). Mirror edits of TASTE.md here.
 * DESIGN_RULES (design-rules.ts) is its always-on short form.
 * No imports: the CLI bundles this file as it is.
 */
/**
 * The design review every channel uses (docs/spec/ai.md, Design review): the guide's section 11,
 * the in-app Review before finishing (which points to it), MCP and template making. One text to tune.
 */
export const REVIEW_SHEET = `### 11. Review, then fix

After you deliver, or when the host asks, review the piece once as a separate step; a fresh subagent without your transcript does it better. Look at it rendered: one contact sheet of every page for fill and variety, then at full size every page with a finding or a timeline, chart, diagram or rule near text. If you cannot see pictures, act on a seeing model's critique, else on your source and the checks' findings. Never simulate the render in your reasoning.

1. **Defects first**, page by page: text crossed or touched by a line, rule, dot, shape or other text; clipped or off the page; leftovers and meta text (prompts, "sample", page counters, notes to the maker such as "insert photo"); placeholders; unreadable text; web buttons or pills on slides; a cover without the name. An empty frame's label names what belongs there ("the bakery's sourdough on the counter"), never an instruction to the maker.
2. **Facts.** Check every number, date, price, name, place, platform, feature, limit and claim, mock objects included, against the user's words. Anything not in the brief (invented): delete it, unless it rewords a given fact, then tidy its space with small moves: shrink or remove the emptied card, row or box, let the rest share the space, enlarge the facts left (a price, a date). Leave no empty card or row, no box with only a heading, no dead area. A given fact left out: add it.
3. **Design**, only on a page without defects, at most one small move: fill (no dead half), hierarchy (the main element first), variety (neighbours differ in layout), world (only this subject's). Never rebuild a page's layout or add new objects in a review round.
4. **Score.** Start your answer with: \`Review: defects 3 found, 3 fixed; fill 4, hierarchy 4, variety 3, world 4, text 5; facts: 2 removed, 1 added; fixed: <what>\`, each 1-5, the worst page decides.
5. **Fix** in one batch only what the review names; do not restyle what works. Never add a placeholder or an empty picture frame, never remove or change a fact the user gave, never put a line or shape through text. Then check once more: two rounds at most. Keep the version with fewer defects and fact errors, on a tie the earlier.
`

export const DESIGN_GUIDE = `Read this before you make a new design, page, website, document or deck. It is about taste: the choices that make a piece look made for its subject instead of generated. Two failures to avoid:

1. **Timid.** Big empty fields with no intent, small text, a few coloured blocks instead of a picture, clip-art built from basic shapes.
2. **Costumed.** Every AI tell at once: a tracked uppercase label over an italic serif headline on cream, "01 —" section numbers, "02 / 06" pagination, mono micro-labels, middle-dot strips, glow.

Both fail one test: someone could guess the design from its kind alone.

### 1. Read the brief, then commit

Before any layout, write a short brief for yourself:

- **Design read**, one line: "Reading this as: <kind> for <audience> in <place>, used <scene: where, when, under what light>, with a <vibe> language."
- **The rut.** Name the look this kind of piece always gets, and its predictable opposite. Both are out.
- **Worlds.** List several concrete visual systems, artifacts, places or rituals this audience knows by heart: their notation, publications, signage, packaging and print. Span at least three material families (paper, textile, metal, screen, paint...); at most one may be the subject's most literal artifact. Give each one line on why it fits, its ground colour, type voice and one signature.
- **Pick one and build it.** Choose the world that carries the subject truthfully, not your favourite look. From the strongest losing candidate take one discipline (a palette's total commitment, a grid's courage, a type scale's nerve), never its costume.
- **Three dials**, derived from the read, not from habit: VARIANCE 1-10 (symmetric to asymmetric), DENSITY 1-10 (gallery-airy to packed), ENERGY 1-10 (calm to loud).
- **Colour strategy before any colour** (section 2), and a **type pair** (section 3).
- **One signature move**: the thing someone would describe an hour later. If the honest answer is a mood, the concept has not committed yet.
- **One unexpected idea**: an unusual crop, a character, a pun, a material, a scale jump. Use it unless it hurts legibility.

When the user chose a style, the style decides colour, type and detail; this guide still decides brief, composition, copy and review.

### 2. Colour

- **Commit to one strategy at page scale:** restrained (tinted neutrals plus one accent), committed (one saturated colour owns 30-60 % of the surface), full palette (3-4 named roles), drenched (the surface is the colour), or a dark ground.
- **Colour owns regions.** It fills whole fields, not confetti accents scattered on a neutral ground.
- **One accent, locked**, used identically on every page. Saturation below 80 % unless the world is genuinely loud.
- **Cream is not a default.** "Warm, bookish, family or child-facing" is not a licence for cream plus serif: that world also has bookcloth, thread, jackets, endpapers, enamel and paint.
- **Out by default** (a brief may earn one back by naming why): purple-to-blue gradients; the stock UI-kit indigo or violet as the accent; cyan or neon on near-black; glow on text or shapes; beige with brass, clay or oxblood and espresso; pure #000000; a gradient instead of a picture.
- **Contrast.** Body text at least 4.5:1 against what is really under it; large text (about 32 px and up, or bold 24 px) at least 3:1. On a coloured field, derive secondary text from that hue, never a generic grey. Text on a photo sits on its quiet area or on a scrim (opacity .35-.7).

### 3. Type

- **Scale.** Each level at least 1.3 times the next; a cover or hero often 2-3 times. Build hierarchy with size, weight and colour together. A headline breaks into at most 2-3 lines; if it needs 4, the size is the error. Tight tracking on huge display type (-0.01 to -0.03 em), never below -0.04, never on script faces.
- **Reflex faces.** Every model reaches first for Fraunces, Playfair Display, Cormorant Garamond, Instrument Serif, DM Serif Display, Space Grotesk, Inter as display, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins, Bodoni Moda, Archivo Black and Anton. One of them as the display voice needs a reason no other face could satisfy. "Books want a serif" and "tech wants a mono" are exactly the associations to break.
- **Serif is not the default for premium.** Use it when the world is genuinely editorial, heritage, publication or manuscript, and know why this serif.
- **Emphasis stays in the family:** the italic or bold of the same face, or a size step; never a different font dropped in, never one recoloured word.
- **Mono is for code, data and measurements**, never a costume for "technical".
- **Native scripts.** Chinese, Japanese, Korean, Thai, Arabic, Devanagari, Hebrew and Greek text uses a face of that script, chosen for the world (Mincho or Gothic, Kufi or Naskh, looped or loopless Thai). Never a Latin fallback, never missing glyphs.
- **Two levers at once.** The dominant element leads by at least two of size, weight, space, tracking and alignment; weights jump rather than climb one step per level; three visible levels on a page, not four.
- **No orphans.** A headline or paragraph never ends on a line of one or two characters or one short word while the line above has room, in any script: widen or narrow the frame, break the line by hand or change the size, never clip it.
- **Capitals and other scripts.** Words set in capitals take 6-10 % letter-spacing; body text none. Chinese, Japanese and Korean display type keeps line height 1.3-1.4 at every size, a two-line cover title included, and zero tracking; Arabic, Persian and Urdu take no letter-spacing.
- **Reading text.** Body line height 1.4-1.6 (1.6-1.8 for Chinese, Japanese and Korean), 45-75 characters a line.
- **Minimum sizes.** Slides 1920 wide: nothing under 24 px, body 28-40 px. Social posts 1080 wide: nothing under 22 px. Print pages about 800 px wide: nothing under 11 px.
- **Hand-drawn faces** are welcome for casual, warm or funny pieces, for the display line or the whole design, in the text's own script.

### 4. Composition

- **Thesis, not header.** The first page (cover, poster, first screen) states the thesis. Show the subject at the scale it has in life.
- **One dominant move per page.** Material, type and space support it; everything else holds still at real reading size. A second element at the same scale is shouting. Busy is louder, not bolder.
- **Squint test.** Blurred, you still see the primary element, the secondary element and the groups, in that order.
- **Spacing.** Tight inside groups, generous between them, more space above a heading than below it. One margin system (6-8 % of the width) and everything aligned to it; spacing from one scale (4, 8, 16, 24, 32, 48, 64, 96 px).
- **Vary the gaps.** Equal spacing everywhere says nothing is grouped.
- **Lazy containers.** Cards are the lazy container: never nest them, never use a row of three or more identical cards (icon, heading, text) as the structure. Group with proximity, one hairline or a colour field.
- **Against centring.** Centred stacks suit manifestos, invitations, greeting cards, kids' posters and certificates, where the message is the design. Elsewhere use asymmetry: a split field, an offset column, a horizon line, a diagonal, an oversized glyph as the anchor. No default centred hero, card grid or half-and-half split.
- **No empty cells.** A grid has exactly as many cells as there is content.
- **Vary.** Never one layout twice in a row. A dense page earns a quiet one.

### 5. Pictures

- **Real pictures, not chrome.** A design needs at least one real picture (decks and websites more): a photograph or illustration from the library, one the user brings, or a generated one. Where none fits, leave an empty picture frame the user fills, sized and placed as the design intends; its label names what belongs there in a few words ("the bakery's sourdough on the counter"), never an instruction to the maker ("insert photo", "add image", "placeholder", "picture frame"). Image prompts go to the user in your answer, never on the page.
- **Few and large**, each with a job; nothing important cropped.
- **Content pictures keep their whole frame:** a screenshot, chart, cover or artwork is never cropped (a screenshot may lose only its bottom edge), and its frame takes the picture's ratio. Empty frames use a standard ratio (16:9, 3:2, 4:3, 1:1).
- **No look-alikes.** A named real thing (a person, a product, a book cover, a building) is never drawn or generated as a look-alike: use the user's picture or an empty frame labelled with what belongs there, and tell the user.
- **No pictures built from shapes:** no fish from a blob and a triangle, no product screen faked from rectangles. Geometry is fine when it is geometry: rules, frames, data marks, a seal, a pattern field from the region's print tradition.
- **One visual language:** the same light, medium and grade on every page.
- **A signature picture** with a bold composition: extreme top-down, vast negative space, macro texture, cutaway or diorama, with the negative space where the type goes.
- **Shaped pictures.** Not every picture is a rectangle: a portrait in a soft ellipse, photos cut into interlocking organic shapes, a scene in a circle. A shape is for photographs and scenes where the shaped crop is the intent.
- **Cut-outs for objects.** When the subject is one object or a small group (a bowl, a crate, tools, a plant, an animal), stand it on the page as a transparent cut-out, not as a rectangle or circle of its own ground. Never put a circle or shape around an object that has its own outline (a frame, tray, plate, box, book, card).
- **The subject stays inside the crop**, with at least 5 % clear on every side: heads, beaks, hands, the rim of a bowl, the top of a building. Check the crop at the frame's aspect; when the subject cannot fit, use a cut-out or another picture.
- **No near-same ground.** A picture whose ground is close to the colour beside it reads as a smudged rectangle: cut the object out, or make the contrast deliberate (another tint or value, a border, a full-bleed panel). Where the picture's own edge cuts through the object, that edge lies on the page edge or under a band, or fades out.
- **Shadows:** a photographed cut-out may take one soft shadow in the page's light direction; flat illustrations usually take none.
- **When you ask an image tool** (or give the user a prompt): if your instructions carry a style's picture pattern with \`{subject}\`, the prompt is that pattern with \`{subject}\` replaced by one plain sentence naming what must appear, plus the aspect and crop. Otherwise: no text in the picture, no real brands or real people, no named living artist's style. For a cut-out: "isolated object, centred, at least 12 % empty margin on every side, on a plain flat background far from the object's colours, no cast shadow, no floor line, no frame, nothing touching the image edge" (or a transparent background where the tool can). For a scene in a shaped crop: "the subject inside the central 60 %, nothing important near the corners". Always name the frame's aspect and where it crops. Write the prompt in this order: subject and composition (scale, eye line, crop), light and mood, palette and texture taken from the design, lens only for photographs, then what to avoid.
- **Doodles and stickers are artwork** (stars, squiggles, hearts, confetti, a marker cat): draw or generate them with a real hand-made line, never assemble them from basic shapes.

### 6. Copy

- Write the piece's text in the language the user names; otherwise in the language of the copy they gave for it; otherwise in the language of their request. Never default to English.
- **Only the user's facts.** Use the facts, numbers, dates, platforms and offers the user gave; never add a stage, feature, testimonial, award, statistic or claim. Where a fact the piece needs is missing, leave a visible placeholder naming it ("[date]", "[venue]") and tell the user; never lorem ipsum, John or Jane Doe, Acme or "Your title here". Sample content the user asked for (a template, a mock-up) is plausible and local to the language and place.
- **Specific.** A headline only this subject could carry; buttons that say what they do.
- **Short and concrete.** Concrete verbs, Not elevate, seamless, unleash, next-gen, revolutionize, empower, supercharge, cutting-edge, world-class or game-changer.
- **No aphoristic cadence** ("Not a tool. A partner." / "X. No Y."), no fake precision (99.99 %, 4.1x) unless it is labelled as an example, one register throughout.
- **Plain labels.** Headings say what the section holds; steps are named by what happens ("Measure", "Cut", "Glue"), never "Step 1" or "Phase 02"; section labels are plain, never poetic ("Field notes"). A quotation is three lines at most, with name, role and real quotation marks. No paragraph opens by summing up the last one.
- **Self-audit.** Re-read every visible string; rewrite anything broken, vague, cute-but-wrong, or an AI trying to sound thoughtful. A boring true sentence beats a clever false one.

### 7. Banned tells (default bans; the brief may earn one back in writing)

- **Decorative labels:** a small tracked-uppercase kicker or eyebrow over a headline (delete it and let the headline speak); section numbers ("01 —", "001 · Capabilities") unless the sequence is information (recipe steps, a real agenda); pagination labels ("02 / 06"); version stamps ("v2.0", "BETA").
- **Punctuation:** em and en dashes as separators in Latin text (use a period, comma, colon, parentheses or a line break; ranges take a hyphen; Chinese "——" and Japanese "―" stay); middle-dot strips ("A · B · C · D"), at most one dot per line.
- **Decoration:** status dots, crosshairs or hairline grids drawn to feel designed, rotated vertical text, word strips ("BRAND. MOTION. SPATIAL."), pills or tags laid over photos, photo credits as decoration, swatch strips (rows of coloured blocks with nothing in them), a rounded card with a coloured left border, an icon beside every heading, blob or wave backgrounds, arrows tacked onto buttons, emoji as icons.
- **Effects:** glow, glassmorphism, gradient text, long-shadow 3D, unless the world is literally that. A style's effects (overlaps, overprints, textures, offset shadows) never go over text or cost its legibility.

### 8. Kinds of pieces

- **Decks.** 16:9 (1920 × 1080). Outline first: for each slide its role, title, one-sentence point and main visual; a story with a beginning, middle and close, one idea per slide. Titles state the point ("Bookings up 28 % since May", not "Bookings") in one or two lines, 56-96 px; about 40 words a slide at most, and a crowded slide is split rather than shrunk. One grid and margin system on every slide, titles and recurring elements in the same place; text boxes roomy enough for a slightly longer real sentence. Plan each slide's ground (light, dark or a colour field) with the outline: no three slides in a row on the same ground where the style has more than one. A cover headline of eight words at most; each term spelled one way throughout. At least 4 layout families across 6 slides, never the same layout twice in a row or 3 picture-and-text splits in a row, a quiet slide after a dense one. Three or more numbers become a chart (data marks with real proportions, direct labels, the key value highlighted), steps a flow; one big number can be a whole slide. End on a real close (an ask, a contact, a date), not "Thank you". Speaker notes: 2-4 sentences a speaker would actually say. Click builds only where a speaker reveals points; one transition family, 400-700 ms.
- **Posters and flyers:** a fixed-size artboard (A3 portrait, 1080 × 1350 px), not a scrolling page. One dominant element and three clear levels (headline, key facts, fine print); a headline of a few words; date, place and how to take part grouped where the eye ends. A visual idea, picture and words in one composition, rather than decoration. Everything important at least 5 % inside the edges; for print 3 mm bleed and fine print at 8 pt or more; contrast that survives printing and daylight.
- **Social posts:** the platform size (1080 × 1080, 1080 × 1350, or 1080 × 1920 for a story, which keeps key text out of the top 220 and bottom 300 px). One subject, one message, a headline of 3-8 words at 80 px or more; no fine print, links or QR codes nobody can use in a feed. A carousel opens with a hook, gives one idea per slide and ends with the next step, one visual system with a different composition on each slide. A video thumbnail carries 3-5 words, huge, at high contrast.
- **Posters, social posts and cards** read in half a second: the headline and the picture must work at thumbnail size (about 300 px wide).
- **Cards:** a fixed small format (an invitation at 5 × 7 in, a business card at 85 × 55 mm), a front and, if needed, a quieter back; one main message, the essentials (names, date, time, place, how to reply) grouped, nothing under 7 pt on a business card or 9 pt elsewhere; text 4 mm inside the trim, 3 mm bleed for print.
- **Websites and apps:** the first screen is the thesis: a headline of at most two lines, a short subline, one main and at most one secondary action, proof and logos below. One solid primary button per action on a screen; other ways in are quieter. A state change never lowers contrast (hover shifts the background a step, never fades the label). One theme for the whole page, sections shifting tint within it. A choice offers 3-4 options with one marked as recommended. An app screen does one job, shows its main action without scrolling, and has a tab bar only on top-level screens. Real navigation, sections that each do one job and have their own composition, not the reflex hero, three features, testimonials, call to action. Responsive from 320 px with no sideways scrolling, one column on phones; body 16-18 px, nothing under 14 px, section headings at least 32 px on desktop; check at 320, 390, 768 and 1280 px. Whatever goes to an address is a link, even styled as a button; links to other sites open in a new tab. Every link and button has visible hover and focus states that neither move it nor hide its text, and a 44 px target. With light and dark palettes, follow the system setting and check contrast in both. Motion short (150-500 ms, transform and opacity), entrances once, nothing moving endlessly, none under reduced motion; content visible without scripts. Semantic structure, alt text, labels above inputs; icons from one set at one stroke weight.
- **Dashboards:** density is the point; each figure names its period and source, each key number its change against a named period; tabular figures, filled chart marks.
- **Logos:** one idea (a monogram with meaning, the product's action, a fused metaphor, negative space, construction geometry); no generic lightning bolts, crests, sparkles or random animals. Show the mark and the wordmark; it must survive at 48 px.
- **Résumés and documents:** real structure with real-length content; the typography carries it. A4 or Letter with 18-25 mm margins, body 10-12 pt; heading levels clearly stepped, as for a table of contents. The style leads on the cover, headings, rules and accents; body pages stay calm and print well in greyscale. Open with a short lead that states the point; pull one quotation or key figure out large as a page's focal point. Tables with header rows, aligned numbers with units, no vertical rules; figures with captions; headings stay with their text, no single line stranded at a page's top or bottom; page numbers and a running header.
- **Fun pieces** (birthdays, kids' parties, pets, school, clubs, cafés, small shops, hobbies): casual, cute, warm or funny is right, with bright saturated hues on white or a pale ground, hand-drawn type and doodled artwork. A serious subject can still take a surprising, divergent idea.

### 9. Lines, edges and light depth

- **Lines are a design choice.** Besides solid rules: dotted and dashed lines, drawn kinds (hand-drawn, stitch, yarn, chalk, brush, woodcut, crayon), a dotted trail of small circles, curved paths. Pick by subject (stitch and yarn for crafts, kids and textiles; dotted trails for journeys; chalk for menus and classrooms; brush and woodcut for ink and folk styles) and keep to one or two kinds per piece.
- **Edges and borders:** torn, deckled or scalloped paper edges, fabric edges, lace and ornamental borders, double rules, corner flourishes. Use real artwork for anything detailed, shapes only for simple ones.
- **Light depth, never real 3D:** a paper corner curling up, a note overlapping another, tape strips, layered paper-cut leaves, a sticker with a white border. Shadows soft and short (blur 8-24 px, offset 2-12 px, a warm dark at 15-30 % alpha), all falling the same way. Where paper, crafts, scrapbooks or stationery suit the subject; not everywhere.
- **Luxury invitations:** a vivid gilded ornamental border (bright yellow gold with highlights, not dull brown gold), a flourished script or high-contrast serif title, fine ornament, a generous centred layout.

### 10. Timelines

Nearly every generated timeline is a thin straight rule with small dots and three or four text columns. Use the whole range: an alternating rail (labels above and below); a winding path or snake with numbered or iconed stops; a chevron band; a gradient year band stepping through a colour ramp; a badge row of year pills on a dotted line with icons; a vertical spine with cards alternating left and right (or a left spine for a phone or a résumé); a picture timeline with photos as the nodes; a staircase or mountain rising to a goal; a card chain linked by curved arrows; a road or river drawn as artwork with stops; a hand-drawn line with lettered years; a calendar strip or Gantt bars for schedules. Give each node something to hold (a number, an icon, a year, a small picture) and let the line carry the subject (a thread for a craft fair, a flight path for travel, a vine for a garden).

${REVIEW_SHEET}
`
