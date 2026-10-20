# Visual style

## Direction

Shibori, with a little Paint-on-glass animation; Curated palette; Brush script; Centred layout, medium density; Neo-brutal; overall natural.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Natural** (-1): Daylight or warm practical light. Materials are wood, paper, clay, linen, stone and plants, with their texture visible. Colours come from earth, plants and weather rather than screens. Forms are irregular and asymmetric, like things that grew. Leave edges soft and avoid perfect grids where they feel imposed. Let textures and slight wear show; perfection looks artificial here.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Shibori

**How it works.** Render the subject as dyed cloth, not as a drawing. Choose one binding method per area: diagonal streaks from wrapping cloth around a pole, a repeating grid of squares from folding and clamping, rows of small rings from stitching and gathering. Edges must feather where dye has seeped. Use only indigo in three or four depths on white, and keep about half the cloth light. Let the subject appear as a resist silhouette.

**As an accent.** Borrow only a pole-wrapped diagonal streak pattern in indigo.

**Avoid.** Rainbow tie-dye spirals, crisp vector edges, more than one hue, printed imitations.

Image prompt template (replace {subject}):

`Shibori indigo-dyed textile showing {subject}: shaped-resist dyeing on white cotton, pole-wrapped diagonal streaks, folded-and-clamped grid, stitched dot rows, soft feathered edges where dye seeps, deep indigo to pale blue. No text, no logos, no faces.`

### Accent style: Paint-on-glass animation

Borrow only this from the accent style: Borrow only one smeared, backlit brushstroke texture behind the content.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Curated palette.** Use the palette exactly as given: ground, panel, text, main accent and second accent. Do not add colours; derive extra tints only from these five. The palette was chosen by the user, so its character, even if quiet or loud, is intentional. Avoid: Swapping roles casually, adding a sixth colour for convenience, softening a bold palette to look tasteful.

Default mode: dark. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F9F4F0` | `oklch(0.97 0.008 61)` | 60% |
| Panel | `#EDE7E0` | `oklch(0.931 0.011 72)` | 20% |
| Text | `#211911` | `oklch(0.221 0.02 67)` | — |
| Secondary text | `#6F6760` | `oklch(0.519 0.015 64)` | — |
| Accent | `#BB7E35` | `oklch(0.642 0.116 68)` | 10% |
| Second accent | `#7690A2` | `oklch(0.64 0.04 238)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#101B25` | `oklch(0.217 0.025 247)` | 60% |
| Panel | `#243746` | `oklch(0.327 0.036 243)` | 20% |
| Text | `#F4EFE5` | `oklch(0.953 0.014 85)` | — |
| Secondary text | `#8A867F` | `oklch(0.621 0.011 82)` | — |
| Accent | `#EDAD66` | `oklch(0.793 0.116 68)` | 10% |
| Second accent | `#88A2B5` | `oklch(0.699 0.04 240)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 15.87 | 15.20 |
| ink / panel | 14.12 | 10.72 |
| ink2 / ground | 5.08 | 4.81 |
| accent / ground | 3.13 | 8.93 |
| accent2 / ground | 3.06 | 6.54 |

### Status colours

- Success: `#298032` / `#419547`
- Warning: `#996600` / `#B27911`
- Error: `#B84D49` / `#D0625D`
- Info: `#1B72BC` / `#3587D3`

### Chart colours

- Categorical: `#935A00` `#90B260` `#007972` `#66ABE9` `#7B559C` `#E28597`
- Sequential: `#F6E5D3` `#DEC2A5` `#C6A078` `#AD7E4B` `#955E12` `#714400` `#4D2D00`
- Diverging: `#663D00` `#9D6210` `#C29D76` `#ECE7E1` `#82A9CE` `#3076B1` `#004A7E`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Brush script.** Set only big headings and one or two key words in Kaushan Script, at least three times the body size and no more than two lines, with Alegreya Sans for text. For Chinese use Ma Shan Zheng or Zhi Mang Xing for display and LXGW WenKai for text. Do not add tracking, outlines or shadows to brush lettering. Avoid: Brush script for body text, mixing it with another display face, borrowing Latin glyphs from a Chinese brush font.

- Display: Kaushan Script
- Body: Alegreya Sans
- Chinese pairing: Ma Shan Zheng或Zhi Mang Xing / LXGW WenKai
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Handwritten may appear in one supporting role.

Type scale (base 16 px, ratio 1.367):

sm 11.7 · base 16 · lg 21.9 · xl 29.9 · 2xl 40.9 · 3xl 55.9 · 4xl 76.4

## Layout and spacing

**Centred.** Centre the headline and a short line of text when the message itself is the design, like a manifesto, an invitation or a launch. Place the image below or as a wide band. Keep line lengths short so centred text stays readable. Avoid: Centring long paragraphs, centring every section on a long page, using centre alignment for forms.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 3/10, density 5/10, energy 6/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Neo-brutal.** Use 3 px dark borders, little or no radius and a hard 4 px offset shadow in the ink colour. Fill blocks with flat saturated colour. Keep the offset direction and size identical everywhere so it reads as a system. Avoid: Blurred shadows, inconsistent offsets, pastel softness that weakens the impact.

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

- Concrete, sensory words: smell, texture, season. Avoid jargon and technical gloss.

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
- `refs/bada-shanren--scene.webp` https://byeskills.com/design/stimuli/img/bada-shanren--scene.webp: Bada Shanren (scene)
- `refs/shibori--still.webp` https://byeskills.com/design/stimuli/img/shibori--still.webp: Shibori (still)
- `refs/sand-animation--still.webp` https://byeskills.com/design/stimuli/img/sand-animation--still.webp: Sand animation (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
