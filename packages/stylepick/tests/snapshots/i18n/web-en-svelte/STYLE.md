# Visual style

## Direction

Topographic contour lines, with a little Bada Shanren; Analogous; Brush script; Editorial layout, medium density; Neo-brutal; overall light, restrained.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Light** (+1.42): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Restrained** (-1.33): Even, soft light and a narrow range of colour. One accent at most, used sparingly. Textures are subtle and rarely more than one per page. Generous white space, few elements, careful alignment. Remove anything that is only decoration. Motion, if any, is short and quiet.
- **Mature** (-1): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.
- **Nostalgic** (-1): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Topographic contour lines

**How it works.** Treat the subject as terrain seen from above and describe its shape only with nested closed lines of equal height. Lines crowd where the form is steep and spread out where it is flat; every fifth line is slightly heavier. Use thin ink in one or two colours, brown for land and blue for water, on a pale ground. No fills and no shading: line spacing carries all the volume.

**As an accent.** Borrow only a patch of nested contour lines as a background texture.

**Avoid.** Random wobbly squiggles, filled colour layers, lines that cross, a literal map with labels.

Image prompt template (replace {subject}):

`{subject} described by topographic contour lines: nested closed lines of equal height, evenly stepped, tighter where the form is steep, every fifth line slightly heavier, thin brown and blue ink on a pale off-white ground, flat top view, no shading. No text, no logos, no faces.`

### Accent style: Bada Shanren

Borrow only this from the accent style: Borrow only one lonely, top-heavy form drawn in a few round strokes.

This style may use SVG illustration, but every SVG must pass this check:

Render every SVG illustration after generating it and look at it at full size and at 300 px wide. Where you cannot see rendered output, draw only simple geometric shapes.

- It is recognisable at a glance, including at 300 px wide
- Restraint: at most one main illustration plus up to three small ones per view; do not fill empty space with SVG
- Not fussy: no swarms of tiny shapes, scattered decorative dots or meaningless curves; usually no more than 60 paths and shapes per illustration
- Colours come only from the current palette, at most five
- Consistent strokes: at most two stroke widths per page, with consistent caps and joins
- Clean shapes: no holes, misalignments, accidental overlaps or clipped edges
- It matches the chosen style and the rest of the page; it does not look like clip art from elsewhere
- Usually under 30 KB per file, with no embedded bitmaps

Fix it once and check again. If it still fails, simplify to fewer shapes, switch to a raster illustration, or remove it. Never leave an ugly SVG in place.

## Colour

**Analogous.** Use the main colour for the largest coloured areas and the two neighbours as supporting accents, so the palette feels harmonious and natural, like light at a particular time of day. Neutrals lean toward the same temperature. Vary lightness between the three so they do not blur together. Avoid: Equal amounts of all three, all three at the same lightness, a stray complementary colour that breaks the harmony.

**Vivid.** Use vivid colours in clear blocks and accents where energy is wanted: calls to action, illustrations, section bands. Pair them with plenty of neutral ground or white so they stay powerful. Check contrast on every text pairing. Avoid: Vivid colour behind long body text, several vivid colours touching everywhere, gradients between vivid hues.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F2F7FD` | `oklch(0.974 0.01 253)` | 60% |
| Panel | `#E3EAF3` | `oklch(0.934 0.014 255)` | 20% |
| Text | `#141B24` | `oklch(0.219 0.021 255)` | — |
| Secondary text | `#636A73` | `oklch(0.521 0.017 255)` | — |
| Accent | `#B26DF6` | `oklch(0.669 0.201 305)` | 10% |
| Second accent | `#E557B1` | `oklch(0.67 0.199 345)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#16121B` | `oklch(0.191 0.019 305)` | 60% |
| Panel | `#241F29` | `oklch(0.249 0.02 308)` | 20% |
| Text | `#EDE9F3` | `oklch(0.94 0.014 304)` | — |
| Secondary text | `#828087` | `oklch(0.604 0.011 299)` | — |
| Accent | `#B571FA` | `oklch(0.68 0.2 305)` | 10% |
| Second accent | `#E95AB4` | `oklch(0.68 0.2 345)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 16.09 | 15.44 |
| ink / panel | 14.30 | 13.47 |
| ink2 / ground | 5.08 | 4.74 |
| accent / ground | 3.04 | 5.90 |
| accent2 / ground | 3.08 | 5.80 |

### Status colours

- Success: `#008320` / `#20B339`
- Warning: `#986600` / `#C78600`
- Error: `#D42F34` / `#F85452`
- Info: `#0074C8` / `#1999FF`

