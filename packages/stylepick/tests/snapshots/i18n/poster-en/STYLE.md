# Visual style

## Direction

Song court painting, with a little Arts and Crafts; Curated palette; Old-style serif; Editorial layout, medium density; Sharp; overall nostalgic, restrained.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Nostalgic** (-1.92): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.
- **Restrained** (-1.5): Even, soft light and a narrow range of colour. One accent at most, used sparingly. Textures are subtle and rarely more than one per page. Generous white space, few elements, careful alignment. Remove anything that is only decoration. Motion, if any, is short and quiet.
- **Natural** (-1.42): Daylight or warm practical light. Materials are wood, paper, clay, linen, stone and plants, with their texture visible. Colours come from earth, plants and weather rather than screens. Forms are irregular and asymmetric, like things that grew. Leave edges soft and avoid perfect grids where they feel imposed. Let textures and slight wear show; perfection looks artificial here.
- **Light** (+1.17): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Mature** (-1.17): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Song court painting

**How it works.** Work on a small round fan or square leaf of silk aged to warm brown. Place the subject in one corner or along one diagonal: a bird on a branch, a single flowering stem, a cliff and pine. Outline in fine, even ink, then build mineral colour in thin layers, keeping feathers and petals exact. Fill the remaining half or more with plain misty silk. Edges of the leaf can be slightly worn.

**As an accent.** Borrow only the round fan format with the subject held in one corner.

**Avoid.** Seals and inscriptions, crowded full compositions, bright modern colour, Western shading, white paper.

Image prompt template (replace {subject}):

`Song court album painting of {subject} on aged silk: a round fan or square album leaf, precise fine-brush outline with mineral colour, a one-corner composition, misty empty silk filling the rest, warm brown silk tone. No text, no calligraphy, no seals, no logos, no human faces.`

### Accent style: Arts and Crafts

Borrow only this from the accent style: Borrow only a band of twining leaves in muted green and indigo.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Curated palette.** Use the palette exactly as given: ground, panel, text, main accent and second accent. Do not add colours; derive extra tints only from these five. The palette was chosen by the user, so its character, even if quiet or loud, is intentional. Avoid: Swapping roles casually, adding a sixth colour for convenience, softening a bold palette to look tasteful.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F3ECE6` | `oklch(0.947 0.011 63)` | 60% |
| Panel | `#D7C1AF` | `oklch(0.825 0.035 62)` | 20% |
| Text | `#24170F` | `oklch(0.219 0.026 53)` | — |
| Secondary text | `#70635B` | `oklch(0.51 0.021 54)` | — |
| Accent | `#6B3E26` | `oklch(0.413 0.073 48)` | 10% |
| Second accent | `#B97B3A` | `oklch(0.635 0.112 64)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#1B110C` | `oklch(0.189 0.02 48)` | 60% |
| Panel | `#2A1F19` | `oklch(0.251 0.02 50)` | 20% |
| Text | `#F4E8E3` | `oklch(0.939 0.015 44)` | — |
| Secondary text | `#877F7B` | `oklch(0.602 0.011 49)` | — |
| Accent | `#BE8B71` | `oklch(0.68 0.073 48)` | 10% |
| Second accent | `#C88948` | `oklch(0.681 0.112 65)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 14.90 | 15.46 |
| ink / panel | 10.08 | 13.37 |
| ink2 / ground | 4.95 | 4.73 |
| accent / ground | 7.66 | 6.29 |
| accent2 / ground | 3.01 | 6.30 |

### Status colours

- Success: `#22792C` / `#419547`
- Warning: `#916000` / `#AC7300`
- Error: `#B24743` / `#C95C57`
- Info: `#116CB6` / `#3284D0`

### Chart colours

- Categorical: `#935839` `#AAA965` `#26795F` `#63B0D1` `#66609A` `#CF8DAF`
- Sequential: `#FAE2D7` `#E4BEAC` `#CD9B82` `#B67858` `#9E562D` `#813700` `#592300`
- Diverging: `#6E3616` `#9C6141` `#C29B88` `#EEE6E2` `#81ACBF` `#2B7B9B` `#004F68`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Old-style serif.** Set headings in Newsreader and body text in Literata, with Source Han Serif for Chinese. Body text is comfortable at 17 to 19 px with generous leading. Use italics for emphasis and small optical sizes for captions. It suits reading-heavy pages, culture and heritage. Avoid: Old-style serif as a costume for premium on everything, tight leading, heavy bold for body text.

- Display: Newsreader
- Body: Literata
- Chinese pairing: Source Han Serif SC SemiBold / Source Han Serif SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Pixel may appear in one supporting role.

Type scale (base 16 px, ratio 1.333):

sm 12 · base 16 · lg 21.3 · xl 28.4 · 2xl 37.9 · 3xl 50.5 · 4xl 67.3

## Layout and spacing

**Editorial.** Let the headline take most of the space, set very large, and place the image smaller and slightly off the grid, overlapping the headline or a margin. Use asymmetric columns and generous white space. Body text sits in a narrow column with clear rhythm. Avoid: Breaking the grid everywhere, overlaps that hide text, small headlines that lose the editorial tension.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 8/10, density 5/10, energy 5/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Sharp.** Use zero radius on cards, buttons and inputs, one-pixel borders in the ink colour and no shadows. Separation comes from lines and spacing. The look is precise, editorial and architectural. Focus states use a solid two-pixel outline in the accent, and dividers replace cards wherever grouping by spacing is not enough. Avoid: Mixing in rounded buttons, soft shadows, thick borders.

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

- Warm, storytelling tone. Concrete memories and period-appropriate words, without parody.
- Understated and exact. Short declarative sentences, no superlatives, no exclamation marks.
- Concrete, sensory words: smell, texture, season. Avoid jargon and technical gloss.
- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Composed and knowledgeable. Complete sentences, precise vocabulary, no baby talk or slang.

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
- Judge the piece at thumbnail size: the headline and the image must read at 300 px wide in half a second, so test it at that size before calling it finished.
- Respect platform safe areas: story and reel formats keep key text out of the top and bottom bands where interface elements cover it.
- A video thumbnail carries three to five huge words at high contrast, never a full sentence.
- Print pieces respect bleed and margins, and real content, with its real length of names, dates and places, fits without shrinking below readable size.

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
- Keep one dominant image and one headline; supporting information stays small and grouped.
- Put the date, place and action together where the eye ends its path.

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

- `refs/luminism--scene.webp` https://byeskills.com/design/stimuli/img/luminism--scene.webp: American luminism (scene)
- `refs/isotype--scene.webp` https://byeskills.com/design/stimuli/img/isotype--scene.webp: Isotype (scene)
- `refs/ceramic-blue--still.webp` https://byeskills.com/design/stimuli/img/ceramic-blue--still.webp: Blue-and-white porcelain (still)
- `refs/abomey-applique--still.webp` https://byeskills.com/design/stimuli/img/abomey-applique--still.webp: Abomey appliqué (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
