# Visual style

## Direction

Beirut vintage signage, with a little Asmara modernist architecture; Three-ink overprint; Retro display; Dense layout, medium density; Neo-brutal; overall light, nostalgic.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Light** (+1.67): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Nostalgic** (-1.5): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.
- **Bold** (+1): High contrast, saturated colour and strong shapes. Light is decisive. Pick two or three strong colours and use them at full strength in large areas. Big type, heavy weights, strong blocks of colour and clear focal points. Commit to one direction. Let one oversized element anchor each view, and keep the rest firmly aligned to it.

## Imagery and illustration

Pictures here are made the way this style makes them, in its own medium and by its own technique. A photograph appears only if the style is a photographic one; selling something never justifies a turn toward realism.

### Beirut vintage signage

**How it works.** Show old street fronts as layered, sun-worn surfaces: pastel stucco in apricot, mint, ochre and faded pink, tall triple-arched windows, wooden shutters, curling iron balconies, and hand-painted shop signs on metal or plaster, their lettering faded to colour bands and border shapes. Let paint flake to show older colours beneath. Light is warm afternoon light with soft shadows. Frame straight-on, like a façade elevation.

**As an accent.** Borrow only a faded painted sign panel with a thin border on pastel stucco.

**Avoid.** Readable lettering or pseudo-Arabic, war ruins as decoration, flags or party symbols, glossy restoration, generic bazaar clichés.

Image prompt template (replace {subject}):

`Beirut vintage signage style showing {subject}: sun-worn pastel stucco façades in apricot, mint and faded pink, triple-arched windows, wooden shutters, curling wrought-iron balconies, hand-painted shop sign panels faded to colour bands and borders, flaking paint, warm afternoon light, straight-on façade view. No text, no readable lettering, no logos, no flags, no faces.`

### Accent style: Asmara modernist architecture

Borrow only this from the accent style: Borrow only a rounded corner with horizontal ribbon bands.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Three-ink overprint.** Assign each ink a role and let overlaps create the extra colours, as risograph and screen printing do. Small registration shifts are welcome. Keep shapes flat and grainy, and leave paper visible. Text sits in the darkest ink or the darkest overprint. Avoid: Smooth digital gradients, more than three inks, perfect registration everywhere, text in fluorescent ink.

Default mode: light. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#FAFAF7` | `oklch(0.984 0.004 106)` | 60% |
| Panel | `#EDEDEA` | `oklch(0.945 0.004 106)` | 20% |
| Text | `#3657A8` | `oklch(0.476 0.136 265)` | — |
| Secondary text | `#5370B2` | `oklch(0.553 0.109 265)` | — |
| Accent | `#FB4BA5` | `oklch(0.686 0.225 353)` | 10% |
| Second accent | `#3657A8` | `oklch(0.476 0.136 265)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#1B1014` | `oklch(0.19 0.02 356)` | 60% |
| Panel | `#2A1E22` | `oklch(0.251 0.02 357)` | 20% |
| Text | `#F4E7EC` | `oklch(0.94 0.016 352)` | — |
| Secondary text | `#877E81` | `oklch(0.602 0.012 355)` | — |
| Accent | `#FB4BA5` | `oklch(0.686 0.225 353)` | 10% |
| Second accent | `#6F95EC` | `oklch(0.68 0.136 265)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 6.51 | 15.47 |
| ink / panel | 5.80 | 13.38 |
| ink2 / ground | 4.64 | 4.71 |
| accent / ground | 3.02 | 5.88 |
| accent2 / ground | 6.51 | 6.35 |

Ink roles: the main ink carries illustration and headings; the second ink only marks dates, notes or one chosen object. Paper always shows; overlaps use multiply.

`#FFE14D`

```html
<svg width="0" height="0" aria-hidden="true"><filter id="bd-ink-map" color-interpolation-filters="sRGB">
  <feColorMatrix type="saturate" values="0"/>
  <feComponentTransfer>
    <feFuncR type="table" tableValues="0.984 0.980"/>
    <feFuncG type="table" tableValues="0.294 0.980"/>
    <feFuncB type="table" tableValues="0.647 0.969"/>
  </feComponentTransfer>
</filter></svg>
```

### Status colours

