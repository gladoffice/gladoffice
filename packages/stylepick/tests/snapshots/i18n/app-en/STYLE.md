# Visual style

## Direction

Atomic age, with a little Long-shadow flat; From the illustration; Condensed display; Full bleed layout, medium density; Pixel; overall light, sweet.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Light** (+1.25): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Sweet** (-1.08): Soft warm light and gentle colour: pinks, creams, pastels and light florals. Highlights are soft and creamy rather than sharp. Rounded, delicate forms and decorative touches such as small flowers or ribbons, used with care. Keep decoration small and occasional so it stays charming.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Atomic age

**How it works.** Stylise objects with the forward-leaning optimism of 1950s graphics: tapered legs, boomerang curves, kidney shapes and asymmetric ovals. Decorate the background with starbursts, atom orbits and scattered dots. Colours are turquoise, tangerine, mustard and charcoal on a warm cream ground, flat with occasional textured screen-print grain. Furniture-like objects stand on thin splayed legs, and even a teapot or a house can take that stance.

**Texture and composition.** Shapes float and tilt as if in motion. Scatter small starbursts and boomerangs across the background, but keep them to a sparse rhythm. Objects are simplified and slightly angular, with thin black legs or details. Leave a cream area on the left with one boomerang shape behind the text. A slight print texture and offset adds period charm. Repeat a few motif shapes at several sizes rather than inventing new ones for every gap.

**As an accent.** Borrow only a scattered starburst motif or one boomerang shape.

**Avoid.** Real brands or period advertisements, gradients, photographic realism, neon colour, overcrowded starbursts.

**Code notes.** Suits SVG: flat fills, a few boomerang and starburst motifs reused, thin charcoal strokes, under 50 shapes, rendered and checked. Pair with a period-flavoured display face and rounded asymmetric shapes for panels.

Image prompt template (replace {subject}):

`1950s atomic-age illustration of {subject}: boomerangs, starbursts and kidney shapes, turquoise, tangerine and mustard on warm cream, flat shapes with slight screen-print texture, tapered legs and forward-leaning optimism. No text, no logos, no people, no faces.`

### Accent style: Long-shadow flat

Borrow only this from the accent style: Borrow only the 45-degree long shadow on one flat icon.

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

**From the illustration.** Use the illustration's own colours: the largest low-chroma area becomes the ground, its deepest tone becomes text, and its most saturated colour becomes the accent. The page then looks like it belongs with the image. Re-check contrast after sampling and adjust lightness, not hue, where needed. Avoid: Adding colours that do not appear in the image, using the most saturated colour as a full background, sampling noise or texture colours.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F2EDE4` | `oklch(0.948 0.013 82)` | 60% |
| Panel | `#E5E0D7` | `oklch(0.908 0.013 82)` | 20% |
| Text | `#1E1C1A` | `oklch(0.228 0.005 68)` | — |
| Secondary text | `#696765` | `oklch(0.515 0.004 68)` | — |
| Accent | `#6B3FA0` | `oklch(0.469 0.152 302)` | 10% |
| Second accent | `#3F8F4A` | `oklch(0.583 0.129 146)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#15121B` | `oklch(0.19 0.019 300)` | 60% |
| Panel | `#231F2A` | `oklch(0.249 0.021 301)` | 20% |
| Text | `#EDE9F4` | `oklch(0.94 0.015 303)` | — |
| Secondary text | `#827F87` | `oklch(0.602 0.012 303)` | — |
| Accent | `#AA7FE6` | `oklch(0.68 0.152 302)` | 10% |
| Second accent | `#5EAD67` | `oklch(0.679 0.128 146)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 14.57 | 15.48 |
| ink / panel | 12.92 | 13.50 |
| ink2 / ground | 4.83 | 4.70 |
| accent / ground | 6.33 | 6.07 |
| accent2 / ground | 3.44 | 6.74 |

### Status colours

- Success: `#22792C` / `#419547`
- Warning: `#916000` / `#AC7300`
- Error: `#B24743` / `#C95C57`
- Info: `#116CB6` / `#3284D0`

### Chart colours