### Chart colours

- Categorical: `#8048B6` `#F97097` `#965800` `#8DB622` `#007A70` `#3AACFF`
- Sequential: `#ECE3F9` `#CFC0E2` `#B29DCC` `#967BB5` `#7B5A9F` `#613988` `#481271`
- Diverging: `#5E218F` `#8951C0` `#B394D8` `#E9E6ED` `#96B067` `#607E00` `#3C5000`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Brush script.** Set only big headings and one or two key words in Kaushan Script, at least three times the body size and no more than two lines, with Alegreya Sans for text. For Chinese use Ma Shan Zheng or Zhi Mang Xing for display and LXGW WenKai for text. Do not add tracking, outlines or shadows to brush lettering. Avoid: Brush script for body text, mixing it with another display face, borrowing Latin glyphs from a Chinese brush font.

- Display: Kaushan Script
- Body: Alegreya Sans
- Chinese pairing: Ma Shan Zheng或Zhi Mang Xing / LXGW WenKai
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Geometric sans may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Editorial.** Let the headline take most of the space, set very large, and place the image smaller and slightly off the grid, overlapping the headline or a margin. Use asymmetric columns and generous white space. Body text sits in a narrow column with clear rhythm. Avoid: Breaking the grid everywhere, overlaps that hide text, small headlines that lose the editorial tension.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 8/10, density 5/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Neo-brutal.** Use 3 px dark borders, little or no radius and a hard 4 px offset shadow in the ink colour. Fill blocks with flat saturated colour. Keep the offset direction and size identical everywhere so it reads as a system. Avoid: Blurred shadows, inconsistent offsets, pastel softness that weakens the impact.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Motion

**Spring.** Let elements and pressed buttons settle with a small springy overshoot, scaling from 0.96 to 1 over about 450 ms. Keep the overshoot subtle. It feels lively and playful without being chaotic. Use the spring for entrances and presses only; hovers stay simple. Avoid: Big bounces, wobbling text, springs on every hover.

- duration: 450ms
- easing: `cubic-bezier(0.34, 1.56, 0.64, 1)`
- enter: opacity, scale(0.96)

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Understated and exact. Short declarative sentences, no superlatives, no exclamation marks.
- Composed and knowledgeable. Complete sentences, precise vocabulary, no baby talk or slang.
- Warm, storytelling tone. Concrete memories and period-appropriate words, without parody.

## Industry conventions

**Independent craftsperson.** Show the making: hands, tools and half-finished pieces on the workbench in raking daylight, with sawdust, clay or thread left in frame. Colours come from the materials, unbleached paper, wood, clay, plant dyes, with dark ink for text. Use a sturdy serif or humanist sans plus one handmade mark, a stamp or a drawn line. Layouts are calm and image-led, with a short note on material and hours beside each piece.

Number pieces like an edition and record the hours each took; photograph failures, offcuts and test pieces beside finished work; print or stamp the price list by hand on a plain card.

Know the convention first, then decide what to keep and what to break.

## Baseline rules

### Must

