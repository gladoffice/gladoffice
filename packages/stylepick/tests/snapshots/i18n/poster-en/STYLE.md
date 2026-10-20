# Visual style

## Direction

Esports, with a little Synthwave; Curated palette; Grotesque sans; Editorial layout, medium density; Sketchy; overall artificial, exaggerated.

The user chose this style themselves. Do not pick a different visual world, and do not rewrite it toward your own taste.

## Temperament

- **Artificial** (+1.5): Controlled light: studio, screen glow or neon. Surfaces are smooth, coated or printed, and colours can be synthetic and saturated. Reflections and sheen are allowed where materials justify them. Grids, repetition and exact alignment. Shapes are geometric and edges crisp; patterns repeat cleanly. Use clean alignment and consistent spacing so the made quality shows.
- **Exaggerated** (+1.5): Strong contrast, saturated colour, dramatic light. Effects are visible and proud. Repeat the boldest gesture once or twice so it reads as a system. Oversized elements, extreme crops and scale jumps. Fill the frame and push the hierarchy hard. Keep body text calm so the drama stays readable.
- **Bold** (+1.5): High contrast, saturated colour and strong shapes. Light is decisive. Pick two or three strong colours and use them at full strength in large areas. Big type, heavy weights, strong blocks of colour and clear focal points. Commit to one direction. Let one oversized element anchor each view, and keep the rest firmly aligned to it.
- **Dark** (-1.33): Most of the frame sits in shadow, lit by one source. Darks are never pure black: they carry a little of the ground hue. Highlights are small and precious. Use the dark ground for panels too, separating them by small steps of lightness. The subject is cut out of the dark by light. Empty space is dark too, and text sits on it in light colours with generous spacing. Glow is allowed only on the one light source in a scene.
- **Futuristic** (+1.33): Clean, cool or luminous light: glowing edges, glass, light sources inside objects. Use cool neutrals with one luminous accent, and let light come from objects and edges rather than from above. Precise geometry, sleek forms and generous space. Interfaces and structures look engineered. Motion can be precise and fast, with exact easing, and interfaces show clear states.
- **Distorted** (+1.17): Light and colour may be expressive rather than physical: a green sky, a red shadow. Consistency within the picture matters more than accuracy. Pick one kind of distortion and apply it consistently across the page. Proportions stretch, perspective tilts, shapes break into planes. Keep the subject recognisable even when it is bent. Keep text undistorted and readable even when images bend.

## Imagery and illustration

Images must use the chosen style’s medium and technique. Use photographs only when the style itself is photography; do not drift toward realistic, corporate imagery because the project is commercial.

### Esports

**How it works.** Use black and graphite grounds with white type and the two team colours, one of them bright enough to read as neon. Set headings in a heavy condensed sans, uppercase and tightly spaced; scores and stats in tabular figures. Build layouts on sharp diagonals and cut corners. Imagery is arena light, stage haze and players' hands on gear. Glow is allowed on accents and live states only.

**As an accent.** Borrow only one cut-corner diagonal shape in a team colour.

**Avoid.** Cyan neon on black by default, lightning bolts, flaming logos, chrome text, every element slanted at once.

Image prompt template (replace {subject}):

`Esports visual style showing {subject}: dark arena atmosphere with sharp stage lighting, angular cut shapes and diagonal light streaks, black and graphite palette with one hot pink-red and one yellow accent, aggressive diagonal composition. No text, no logos, no real team marks, no faces.`

### Accent style: Synthwave

Borrow only this from the accent style: Borrow only a neon horizon line or a striped sun shape.

Do not draw illustrations in SVG; use raster images in the chosen style.

## Colour

**Curated palette.** Use the palette exactly as given: ground, panel, text, main accent and second accent. Do not add colours; derive extra tints only from these five. The palette was chosen by the user, so its character, even if quiet or loud, is intentional. Avoid: Swapping roles casually, adding a sixth colour for convenience, softening a bold palette to look tasteful.

Default mode: dark. Ship both sets.

### Light

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#F9F3F7` | `oklch(0.97 0.008 337)` | 60% |
| Panel | `#EDE5EB` | `oklch(0.93 0.012 334)` | 20% |
| Text | `#21171E` | `oklch(0.22 0.02 338)` | — |
| Secondary text | `#70656C` | `oklch(0.519 0.017 339)` | — |
| Accent | `#E350CA` | `oklch(0.67 0.224 335)` | 10% |
| Second accent | `#389A95` | `oklch(0.628 0.09 190)` | 5% |

### Dark

| Role | Hex | OKLCH | Use |
| --- | --- | --- | --- |
| Ground | `#181224` | `oklch(0.199 0.036 298)` | 60% |
| Panel | `#281E39` | `oklch(0.261 0.051 300)` | 20% |
| Text | `#F3EBF5` | `oklch(0.949 0.016 319)` | — |
| Secondary text | `#878189` | `oklch(0.611 0.014 318)` | — |
| Accent | `#FF6BE5` | `oklch(0.75 0.224 335)` | 10% |
| Second accent | `#83E1DB` | `oklch(0.85 0.09 190)` | 5% |