- Categorical: `#7A4EB1` `#F0789E` `#995600` `#96B335` `#007A6D` `#33AEFB`
- Sequential: `#EBE4F9` `#CDC0E3` `#AF9ECD` `#937CB7` `#785BA1` `#5E3A8A` `#451473`
- Diverging: `#582A8A` `#8357BA` `#AF97D5` `#E9E6EE` `#9BAE6C` `#657D00` `#404F00`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Condensed display.** Use Big Shoulders Display for headings in tight, large settings and Hanken Grotesk for text, with Source Han Sans Heavy for Chinese, letterspacing slightly tightened. Condensed type packs strong statements into narrow space, ideal for posters and bold headers. Avoid: Condensed body text, very long headings in condensed caps, stretching a regular face instead.

- Display: Big Shoulders Display
- Body: Hanken Grotesk
- Chinese pairing: Source Han Sans SC Heavy（字距收紧） / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Handwritten may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Full bleed.** Let the image cover the whole view and place text in the calm 40 percent, usually on the left. If the area behind the text is busy, add a scrim of the ground colour at 35 to 70 percent opacity. Keep text compact so the image breathes. Avoid: Text over the busiest part of an image, heavy dark overlays that kill the picture, several text blocks scattered over it.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 6/10, density 5/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Pixel.** Cut corners in steps with clip-path, use 2 px borders and a hard 2 px pixel shadow. Keep sizes on a pixel grid so edges stay crisp. Pair with pixel display type and a limited palette. Avoid: Smooth rounded corners, blurred shadows, sizes that break the grid.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Motion

**Calm.** Fade elements in and out with opacity alone, over about 200 ms with an ease-out curve. No movement, scaling or bounce. Calm motion respects attention and suits reading-heavy and serious interfaces. State changes such as an opened panel still fade, so people can see what changed, but nothing travels across the screen. Avoid: Slides, bounces, parallax, motion that delays reading.

- duration: 200ms
- easing: `ease-out`
- enter: opacity

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Warm and affectionate. Gentle humour, soft adjectives, no sarcasm.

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
- Every interactive element has its full set of states: pressed, focus, disabled, loading, empty and error, each one designed rather than left to defaults, with error and empty states that say what to do next.
- Labels sit above their inputs, and every button names exactly what it does, such as Save changes rather than Submit.
- Screens use one clean column that stays readable on the smallest supported phone.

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
- Motion explains state changes and navigation; playful motion styles may add personality to entrances and presses.
- Theme the parts people forget: selection, focus and system bars.
- Make touch targets at least 44 by 44 points, respect safe areas and system text sizes, and keep navigation in the same place on every screen.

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
- Gradients, colour blocks or icon tiles standing in for an image
- Prefer asymmetry; centre only manifestos, invitations and certificates
- Keep saturation below about 80%
- One dominant move per view

Never, whatever the style:

- Imagery tied to Indigenous religious ritual or restricted knowledge, such as Aboriginal Australian dot painting and sacred designs, Māori tā moko, Native American sand painting and regalia, Huichol nierika; religious paintings such as thangka
- Religious icons used as decoration: icons, Buddhas, deities, scripture. Dunhuang, Byzantine and Thai ornament take only colour, line and pattern, never sacred figures
- Hate and militarist symbols: the swastika and its variants, the Rising Sun rays, the Confederate flag, Norse runes appropriated by extremists
- Political propaganda: party emblems and slogans. Constructivism, socialist realism and Soviet mosaics take only composition and colour
- The personal style of living artists, copyrighted characters and real brands. Name movements, eras, regions and techniques, never people

## Reference images

- `refs/soft-3d--scene.webp` https://byeskills.com/design/stimuli/img/soft-3d--scene.webp: Soft 3D (scene)
- `refs/persian-miniature--scene.webp` https://byeskills.com/design/stimuli/img/persian-miniature--scene.webp: Persian miniature (scene)
- `refs/atomic--still.webp` https://byeskills.com/design/stimuli/img/atomic--still.webp: Atomic age (still)
- `refs/kidcore--still.webp` https://byeskills.com/design/stimuli/img/kidcore--still.webp: Kidcore (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