- The visual world is already chosen by the user in this document. Do not propose or switch to a different visual world.
- Write one line for yourself before starting: what this piece is, who it is for, and where and under what light it will be used.
- Use the variance, density and energy values given in this document as they are; do not re-derive them.
- Deliver the complete piece. No placeholders, no "and so on", no "the rest follows the same pattern".
- Body text reaches at least 4.5:1 against what is actually behind it; large text (24 px, or 18.66 px bold) at least 3:1.
- Text over images sits on the image's quiet area or on a scrim of the ground colour.
- Hierarchy levels are clearly distinct in size, weight or colour, at least one of the three.
- Never letterspace handwritten or script faces.
- Chinese, Japanese, Korean and other scripts use a native font that suits the style; no missing-glyph boxes anywhere.
- Body measure stays between 45 and 75 characters. Body text on screens is about 16 px, slide body text about 24 pt, small print on paper at least 8 pt.
- Blurred, the primary element, the secondary element and the groups still read in order.
- Spacing is tight inside groups and generous between them, with more space above a heading than below it.
- Multi-part pieces (sites, decks, app flows) use several layout families, never the same layout on consecutive pages, a quiet part after a dense one, and a real close: an action, a contact or a date.
- Images use the chosen style's medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.
- One visual language throughout: the same medium, light and colour grade. For collage styles, the same collage method.
- No fake product screenshots built from rectangles.
- No text baked into images, no real brands, no identifiable people, no imitation of a named living artist.
- A logo is built on one idea and still reads at 48 px.
- When the style allows SVG illustration, every SVG passes the quality check described in this document.
- Use real, specific content: names, places, dates and prices that fit the audience. Never lorem ipsum, John Doe, Acme or Nexus.
- Do not use marketing filler such as elevate, seamless, unleash, next-gen, revolutionize, empower, supercharge, cutting-edge, world-class or game-changer.
- Do not invent precise data or commercial claims such as customers, awards or benchmarks; demonstration data is labelled as an example.
- Re-read every visible string and fix anything broken, vague or cute-but-wrong.
- Build the whole piece first, every page, state and image, before judging any of it. Then review it once against this document, list every problem, and fix them in one batch. Look once more and stop: two review rounds at most, because endless polishing wears the character away.
- Ask two questions of the finished piece: would this stop someone scrolling past, and is the actual subject visibly in it rather than a generic stand-in?
- Ask whether the chosen style is executed faithfully, or whether it has quietly been corrected toward something more corporate, more realistic or more restrained than the user chose. If it has, put the chosen style back.
- The first screen shows what it is, why it matters and one primary action, in the chosen world's own vocabulary.
- Every interactive element has hover, focus, disabled, loading, empty and error states.
- Labels sit above inputs. Buttons say exactly what they do and never wrap at desktop width.
- The layout collapses cleanly to one column on phones.
- Respect prefers-reduced-motion.

### Defaults

Where any of these conflict with the style chosen above, the chosen style wins.

- Name one signature move, the single thing someone will remember an hour later, and spend boldness there. For dense or collage styles the signature can be the fullness itself.
- When torn between refined and committed, commit, unless the chosen temperament is restrained or gentle, in which case refinement wins.
- Choose light or dark from the real use scene; this document already gives a default mode and both sets.
- Let colour own whole regions rather than scattering small accents, unless the chosen style is built on scattered colour.
- Keep one accent locked and identical everywhere, unless the scheme has several accents by design.
- Keep saturation below about 80 percent unless the chosen tone is vivid or neon or the temperament is exaggerated.
- On a coloured field, take secondary text from that field's hue rather than generic grey.
- Without a user choice, avoid purple-to-blue gradients, neon on near-black, glows, gradient text, decorative glass, pure black grounds, and the cream, high-contrast serif and terracotta combination. Colours the user chose in this document are never limited by these reminders.
- Each level is about 1.3 times the next, with the headline often two to three times the body.
- Headlines break into two or three lines at most.
- Display tracking sits between -0.01 and -0.03 em, unless the face has its own spacing, such as pixel or condensed retro faces.
- If you add a face beyond those given here, avoid the reflex choices (Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins).
- Use one display voice, one text face and at most one accent face, and emphasise with the same family's italic or bold.
- Keep monospace for code, data and measurements, unless the style is a terminal or early-computer style.
- The opening states the idea at the scale the subject has in life rather than a generic header, unless the layout is information-dense.
- One dominant move per view; for maximalist or sticker-like styles, one visual centre instead.
- Prefer asymmetric balance, unless the chosen layout is centred or the style is built on symmetry.
- Do not nest cards, and do not build the structure from rows of identical icon, heading and text cards, unless the chosen style does so on purpose.
- A grid has as many cells as content; Swiss or Bauhaus styles may use empty cells as part of the composition.
- Images are specific and come from the subject's own material world, unless the style is abstract or surreal.
- Include at least one image with a bold composition, unless the temperament is restrained or gentle.
- Avoid clip art assembled from basic shapes and gradients or blobs standing in for images, unless the chosen style is built from simple shapes or colour fields.
- Avoid generic logo symbols such as lightning bolts, crests, sparkles or random animals, unless the style calls for badges or playful marks.
- Avoid the aphoristic cadence ("Not a tool. A partner.") unless the chosen style or literary voice uses it.
- Keep one register per piece, with a short headline and a short supporting line; the temperament and literary sections of this document set the voice.
- If you can, ask a fresh reviewer who did not see the build to name the three weakest things. Fix exactly those three and stop.
- Motion is one orchestrated moment with a reason (hierarchy, story, feedback or state change), easing out from an already-visible state; playful motion styles may be livelier.
- Theme the parts people forget: selection, focus rings, scrollbars, link underlines and tabular numerals.
- Use one theme per page.

