# Visual style

## Direction

Hudson River School, with a little Mid-century modern house; Two inks; Pixel; Dense layout, medium density; Sharp; overall mature, light.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Mature** (-1.58): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.
- **Light** (+1.33): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Realistic** (-1.17): Light behaves physically: one consistent source, believable shadows and reflections. Colours stay close to what the eye sees. Textures and materials read correctly at the size they are shown. Natural perspective and proportions. Crops and viewpoints are ones a camera or an observer could have. Avoid stylised shortcuts such as outlines around everything.
- **Nostalgic** (-1.08): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Hudson River School

**How it works.** Paint in oils with fine, almost invisible brushwork. Put the viewer on a high ledge with a detailed foreground of rocks, a broken tree trunk and ferns, then drop into a wide valley with a winding river and distant mountains. Low light turns the middle distance into golden haze. Fade toward the horizon in at least five steps of atmosphere. The sky takes half the canvas; any figures stay tiny.

**As an accent.** Borrow only the golden atmospheric haze over a distant horizon.

**Avoid.** Flat or stylized forms, thick visible brushstrokes, cold blue daylight, crowds, tight crops without depth.

Image prompt template (replace {subject}):

`Hudson River School landscape of {subject}: vast luminous valley seen from a high rocky ledge, finely detailed foreground rocks and broken tree trunk, glowing golden haze over a distant river and mountains, oil on canvas, fine invisible brushwork. No text, no logos, no faces.`

### Accent style: Mid-century modern house

Borrow only this from the accent style: Borrow only the mustard, olive and walnut palette, or one thin tapered-leg silhouette.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Two inks.** Give the main ink 70 to 85 percent of the printed area, illustrations and headings, and keep the second ink for dates, labels or one chosen object. Where they overlap, multiply them into a darker colour; that overprint is not a new ink. Keep paper visible across the page. Avoid: Using both inks equally, a third colour appearing, body text in a light ink.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#E9E9E5` | `oklch(0.933 0.005 107)` | 60% |
| Panel | `#DCDCD8` | `oklch(0.893 0.005 107)` | 20% |
| Text | `#8F3434` | `oklch(0.455 0.124 23)` | — |
| Secondary text | `#9C524F` | `oklch(0.527 0.099 23)` | — |
| Accent | `#008A4B` | `oklch(0.556 0.14 154)` | 10% |
| Second accent | `#8F3434` | `oklch(0.455 0.124 23)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#0D1610` | `oklch(0.189 0.018 155)` | 60% |
| Panel | `#1A251D` | `oklch(0.251 0.022 153)` | 20% |
| Text | `#E4EEE7` | `oklch(0.94 0.014 156)` | — |
| Secondary text | `#7C837E` | `oklch(0.603 0.011 155)` | — |
| Accent | `#42B16F` | `oklch(0.68 0.141 154)` | 10% |
| Second accent | `#DA7773` | `oklch(0.679 0.124 23)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 6.37 | 15.52 |
| ink / panel | 5.64 | 13.33 |
| ink2 / ground | 4.62 | 4.74 |
| accent / ground | 3.64 | 6.80 |
| accent2 / ground | 6.37 | 6.03 |

Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.000 0.914"/>
    <feFuncG type="table" tableValues="0.541 0.914"/>
    <feFuncB type="table" tableValues="0.294 0.898"/>
  </feComponentTransfer>
</filter></svg>
```

### Status colours

- Success: `#1E7629` / `#419547`
- Warning: `#8E5E00` / `#AC7300`
- Error: `#AE4440` / `#C95C57`
- Info: `#0B69B2` / `#3284D0`

### Chart colours

- Categorical: `#007E44` `#00B8D5` `#515FB8` `#D981C9` `#AA432D` `#C2A21F`
- Sequential: `#D9EEDF` `#AFD1B9` `#85B594` `#5B9970` `#2C7E4D` `#006033` `#004120`
- Diverging: `#00572D` `#00884A` `#7AB48D` `#E3EAE5` `#C591BB` `#A14E93` `#712166`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Pixel.** Use Silkscreen for display and Pixelify Sans for short text at sizes that keep the pixel grid crisp, multiples of the font's design size. For Chinese use Tong Pixel Sans (通格像素黑体) for display and Source Han Sans for body text. Long text stays in a readable sans. Avoid: Smoothing or anti-aliasing pixel fonts, odd sizes that blur the grid, pixel type for long paragraphs.

- Display: Silkscreen
- Body: Pixelify Sans
- Chinese pairing: Tong Pixel Sans 14 Large / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Rounded may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Dense.** Organise content in clear columns, lists and cards with a sidebar or top navigation. Use tight but consistent spacing and strong typographic hierarchy so dense information stays scannable. Images are small and supporting. Use sticky headers for long tables. Avoid: Cramped text without hierarchy, decorative empty space, nested cards inside cards.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 3/10, density 6/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Sharp.** Use zero radius on cards, buttons and inputs, one-pixel borders in the ink colour and no shadows. Separation comes from lines and spacing. The look is precise, editorial and architectural. Focus states use a solid two-pixel outline in the accent, and dividers replace cards wherever grouping by spacing is not enough. Avoid: Mixing in rounded buttons, soft shadows, thick borders.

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
- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Factual and specific. Say exactly what something is and does; no hype.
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

- `refs/hudson-river--scene.webp` https://byeskills.com/design/stimuli/img/hudson-river--scene.webp: Hudson River School (scene)
- `refs/prof-research-lab--scene.webp` https://byeskills.com/design/stimuli/img/prof-research-lab--scene.webp: Research institute (scene)
- `refs/midcentury-modern-house--still.webp` https://byeskills.com/design/stimuli/img/midcentury-modern-house--still.webp: Mid-century modern house (still)
- `refs/gongbi--still.webp` https://byeskills.com/design/stimuli/img/gongbi--still.webp: Gongbi fine brush (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
