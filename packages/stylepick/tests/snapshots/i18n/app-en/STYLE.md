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

Pictures here are made the way this style makes them, in its own medium and by its own technique. A photograph appears only if the style is a photographic one; selling something never justifies a turn toward realism.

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

- The style, accent style and temperament above are the user's brief. Stay in that visual world, and never let it slide toward something more cautious, more businesslike, more lifelike or quieter than chosen.
- Before the first layout, note one line for yourself: the piece, its audience, and the place and light it will be viewed in (a projector in a lit room, a phone on a train, a sheet pinned to a wall).
- Use the three dials above exactly as set; do not pull them toward the middle.
- Hand over the complete piece, with every page, screen, section and picture it needs. Nothing is left as a placeholder, an "etc." or a "more here".
- Contrast follows WCAG and is measured on the colour directly behind the text, not the page ground: body text needs 4.5:1 or more, large text (from 24 px, or from 18.66 px bold) 3:1 or more.
- Text laid over a photograph or illustration goes on a quiet, even area of it or on a scrim in the ground colour, and must still meet the contrast floor where the picture is busiest.
- Neighbouring hierarchy levels must differ in size, weight or colour, in one of these or more; if two levels look identical, they are really a single level.
- Script and handwritten faces never get extra letter-spacing.
- Non-Latin text uses a font designed for its own script, with no character falling back to a missing-glyph box.
- Running text stays at 45-75 characters per line.
- Minimum sizes: around 16 px for screen body text, around 24 pt on slides, and 8 pt as the absolute floor in print.
- Blur the page or squint at it: the main element, then the second, then the groups must still be read in that order.
- Let spacing show what belongs together: close within a group, wide between groups, and a heading sits nearer the text it introduces than the text before it.
- Across several pages, change the layout from page to page so no two neighbours share one, and let a calm page come after each dense one.
- Close a multi-page piece on something concrete, such as a date, a contact or a next step.
- Every picture uses the medium and technique of the chosen style. Photographs belong to photographic styles alone; a commercial project is no reason to drift into stock-like realism.
- The whole piece speaks one visual language: one medium, one kind of light, one colour grade, and for collage a single method of cutting and joining.
- Generated images contain no text. Show no real brands and no people who could be identified, copy no living artist's manner by name, and build no mock product screenshots from rectangles.
- The main picture shows the subject itself, the actual object or activity the piece is about, drawn in the style's own manner and large enough to recognise at 300 px wide. The style's customary scenery may frame the subject but never stands in for it.
- Marks and drawings pass their tests: a logo rests on a single idea and still reads at 48 px wide, and an SVG illustration, used only where the style permits it, passes this document's SVG check.
- Content is real and specific to its audience: actual prices, dates, places and names, with no filler text and no stock placeholder names.
- Leave out hollow marketing words: seamless, unlock, elevate, empower, revolutionise, cutting-edge, next-level, game-changing.
- Precise numbers, awards, benchmarks and customer counts appear only when the user supplied them; any sample data carries a visible "example" label.
- Language: use the one the user names; failing that, the language of the copy they supplied; failing that, the language of their request, even when the subject lies abroad. Do not change language on your own initiative.
- Proofread every string a viewer can see, footers, captions, labels and buttons included.
- Finish the whole piece before judging it: every page, state and picture. Then compare it with this document in a single pass, write down all the faults, repair them in one go, take one more look and stop; a third round only wears the style away.
- During review, test two things: would someone walking past pause for it, and does the actual subject appear, not an anonymous substitute?
- Test also whether the user's style has drifted toward something safer; where it has, put it back.
- When a drawing or line runs across text, shift or resize it; deleting it is not a fix. Any space the change frees gets used again.
- Design every state of each interactive element: error, empty, loading, disabled, focus and pressed.
- An empty or error state tells the user their next step.
- Inputs carry their label above them, and buttons are named for exactly the action they perform.
- Lay screens out in one column that is still legible on the smallest phone the app supports.

### Defaults

Where any of these conflict with the style chosen above, the chosen style wins.

