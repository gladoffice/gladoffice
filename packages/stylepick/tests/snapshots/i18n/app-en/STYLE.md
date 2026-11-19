# Visual style

## Direction

Ukhamba pottery, with a little Kintsugi; Monochromatic; Humanist sans; Split layout, medium density; Ink outline; overall mature, dark.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Mature** (-1.83): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.
- **Dark** (-1.58): Most of the frame sits in shadow, lit by one source. Darks are never pure black: they carry a little of the ground hue. Highlights are small and precious. Use the dark ground for panels too, separating them by small steps of lightness. The subject is cut out of the dark by light. Empty space is dark too, and text sits on it in light colours with generous spacing. Glow is allowed only on the one light source in a scene.
- **Nostalgic** (-1.5): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.
- **Restrained** (-1.25): Even, soft light and a narrow range of colour. One accent at most, used sparingly. Textures are subtle and rarely more than one per page. Generous white space, few elements, careful alignment. Remove anything that is only decoration. Motion, if any, is short and quiet.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Ukhamba pottery

**How it works.** Build a round-bellied, narrow-mouthed pot without a foot from clay coils and smooth the joins. Burnish the unfired surface with a smooth stone, then fire and smoke-blacken it to a soft graphite sheen. Decorate only the shoulder: clusters of small raised bumps in triangles or diamonds, or a band of incised chevrons. Leave the lower half plain. Low side light on a plain warm ground picks out the relief.

**As an accent.** Borrow only a band of raised dots on a burnished black surface.

**Avoid.** Glossy glaze, wheel-thrown perfect symmetry, painted colour, altars, offerings or ceremonial scenes around the pot.

Image prompt template (replace {subject}):

`Ukhamba pottery showing {subject}: round coil-built clay pot burnished before firing and smoke-blackened to a soft graphite sheen, raised dot clusters or incised chevron bands around the shoulder, low side light on a plain warm ground. No text, no logos, no people, no altars, no offerings, no ritual scenes.`

### Accent style: Kintsugi

Borrow only this from the accent style: Borrow only one thin, irregular gold seam crossing a dark matte surface.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Monochromatic.** Pick one hue and derive every colour from it: a pale tint for the ground, a mid step for panels, a deep shade for text and a saturated step for emphasis. Neutrals carry a trace of the same hue. Hierarchy comes from lightness, so check that each step is clearly distinct. Avoid: Steps too close to tell apart, introducing an unrelated hue for warnings without need, flat grey neutrals that break the family.

**Pastel.** Use pastel tints for grounds, panels and illustration fills, and keep text in a deep shade of the same family so it reads. Accents can be one step more saturated than the rest. Pastels feel soft and friendly; let white space and rounded shapes support that. Avoid: Pastel text on pastel grounds, mixing pastels with harsh neon, washed-out greys that look dirty.

Default mode: dark. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F2F7FD` | `oklch(0.974 0.01 253)` | 60% |
| Panel | `#E3EAF3` | `oklch(0.934 0.014 255)` | 20% |
| Text | `#141B24` | `oklch(0.219 0.021 255)` | — |
| Secondary text | `#636A73` | `oklch(0.521 0.017 255)` | — |
| Accent | `#858DB0` | `oklch(0.649 0.053 275)` | 10% |
| Second accent | `#868DAD` | `oklch(0.649 0.048 275)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#11131D` | `oklch(0.19 0.021 276)` | 60% |
| Panel | `#1F212B` | `oklch(0.25 0.019 276)` | 20% |
| Text | `#E8EBF6` | `oklch(0.941 0.015 274)` | — |
| Secondary text | `#7F8189` | `oklch(0.604 0.012 275)` | — |
| Accent | `#8E96BA` | `oklch(0.679 0.054 275)` | 10% |
| Second accent | `#8F96B7` | `oklch(0.679 0.049 276)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 16.09 | 15.55 |
| ink / panel | 14.30 | 13.46 |
| ink2 / ground | 5.08 | 4.76 |
| accent / ground | 3.03 | 6.36 |
| accent2 / ground | 3.03 | 6.36 |

### Status colours

- Success: `#447B46` / `#76AF77`
- Warning: `#946823` / `#C39553`
- Error: `#A85B56` / `#D6857F`
- Info: `#3D72A6` / `#6DA3DA`

### Chart colours

- Categorical: `#5A649D` `#C88FBB` `#955545` `#B6A461` `#397851` `#5AB3C8`
- Sequential: `#E2E7FD` `#BDC6E9` `#9AA5D4` `#7985C0` `#5965AB` `#3D4696` `#242480`
- Diverging: `#3A4278` `#626DA6` `#9AA3C7` `#E6E7EF` `#AFA57E` `#82712D` `#564600`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Humanist sans.** Use Alegreya Sans for headings and Source Sans 3 for text, with Source Han Sans for Chinese. It reads naturally at small sizes and feels friendly without being childish. Use medium weights for headings and keep line length comfortable. Avoid: Condensed or extreme weights, setting long text in all caps, pairing with another humanist face.

- Display: Alegreya Sans
- Body: Source Sans 3
- Chinese pairing: Source Han Sans SC Medium / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Condensed display may appear in one supporting role.

Type scale (base 16 px, ratio 1.3):

sm 12.3 · base 16 · lg 20.8 · xl 27 · 2xl 35.2 · 3xl 45.7 · 4xl 59.4

## Layout and spacing

**Split.** Divide the view into two columns with text on one side and the image on the other, aligned to a shared baseline or top. The split can alternate between sections, but never more than twice in a row. On phones the columns stack with the image first or second consistently. Avoid: Fifty-fifty splits with no hierarchy, three split sections in a row, images squeezed into a narrow column.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 4/10, density 5/10, energy 4/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Ink outline.** Outline cards, buttons and inputs with a dark border of 2 to 3 px and a radius around 6 px. No shadows. The outline gives a printed, illustrated feel and works with flat colour fills. Avoid: Thin grey borders that look weak, mixing outlined and borderless components, adding shadows.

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
- Short, restrained sentences. No exclamation marks, no emoji. Let one image or line do the talking.
- Warm, storytelling tone. Concrete memories and period-appropriate words, without parody.
- Understated and exact. Short declarative sentences, no superlatives, no exclamation marks.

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
- Frosted glass as decoration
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

- `refs/ukhamba-pottery--scene.webp` https://byeskills.com/design/stimuli/img/ukhamba-pottery--scene.webp: Ukhamba pottery (scene)
- `refs/wireframe--scene.webp` https://byeskills.com/design/stimuli/img/wireframe--scene.webp: Vector wireframe (scene)
- `refs/kintsugi--still.webp` https://byeskills.com/design/stimuli/img/kintsugi--still.webp: Kintsugi (still)
- `refs/lacquer--still.webp` https://byeskills.com/design/stimuli/img/lacquer--still.webp: Lacquer painting (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
