# Visual style

## Direction

Soft 3D, with a little Voxel; Three-ink overprint; Slab serif; Editorial layout, medium density; Ink outline; overall artificial, light.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Artificial** (+1.5): Controlled light: studio, screen glow or neon. Surfaces are smooth, coated or printed, and colours can be synthetic and saturated. Reflections and sheen are allowed where materials justify them. Grids, repetition and exact alignment. Shapes are geometric and edges crisp; patterns repeat cleanly. Use clean alignment and consistent spacing so the made quality shows.
- **Light** (+1.33): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Childlike** (+1.33): Bright, cheerful light and clear primary or candy colours, with soft shadows. Shadows are soft and short, never dramatic. Big simple shapes, rounded forms, generous scale. Objects can have faces; details stay few. Interactive elements can wobble or bounce slightly.
- **Sweet** (-1.33): Soft warm light and gentle colour: pinks, creams, pastels and light florals. Highlights are soft and creamy rather than sharp. Rounded, delicate forms and decorative touches such as small flowers or ribbons, used with care. Keep decoration small and occasional so it stays charming.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Soft 3D

**How it works.** Model every object as a soft 3D form with rounded, slightly inflated volumes and generous bevels, as if made of matte clay or soft plastic. Colours are pastel and uniform, with no texture maps. Lighting is soft global illumination with gentle ambient occlusion where objects meet the ground, so everything feels light and touchable. Give each object one or two colours at most and keep proportions short and chubby, so the scene reads as a set of toys.

**Texture and composition.** Surfaces are smooth and matte with a faint sheen at most. Place objects on a simple seamless ground in a pale tint of the palette. Simplify shapes like toys: a chunky teapot, a cushion-like roof. Keep the camera slightly above the scene with a long lens so perspective is gentle. Leave the left of the frame as empty pastel ground for text.

**As an accent.** Borrow only one small soft-3D object as a spot illustration.

**Avoid.** Mirror chrome, hard reflections, mascot faces on objects, realistic materials, dark dramatic lighting, cluttered scenes.

**Code notes.** Images must be generated rasters (or real 3D renders); do not fake volume with CSS. Use a pale pastel ground, deep violet-grey text, rounded type and pill-shaped components with soft, short shadows.

Image prompt template (replace {subject}):

`Soft 3D render of {subject} with rounded inflated forms, matte clay-like materials, pastel colours, soft global illumination and gentle ambient occlusion, toy-like charm, seamless pale background. No text, no logos, no people, no faces.`

### Accent style: Voxel

Borrow only this from the accent style: Borrow only one small voxel object or a stepped cube border.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Three-ink overprint.** Assign each ink a role and let overlaps create the extra colours, as risograph and screen printing do. Small registration shifts are welcome. Keep shapes flat and grainy, and leave paper visible. Text sits in the darkest ink or the darkest overprint. Avoid: Smooth digital gradients, more than three inks, perfect registration everywhere, text in fluorescent ink.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#FAFAF7` | `oklch(0.984 0.004 106)` | 60% |
| Panel | `#EDEDEA` | `oklch(0.945 0.004 106)` | 20% |
| Text | `#231F20` | `oklch(0.244 0.006 1)` | — |
| Secondary text | `#716D6E` | `oklch(0.539 0.005 0)` | — |
| Accent | `#009AD4` | `oklch(0.647 0.136 234)` | 10% |
| Second accent | `#EC008C` | `oklch(0.616 0.253 355)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#0B151B` | `oklch(0.189 0.019 235)` | 60% |
| Panel | `#18232A` | `oklch(0.249 0.02 237)` | 20% |
| Text | `#E2EDF4` | `oklch(0.94 0.015 235)` | — |
| Secondary text | `#7A8287` | `oklch(0.602 0.012 235)` | — |
| Accent | `#1FA4DF` | `oklch(0.679 0.136 235)` | 10% |
| Second accent | `#FF3E9F` | `oklch(0.68 0.239 355)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 15.59 | 15.52 |
| ink / panel | 13.90 | 13.45 |
| ink2 / ground | 4.88 | 4.72 |
| accent / ground | 3.06 | 6.54 |
| accent2 / ground | 4.06 | 5.66 |

Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.

`#FFF200`, `#231F20`

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.000 0.980"/>
    <feFuncG type="table" tableValues="0.604 0.980"/>
    <feFuncB type="table" tableValues="0.831 0.969"/>
  </feComponentTransfer>
</filter></svg>
```

### Status colours

- Success: `#2D8335` / `#419547`
- Warning: `#9D6800` / `#AC7300`
- Error: `#BC504B` / `#C95C57`
- Info: `#1F75BF` / `#3284D0`

### Chart colours

- Categorical: `#00729E` `#939AF8` `#8E4994` `#EC7E92` `#A05000` `#BAA52B` `#2B7C31` `#00BDB5`
- Sequential: `#D5ECF9` `#A8CDE3` `#7CAFCD` `#4D92B8` `#0575A1` `#00577A` `#003A53`
- Diverging: `#004E6E` `#007BAA` `#70ADD0` `#E2E9EE` `#CD9773` `#AC5704` `#6F3600`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Slab serif.** Set headings in Zilla Slab and body text in Source Sans 3, with Source Han Serif Bold for Chinese headings. Slabs feel sturdy, honest and a little industrial or retro. Use bold weights for headings and let the serifs carry the character. Avoid: Slab for long body text, very light slab weights, combining with another serif.

- Display: Zilla Slab
- Body: Source Sans 3
- Chinese pairing: Source Han Serif SC Bold / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Pixel may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Editorial.** Let the headline take most of the space, set very large, and place the image smaller and slightly off the grid, overlapping the headline or a margin. Use asymmetric columns and generous white space. Body text sits in a narrow column with clear rhythm. Avoid: Breaking the grid everywhere, overlaps that hide text, small headlines that lose the editorial tension.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 8/10, density 5/10, energy 6/10. Use these values; do not re-derive them.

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

- Precise and modern. Specific nouns, numbers where they are true, no folksy warmth.
- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Simple words, short sentences, warmth and a little humour. Speak plainly, never condescend.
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

- `refs/soft-3d--scene.webp` https://byeskills.com/design/stimuli/img/soft-3d--scene.webp: Soft 3D (scene)
- `refs/dymkovo--scene.webp` https://byeskills.com/design/stimuli/img/dymkovo--scene.webp: Dymkovo clay toys (scene)
- `refs/casual-game--still.webp` https://byeskills.com/design/stimuli/img/casual-game--still.webp: Casual mobile game (still)
- `refs/photo-tiltshift--still.webp` https://byeskills.com/design/stimuli/img/photo-tiltshift--still.webp: Tilt-shift miniature (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