- Pick a single signature element people will remember (an oversized figure, a drawn object, a striking crop, a colour field) and concentrate the boldness in it. For collage or dense styles, the density can serve as that element.
- Between careful and committed, go committed, except when the temperament above is restrained or gentle.
- Pick light or dark by where the piece will be seen; both colour sets and a preferred mode are given above, so take the matching set unchanged.
- Spend colour on big areas (a band, a field, a whole background) instead of scattering small spots, unless scattered colour is what the style is made of.
- Use one accent, with exactly the same value wherever it appears, unless the scheme above was designed with several.
- Saturation stays below roughly 80 %, except for vivid or neon tones or an exaggerated temperament.
- On a coloured field, secondary text takes a lighter or darker shade of that field, never neutral grey.
- If the user chose no colours, stay clear of the machine-made colour clichés in the bans below. Any colour the user chose is exempt from every rule here.
- Sizes step up by a ratio near 1.3, and a headline commonly runs at two to three times body size.
- A headline never runs past three lines, and two is better.
- Set display sizes a little tight (-0.01 to -0.03 em), except faces with built-in spacing such as condensed retro or pixel faces.
- Any face added on top of the given ones must not be Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Playfair Display or Space Grotesk.
- Limit faces to one for display, one for text and no more than one accent; emphasis comes from italic or bold within the family.
- Keep monospace to measurements, data and code, except in terminal or early-computer styles.
- Except in information-dense layouts, the opening shows the idea at its real-life size (a tree at full height, a hand at life size) instead of an all-purpose header.
- One element dominates each view; maximalist and sticker styles get one visual centre instead.
- Balance is asymmetric, unless the style is symmetric or the layout centred.
- Never build the structure from cards nested in cards or from a row of matching cards that each hold an icon, a heading and some text, unless that is the point of the style.
- A grid gets one cell per piece of content and no spare ones; Swiss and Bauhaus styles may keep empty cells deliberately.
- Picture particular things from the subject's physical world (its actual tool, room, plant or machine); abstract and surreal styles are exempt.
- At least one picture is boldly composed (a tight crop, an odd angle, a big scale), except in a restrained or gentle temperament.
- Draw objects so their construction shows, never as a token of basic shapes, gradients or blobs, unless the style is built from flat colour areas or plain geometric forms.
- Stock marks (a lightbulb, a swoosh, interlocking rings, a globe, an upward arrow) stay out of logos, except where the style wants playful marks or badge-like emblems.
- Skip the clipped two-fragment slogan, unless the style's voice is built on it.
- Hold one register throughout: a brief headline, then one brief supporting line.
- The copy-voice and temperament sections above decide the voice.
- Where a second reviewer who took no part in the build is available, have them name the three weakest points; repair those three and finish.
- Motion clarifies navigation and changes of state; in playful motion styles it may also carry character.
- Give the system bars, focus and text selection a designed look.
- Touch targets measure 44 x 44 pt or more, safe areas and the user's system text size are honoured, and navigation sits in one fixed place across all screens.

## Do not use

- Mock product screenshots made of rectangles
- Text drawn into generated images
- Real brands, identifiable people, and copying the manner of a living artist by name
- Made-up exact figures and commercial claims such as customer counts, awards or benchmarks
- Tiny letter-spaced capital labels set above headings
- Decorative section numbers such as "01 —" where order carries no information
- Version stamps such as v2.0 or BETA and page counters such as "02 / 06" used as ornament
- Em and en dashes splitting phrases in English text (other languages keep their own punctuation, such as the Chinese ——)
- Strips of words joined by middle dots
- Purely ornamental status dots, crosshairs and grid lines
- Side text turned vertical, and ornamental strips of words
- Pill-shaped tags over pictures, and invented photo credits used as ornament
- Rows of empty coloured blocks
- Hard offset shadows with no blur
- A heavy coloured bar running down one edge of a callout or card
- Emoji or Unicode symbols used as icons
- Cards nested inside other cards
- A main structure of three or more matching cards, each with an icon, heading and text
- Empty cells left only to fill out a grid row
- Text filled with a gradient
- Glowing halos and coloured rings with no offset
- The stock purple-to-blue gradient (does not apply to the colours chosen above)
- Cyan or neon colours set against near-black (does not apply to the colours chosen above)
- Frosted glass panels used as decoration
- A pure #000000 ground (does not apply to the colours chosen above)
- The fallback "elegant" combination of machine-made work: a cream or beige ground, a high-contrast serif and an accent of oxblood, brass or terracotta (does not apply to the colours chosen above)
- The overused default faces Inter, Roboto, Open Sans, Montserrat, Poppins, Lato, Playfair Display and Space Grotesk
- Monospace type used only to look technical
- Clip art pieced together from basic shapes and presented as illustration
- Icon tiles, colour blocks or gradients in place of a picture
- Balance layouts asymmetrically; reserve centring for certificates, invitations and manifestos.
- Keep colour saturation under about 80 %.
- Give each view one dominant element.

Never, whatever the style:

- Anything drawn from Indigenous ritual or restricted knowledge, and religious paintings: the dot painting and sacred designs of Aboriginal Australia, Huichol nierika, thangka, Māori tā moko, and Native American sacred regalia and sand painting.
- Buddhas, deities, scripture or icons put to decorative use; Thai, Dunhuang and Byzantine ornament can give colour, line and pattern, but their sacred figures stay out.
- Symbols of hate or militarism: the Confederate flag, the swastika in any variant, the rays of the Rising Sun, and Norse runes as extremists use them.
- Party slogans and emblems and other political propaganda; Soviet mosaics, socialist realism and Constructivism may supply colour and composition only.
- Real brands, copyrighted characters and the personal manner of any living artist; refer to techniques, regions, eras and movements, never to people.

## Reference images

- `refs/ukhamba-pottery--scene.webp` https://byeskills.com/design/stimuli/img/ukhamba-pottery--scene.webp: Ukhamba pottery (scene)
- `refs/wireframe--scene.webp` https://byeskills.com/design/stimuli/img/wireframe--scene.webp: Vector wireframe (scene)
- `refs/kintsugi--still.webp` https://byeskills.com/design/stimuli/img/kintsugi--still.webp: Kintsugi (still)
- `refs/lacquer--still.webp` https://byeskills.com/design/stimuli/img/lacquer--still.webp: Lacquer painting (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
