# Visual style

## Direction

Wu school, with a little Neoclassicism; Curated palette; High-contrast serif; Image-led layout, medium density; Pixel; overall restrained, mature.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Restrained** (-1.83): Even, soft light and a narrow range of colour. One accent at most, used sparingly. Textures are subtle and rarely more than one per page. Generous white space, few elements, careful alignment. Remove anything that is only decoration. Motion, if any, is short and quiet.
- **Mature** (-1.75): Measured light and a sophisticated palette: deep tones, muted accents, nothing candy-bright. Shadows and textures are subtle and well crafted. Classical proportion, steady rhythm and quiet confidence. Detail rewards a second look. Prefer classic typefaces and steady spacing over novelty.
- **Nostalgic** (-1.58): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.
- **Light** (+1.08): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Wu school

**How it works.** Use a tall, narrow hanging-scroll format and stack the scene upward: a garden wall and rocks at the bottom, a pavilion among pines in the middle, soft hills and mist above. Draw in fine, dry, even ink lines; shade rocks with short texture strokes. Tint lightly with pale ochre and blue-green washes, never full colour. Keep the mood calm and orderly, with clear paths of empty paper between the layers.

**As an accent.** Borrow only a tall narrow format with pale ochre and blue-green washes.

**Avoid.** Seals and inscriptions, splashed wet ink, bright saturated colour, dramatic cliffs, crowded detail.

Image prompt template (replace {subject}):

`Wu school painting of {subject} as a tall hanging scroll: a scholar's garden and pine grove, fine dry ink outlines, pale ochre and blue-green washes, quiet pavilions and rocks, layered distance on paper. No text, no calligraphy, no seals, no logos, no human faces.`

### Accent style: Neoclassicism

Borrow only this from the accent style: Borrow only a plain column or plinth in cool, side-lit marble light.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Curated palette.** Use the palette exactly as given: ground, panel, text, main accent and second accent. Do not add colours; derive extra tints only from these five. The palette was chosen by the user, so its character, even if quiet or loud, is intentional. Avoid: Swapping roles casually, adding a sixth colour for convenience, softening a bold palette to look tasteful.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F2F5F4` | `oklch(0.968 0.003 174)` | 60% |
| Panel | `#D5E2DF` | `oklch(0.902 0.014 181)` | 20% |
| Text | `#22302E` | `oklch(0.296 0.019 185)` | — |
| Secondary text | `#636F6D` | `oklch(0.531 0.015 185)` | — |
| Accent | `#5E8F87` | `oklch(0.613 0.054 183)` | 10% |
| Second accent | `#7C8D9D` | `oklch(0.635 0.031 247)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#091715` | `oklch(0.191 0.02 184)` | 60% |
| Panel | `#172522` | `oklch(0.251 0.02 180)` | 20% |
| Text | `#E1EFEC` | `oklch(0.941 0.015 182)` | — |
| Secondary text | `#7A8482` | `oklch(0.604 0.012 183)` | — |
| Accent | `#72A49B` | `oklch(0.681 0.055 182)` | 10% |
| Second accent | `#899BAB` | `oklch(0.681 0.031 245)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 12.51 | 15.51 |
| ink / panel | 10.31 | 13.41 |
| ink2 / ground | 4.76 | 4.76 |
| accent / ground | 3.33 | 6.55 |
| accent2 / ground | 3.11 | 6.41 |

### Status colours

- Success: `#298032` / `#419547`
- Warning: `#956300` / `#AC7300`
- Error: `#B84D49` / `#CD5F5A`
- Info: `#1B72BC` / `#3284D0`

### Chart colours

- Categorical: `#0C796E` `#71ABD9` `#745C93` `#D58D9F` `#8D5D2C` `#9AAE6E`
- Sequential: `#D3EFEA` `#A4D2CA` `#74B6AC` `#3D9B8E` `#007D71` `#005D54` `#003F38`
- Diverging: `#00544B` `#1E8277` `#7FB0A8` `#E1EAE8` `#C397A1` `#9D5A6C` `#6E3043`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**High-contrast serif.** Use Gloock for display at large sizes only and Newsreader for body text, with Source Han Serif Heavy for Chinese headings. The hairlines need size and good contrast to survive, so keep display type big and on calm grounds. Avoid: Didone at small sizes, on busy images or low-contrast grounds, as body text.

- Display: Gloock
- Body: Newsreader
- Chinese pairing: Source Han Serif SC Heavy / Source Han Serif SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Pixel may appear in one supporting role.

Type scale (base 16 px, ratio 1.333):

sm 12 · base 16 · lg 21.3 · xl 28.4 · 2xl 37.9 · 3xl 50.5 · 4xl 67.3

## Layout and spacing

**Image-led.** Lead with images in large frames or a grid of a few pieces, and gather text into a small, well-aligned group in a corner or under the images. Captions are short. The layout suits portfolios, products with strong visuals and showcases. Avoid: Tiny unreadable text, too many images of equal size, decoration competing with the images.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 6/10, density 5/10, energy 5/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Pixel.** Cut corners in steps with clip-path, use 2 px borders and a hard 2 px pixel shadow. Keep sizes on a pixel grid so edges stay crisp. Pair with pixel display type and a limited palette. Avoid: Smooth rounded corners, blurred shadows, sizes that break the grid.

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

- Understated and exact. Short declarative sentences, no superlatives, no exclamation marks.
- Composed and knowledgeable. Complete sentences, precise vocabulary, no baby talk or slang.
- Warm, storytelling tone. Concrete memories and period-appropriate words, without parody.
- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.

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
- `refs/prof-security--still.webp` https://byeskills.com/design/stimuli/img/prof-security--still.webp: Security services (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
