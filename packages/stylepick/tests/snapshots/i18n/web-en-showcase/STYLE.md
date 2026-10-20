# Visual style

## Direction

Deep space, with a little Cyberpunk; Black and white; Condensed display; Editorial layout, medium density; Pill; overall mature, dark.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Mature** (-1.17): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.
- **Dark** (-1): Most of the frame sits in shadow, lit by one source. Darks are never pure black: they carry a little of the ground hue. Highlights are small and precious. Use the dark ground for panels too, separating them by small steps of lightness. The subject is cut out of the dark by light. Empty space is dark too, and text sits on it in light colours with generous spacing. Glow is allowed only on the one light source in a scene.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Deep space

**How it works.** Keep most of the frame deep blue-black, never pure black, and let one nebula or planet carry the colour. Build the nebula in layers: soft dust clouds, darker lanes of gas cutting through, then pinpoint stars of different sizes and slight colour, mostly white with a few amber and blue. Give scale with one small object, a probe or the edge of a distant planet, set against the vast field.

**As an accent.** Borrow only a deep blue-black field scattered with pinpoint stars of different sizes.

**Avoid.** Pure black, identical dots scattered evenly, the default purple-to-blue gradient, lens flares everywhere.

Image prompt template (replace {subject}):

`Deep-space scene of {subject}: deep blue-black field, one layered nebula with dark dust lanes, pinpoint stars of varied size and colour, one small object for vast scale. No text, no logos, no faces.`

### Accent style: Cyberpunk

Borrow only this from the accent style: Borrow only a neon edge light or a wet reflective surface.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Black and white.** Work only in black, white and greys. Separate levels with lightness and with patterns such as halftone dots or hatching, not colour. Photographs and illustrations are monochrome. If the paper is not white, keep the chosen paper colour as the ground and treat it as white. Avoid: A single sneaky colour accent, low-contrast greys that blur hierarchy, sepia toning.

Default mode: dark. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#C9A87A` | `oklch(0.75 0.073 75)` | 60% |
| Panel | `#BC9C6E` | `oklch(0.711 0.073 76)` | 20% |
| Text | `#1E1E1E` | `oklch(0.235 0 0)` | — |
| Secondary text | `#3E3E3E` | `oklch(0.364 0 0)` | — |
| Accent | `#1E1E1E` | `oklch(0.235 0 0)` | 10% |
| Second accent | `#5A5A5A` | `oklch(0.468 0 0)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#161314` | `oklch(0.191 0.005 355)` | 60% |
| Panel | `#242021` | `oklch(0.248 0.006 1)` | 20% |
| Text | `#EFE9EB` | `oklch(0.939 0.007 355)` | — |
| Secondary text | `#848081` | `oklch(0.604 0.005 0)` | — |
| Accent | `#989898` | `oklch(0.68 0 0)` | 10% |
| Second accent | `#989898` | `oklch(0.68 0 0)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 7.44 | 15.41 |
| ink / panel | 6.45 | 13.44 |
| ink2 / ground | 4.77 | 4.74 |
| accent / ground | 7.44 | 6.40 |
| accent2 / ground | 3.08 | 6.40 |

Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.

**Finish: Gradient.** Blend neighbouring colours in large backgrounds or hero shapes, keeping the transition smooth and the hues related. A gradient chosen by the style wins back the default bans on gradients. Three stops are usually enough; add a fine noise layer if banding shows.

### Status colours

- Success: `#004B0E` / `#419547`
- Warning: `#5B3B00` / `#AC7300`
- Error: `#7F151A` / `#C95C57`
- Info: `#004174` / `#3284D0`

### Chart colours

- Categorical: `#935267` `#CF976A` `#627031` `#5EB7A7` `#316F97` `#AD98D5`
- Sequential: `#FAE0E7` `#E4BAC6` `#CD96A6` `#B67287` `#9E4E69` `#85284D` `#660033`
- Diverging: `#6D3046` `#9C5A6F` `#C297A3` `#EEE5E7` `#7FB0A6` `#218373` `#005449`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Condensed display.** Use Big Shoulders Display for headings in tight, large settings and Hanken Grotesk for text, with Source Han Sans Heavy for Chinese, letterspacing slightly tightened. Condensed type packs strong statements into narrow space, ideal for posters and bold headers. Avoid: Condensed body text, very long headings in condensed caps, stretching a regular face instead.

- Display: Big Shoulders Display
- Body: Hanken Grotesk
- Chinese pairing: Source Han Sans SC Heavy（字距收紧） / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of High-contrast serif may appear in one supporting role.

Type scale (base 16 px, ratio 1.4):

sm 11.4 · base 16 · lg 22.4 · xl 31.4 · 2xl 43.9 · 3xl 61.5 · 4xl 86.1

## Layout and spacing

**Editorial.** Let the headline take most of the space, set very large, and place the image smaller and slightly off the grid, overlapping the headline or a margin. Use asymmetric columns and generous white space. Body text sits in a narrow column with clear rhythm. Avoid: Breaking the grid everywhere, overlaps that hide text, small headlines that lose the editorial tension.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 8/10, density 5/10, energy 7/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Pill.** Make buttons, inputs and tags fully rounded and cards about 20 px. Shadows are light. The look is friendly, modern and approachable, pairing well with rounded type and bright colour. Inputs share the pill radius of buttons so a form reads as one family, and focus rings follow the same rounded shape. Avoid: Pill-shaped large containers, sharp-cornered elements next to pills, heavy borders.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Motion

**Showcase.** Spend all the motion on one signature element, such as a generative background, a 3D object or a scroll-driven story, and keep interface motion minimal. Load, scroll and hover belong to one choreography. Under reduced motion, the signature becomes a designed still frame. Avoid: Scattered effects everywhere, motion without a role, ignoring reduced motion.

- duration: 600ms
- easing: `cubic-bezier(0.16, 1, 0.3, 1)`
- enter: one signature element; everything else opacity only

Signature technique: Kinetic typography. Card: https://byeskills.com/design/kinetic-type
Full method for a showcase page: https://byeskills.com/design/showcase-site

Make the headline or key words move: letters assemble, weights shift with variable fonts, words slide into place. Keep the text accessible in the DOM and readable at rest, and limit motion to one moment. Avoid: Animating body text, constant looping motion, text that is unreadable while moving.

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Composed and knowledgeable. Complete sentences, precise vocabulary, no baby talk or slang.
- Short, restrained sentences. No exclamation marks, no emoji. Let one image or line do the talking.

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

- `refs/lunarpunk--scene.webp` https://byeskills.com/design/stimuli/img/lunarpunk--scene.webp: Lunarpunk (scene)
- `refs/armenian-carpet--scene.webp` https://byeskills.com/design/stimuli/img/armenian-carpet--scene.webp: Armenian carpet (scene)
- `refs/space--still.webp` https://byeskills.com/design/stimuli/img/space--still.webp: Deep space (still)
- `refs/persian-carpet--still.webp` https://byeskills.com/design/stimuli/img/persian-carpet--still.webp: Persian carpet (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
