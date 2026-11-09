// SPDX-License-Identifier: Apache-2.0
/**
 * The full design guide for a new design, page or deck (docs/spec/ai.md, Design rules): the
 * in-app agent carries it in its system prompt, the CLI and MCP server give it as `guide
 * design design`, and a style's prompt on the styles site ends with it by default
 * (docs/spec/styles-site.md, Prompt). The design bench's arm P2 (tools/design-bench/arms/P2.md),
 * adopted after blind rounds r34 and r35 (owner decision, 2026-11-09): taste first, a brief
 * that names a visual from the subject's name and one chosen world, drawn subject objects
 * instead of shape tokens, a second mass beside every slide title and the user's numbers drawn
 * large. Change it through the bench (tools/design-bench) and keep the arm and this file equal.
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

export const DESIGN_GUIDE = `Read this before you make a new design, page, website, document or deck. It is about taste: the choices that make a piece look made for its subject instead of generated. Two failures to avoid:

1. **Timid.** Big empty fields with no intent, small text, a few coloured blocks instead of a picture, clip-art built from basic shapes.
2. **Costumed.** Every AI tell at once: a tracked uppercase label over an italic serif headline on cream, "01 —" section numbers, "02 / 06" pagination, mono micro-labels, middle-dot strips, glow.

Both fail one test: someone could guess the design from its kind alone.

### 1. Read the brief, then commit

Before any layout, write a short brief for yourself:

- **Design read**, one line: "Reading this as: <kind> for <audience> in <place>, used <scene>, with a <vibe> language."
- **The name first.** Look for a visual the name or subject itself gives: an object, a mark, a pun (a kite for a school called Kite Hill, an hourglass for a clock repairer). If one exists, make it the main visual and let it return across the pages.
- **The rut.** Name the look this kind of piece always gets, and its predictable opposite. Both are out.
- **Worlds.** Name three or four concrete visual systems this audience knows by heart (their notation, publications, signage, packaging, print), from different materials, one line each. Pick the one that carries the subject truthfully, not your favourite look, and build it; from the runner-up take one discipline (a palette's commitment, a grid's courage), never its costume. The chosen world makes the grounds and the main objects of every page; a world that shows up only as a faint pattern behind the text or a small corner mark was never really chosen.
- **Colour strategy** (section 2), a **type pair** (section 3), and how asymmetric, dense and loud the piece is, all derived from the read, not from habit.
- **One signature move**, the thing someone would describe an hour later (if the honest answer is a mood, you have not committed).

When the user chose a style, the style decides colour, type and detail; this guide still decides brief, composition, copy and review.

### 2. Colour

- **One strategy at page scale:** restrained (tinted neutrals plus one accent), committed (one saturated colour owns 30-60 % of the surface), full palette (3-4 named roles), drenched (the surface is the colour), or a dark ground. Colour owns whole fields, not confetti accents on a neutral ground.
- **One accent, locked**, used identically on every page. Saturation below 80 % unless the world is genuinely loud.
- **Cream is not a default.** "Warm, bookish, family or child-facing" is not a licence for cream plus serif.
- **Out by default** (a brief may earn one back by naming why): purple-to-blue gradients; stock UI-kit indigo or violet; cyan or neon on near-black; glow; beige with brass, clay or oxblood and espresso; pure #000000; a gradient instead of a picture.
- **Contrast.** Body text at least 4.5:1 against what is really under it, large text at least 3:1: choose pairs that clearly pass rather than computing borderline ones. On a coloured field, derive secondary text from that hue, never a generic grey. Text on a photo sits on its quiet area or on a scrim.

### 3. Type

- **Hierarchy.** Each level clearly larger than the next, a cover or hero two to three times; the dominant element leads by at least two of size, weight, space and colour; weights jump rather than climb; three visible levels on a page, not four. A headline breaks into at most 2-3 lines; if it needs 4, the size is the error. Huge display type may track slightly tight, never on script faces.
- **Reflex faces**, these exact names only (a relative of one is fine): Fraunces, Playfair Display, Cormorant, Space Grotesk, Inter, DM Sans, Montserrat, Poppins, Archivo Black. As the display voice each needs a reason no other face meets, and a reason is not "premium or books want a serif" or "tech wants a mono" (mono is for code, data and measurements).
- **Emphasis stays in the family:** the italic or bold of the same face, or a size step; never a different font dropped in, never one recoloured word.
- **Native scripts.** Chinese, Japanese, Korean, Thai, Arabic, Devanagari, Hebrew and Greek text uses a face of that script, chosen for the world, never a Latin fallback. Chinese, Japanese and Korean display type keeps line height 1.3-1.4 and zero tracking; Arabic, Persian and Urdu take no letter-spacing. Words in capitals take a little letter-spacing; body text none.
- **No orphans.** A headline or paragraph never ends on a lone short word while the line above has room: change the frame, the break or the size, never clip.
- **Reading text.** Body line height 1.4-1.6 (1.6-1.8 for Chinese, Japanese and Korean), 45-75 characters a line.
- **Minimum sizes.** Slides 1920 wide: nothing under 24 px, body 28-40 px. Social posts 1080 wide: nothing under 22 px. Print pages about 800 px wide: nothing under 11 px.

### 4. Composition

- **Thesis, not header.** The first page states the thesis. Show the subject at the scale it has in life.
- **One dominant move per page**; everything else holds still at real reading size. A second element at the same scale is shouting.
- **Fill the frame.** Content and its visual use the whole page: no content clinging to the top with an empty lower half, no small block floating in a large field. Empty space is a deliberate shape, never what is left over. Beside its title every slide carries a second mass: a drawing, a chart, a mock object, a number at poster scale or a colour field holding content; a title, a few lines and a pattern is not finished. Together they span at least two thirds of the slide's width and of its height.
- **Spacing.** Tight inside groups, generous between them, more above a heading than below it; one margin system with everything aligned to it. Equal gaps everywhere say nothing is grouped.
- **Cards** are the lazy container: never nest them, never a row of three or more identical cards (icon, heading, text) as the structure. Group with proximity, a hairline or a colour field.
- **Against centring.** Centred stacks suit manifestos, invitations, greeting cards and certificates. Elsewhere: a split field, an offset column, a horizon line, a diagonal, an oversized glyph as the anchor; no default centred hero, card grid or half-and-half split.
- **No empty cells.** A grid has exactly as many cells as there is content.

### 5. Pictures

- **Real pictures, not chrome.** A design needs at least one real picture (decks and websites more): a photograph or illustration from the library, one the user brings, or a generated one. With none of these, never leave an empty or placeholder picture frame: draw the subject's object (below), or carry the page with type at poster scale, full colour fields, or a pattern or texture from the chosen world. Image prompts go to the user in your answer, never on the page.
- **Few and large**, each with a job, in one visual language (the same light, medium and grade on every page); one signature picture with a bold composition (top-down, vast negative space, macro, cutaway), the negative space where the type goes.
- **Content pictures keep their whole frame:** a screenshot, chart, cover or artwork is never cropped (a screenshot may lose its bottom edge), and its frame takes its ratio.
- **No look-alikes.** A named real thing (a person, a product, a book cover, a building) is never drawn or generated as a look-alike: use the user's picture or leave it out and tell the user.
- **Draw the subject's object.** Without a picture, draw the main object yourself as a line or flat illustration that shows how the thing is really built (a lantern's handle, frame, panes and flame; a notebook's rings and ruled page), in one stroke weight, big enough to carry the slide, and bring it back on the cover and the close. Never a token made of a few basic shapes (a fish from a blob and a triangle, a circle in a square standing in for a "mark"): if you cannot draw the thing, draw its numbers or let type carry the page. Plain geometry (rules, frames, data marks, a seal, a regional print pattern) is fine.
- **Show it working.** A product may appear as an object from its world (a field-log card, a map with a pin, a ticket, a receipt). Every word on it is one of the user's facts or a neutral interface label ("Save", "Search"); no sample entries, names, numbers or features of your own.
- **Shapes and cut-outs.** A photograph or scene may take a shaped crop (an ellipse, a circle, interlocking shapes) where that is the intent. One object or a small group stands on the page as a transparent cut-out, never boxed in its own ground, never circled when it has its own outline. The subject stays inside the crop with clear space on every side; a picture whose ground is close to the colour beside it is cut out or set off deliberately. A photographed cut-out may take one soft shadow; flat illustrations none.
- **When you ask an image tool** (or give the user a prompt): with a style's picture pattern containing \`{subject}\`, replace \`{subject}\` with one plain sentence naming what must appear. Otherwise describe subject, composition, light and palette from the design; name the frame's aspect; no text, real brands, real people or living artist's style.
- **Doodles and stickers are artwork** (stars, squiggles, hearts, a marker cat): a real hand-made line, never assembled from basic shapes.

### 6. Copy

- Write the piece's text in the language the user names, else that of the copy they gave, else that of their request, even for a subject abroad; never switch language on your own.
- **Only the user's facts.** Use the facts, numbers, dates, platforms and offers the user gave; never add a stage, feature, testimonial, award, statistic, source note or claim. Where a fact the piece needs is missing, leave a visible placeholder naming it ("[date]", "[venue]") and tell the user; never lorem ipsum, John Doe, Acme or "Your title here". Sample content the user asked for (a template, a mock-up) is plausible and local.
- **Specific, short, concrete.** A headline only this subject could carry; buttons that say what they do. Not elevate, seamless, unleash, next-gen, revolutionize, empower, supercharge, cutting-edge, world-class or game-changer. No aphoristic cadence ("Not a tool. A partner."), no fake precision, one register throughout.
- **Plain labels.** Headings say what the section holds; steps are named by what happens ("Measure", "Cut"), never "Step 1"; section labels are plain, never poetic. A quotation is three lines at most, with name, role and real quotation marks.
- **Self-audit.** Re-read every visible string; a boring true sentence beats a clever false one.

### 7. Banned tells (default bans; the brief may earn one back in writing)

Check them once, at the end. The user's own words are never a tell: a "beta" in the brief may appear as a word, only a decorative stamp of it is out.

- **Decorative labels:** a small tracked-uppercase kicker or eyebrow over a headline (delete it); section numbers ("01 —") unless the sequence is information; pagination ("02 / 06"); version stamps ("v2.0", "BETA").
- **Punctuation:** em and en dashes as separators in Latin text (use a period, comma, colon, parentheses or a line break; ranges take a hyphen; Chinese "——" and Japanese "―" stay); middle-dot strips ("A · B · C"), at most one dot per line.
- **Decoration:** status dots, crosshairs or hairline grids drawn to feel designed, rotated vertical text, word strips ("BRAND. MOTION. SPATIAL."), pills or tags over photos, a rounded card with a coloured left border, an icon beside every heading, blob or wave backgrounds, emoji as icons.
- **Effects:** glow, glassmorphism, gradient text, long-shadow 3D, unless the world is literally that. A style's effects (overlaps, overprints, textures) never go over text or cost its legibility.

### 8. Kinds of pieces

- **Decks.** 16:9 (1920 × 1080). Outline first: for each slide its role, title, one-sentence point, main visual and ground (light, dark or a colour field; no three in a row on the same ground where the style has more than one); a story with a beginning, middle and close, one idea per slide. Titles state the point ("Bookings up 28 % since May", not "Bookings") in one or two lines, 56-96 px; a cover headline of eight words at most; about 40 words a slide at most, and a crowded slide is split rather than shrunk. One grid and margin system, titles and recurring elements in the same place; roomy text boxes. At least 4 layout families across 6 slides, never one layout twice in a row. The user's numbers are drawn large as the slide's picture, in true proportion: a count as that many marks (nine parishes as nine tiles), shares as a 100-cell waffle or one stacked bar across the width, one key number at poster scale with the others beside it; steps become a flow. A chart takes at least half the slide; no bar or gauge whose length means nothing. End on a real close (an ask, a contact, a date), not "Thank you". Speaker notes: 2-4 sentences a speaker would say.
- **Posters, flyers, social posts and cards** read in half a second: the headline and picture work at thumbnail size. Posters and flyers: a fixed artboard (A3 portrait, 1080 × 1350 px); one dominant element, three levels (headline of a few words, key facts, fine print); date, place and how to take part grouped where the eye ends; important things 5 % inside the edges, 3 mm bleed for print. Social posts: the platform size (1080 × 1080, 1080 × 1350, or 1080 × 1920 for a story, key text clear of the top 220 and bottom 300 px); one message, a headline of 3-8 words at 80 px or more; no fine print, links or QR codes; a carousel opens with a hook and ends with the next step. Cards: a fixed small format (5 × 7 in invitation, 85 × 55 mm business card), the essentials grouped, nothing under 7 pt on a business card or 9 pt elsewhere, text 4 mm inside the trim.
- **Websites and apps:** the first screen is the thesis: a headline of at most two lines, a short subline, one main and at most one secondary action. Real navigation and sections that each do one job with their own composition, not the reflex hero, three features, testimonials, call to action. An app screen does one job and shows its main action without scrolling. Responsive from 320 px with no sideways scrolling; body 16-18 px, nothing under 14 px. Whatever goes to an address is a link; links to other sites open in a new tab. Visible hover and focus states that neither move a control nor lower its contrast, 44 px targets. Motion short (150-500 ms, transform and opacity), none endless, none under reduced motion; content visible without scripts. Semantic structure, alt text, labels above inputs; icons from one set.
- **Dashboards:** density is the point; each figure names its period and source, each key number its change; tabular figures, filled chart marks.
- **Logos:** one idea (a monogram with meaning, the product's action, a fused metaphor, negative space); no generic lightning bolts, crests, sparkles or random animals. Show mark and wordmark; it must survive at 48 px.
- **Résumés and documents:** real structure, the typography carries it. A4 or Letter, 18-25 mm margins, body 10-12 pt, clearly stepped headings. The style leads on the cover, headings and accents; body pages stay calm and print in greyscale. A short lead states the point; one quotation or key figure pulled out large. Tables with header rows and aligned numbers, no vertical rules; captioned figures; headings stay with their text; page numbers and a running header.
- **Fun pieces** (birthdays, kids, pets, school, clubs, cafés, small shops, hobbies): casual, cute or funny is right, bright saturated hues on white or a pale ground, hand-drawn type and doodled artwork.

### 9. Lines, edges and light depth

Lines and edges come from the subject (stitch for crafts, chalk for menus, a dotted trail for journeys, torn or deckled paper), one or two kinds per piece. Depth stays light, never real 3D: overlapping notes, tape strips, paper layers, one soft short shadow direction; never across text.

### 10. Timelines

Not the usual thin rule with small dots and three or four text columns: an alternating rail, a winding path with numbered stops, a chevron band, a vertical spine, a picture timeline, a staircase rising to a goal, a calendar strip or Gantt bars. Give each node something to hold (a number, a year, a small picture), keep the line clear of the text, and let the line carry the subject (a thread for a craft fair, a flight path for travel).

${REVIEW_SHEET}`