- Success: `#2D8335` / `#419547`
- Warning: `#9D6800` / `#AC7300`
- Error: `#BC504B` / `#C95C57`
- Info: `#1F75BF` / `#3284D0`

### Chart colours

- Categorical: `#AD3171` `#FB794E` `#866200` `#84B82F` `#007B64` `#00B7DB` `#3261C9` `#C384F5`
- Sequential: `#F9E0E9` `#E3BBCA` `#CC96AB` `#B4728D` `#9B4E71` `#822955` `#64003B`
- Diverging: `#83004F` `#B73B79` `#D789AA` `#EEE5E8` `#56B99F` `#00856C` `#005544`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Retro display.** Use Shrikhand for short, punchy headings and Hanken Grotesk for text, with ZCOOL QingKe HuangYou for Chinese display. Retro faces carry a lot of personality, so use them for one or two headings per view and let a neutral sans do the rest. Avoid: Retro display for long headings or paragraphs, several retro faces together, distorting the letters.

- Display: Shrikhand
- Body: Hanken Grotesk
- Chinese pairing: ZCOOL QingKe HuangYou / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of High-contrast serif may appear in one supporting role.

Type scale (base 16 px, ratio 1.4):

sm 11.4 · base 16 · lg 22.4 · xl 31.4 · 2xl 43.9 · 3xl 61.5 · 4xl 86.1

## Layout and spacing

**Dense.** Organise content in clear columns, lists and cards with a sidebar or top navigation. Use tight but consistent spacing and strong typographic hierarchy so dense information stays scannable. Images are small and supporting. Use sticky headers for long tables. Avoid: Cramped text without hierarchy, decorative empty space, nested cards inside cards.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 4/10, density 6/10, energy 7/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Neo-brutal.** Use 3 px dark borders, little or no radius and a hard 4 px offset shadow in the ink colour. Fill blocks with flat saturated colour. Keep the offset direction and size identical everywhere so it reads as a system. Avoid: Blurred shadows, inconsistent offsets, pastel softness that weakens the impact.

```css
.card { border-radius: var(--bd-radius); border: var(--bd-border); box-shadow: var(--bd-shadow); background: var(--bd-panel); }
button, input { border-radius: var(--bd-radius-control); }
```

## Motion

**Spring.** Let elements and pressed buttons settle with a small springy overshoot, scaling from 0.96 to 1 over about 450 ms. Keep the overshoot subtle. It feels lively and playful without being chaotic. Use the spring for entrances and presses only; hovers stay simple. Avoid: Big bounces, wobbling text, springs on every hover.

- duration: 450ms
- easing: `cubic-bezier(0.34, 1.56, 0.64, 1)`
- enter: opacity, scale(0.96)

Under prefers-reduced-motion, keep only opacity changes; a signature element becomes a designed still frame.

## Copy voice

- Warm, plain and welcoming. Short sentences with an easy rhythm; friendly without exclamation marks everywhere.
- Warm, storytelling tone. Concrete memories and period-appropriate words, without parody.
- Direct and confident. Active verbs, short sentences, no hedging.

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
- Within the first screen, in the style's own vocabulary, a visitor learns what this is and why it matters and sees one main action.
- Each interactive element gets designed states for error, empty, loading, disabled, focus and hover.
- Put each field's label on top of it. Button text states the precise result of pressing it, and at desktop width it never breaks onto a second line.
- On phones the page becomes one clean column.
- Honour prefers-reduced-motion.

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
- Motion is one choreographed moment that serves state, feedback, story or hierarchy, and eases out from something already visible; playful motion styles may move more.
- Give a designed look to the parts people forget: tabular figures in numbers, link underlines, scrollbars, focus rings and text selection.
- Keep one theme per page.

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

- `refs/outback-vernacular--scene.webp` https://byeskills.com/design/stimuli/img/outback-vernacular--scene.webp: Outback vernacular (scene)
- `refs/petrykivka--scene.webp` https://byeskills.com/design/stimuli/img/petrykivka--scene.webp: Petrykivka (scene)
- `refs/italian-riviera--still.webp` https://byeskills.com/design/stimuli/img/italian-riviera--still.webp: Italian Riviera (still)
- `refs/true-view-landscape--still.webp` https://byeskills.com/design/stimuli/img/true-view-landscape--still.webp: True-view landscape (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
