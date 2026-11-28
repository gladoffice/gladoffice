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

Pictures here are made the way this style makes them, in its own medium and by its own technique. A photograph appears only if the style is a photographic one; selling something never justifies a turn toward realism.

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
- Shrink the design to 300 px wide: headline and picture must read there within half a second.
- For stories and reels, the platform's interface covers a band at the top and one at the bottom; keep key text clear of both.
- Thumbnails for video hold between three and five huge, high-contrast words, and never a whole sentence.
- Every element sits inside the page with its margin, clear of any print bleed; check the bottom edge first. If the real names, dates and places do not fit at a readable size, cut words or resize the picture before anything is clipped or shrunk.
- Leave no large area empty or washed out unless the emptiness has a purpose, and draw no bar, rule or box that has no job.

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
- One headline and one dominant picture; everything else stays small and grouped.
- Where the eye finishes, group the date, the place and the action.
- When one design serves several platforms, keep the headline and the main subject inside the centred square, so a 1:1, 4:5 or 9:16 crop still shows both whole.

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

- `refs/luminism--scene.webp` https://byeskills.com/design/stimuli/img/luminism--scene.webp: American luminism (scene)
- `refs/isotype--scene.webp` https://byeskills.com/design/stimuli/img/isotype--scene.webp: Isotype (scene)
- `refs/ceramic-blue--still.webp` https://byeskills.com/design/stimuli/img/ceramic-blue--still.webp: Blue-and-white porcelain (still)
- `refs/prof-security--still.webp` https://byeskills.com/design/stimuli/img/prof-security--still.webp: Security services (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
