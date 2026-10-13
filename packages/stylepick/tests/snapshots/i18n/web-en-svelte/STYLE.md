# Visual style

## Direction

Blueprint, with a little Patent drawing; Two inks; Pixel; Dense layout, medium density; Glass; overall mature.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Mature** (-1.17): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Blueprint

**How it works.** Draw the subject as a technical drawing: thin, even white lines on deep blue paper, with front, side or plan views and simple axonometric projections. Construction lines, centre lines and dimension lines with arrows are part of the picture. Curves are drawn with compass precision. There is no shading; depth comes from overlapping views and line hierarchy.

**Texture and composition.** Use two or three line weights: heavy for outlines, medium for details, hairline for construction. A faint grid may sit under the drawing. The paper can show slight mottling and fold marks. Arrange several views of the subject on the right, aligned on shared axes, and keep a clear area on the left for text.

**As an accent.** Borrow only a few dimension lines or a faint grid behind one section.

**Avoid.** Readable text or numbers inside the drawing, shading, colour other than white and blue, sloppy freehand lines, decorative grid lines with no drawing on them.

**Code notes.** This style is well suited to SVG: white strokes at two or three fixed widths, no fills, aligned to a grid. Keep each drawing under 60 paths and check it after rendering. Use the deep blue as ground, off-white for text and a monospace face only for measurements and data.

Image prompt template (replace {subject}):

`Technical blueprint of {subject}: thin white line drawing on deep blue paper, construction lines, orthographic and axonometric views, dimension lines without numbers, precise and clean. No text, no letters, no numbers, no logos, no people, no faces.`

### Accent style: Patent drawing

Borrow only this from the accent style: Patent-drawing style: fine black lines, stippled shading, exploded precision, clinical white background.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Two inks.** Give the main ink 70 to 85 percent of the printed area, illustrations and headings, and keep the second ink for dates, labels or one chosen object. Where they overlap, multiply them into a darker colour; that overprint is not a new ink. Keep paper visible across the page. Avoid: Using both inks equally, a third colour appearing, body text in a light ink.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#E9E9E5` | `oklch(0.933 0.005 107)` | 60% |
| Panel | `#DCDCD8` | `oklch(0.893 0.005 107)` | 20% |
| Text | `#242321` | `oklch(0.256 0.004 85)` | — |
| Secondary text | `#62615F` | `oklch(0.493 0.003 85)` | — |
| Accent | `#173AE3` | `oklch(0.466 0.252 266)` | 10% |
| Second accent | `#242321` | `oklch(0.256 0.004 85)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#0F141D` | `oklch(0.191 0.02 262)` | 60% |
| Panel | `#1D222B` | `oklch(0.251 0.019 262)` | 20% |
| Text | `#E6EBF6` | `oklch(0.939 0.016 266)` | — |
| Secondary text | `#7D8189` | `oklch(0.602 0.013 264)` | — |
| Accent | `#6692FF` | `oklch(0.68 0.168 266)` | 10% |
| Second accent | `#999895` | `oklch(0.68 0.005 91)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 12.90 | 15.45 |
| ink / panel | 11.42 | 13.36 |
| ink2 / ground | 5.08 | 4.72 |
| accent / ground | 6.27 | 6.26 |
| accent2 / ground | 12.90 | 6.40 |

Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.090 0.914"/>
    <feFuncG type="table" tableValues="0.227 0.914"/>
    <feFuncB type="table" tableValues="0.890 0.898"/>
  </feComponentTransfer>
</filter></svg>
```

### Status colours

- Success: `#1E7629` / `#419547`
- Warning: `#8E5E00` / `#AC7300`
- Error: `#AE4440` / `#C95C57`
- Info: `#0B69B2` / `#3284D0`

### Chart colours

- Categorical: `#3960C9` `#D97BDE` `#B63231` `#CE9C00` `#007F24` `#00BACA`
- Sequential: `#DEE8FD` `#B8C7E9` `#93A7D5` `#6F88C0` `#4D69AB` `#2D4A96` `#102981`
- Diverging: `#1B3BA1` `#4169D3` `#86A3E5` `#E5E8EF` `#C1A055` `#8F6B00` `#5B4400`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Pixel.** Use Silkscreen for display and Pixelify Sans for short text at sizes that keep the pixel grid crisp, multiples of the font's design size. For Chinese use Tong Pixel Sans (通格像素黑体) for display and Source Han Sans for body text. Long text stays in a readable sans. Avoid: Smoothing or anti-aliasing pixel fonts, odd sizes that blur the grid, pixel type for long paragraphs.

- Display: Silkscreen
- Body: Pixelify Sans
- Chinese pairing: Tong Pixel Sans 14 Large / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Condensed display may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Dense.** Organise content in clear columns, lists and cards with a sidebar or top navigation. Use tight but consistent spacing and strong typographic hierarchy so dense information stays scannable. Images are small and supporting. Use sticky headers for long tables. Avoid: Cramped text without hierarchy, decorative empty space, nested cards inside cards.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 3/10, density 6/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Glass.** Use semi-transparent panels with backdrop blur, a 16 px radius, a one-pixel light border and a soft shadow. Glass needs a colourful or image background behind it to show. Check contrast of text on the blurred background. Avoid: Glass on plain white backgrounds, unreadable text over busy blur, glass on every element.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Motion

**Stop-motion.** Animate with steps(4) timing so movement looks frame by frame, and add a tiny seeded rotation of about one degree on entry. It feels handmade, like paper or clay animation. Keep it to entrances and small accents. Avoid: Smooth tweening that breaks the effect, random rotation on every render, long sequences.

- duration: 400ms
- easing: `steps(4)`
- enter: opacity, rotate(±1deg) seeded

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Composed and knowledgeable. Complete sentences, precise vocabulary, no baby talk or slang.

## Industry conventions

**Independent craftsperson.** Maker convention: process photography of hands and tools, natural materials, handmade marks.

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
- Rotated vertical side text and decorative word strips
- Pills or tags laid over images, and fake photo credits as decoration
- Rows of coloured blocks with nothing in them
- Hard, zero-blur offset shadows
- A thick coloured stripe down one side of a card or callout
- Emoji or Unicode glyphs standing in for icons
- Cards inside cards
- Three or more identical icon + heading + text cards as the main structure
- Empty grid cells left to fill a row
- Gradient text
- Glowing halos and zero-offset coloured rings
- The default purple-to-blue gradient (does not apply to the colours chosen above)
- Cyan or neon on a near-black ground (does not apply to the colours chosen above)
- A pure #000000 ground (does not apply to the colours chosen above)
- The so-called tasteful AI palette: cream or beige ground, high-contrast serif, terracotta, brass or oxblood accent (does not apply to the colours chosen above)
- Reflex display faces: Inter, Roboto, Fraunces, Playfair Display, Cormorant, Instrument Serif, Space Grotesk, DM Sans, Outfit, Plus Jakarta Sans, Syne, Montserrat, Poppins
- Monospace used as a costume for “technical”
- Clip art assembled from basic shapes passed off as illustration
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

- `refs/blueprint--scene.webp` https://byeskills.com/design/stimuli/img/blueprint--scene.webp: Blueprint (scene)
- `refs/oil-classical--scene.webp` https://byeskills.com/design/stimuli/img/oil-classical--scene.webp: Classical glazed oil (scene)
- `refs/swiss--still.webp` https://byeskills.com/design/stimuli/img/swiss--still.webp: Swiss International Style (still)
- `refs/pen-line--still.webp` https://byeskills.com/design/stimuli/img/pen-line--still.webp: Pen line and wash (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
