# Visual style

## Direction

Beirut vintage signage, with a little Asmara modernist architecture; Three-ink overprint; Retro display; Dense layout, medium density; Neo-brutal; overall light, nostalgic.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Light** (+1.67): Most of the frame is light: pale grounds, daylight, soft shadows that never go deep. Colours stay clear and fresh rather than heavy. Shadows lean toward the ground hue rather than grey. Plenty of open space around the subject. Separation comes from colour and spacing rather than dark frames or heavy rules. Keep contrast on text strong even though the page is pale.
- **Nostalgic** (-1.5): Warm, slightly faded light, as in old photographs or printed matter. Colours age gently. Avoid pure digital white; let grounds warm slightly. Period details, analog textures such as print grain, paper and patina. Classic proportions. Use period type and ornaments sparingly, as a seasoning.
- **Bold** (+1): High contrast, saturated colour and strong shapes. Light is decisive. Pick two or three strong colours and use them at full strength in large areas. Big type, heavy weights, strong blocks of colour and clear focal points. Commit to one direction. Let one oversized element anchor each view, and keep the rest firmly aligned to it.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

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

- `refs/outback-vernacular--scene.webp` https://byeskills.com/design/stimuli/img/outback-vernacular--scene.webp: Outback vernacular (scene)
- `refs/petrykivka--scene.webp` https://byeskills.com/design/stimuli/img/petrykivka--scene.webp: Petrykivka (scene)
- `refs/italian-riviera--still.webp` https://byeskills.com/design/stimuli/img/italian-riviera--still.webp: Italian Riviera (still)
- `refs/true-view-landscape--still.webp` https://byeskills.com/design/stimuli/img/true-view-landscape--still.webp: True-view landscape (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
