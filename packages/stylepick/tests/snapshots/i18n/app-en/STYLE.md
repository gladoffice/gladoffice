# Visual style

## Direction

Ndebele-inspired painting, with a little African wax print; From the illustration; Retro display; Full bleed layout, medium density; Sketchy; overall light, distorted.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Light** (+1.25): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Distorted** (+1): Light and colour may be expressive rather than physical: a green sky, a red shadow. Consistency within the picture matters more than accuracy. Pick one kind of distortion and apply it consistently across the page. Proportions stretch, perspective tilts, shapes break into planes. Keep the subject recognisable even when it is bent. Keep text undistorted and readable even when images bend.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Ndebele-inspired painting

**How it works.** Treat the image as a painted wall with a white ground. Divide it with thick black outlines into geometric fields: steps, chevrons, nested rectangles and simplified architectural shapes such as gables and stairs. Fill each field with one flat bright colour, yellow, red, blue, green or pink, and keep white bands between groups. Paint the lines by hand, straight but with a slight wobble. Arrange everything in mirror symmetry around a central doorway or vertical axis.

**As an accent.** Borrow only one band of stepped black-outlined shapes in flat bright colour.

**Avoid.** Gradients or shading, figures in traditional dress, beadwork pasted onto people, safari or tribal stereotypes.

Image prompt template (replace {subject}):

`Ndebele-inspired painted wall with {subject} as the theme: thick hand-painted black outlines dividing a white wall into stepped and chevron geometric fields, flat bright yellow, red, blue and green fills, mirror symmetry around a doorway axis, slight wobble in the straight edges. No text, no logos, no people.`

### Accent style: African wax print

Borrow only this from the accent style: Borrow only one large repeating motif in two contrasting colours.

Do not draw illustrations in SVG; use raster images in the chosen style.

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
| Accent | `#B8432F` | `oklch(0.542 0.155 32)` | 10% |
| Second accent | `#AF8100` | `oklch(0.632 0.13 83)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#1C110E` | `oklch(0.191 0.02 36)` | 60% |
| Panel | `#2B1E1C` | `oklch(0.25 0.021 29)` | 20% |
| Text | `#F5E8E5` | `oklch(0.94 0.015 33)` | — |
| Secondary text | `#887F7D` | `oklch(0.604 0.011 33)` | — |
| Accent | `#E86E58` | `oklch(0.679 0.156 32)` | 10% |
| Second accent | `#BE9022` | `oklch(0.68 0.13 84)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 14.57 | 15.46 |
| ink / panel | 12.92 | 13.45 |
| ink2 / ground | 4.83 | 4.74 |
| accent / ground | 4.64 | 5.99 |
| accent2 / ground | 3.02 | 6.34 |

### Status colours

- Success: `#22792C` / `#419547`
- Warning: `#916000` / `#AC7300`
- Error: `#B24743` / `#C95C57`
- Info: `#116CB6` / `#3284D0`

### Chart colours

- Categorical: `#B13C28` `#C6A000` `#007E3F` `#00B9D2` `#4B5EC1` `#DC7DCF`
- Sequential: `#FBE1DC` `#E6BCB3` `#D0988C` `#B97467` `#A15142` `#892C1C` `#670C00`
- Diverging: `#871300` `#BB4631` `#D98F80` `#EEE6E4` `#55B4C7` `#008092` `#00515D`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Retro display.** Use Shrikhand for short, punchy headings and Hanken Grotesk for text, with ZCOOL QingKe HuangYou for Chinese display. Retro faces carry a lot of personality, so use them for one or two headings per view and let a neutral sans do the rest. Avoid: Retro display for long headings or paragraphs, several retro faces together, distorting the letters.

- Display: Shrikhand
- Body: Hanken Grotesk
- Chinese pairing: ZCOOL QingKe HuangYou / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of High-contrast serif may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Full bleed.** Let the image cover the whole view and place text in the calm 40 percent, usually on the left. If the area behind the text is busy, add a scrim of the ground colour at 35 to 70 percent opacity. Keep text compact so the image breathes. Avoid: Text over the busiest part of an image, heavy dark overlays that kill the picture, several text blocks scattered over it.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 6/10, density 5/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Sketchy.** Draw component borders with a hand-drawn line (for example rough.js with a fixed seed so it does not change on every load) and add a light paper texture. Keep text and inputs perfectly readable inside the sketchy frames. This is a component style, not SVG illustration. Avoid: Re-randomising the sketch on every render, sketchy text, very rough lines that look broken.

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
- Playful or strange word choices, unexpected metaphors, sentences that change rhythm. Keep meaning clear.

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

- `refs/casual-game--scene.webp` https://byeskills.com/design/stimuli/img/casual-game--scene.webp: Casual mobile game (scene)
- `refs/ink-blot--scene.webp` https://byeskills.com/design/stimuli/img/ink-blot--scene.webp: Symmetrical ink blot (scene)
- `refs/ndebele--still.webp` https://byeskills.com/design/stimuli/img/ndebele--still.webp: Ndebele-inspired painting (still)
- `refs/hand-painted-3d-game--still.webp` https://byeskills.com/design/stimuli/img/hand-painted-3d-game--still.webp: Hand-painted 3D game art (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