| Pair | Light | Dark |
| --- | ---: | ---: |
| ink / ground | 15.91 | 15.65 |
| ink / panel | 14.10 | 13.49 |
| ink2 / ground | 5.09 | 4.81 |
| accent / ground | 3.06 | 7.37 |
| accent2 / ground | 3.08 | 11.95 |

**Finish: Fluorescent.** Use one or two fluorescent colours for accents, illustrations and key shapes, ideally on dark grounds or with overprinting. Keep body text in a calm colour. On light grounds, use fluorescent colour only for shapes and illustration, never for small text.

### Status colours

- Success: `#298032` / `#419547`
- Warning: `#996600` / `#AC7300`
- Error: `#B84D49` / `#CD5F5A`
- Info: `#1B72BC` / `#3284D0`

### Chart colours

- Categorical: `#A0388E` `#FC7756` `#7C6700` `#20C374` `#00768A` `#8B9BFF`
- Sequential: `#F5E1F0` `#DDBCD4` `#C497B9` `#AB749F` `#925185` `#792E6B` `#5E0052`
- Diverging: `#790A6A` `#AA4298` `#CD8CBE` `#ECE5EA` `#6DB889` `#00884D` `#00572F`

Colour-vision check: neighbouring categorical colours stay distinct for protanopia, deuteranopia and tritanopia.

## Typography

**Grotesque sans.** Set headings in Schibsted Grotesk and body text in Hanken Grotesk, with Source Han Sans Heavy for Chinese headings. Large, tight headings in bold weights give it presence; body text stays regular and comfortable. It suits editorial, cultural and confident brands. Avoid: Very wide letterspacing on headings, light weights for display, decorative scripts alongside it.

- Display: Schibsted Grotesk
- Body: Hanken Grotesk
- Chinese pairing: Source Han Sans SC Heavy / Source Han Sans SC
- Code and data only: JetBrains Mono / Sarasa Mono SC

A little of Retro display may appear in one supporting role.

Type scale (base 16 px, ratio 1.4):

sm 11.4 · base 16 · lg 22.4 · xl 31.4 · 2xl 43.9 · 3xl 61.5 · 4xl 86.1

## Layout and spacing

**Editorial.** Let the headline take most of the space, set very large, and place the image smaller and slightly off the grid, overlapping the headline or a margin. Use asymmetric columns and generous white space. Body text sits in a narrow column with clear rhythm. Avoid: Breaking the grid everywhere, overlaps that hide text, small headlines that lose the editorial tension.

**Medium.** Use the base spacing scale, lists of about five items and a clear but not extreme headline step. Group related items tightly and separate groups generously. This density suits most product and content pages. Avoid: Equal spacing everywhere, which flattens hierarchy, or sudden switches to very tight sections.

Dials: variance 9/10, density 5/10, energy 7/10. Use these values; do not re-derive them.

Spacing steps (px): 4 8 12 16 24 32 48 64

## Components and materials

**Sketchy.** Draw component borders with a hand-drawn line (for example rough.js with a fixed seed so it does not change on every load) and add a light paper texture. Keep text and inputs perfectly readable inside the sketchy frames. This is a component style, not SVG illustration. Avoid: Re-randomising the sketch on every render, sketchy text, very rough lines that look broken.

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

- Precise and modern. Specific nouns, numbers where they are true, no folksy warmth.
- Bold, punchy lines with energy. Short headlines, big claims only when they are true.
- Direct and confident. Active verbs, short sentences, no hedging.
- Short, restrained sentences. No exclamation marks, no emoji. Let one image or line do the talking.
- Crisp and forward-looking. Concrete claims about what changes; avoid vague hype.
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
- One dominant move per view

Never, whatever the style:

- Imagery tied to Indigenous religious ritual or restricted knowledge, such as Aboriginal Australian dot painting and sacred designs, Māori tā moko, Native American sand painting and regalia, Huichol nierika; religious paintings such as thangka
- Religious icons used as decoration: icons, Buddhas, deities, scripture. Dunhuang, Byzantine and Thai ornament take only colour, line and pattern, never sacred figures
- Hate and militarist symbols: the swastika and its variants, the Rising Sun rays, the Confederate flag, Norse runes appropriated by extremists
- Political propaganda: party emblems and slogans. Constructivism, socialist realism and Soviet mosaics take only composition and colour
- The personal style of living artists, copyrighted characters and real brands. Name movements, eras, regions and techniques, never people

## Reference images

- `refs/cyberpunk--scene.webp` https://byeskills.com/design/stimuli/img/cyberpunk--scene.webp: Cyberpunk (scene)
- `refs/picturebook-modern--scene.webp` https://byeskills.com/design/stimuli/img/picturebook-modern--scene.webp: Contemporary picture book (scene)
- `refs/photo-thermal--still.webp` https://byeskills.com/design/stimuli/img/photo-thermal--still.webp: Thermal imaging (still)
- `refs/kolam--still.webp` https://byeskills.com/design/stimuli/img/kolam--still.webp: Sikku kolam dot-grid drawing (still)

Use the reference images only to understand technique, texture and colour. Do not copy their subject matter (the teapot, the cottage and so on).

## In the user’s words

Nothing added.