## Do not use

- Fake product screenshots built from rectangles
- Text drawn into images
- Real brands, identifiable people, or imitation of a named living artist in images
- Invented precise data and commercial claims (customers, awards, benchmarks)
- A small, tracked, all-caps eyebrow label above headings
- Decorative section numbers (01 —, 001 · About) unless the order itself is information
- Pagination labels (02 / 06) and version stamps (v2.0, BETA)
- Em or en dashes used as separators in English copy; native punctuation in other languages (such as Chinese ——) is fine
- Middle-dot strips (A · B · C · D)
- Decorative status dots, and crosshairs or grid lines drawn only to look designed
- Rotated vertical side text and decorative word strips
- Pills or tags laid over images, and fake photo credits as decoration
- Rows of coloured blocks with nothing in them
- A thick coloured stripe down one side of a card or callout
- Emoji or Unicode glyphs standing in for icons
- Cards inside cards
- Three or more identical icon + heading + text cards as the main structure
- Empty grid cells left to fill a row
- Gradient text
- Glowing halos and zero-offset coloured rings
- The default purple-to-blue gradient (does not apply to the colours chosen above)
- Cyan or neon on a near-black ground (does not apply to the colours chosen above)
- Frosted glass as decoration
- A pure #000000 ground (does not apply to the colours chosen above)
- The so-called tasteful AI palette: cream or beige ground, high-contrast serif, terracotta, brass or oxblood accent (does not apply to the colours chosen above)
- Reflex display faces: Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins
- Monospace used as a costume for “technical”
- Clip art assembled from basic shapes passed off as illustration
- Gradients, colour blocks or icon tiles standing in for an image
- Prefer asymmetry; centre only manifestos, invitations and certificates
- One dominant move per view

Never, whatever the style:

- Imagery tied to Indigenous religious ritual or restricted knowledge, such as Aboriginal Australian dot painting and sacred designs, Māori tā moko, Native American sand painting and regalia, Huichol nierika; religious paintings such as thangka
- Religious icons used as decoration: icons, Buddhas, deities, scripture. Dunhuang, Byzantine and Thai ornament take only colour, line and pattern, never sacred figures
- Hate and militarist symbols: the swastika and its variants, the Rising Sun rays, the Confederate flag, Norse runes appropriated by extremists
- Political propaganda: party emblems and slogans. Constructivism, socialist realism and Soviet mosaics take only composition and colour
- The personal style of living artists, copyrighted characters and real brands. Name movements, eras, regions and techniques, never people

## Reference images

- `refs/bada-shanren--scene.webp` https://byeskills.com/design/stimuli/img/bada-shanren--scene.webp: Bada Shanren (scene)
- `refs/prof-pharma--scene.webp` https://byeskills.com/design/stimuli/img/prof-pharma--scene.webp: Pharmaceutical (scene)
- `refs/contour-lines--still.webp` https://byeskills.com/design/stimuli/img/contour-lines--still.webp: Topographic contour lines (still)
- `refs/isotype--still.webp` https://byeskills.com/design/stimuli/img/isotype--still.webp: Isotype (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
