# Visual style

## Direction

Early childhood, with a little Naive doodle; Drenched; Rounded; Image-led layout, medium density; Pixel; overall sweet, light.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Sweet** (-1.42): Soft warm light and gentle colour: pinks, creams, pastels and light florals. Highlights are soft and creamy rather than sharp. Rounded, delicate forms and decorative touches such as small flowers or ribbons, used with care. Keep decoration small and occasional so it stays charming.
- **Light** (+1.17): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Childlike** (+1.17): Bright, cheerful light and clear primary or candy colours, with soft shadows. Shadows are soft and short, never dramatic. Big simple shapes, rounded forms, generous scale. Objects can have faces; details stay few. Interactive elements can wobble or bounce slightly.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Early childhood

**How it works.** Use warm cream with soft pastels, peach, mint, butter yellow and lilac, and one deep plum for text so it stays readable. Set a rounded sans in large sizes with short lines. Illustrations are chunky and flat: rounded animals with simple dot eyes, wooden toys, felt and paper textures, few elements per scene. Keep layouts uncluttered, with big tap targets and plenty of space.

**As an accent.** Borrow only one chunky rounded animal in a soft pastel.

**Avoid.** Rainbow everything, crayon fonts, alphabet-block clip art, overexcited cartoon eyes, bright primary overload, stock photos of babies.

Image prompt template (replace {subject}):

`Early-childhood visual style showing {subject}: soft pastel flat illustration with chunky rounded shapes, simple friendly animals, wooden toys and felt textures, peach, mint, butter yellow and lilac on warm cream, gentle uncluttered composition. No text, no logos, no real cartoon characters, no faces of real children.`

### Accent style: Naive doodle

Borrow only this from the accent style: Borrow only a few hand-drawn squiggles or stars near headings.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Drenched.** Paint the whole page in the main colour and build every other element from tints and shades of it: panels slightly lighter or darker, text very deep or very pale in the same hue. A complementary colour may appear in one small place as a spark. The effect is immersive and confident. Avoid: White or grey panels breaking the colour field, low-contrast text in a mid tint, several competing accents.

**Deep.** Use deep colours for large fields, headers or dark modes, with cream or pale text on top. They feel rich and serious. Metallic or light accents can sparkle against them sparingly. Avoid: Deep text on deep grounds, black used instead of a deep colour, too many deep hues at once.

Default mode: dark. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#EFF7F8` | `oklch(0.97 0.009 206)` | 60% |
| Panel | `#DFEAEC` | `oklch(0.929 0.012 210)` | 20% |
| Text | `#0F1D20` | `oklch(0.219 0.02 213)` | — |
| Secondary text | `#5F6C6E` | `oklch(0.521 0.016 208)` | — |
| Accent | `#CC7769` | `oklch(0.659 0.109 30)` | 10% |
| Second accent | `#63959F` | `oklch(0.638 0.055 212)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#004A54` | `oklch(0.375 0.065 210)` | 60% |
| Panel | `#005C68` | `oklch(0.435 0.075 210)` | 20% |
| Text | `#E3F6F9` | `oklch(0.96 0.02 208)` | — |
| Secondary text | `#A4B3B5` | `oklch(0.756 0.017 206)` | — |
| Accent | `#EB9384` | `oklch(0.75 0.11 30)` | 10% |
| Second accent | `#A4D8E2` | `oklch(0.849 0.055 211)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 15.88 | 8.93 |
| ink / panel | 14.07 | 6.89 |
| ink2 / ground | 5.01 | 4.60 |
| accent / ground | 3.02 | 4.29 |
| accent2 / ground | 3.05 | 6.41 |

### Status colours

- Success: `#26652B` / `#7EBE7F`
- Warning: `#734C00` / `#D4A86A`
- Error: `#883835` / `#F39891`
- Info: `#1A588F` / `#77B3F1`

### Chart colours

- Categorical: `#9E4E42` `#BFA14D` `#317A46` `#3AB7CB` `#5164A8` `#CC8BC5`
- Sequential: `#FBE1DC` `#E6BCB4` `#D0988E` `#B97468` `#A25144` `#892B1F` `#690500`
- Diverging: `#782B21` `#A8574A` `#CB968C` `#EEE6E4` `#72B0BC` `#008090` `#00515C`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Rounded.** Use Fredoka for headings and Nunito for text, with ZCOOL KuaiLe for playful Chinese headings and Source Han Sans for body. Rounded type pairs naturally with pill buttons, soft corners and bright colours. Keep weights medium to bold for headings. Avoid: Rounded type in serious legal or financial contexts, very thin weights, mixing with sharp geometric display faces.

- Display: Fredoka
- Body: Nunito
- Chinese pairing: ZCOOL KuaiLe / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Retro display may appear in one supporting role.

Type scale (base 16 px, ratio 1.4):

sm 11.4 · base 16 · lg 22.4 · xl 31.4 · 2xl 43.9 · 3xl 61.5 · 4xl 86.1

## Layout and spacing

**Image-led.** Lead with images in large frames or a grid of a few pieces, and gather text into a small, well-aligned group in a corner or under the images. Captions are short. The layout suits portfolios, products with strong visuals and showcases. Avoid: Tiny unreadable text, too many images of equal size, decoration competing with the images.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 7/10, density 5/10, energy 7/10. Use these values; do not re-derive them.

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

Signature technique: WebGL or three.js scene. Card: https://byeskills.com/design/webgl-3d
Full method for a showcase page: https://byeskills.com/design/showcase-site

Build one 3D scene with three.js or raw WebGL that reacts to scroll or pointer. Cap device pixel ratio at 2, pause when the tab is hidden or the canvas is off screen, dispose resources and provide a designed static fallback if WebGL fails. Avoid: Heavy scenes on phones without simplification, blank heroes when WebGL fails, unrelated 3D props.

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Warm and affectionate. Gentle humour, soft adjectives, no sarcasm.
- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Simple words, short sentences, warmth and a little humour. Speak plainly, never condescend.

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
- Keep saturation below about 80%
- One dominant move per view

Never, whatever the style:

- Imagery tied to Indigenous religious ritual or restricted knowledge, such as Aboriginal Australian dot painting and sacred designs, Māori tā moko, Native American sand painting and regalia, Huichol nierika; religious paintings such as thangka
- Religious icons used as decoration: icons, Buddhas, deities, scripture. Dunhuang, Byzantine and Thai ornament take only colour, line and pattern, never sacred figures
- Hate and militarist symbols: the swastika and its variants, the Rising Sun rays, the Confederate flag, Norse runes appropriated by extremists
- Political propaganda: party emblems and slogans. Constructivism, socialist realism and Soviet mosaics take only composition and colour
- The personal style of living artists, copyrighted characters and real brands. Name movements, eras, regions and techniques, never people

## Reference images

- `refs/naive-doodle--scene.webp` https://byeskills.com/design/stimuli/img/naive-doodle--scene.webp: Naive doodle (scene)
- `refs/soviet-mosaic--scene.webp` https://byeskills.com/design/stimuli/img/soviet-mosaic--scene.webp: Soviet modernist mosaic (scene)
- `refs/prof-early-childhood--still.webp` https://byeskills.com/design/stimuli/img/prof-early-childhood--still.webp: Early childhood (still)
- `refs/photo-tiltshift--still.webp` https://byeskills.com/design/stimuli/img/photo-tiltshift--still.webp: Tilt-shift miniature (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
