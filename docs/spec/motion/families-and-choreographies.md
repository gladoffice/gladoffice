<!-- SPDX-License-Identifier: Apache-2.0 -->

# Motion: style signatures and content choreographies

Part of [motion.md](../motion.md).

## 3. Style signatures: motion families

The innovation. A template's motion should belong to how its picture was **made**: a
woodcut is inked by a roller and pressed, a risograph's colour plates slide into register,
a cross-stitch is stitched cell by cell, a paper pop-up stands up, a neon tube flickers on,
a chalk title is written. Generic effects carry the structure (section 4); the family
supplies the hero moment, the transition and, where it fits, a loop.

The 1,097 styles group into **64 motion families**. Each family gives:

- **Entrance:** the signature entrance for the page's hero element (the picture first,
  else the title), with parameters; a variant per member where the medium differs;
- **Transition:** the family's page transition (the deck's primary, section 7.5);
- **Loop:** optional, for video, stories, website heroes and the families that loop;
- **Fits / never:** generic effects that sit well with it, and those it must not use.

### 3.1 How a style finds its family

1. A template's family comes from its first style that is not a profession style
   (`prof-*`); with only profession styles, from the profession tier (3.13).
2. A style's family: its explicit entry in `packages/artboard/src/animation/data/families.json` (the
   members listed in 3.3 to 3.13); else the default of its stylepick taxonomy category
   (3.2); a test checks that every id in `stylepick/data/styles.json` resolves
   (`every style resolves to one motion family`).
3. Looks refine the choice inside the family (section 7.3); they never change the family,
   with two exceptions: the `printmaking` look selects the template's print family when
   its style is not a print style but its pictures are prints (the style is then a mood
   such as `wabi-sabi`), and the `textile` look selects `stitch-textile` or `weave-knit`
   by the template's tags.
4. A **secondary family** may lend one effect: a template whose second style is in
   another family may use that family's entrance for its second hero element (a
   `collage` + `woodcut` reel prints its pictures and tapes its notes).
5. The humour families (3.12) are chosen only by their own styles or by tags such as
   `parody`, `meme`, `90s`, `retro web`, `under construction`; `pixel`, `y2k` and
   `vaporwave` stay in their families unless such tags are present.

### 3.2 Taxonomy defaults

The stylepick taxonomy category (`styles.json` field `category`) gives the default family;
3.3 to 3.13 list the members that differ.

| Taxonomy category                           | Default family      | Taxonomy category                                | Default family     |
| ------------------------------------------- | ------------------- | ------------------------------------------------ | ------------------ |
| photography/light-and-genre                 | photo-editorial     | crafts-folk/paper-craft                          | paper-layers       |
| photography/camera-technique                | photo-editorial     | crafts-folk/embroidery-lace                      | stitch-textile     |
| photography/film-analog                     | photo-film          | crafts-folk/knitting-fibre                       | weave-knit         |
| photography/historical-processes            | photo-process       | crafts-folk/weaving-carpets                      | weave-knit         |
| photography/scientific-unusual              | photo-process       | crafts-folk/beads-baskets-stone                  | weave-knit         |
| painting/watercolour-gouache                | watercolour         | crafts-folk/dyed-printed-cloth                   | dye-cloth          |
| painting/oil-acrylic-tempera                | oil-paint           | crafts-folk/ceramics-glass                       | tile-glass-ceramic |
| painting/pastel-crayon                      | pastel-crayon       | crafts-folk/wood-metal-lacquer                   | wood-metal-craft   |
| painting/east-asian-painting                | ink-wash            | crafts-folk/toys-play                            | toy-clay           |
| painting/decorative-wall                    | folk-painting       | crafts-folk/folk-painting                        | folk-painting      |
| drawing/tonal-drawing                       | pencil              | crafts-folk/ornament-patterns                    | geometric-ornament |
| drawing/line-drawing                        | pen-line            | architecture-interiors/architectural-ornament    | geometric-ornament |
| drawing/technical-drawing                   | technical           | architecture-interiors/(other four)              | architecture       |
| drawing/doodle-cartoon                      | doodle-cartoon      | graphic-design/modernist-graphic                 | swiss              |
| printmaking/relief-print                    | relief-print        | graphic-design/ornate-to-deco                    | art-deco           |
| printmaking/japanese-woodblock              | relief-print        | graphic-design/postmodern-graphic                | pop-maximal        |
| printmaking/intaglio                        | intaglio            | graphic-design/contemporary-graphic              | pop-maximal        |
| printmaking/screen-stencil                  | screen-print        | graphic-design/interface-styles                  | interface-ui       |
| printmaking/print-ephemera                  | ephemera            | graphic-design/vernacular-signage                | signage            |
| art-movements/ancient-medieval              | illuminated         | graphic-design/regional-retro                    | screen-print       |
| art-movements/renaissance-baroque           | classical-painting  | digital-internet/vector-3d                       | vector-flat        |
| art-movements/neoclassical-romantic-realist | classical-painting  | digital-internet/generative                      | generative         |
| art-movements/impressionism-symbolism       | impressionist       | digital-internet/internet-aesthetics             | digital-neon       |
| art-movements/early-modernism               | expressive          | digital-internet/pixel-retro-computing           | pixel-retro        |
| art-movements/geometric-abstraction         | constructivist      | animation-comics-games/western-comics            | comics             |
| art-movements/postwar-abstraction           | expressive          | animation-comics-games/anime-manga               | anime-game         |
| art-movements/pop-to-contemporary           | pop-maximal         | animation-comics-games/game-art                  | anime-game         |
| art-movements/regional-modernisms           | expressive          | animation-comics-games/western-animation         | doodle-cartoon     |
| art-movements/naive-outsider                | folk-painting       | animation-comics-games/experimental-animation    | toy-clay           |
| aesthetics-subcultures/cores-cozy           | atmosphere          | animation-comics-games/picture-books             | picture-book       |
| aesthetics-subcultures/settings-moods       | atmosphere          | literature-mood/chinese-literature               | ink-wash           |
| aesthetics-subcultures/dark-gothic          | dark-gothic         | literature-mood/japanese-korean-literature       | ink-wash           |
| aesthetics-subcultures/pop-youth            | pop-maximal         | literature-mood/classical-european               | classical-painting |
| aesthetics-subcultures/punk-futures         | digital-neon        | literature-mood/nineteenth-century               | classical-painting |
| professions/\*                              | professional (3.13) | literature-mood/modern-literature                | quiet-minimal      |
|                                             |                     | literature-mood/genre-fiction, world-oral-poetic | by member (3.11)   |

Template counts below are by the template's first non-profession style (7,214 templates,
2026-10-21); they show where the work pays.

### 3.3 Photography (7 families, 1,814 templates)

| Family · templates | Members (beyond the default)                                                                                                                      | Signature entrance                                                                                                                                                                                                                                                                                   | Transition                                                           | Loop                            | Fits · never                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `photo-editorial`  | photo-editorial, photo-golden-hour, photo-architecture, photo-typology, photo-large-format, photorealism                                          | **Breathing photograph:** the hero picture `focus-in` (900) under a `ken-burns` that never stops; with a cut-out, `depth-parallax` (the subject 0.4 nearer than its ground) under a `drift` camera                                                                                                   | `parallax-push` (cut-outs), else `push` at 900                       | `ken-burns`                     | Fits `text-rise`, `iris` for portraits, `colour-in` for archive pictures. Never stop-motion, line-boil, squash-pop, neon, glitch |
| `photo-aerial`     | photo-aerial (most are overhead flat lays), photo-tiltshift, knolling (`grid-slide`)                                                              | **Laid on the table:** cut-out objects slide in from the nearest page edge with a small rotation settle and a tightening shadow (`drop`, `from: edge`); a plain overhead photo starts from a `pull-out` (1.10 → 1.00, 1.5° rotation settling) as if the camera rises from the table                  | `zoom-through` into a picture of the next page, else `parallax-push` | `drift` (top-down, slow)        | Fits `route-draw`, `contour-rise` on maps, `grid-ripple` for flat-lay grids. Never squash-pop, text-pop                          |
| `photo-studio`     | photo-studio, photo-flash, photo-highkey, photo-macro, photo-highspeed, west-african-studio-portrait; **low-key variant:** photo-lowkey, photo-bw | High key: **strobe** `light-sweep` across the product. Low key: **light pool** `spotlight` from the subject, then the text lit by the same light (fade with brightness)                                                                                                                              | `shutter`; low key: `fade` through black                             | none (`sheen` once on products) | Fits `scale-in` on products, `hover-zoom`. Never ink, chalk, stop-motion, confetti                                               |
| `photo-cinematic`  | photo-cinematic, photo-gel-light, photo-longexposure, photo-icm, photo-double, tokyo-night-street                                                 | **Opening shot:** letterbox bars slide in (camera param `letterbox` 2.39:1, 600), slow `push-in`, title `text-blur` by word                                                                                                                                                                          | `whip-pan`, `film-burn` at section changes                           | `push-in`                       | Fits `rack-focus`, `text-blur`. Never squash-pop, highlighter, kitsch                                                            |
| `photo-film`       | photo-film, photo-instant, photo-lomo, photo-slide-film, technicolor, direct-on-film, silent-film (`iris`, transition `circle`)                   | **Darkroom:** `film-develop`; instant photos `polaroid`                                                                                                                                                                                                                                              | `film-burn`                                                          | `gate-weave`                    | Fits `tape`, `colour-in`, `typewriter` captions. Never glass-focus, neon, decode                                                 |
| `photo-process`    | the historical processes and photo-infrared, photo-sem, photo-thermal, photo-xray                                                                 | **The process itself:** cyanotype `film-develop` with `tone: cyan` from white (a sun print darkening); daguerreotype `sheen` (mirror plate); hand-tinted and autochrome `colour-in`; chronophotography a `stop-motion` frame strip; solarized `film-develop` with `curve: negate`; scientific `scan` | `circle` (a vintage iris); scientific `scan` wipe                    | none                            | Fits `typewriter` labels, `draw-on` callouts. Never pop, confetti                                                                |
| `photo-screen`     | photo-webcam, photo-screen-moire, vhs (also borrowed by the humour families)                                                                      | **Bad connection:** `pixel-resolve` from 16 px, a frame or two dropped (`on-threes`)                                                                                                                                                                                                                 | `pixel-dissolve`                                                     | none                            | Fits `glitch-in`. Never elegant fades                                                                                            |

### 3.4 Painting (9 families, about 900 templates)

| Family · templates         | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                              | Signature entrance                                                                                                                                                  | Transition                                | Loop                                | Fits · never                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `watercolour` · 151        | watercolor, alcohol-ink, company-painting, silk-painting, bistre-wash, bengal-school, indochina-school, turkish-ebru (`marble` swirl), acrylic-pour, ink-in-water                                                                                                                                                                                                                         | **Wet bloom:** `ink-bleed` `medium: water`, 2–3 origins in the picture's light areas, a darker rim as the wash dries                                                | `ink-wipe` (water)                        | none; `fall-loop` petals by subject | Fits `text-blur`, `focus-in`. Never block-slam, grid-slide, glitch, stomp                                 |
| `gouache` · 615            | gouache-flat                                                                                                                                                                                                                                                                                                                                                                              | **Matte strokes:** `brush-reveal` `edge: matte`, 3 strokes along the picture's long side; flat shapes `scale-in`; titles `text-rise`                                | `brush-wipe`                              | `float` on small cut-outs           | Fits `draw-on`, `route-draw`, `count-up`, `iris`. Never glitch, neon, film-burn                           |
| `oil-paint` · 52           | oil-impasto, alla-prima, tempera-realism, encaustic, velvet-painting, paint-on-glass, monotype                                                                                                                                                                                                                                                                                            | **Loaded brush:** `brush-reveal` `edge: impasto` with a raking-light relief that flattens as it dries (400 ms after each stroke)                                    | `brush-wipe` (1100)                       | `ken-burns` slow                    | Fits `focus-in`. Never pixel, neon, tape                                                                  |
| `pastel-crayon` · 202      | crayon-book, oil-pastel, pastel, child-drawing-color, child-drawing-mono, finger-paint                                                                                                                                                                                                                                                                                                    | **Colouring in:** `scribble-in` (a little outside the lines), outlines `line-boil`                                                                                  | `page-curl` (sketchbook)                  | `line-boil`                         | Fits `text-pop`, `wiggle`, `squash-pop`. Never grid-slide, sheen, glass                                   |
| `ink-wash` · 27            | ink-wash, xieyi, literati, gongbi, blue-green-landscape, song-academy, wu-school, jimo, haipai, haipai-jinshi, lingnan, nihonga, kano-school, rinpa (with gold `sheen`), yamato-e, bada-shanren, yangzhou-eccentrics, true-view-landscape, pocai, ink-blot, calligraphy, hurufiyya, the Chinese and Japanese-Korean literature moods                                                      | **Ink in rice paper:** pictures `ink-bleed` `medium: ink`; the title `brush-write`; a red seal `stamp` lands last when the page has a seal or small square red mark | `scroll-roll`, else `ink-wipe`            | `drift` (mist), slow                | Fits `scroll-unroll`, `text-blur`. Never squash-pop, neon, glitch, confetti, count-up flourish            |
| `impressionist` · 10       | impressionism, pointillism (`dab-in dot`), postimpressionism, nabis, cloisonnism, skagen-painters, heidelberg-school                                                                                                                                                                                                                                                                      | **Dabs of light:** `dab-in` short strokes                                                                                                                           | `dissolve` (dab-shaped, 1000)             | `ken-burns`                         | Fits `focus-in`. Never stomp, glitch                                                                      |
| `expressive` · few         | expressionism, fauvism, die-bruecke, blaue-reiter, abstract-expressionism, art-informel, cobra, tachisme, gutai, lyrical-abstraction, neo-expressionism, the regional modernisms by default                                                                                                                                                                                               | **Gesture:** `brush-reveal` `edge: dry`, 2 fast strokes (700)                                                                                                       | `brush-wipe` (600)                        | none                                | Fits `drip`. Never grid-slide, sheen, track-in                                                            |
| `classical-painting` · 27+ | renaissance, baroque (variant `spotlight`), mannerism, northern-renaissance, danube-school, rococo, dutch-still, academic-art, neoclassical, romantic, realism, luminism, hudson-river, barbizon, prerapha, nazarene, macchiaioli, mooi-indie, symbolism, tonalism, social-realism, regionalism, group-of-seven, ashcan, neue-sachlichkeit, trompe-loeil, grisaille, fresco, epic-fantasy | **Museum light:** `focus-in` (1400) with `ken-burns` at half speed; baroque and Dutch still life: `spotlight`                                                       | `fade` (1000), `gallery` between sections | `ken-burns`                         | Fits `track-in` captions. Never pop, tape, kitsch                                                         |
| `quiet-minimal` · 29+      | minimalism, color-field, light-space, post-minimalism, dansaekhwa, mono-ha, zero-group, spatialism, conceptual-art, land-art, arte-povera, wabi-sabi, japandi, korean-minimal, scandi, shaker, quiet-luxury, cycladic-whitewash, lit-haiku, the modern literature moods                                                                                                                   | **Stillness:** opacity with an 8 px rise, 900, staggers 150; the hero picture holds still for 300 ms before anything else                                           | `fade` (800)                              | none                                | Fits only `rise`, `fade`, `blur-in`, `ken-burns` at 1.03. Never pops, loops, signatures of other families |

### 3.5 Drawing (7 families, about 1,000 templates)

| Family · templates     | Members (beyond the default)                                                                                                                                        | Signature entrance                                                                                                                                                                        | Transition                                                               | Loop                  | Fits · never                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------- | -------------------------------------------------------------------- |
| `pencil` · 342         | colored-pencil, graphite, charcoal (`smudge`: the hatch mask blurred 3 px), trois-crayons, silverpoint, carbon-dust, frottage (`hatch-in` at 0° as a rubbing)       | **Hatching:** `hatch-in`, tone built in two layers                                                                                                                                        | `page-curl` (sketchbook)                                                 | none                  | Fits `underline-draw` (pencil), `draw-on`. Never neon, glitch, sheen |
| `pen-line` · 328       | pen-line, marker-sketch, brush-pen, ballpoint, continuous-line (one `draw-on` path), monoline, pen-flourish, hand-lettering (`brush-write`), rotoscope, pencil-test | **Inking:** inlined SVG art and lines `draw-on` at constant pen speed; raster drawings `scribble-in` with `line: 2 px, density: 2.5` (inking hatches); titles get a hand `underline-draw` | `brush-wipe` `edge: pen` (one marker stroke)                             | `line-boil` (marker)  | Fits `highlighter`, `annotate`. Never glass, sheen                   |
| `chalk` · 38           | chalkboard, pavement-chalk; whiteboard documents borrow it                                                                                                          | **Written in chalk:** titles `chalk-write`, pictures `scribble-in` chalk grain, key words `underline-draw` chalk                                                                          | `eraser-wipe`                                                            | none                  | Fits `typewriter` for formulas. Never glass, neon, photo effects     |
| `doodle-cartoon` · 351 | bold-cartoon, naive-doodle, pattern-doodle, caricature, rubberhose, tv-cartoon, web-vector-cartoon, upa                                                             | **Bouncy ink:** `squash-pop` for pictures and stickers, outlines `line-boil`                                                                                                              | `circle` closing on the subject then opening (cartoon iris, `overshoot`) | `line-boil`, `wiggle` | Fits `text-pop`, `confetti`. Never grid-slide, film, spotlight       |
| `technical` · 95       | blueprint, patent, architectural-wash, manual-line, product-design-sketch, academic-paper, fashion-flat, storyboard-sketch, cad-render, circuit-board, wireframe    | **Construction:** `blueprint-build` (grid, construction lines past their ends, dimensions, fill)                                                                                          | `grid-push`                                                              | none                  | Fits `draw-on`, `decode` for codes. Never stop-motion, tape          |
| `cartographic` · 79    | cartographic, contour-lines                                                                                                                                         | **The route:** `route-draw` with a follower when a route exists, else `contour-rise`; map pictures `ken-burns` towards the first pin                                                      | `parallax-push`; `zoom-through` into a map pin                           | `drift`               | Fits `iris` on pins, `count-up` distances. Never squash-pop          |
| `natural-history` · 94 | botanical, pressed-flowers, antaimoro-paper, curiosity-cabinet, stipple-dotwork, microscopy                                                                         | **Specimen plate:** the picture `focus-in`, then its callout leaders `draw-on` with labels after each; inlined SVG plants grow (stems `draw-on`, leaves `scale-in` from their base)       | `page-curl` (field notebook)                                             | `breeze`              | Fits `typewriter` for Latin names. Never neon, glitch                |

### 3.6 Printmaking (5 families, about 800 templates)

| Family · templates      | Members (beyond the default)                                                                                                                                                                                                                                                          | Signature entrance                                                                                                                       | Transition                                        | Loop | Fits · never                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ---- | -------------------------------------------------------------------- |
| `relief-print` · 434    | woodcut, wood-engraving, zine-woodcut, nature-print, gyotaku, collagraph, cordel, lubok, cukil-woodcut, dong-ho, modern-woodcut-cn, inuit-stonecut-print, san-contemporary-print, block-print; **key-block variant:** ukiyo-e, shin-hanga, sosaku-hanga, chiaroscuro-woodcut, nianhua | **Ink roll:** `ink-roll`, two passes (speckled, then solid). Key-block variant: `key-block` (line, then colour blocks, bokashi on skies) | `press`                                           | none | Fits `stamp`, `text-rise`, `count-up`. Never blur, glass, neon       |
| `intaglio` · 166        | etching, drypoint, mezzotint (`hatch-in` reversed: burnished from dark to light), aquatint, chine-colle, scratchboard (white lines scratched out of black), guilloche, stipple                                                                                                        | **Engraving:** `hatch-in` fine lines; the hero picture `pull-print`                                                                      | `press`                                           | none | Fits `track-in`. Never pop, tape                                     |
| `screen-print` · 179    | risograph, gig-poster, halftone-pop (`halftone-develop` `keep`), pochoir, litho-poster, puerto-rican-silkscreen, surf-retro, the regional-retro posters, two-colour designs                                                                                                           | **Plates in register:** `plate-register` (2–3 plates from the palette)                                                                   | `plate-slide`                                     | none | Fits `halftone-develop`, `grid-ripple`. Never blur, glass, spotlight |
| `newsprint-xerox` · 16+ | xerox-zine, newsprint, spot-colour-newsprint, spirit-duplicator, thermal-print (receipts feed out: `fly-up` on twos, line by line), lit-beat                                                                                                                                          | **Copier pass:** pictures `scan` with toner grain; newsprint photos `halftone-develop`                                                   | `torn-paper`                                      | none | Fits `typewriter`, `stamp`. Never sheen, glass                       |
| `ephemera` · few        | letterpress (`carve` impression), foil-stamp (`sheen`), blind-emboss (`carve`), postage-stamp, rubber-stamp, cuban-cigar-label, eastern-europe-matchbox                                                                                                                               | **Impression:** `stamp` (rubber, postage cancel) or `carve` (pressed into the paper)                                                     | `cover` (the next card slides over with a shadow) | none | Fits `track-in`, `sheen`. Never glitch                               |

### 3.7 Paper and craft (10 families, about 1,000 templates)

| Family · templates         | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Signature entrance                                                                                                                                                        | Transition                                                            | Loop                             | Fits · never                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------- |
| `paper-layers` · 266       | paper-layers, paper-sculpture, pop-up-book (`fold-up`), quilling (`draw-on` coils), lokta-paper                                                                                                                                                                                                                                                                                                                                                                                                                   | **Layers stack up:** `layer-stack` back to front; pop-up books `fold-up`                                                                                                  | `pop-up-page`                                                         | `float` (hanging pieces)         | Fits `drop`, `parallax-push`. Never glitch, neon, blur              |
| `fold-cut` · 32+           | origami (`fold-unfold`), cardboard (`fold-unfold`: a box opening), jianzhi, wycinanki, scherenschnitt, papel-picado (`cut-unfold` + `breeze`), the packaging-inspired look                                                                                                                                                                                                                                                                                                                                        | **Unfolding:** `cut-unfold` for symmetrical cuts, `fold-unfold` for folds                                                                                                 | `split` (from the centre, like a sheet opened)                        | `breeze` (papel picado)          | Fits `drop`. Never blur, glass                                      |
| `collage-scrapbook` · 269  | collage, scrapbook-journal, tissue-paper-collage, cutout-animation, butterfly-wing-collage, sticker-bomb, dada                                                                                                                                                                                                                                                                                                                                                                                                    | **Pinned to the page:** pictures `cutout-drop` or `torn-reveal`, notes and photos `tape`, dates `stamp`, all on twos (`stop-motion`)                                      | `torn-paper`                                                          | none; `float` on stickers        | Fits `highlighter`, `annotate`, `polaroid`. Never glass, grid-slide |
| `stitch-textile` · 66      | embroidery, embroidered-frieze, cross-stitch, sashiko, kantha, phulkari, bojagi, zardozi, bobbin-lace, oya-lace, lefkara-lace, abomey-applique, amish-quilt, ralli-quilt, tivaevae, arpillera, guna-mola, punch-needle, tatreez, suzani, matyo, miao-embroidery, rajasthani-mirror, and the rest of embroidery-lace                                                                                                                                                                                               | **Stitched:** `stitch` (`cross` for cross-stitch, tatreez, matyo; `running` for sashiko, kantha, quilts; `satin` for embroidery); titles get a `stitch` running underline | `seam`                                                                | none                             | Fits `pattern-grow`. Never blur, glitch, neon                       |
| `weave-knit` · 16+         | the weaving-carpets styles, knit, aran-knit, fair-isle (`weave` `kind: knit`, rows bottom-up), crochet, macrame, felt, the beads-baskets styles (beadwork: `dab-in dot`; baskets: `weave` spiral)                                                                                                                                                                                                                                                                                                                 | **Woven in:** `weave`                                                                                                                                                     | `blinds` (strips)                                                     | none                             | Fits `pattern-grow`. Never glass                                    |
| `dye-cloth` · few          | batik, shibori, spiral-tie-dye, adire, bandhani, the ikats, mudcloth, kalamkari, toile, chita-print, kanga-cloth, wax-print, shweshwe, blaudruck, katazome, provencal-print, finnish-floral, tapa                                                                                                                                                                                                                                                                                                                 | **Dye wicks in:** `ink-bleed` `medium: dye` from seeded fold lines (tie-dye spirals from the centre); repeated block prints `stamp` row by row                            | `ink-wipe` `medium: dye` from the bottom (a dye bath)                 | none                             | Fits `weave`. Never glitch                                          |
| `tile-glass-ceramic` · 10+ | mosaic, azulejo, moroccan-zellige, iznik, cement-tiles, trencadis, terrazzo, porcelain-shard-mosaic, portuguese-pavement, soviet-mosaic, sg-mosaic-playground; **glass:** stained-glass, verre-eglomise, bohemian-glass, hebron-glass, millefiori, capiz-window, cuban-medio-punto, aineh-kari, sheki-shebeke; **ceramic:** drip-glaze-stoneware (`drip`), goryeo-celadon, delft, talavera, ceramic-blue, kintsugi (gold seams `draw-on` + `sheen`), sgraffito-pottery (`hatch-in` scratched), the pottery styles | Tiles `tile-flip`; glass `lead-light`; glaze `drip`                                                                                                                       | `pixel-dissolve` with the tile size; glass: `fade` with a light bloom | none                             | Fits `pattern-grow`. Never stop-motion                              |
| `wood-metal-craft` · 8+    | wood-relief and the carving styles (`carve`), lacquer, maki-e, myanmar-lacquer, carved-cinnabar-lacquer (`sheen`), the inlay styles, the silver and brass styles (`sheen`), cloisonne (`lead-light`), pyrography (`ink-bleed` `medium: burn`), marquetry (`tile-flip` by piece), kisii-soapstone, malachite-carving, steampunk, clockpunk, dieselpunk                                                                                                                                                             | Relief `carve`; metal and lacquer `sheen`                                                                                                                                 | `cover` (a sliding panel)                                             | `rotate-loop` on gears and dials | Fits `track-in`. Never pixel, glitch                                |
| `toy-clay` · 114           | toy-diorama, clay, blind-box, toy-bricks (`iso-build`), dymkovo, wire-toy, balloon, himmeli, wau-kite, papier-mache, vejigante-mask, gothic-stopmotion, the experimental-animation default                                                                                                                                                                                                                                                                                                                        | **Stop-motion set:** pictures `drop` and stickers `squash-pop`, all on twos; dioramas with cut-outs `depth-parallax` under a `drift`                                      | `parallax-push` on twos                                               | `float` (bob)                    | Fits `text-pop`, `confetti`. Never ink, blur, grid-slide            |
| `puppet-stage` · 5+        | shadow-puppet, wayang, silhouette-animation, theatre-backdrop, vintage-circus, the theatrical look                                                                                                                                                                                                                                                                                                                                                                                                                | **Lights up:** `backlight`                                                                                                                                                | `curtains`                                                            | `breeze` (a puppet's sway)       | Fits `spotlight`. Never glass, pixel                                |

### 3.8 Ornament, folk and building (4 families)

| Family               | Members (beyond the default)                                                                                                                                                                                                                                                            | Signature entrance                                                                                                                         | Transition                                                      | Loop                             | Fits · never                                               |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- | -------------------------------- | ---------------------------------------------------------- |
| `geometric-ornament` | islamic-geometric, kolam (dots `scale-in`, then the line loops `draw-on` around them), celtic, ethiopian-harag-interlace, jali-screen, mashrabiya, kumiko, muqarnas, tezhip, kamon, magic-circle, georgian-ornament, greek-geometric, the pattern-field look                            | **Constructed by symmetry:** `pattern-grow`                                                                                                | `circle` with a 30° turn (a kaleidoscope)                       | `rotate-loop` (60 s) on rosettes | Fits `draw-on`, `sheen` on gold. Never stop-motion, squash |
| `folk-painting`      | the folk-painting styles, naive-painting, haitian-naive, outsider, primitivism, mexican-mural, the painted walls (ndebele, kassena, oualata, litema, asiri, dunhuang), rosemaling, khokhloma, zhostovo, lianpu-pattern, pysanka, silleta-flowers, alebrije                              | **Motifs bloom:** `dab-in` `shape: petal`, each motif from its centre outwards; dot traditions (warli, aboriginal-style dots) `dab-in dot` | `brush-wipe`                                                    | `breeze`                         | Fits `pattern-grow`. Never glass, glitch                   |
| `illuminated`        | the ancient-medieval styles, cave, egyptian, greek-vase, roman-wall-painting, persian-miniature, mughal, ottoman-miniature, rajput, tempera-gold, mesopotamian, the manuscript-inspired look, lit-persian-classical-poetry, lit-sufi-poetry, lit-arabic-frame-tales, lit-sanskrit-kavya | **Illumination:** the initial or ornament `draw-on` in ink, gold areas `sheen`, then pigments `paint-fill`; text `text-rise`               | `page-curl` (heavy vellum, 1200)                                | none                             | Fits `brush-write` initials. Never pop, neon               |
| `architecture`       | the historic, modern, vernacular and interiors styles (except those in quiet-minimal, art-deco and pop-maximal), brutalist (`block-slam` slabs), the architectural-illustration look                                                                                                    | **Built:** `build-up` course by course; drawings `blueprint-build`; photos a vertical `ken-burns` (tilt up a façade)                       | `push` upwards (an elevator); `blinds` (shutters) for interiors | none                             | Fits `grid-slide`. Never squash-pop                        |

### 3.9 Graphic design (10 families, about 700 templates)

| Family · templates     | Members (beyond the default)                                                                                                                                                                                                                                                                                                                                                   | Signature entrance                                                                                                                                                            | Transition                                                                 | Loop                           | Fits · never                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------ |
| `swiss` · 213          | swiss, german-modern, jp-modernist, italian-modern-graphics, dutch-graphic-design, isotype (pictograms count in: `grid-ripple` by row, `scale-in` 200 each), transit-wayfinding (`route-draw` coloured lines, station dots pop), the modular-grid look                                                                                                                         | **On the grid:** the hairline grid shows for 600 ms, then `grid-slide` on one axis, exactly one grid unit; staggers are strict multiples of 80                                | `grid-push`                                                                | none                           | Fits `text-rise`, `count-up`, `chart-grow`. Never wobble, stop-motion, overshoot, blur, rotation |
| `constructivist` · 10+ | bauhaus, constructivism (15° diagonals), de-stijl, suprematism, futurism, vorticism, rayonism, cubism, purism, precisionism, plakatstil, polish-poster, supergraphics, atomic, hard-edge, neo-concrete, brazil-concrete, geo-abstract, orphism, arte-madi, constructive-universalism, op-art and kinetic (loop `rotate-loop` on concentric rings, 40 s), the colour-block look | **Blocks slam:** `block-slam`; the headline lands last                                                                                                                        | `wipe` at the family's diagonal (15°)                                      | op-art only                    | Fits `grid-slide`. Never wobble, blur, tape                                                      |
| `art-deco` · 18        | art-deco, streamline, napier-art-deco, hollywood-regency, marble-gold, harlem-renaissance, empire-style                                                                                                                                                                                                                                                                        | **Symmetry and gold:** rays and fans `fan-reveal` from the axis, frames `draw-on` from the centre outwards in mirrored pairs, titles `track-in`, gold `sheen` once at the end | `split` (doors from the centre)                                            | `sheen` every 8 s (video only) | Fits `iris` from the centre. Never wobble, tape, stop-motion, glitch                             |
| `art-nouveau` · 9+     | art-nouveau, arts-crafts, victorian, vienna-secession, mir-iskusstva, israeli-bezalel, biedermeier, lit-aestheticism, lit-decadent, lit-symbolist-poetry                                                                                                                                                                                                                       | **Whiplash growth:** ornament lines `draw-on` with `ink` easing as vines; windows `lead-light`; pictures `iris` with an organic (blob) mask                                   | `circle` (organic)                                                         | `breeze` on tendrils           | Fits `brush-write`. Never block-slam, glitch                                                     |
| `pop-maximal` · 30+    | pop art styles, memphis, kinetic-type (`text-pop` by letter), acrylic-pop, dopamine, kidcore, maximalism, mcbling, disco, lowbrow, pattern-decoration, new-wave, polish-folk-modern, iranian-modern, desi-pop-graphics, pasifika-graphics, guochao, trinidad-carnival, junkanoo-fringe, kawaii, tropicalia, afrofuturism-art, airbrush, space-age-interior, american-diner     | **Pop:** `squash-pop` and `text-pop`, shapes `scale-in` with a 10° turn                                                                                                       | `circle` filled with the accent colour (a colour burst covers, then opens) | `wiggle`, `twinkle`, `float`   | Fits `confetti`, `halftone-develop`. Never spotlight, quiet fades                                |
| `neo-brutal` · 6+      | neo-brutalism, anti-design, grunge, rave-flyer, techwear                                                                                                                                                                                                                                                                                                                       | **Stomp:** `stomp`                                                                                                                                                            | cut with a page `shake`                                                    | `marquee` (websites)           | Fits `marquee`, `decode`. Never soft fades, blur, sheen                                          |
| `interface-ui` · 12+   | material (`scale-in` with elevation), glassmorphism (`glass-focus`), neumorphism (`rise` with the shadow growing from flat), skeuomorphic, bento-grid (`grid-ripple`), flat-tile-ui, soft-utility-ui (`squash-pop` gentle), monochrome-ui, long-shadow-flat, frutiger-aero (`glass-focus` + `mesh-drift`)                                                                      | as listed per member                                                                                                                                                          | `push` with fade (shared axis, 500)                                        | `mesh-drift` (aero)            | Fits app motion (6.8). Never stop-motion, ink                                                    |
| `signage` · 5+         | neon and hk-neon-signage (`neon-on`, loop `neon-hum`), enamel-sign (`sheen`), sign-painting and the painted-vehicle styles (`brush-reveal` `edge: sign`, one-stroke lettering), filete-porteno and pinstriping (`draw-on` curls), route-66, egyptian-modern, chicha-poster, jamaican-dancehall, lagos-signage, lebanese-sign                                                   | per member as listed                                                                                                                                                          | `brush-wipe`; neon: `fade` through black with a flicker                    | `neon-hum` (neon)              | Fits `flip-board` prices. Never quiet fades                                                      |
| `vector-flat` · 471    | flat-vector, grain-vector, gradient-mesh (`mesh-drift`), corporate-flat                                                                                                                                                                                                                                                                                                        | **Built from shapes:** inlined SVG art `parts-reveal` (back to front, `scale-in` 300, stagger 40, at most 1.2 s); raster art `iris` from the subject; flat shapes `scale-in`  | `circle` filled with the accent colour                                     | `float`                        | Fits `count-up`, `chart-grow`, `route-draw`. Never film, ink                                     |
| `vector-3d` · 37+      | isometric (`iso-build`), soft-3d (`squash-pop` gentle), cel-3d, lowpoly and crystal-facet (`tile-flip` by triangle), voxel (`iso-build`), photoreal-cgi (`light-sweep`; later `turntable-3d`), early-raytrace, cad-render, blobject, hand-painted-3d-game, liquid-chrome, cutaway-diorama, inflatable-3d (`squash-pop`)                                                        | per member as listed                                                                                                                                                          | `cube`                                                                     | `float`                        | Fits `depth-parallax`. Never ink, chalk                                                          |

### 3.10 Digital (3 families)

| Family         | Members (beyond the default)                                                                                                                                                                                                                                                                                   | Signature entrance                                                                                 | Transition                                                    | Loop                                    | Fits · never                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `digital-neon` | synthwave, vaporwave, y2k, cyberpunk, retro-futurism, cassette-futurism, seapunk, lunarpunk, cyber-temple, holographic, glitch (`glitch-in`), new-aesthetic, fui-hud (`decode` + corner brackets `draw-on`), y3k-acid, city-pop, lit-cyberpunk-fiction, lit-new-wave-sf, lit-golden-age-sf                     | **Power on:** titles `neon-on`, panels `crt-on` or `decode`; synthwave floors `grid-scroll`        | `fade` through black with a flicker; glitch: `pixel-dissolve` | `neon-hum`, `grid-scroll`               | Fits `glitch-in`, `decode`. Never ink, stitch, tape          |
| `pixel-retro`  | pixel, pixel-8bit, dither-1bit, ascii (`decode` with the ASCII set), crt-screen (`crt-on`), lcd-segment, e-ink, terminal-session (`typewriter` with a block caret), led-matrix, four-shade-handheld, pixel-platformer, pixel-overworld, retro-console-3d, vga-adventure, arcade, beige-electronics, fuse-beads | **Resolve:** `pixel-resolve`; sprites `squash-pop` on threes; text `typewriter` with a block caret | `pixel-dissolve`                                              | `blink` caret, sprite `float` on threes | Fits `flip-board`, `count-up` scores. Never blur, ink, sheen |
| `generative`   | generative, plotter-art (`draw-on` `plotter`), circle-packing (`scale-in` by size, small to large), truchet-tiles (`tile-flip`), voronoi-cells (`tile-flip` by cell), reaction-diffusion (`ink-bleed`), fractal-flame, raymarch-shader, auto-trace, point-cloud, gaussian-splat, photogrammetry-melt           | **Computed:** plotter pens `draw-on` at constant speed with pen-up jumps; fields `ink-bleed`       | `pixel-dissolve` (seeded cell order)                          | `mesh-drift`; later `shader-bg`         | Fits `decode`. Never stop-motion, tape                       |

### 3.11 Animation, comics and moods (6 families)

| Family          | Members (beyond the default)                                                                                                                                                                                                                                                                                                                            | Signature entrance                                                                                                                                                                                                                                                    | Transition                                         | Loop                                | Fits · never                                                |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------------- | ----------------------------------------------------------- |
| `comics` · 78   | ligne-claire (`paint-fill`: line art, then flat colour), us-comic, sunday-strip, underground-comix, webtoon (scroll reveal), painted-bd, manga, gekiga, kaiju, lianhuanhua                                                                                                                                                                              | **Panel by panel:** panels appear in reading order 300 ms apart (`scale-in` from 0.98 with a 200 ms fade); speech and caption boxes `text-pop`                                                                                                                        | `push` (a page turn), albums `page-curl`           | none                                | Fits `halftone-develop`, `caption-slam` for SFX. Never blur |
| `anime-game`    | the anime-manga styles, chibi, game-concept, casual-game (`squash-pop`), gacha-art, visual-novel (dialogue `typewriter` in its box)                                                                                                                                                                                                                     | **Smear in:** `smear-in` (★ B2: a 200 ms fly with a motion-blur smear and a one-frame overshoot, as an anime smear frame); shoujo pictures with `twinkle` sparkles                                                                                                    | `whip-pan`                                         | `twinkle` (shoujo), `float`         | Fits `text-pop`. Never ink, chalk                           |
| `picture-book`  | picturebook-modern, storybook-classic, classic-feature-animation, lit-fairy-tale, lit-fable, lit-nonsense                                                                                                                                                                                                                                               | **Storytime:** pictures `drop` gently (`spring-gentle`), characters then `float`; text `rise` by line, read-aloud pace (stagger 400)                                                                                                                                  | `page-curl`                                        | `float`, `twinkle`                  | Fits `fold-up`. Never glitch, stomp                         |
| `surreal-dream` | surrealism, magic-realism, metaphysical, dreamcore, liminal, hauntology, psychedelic (`rainbow-cycle` at 20 s), lit-magic-realism, lit-surrealist-poetry, lit-new-weird, lit-latin-american-boom                                                                                                                                                        | **Drifting in:** `blur-in` (1400) with a slow hue drift, then `float`                                                                                                                                                                                                 | `ripple`; matching shapes `morph`                  | `float`, `mesh-drift`               | Fits `shape-morph`. Never grid-slide, stomp                 |
| `dark-gothic`   | the dark-gothic styles, dark-academia, witchy, cryptidcore, lit-gothic-novel, lit-southern-gothic, lit-nordic-noir, lit-hardboiled, lit-golden-age-detective; film-noir uses `blinds` light                                                                                                                                                             | **Candlelight:** `spotlight` with a `flicker`, text `text-blur`                                                                                                                                                                                                       | `fade` through black (1000)                        | `neon-hum` as candle flicker (warm) | Fits `drip` (horror). Never pop, confetti                   |
| `atmosphere`    | the settings-moods and cores-cozy styles not listed elsewhere (cottagecore, goblincore, fairycore, lofi, solarpunk, celestial, space, space-opera, underwater, nautical, tropical, italian-riviera, mediterranean-terracotta, canadian-north, western, post-apocalyptic, boho, english-country, aussie-coastal), lit-utopia, lit-cli-fi, lit-desert-ode | **Weather:** a gentle `rise` for content, and the page's air as the signature: a `fall-loop` chosen by subject (snow for winter, petals for spring and weddings, leaves for autumn, bubbles underwater, `twinkle` stars for night and space, `float` bob for the sea) | `fade`; water `ripple`; landscapes `parallax-push` | the subject loop                    | Fits `ken-burns`. Never glitch, stomp                       |

Literature moods not listed go to: lit-pulp → screen-print; lit-steampunk-fiction →
wood-metal-craft; lit-afrofuturism → pop-maximal; lit-griot-oral-epic → folk-painting;
lit-futurist-poetry → constructivist; lit-dada-poetry → collage-scrapbook; the
classical-european and nineteenth-century moods → classical-painting; the rest of
modern-literature → quiet-minimal.

### 3.12 Humour families (owner requests, 2026-10-21)

Two families for the funny end of the library: deliberately bad, era-true and loud. They
use the same engine, the same reduced-motion rule (everything below is off or final under
reduced motion), the same flash limit (at most three flashes a second) and the rule that
continuous motion stops after 5 s or has the pause toggle (1.5). They never show real
trademarks, operating system logos, real products or real people: dialogs, windows,
badges and progress bars are drawn from the template's own palette as neutral grey
bevelled chrome, with made-up names.

| Family       | Members                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Signature entrance                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Transition                                                                         | Loops                                                                                                   | Fits · never                                                                                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kitsch-web` | web1, retro-os, paint-program, net-art; planned: 90s desktop UI (grey bevelled windows), paint-program doodle, WordArt and clip-art office kitsch, pop-up ad parody, deliberately ugly clashing colours, glitter homepage. Borrowed by tag: y2k, vaporwave, pixel                                                                                                                                                                                          | **It's loading:** windows `window-drag` in choppy 8 fps steps; dialogs `popup-slam` and shake; titles `wordart-bounce`; clip-art `squash-pop` on threes; progress bars `stuck-progress` (99 %, hold, 100 %); "NEW!" labels `blink`; an "under construction" badge `rotate-loop` in `steps(8)`; paint-program doodles `draw-on` on threes with a jagged (unsmoothed) line                                                                                                                                                                                                                                                                                                                                                                                    | `checkerboard`, `blinds-tr`, `newsflash` (one per deck; joke decks may cycle them) | `blink`, `marquee`, `rainbow-cycle`, `glitter`, `stuck-progress`, `hourglass`; websites: `cursor-trail` | Fits `typewriter`, `pixel-resolve`, `flip-board` hit counters (`odometer`). Never smooth `settle` easing on its signature pieces, blur, quiet fades                 |
| `meme`       | elder-meme, cursed-image, deep-fried, ai-brainrot; planned: stick-figure comic, deliberately bad "soul painter" drawings, mouse-drawn, textbook doodles, napkin sketch, bad whiteboard diagrams, screenshot annotation (red circles and arrows), classic image-macro captions, screenshot of a screenshot, round-face sticker meme with big caption, gaudy livestream (red and gold, fireworks, flashing text), danmaku overlay, kaomoji and character art | By sub-style: **amateur drawings** (stick figures, mouse-drawn, napkin, textbook, soul painter, bad whiteboard) `draw-on` on threes with strong `line-boil` (2.5 px), crude `scribble-in` fills; **captions** `caption-slam` with a screen shake; **reaction pictures** `crash-zoom` onto the face; **screenshot annotation** `annotate` (a red circle or arrow in one stroke); **screenshot of a screenshot** a `pull-out` revealing each nested frame in turn; **deep-fried** `deep-fry` with `crash-zoom`; **round-face stickers** `squash-pop` then the caption slams; **livestream** `neon-on` red and gold, `fireworks`, gold text `blink` (≤ 3 flashes/s), `glitter`; **danmaku** `danmaku` over the picture; **kaomoji** `typewriter` then `wiggle` | hard cut with a page `shake`; `whip-pan`; `newsflash` for fake headlines           | `line-boil`, `deep-fry`, `danmaku`, `glitter`, `wiggle`                                                 | Fits `tier-drop`, `chat-pop`, `glow-up`, `stamp` ("APPROVED"). Never elegant: no `settle` fades on hero pieces, no `ken-burns`, no `sheen` (except livestream gold) |

The meme formats (two-panel comparison, tier list, alignment chart, starter pack, iceberg,
galaxy brain, bingo, joke flowchart or Venn, fake chat, fake error dialog, fake headline,
fake receipt, joke award) have content choreographies in 4.24.

### 3.13 Professional (1 family, two tiers)

Profession styles (`prof-*`) are conventions, not media. A template's family comes from its
other style (3.1); a template with only profession styles uses:

- **Calm tier** (finance-law-business, health-care, tech-industry, home-public-services):
  entrance `rise` and `text-rise`, data `count-up`, `chart-grow`, `progress-fill`;
  transition `push` (700); no loops. Never pops, stop-motion, ink, kitsch.
- **Warm tier** (food-drink, creative-services, retail-fashion-beauty,
  leisure-travel-events, education-culture-media): pictures `focus-in` with `ken-burns`,
  products `light-sweep`, cards `scale-in`; transition `parallax-push`; video loops
  `ken-burns`. Luxury, fragrance and jewellery use `track-in` and `sheen` (as art-deco).

## 4. Content choreographies

A choreography decides **what appears in which order and how it is grouped**; the family
and the deck's palette (7.5) decide **how** each piece moves. Notation: `S` the family's
signature entrance, `T` the palette's text effect, `P` its picture effect, `R` its line
effect (usually `draw-on` or `wipe`), `X` its transition, `L` its loop. Times are from the
page's start (after its transition) unless marked `+` (after the previous step's start).

### 4.1 Common rules

The v1 rules stay the base (docs/spec/editors.md, Auto-animate): units (cards, stat
groups, a picture and its caption, collections, timelines), what never animates, reading
order by recursive cuts, delays, the 3 s budget, at most three clicks, by-paragraph builds,
video timing. Auto layout's wrapper groups (no role, ids `<page>-al-<n>`;
docs/spec/auto-layout.md) are read through like a website's bands, so a migrated design
animates as its free layout did. v2 adds:

- **The hero.** Each page has one hero: the largest picture (15 % of the page or more), else
  the title, else the chart. The hero gets `S`; nothing else on the page does, except
  where a choreography below says so (a timeline's rail is `R`, not `S`).
- **Sweep-follow.** When the hero is revealed by a directional effect (wipe, ink roll, brush,
  scan, route), elements that overlap its area or sit along its axis appear as the reveal
  edge passes their centre, not on their own clock (labels on a cross-section, nodes on a
  route, captions on a strip).
- **Sync.** A number and the bar, ring or chart mark that shows it start together with the
  same easing and duration (`sync`); a label follows its figure by 300 ms (v1).
- **Clicks only build content.** In presentations, click steps reveal data groups,
  comparison sides, list items and process steps (v1's rule), never decoration.
- **One direction.** Directional effects on a page share one direction: the reading
  direction (left to right; right to left on right-to-left pages), or the family's axis.

### 4.2 Cover and title page (deck `title`, first pages of other categories)

1. 0: the hero picture `S` (a `scene` duration is allowed here); a ground picture gets the
   page camera instead (`push-in` or `drift`, 5).
2. +300 after the hero's first third: eyebrow `T` (fade 500).
3. +150: the title `T` by line (`text-rise` 900); in families with a title signature
   (chalk, ink-wash, neon, Art Deco, kitsch) the title takes `S` and the picture takes `P`.
4. +250: subtitle, date, presenter `rise` 120 apart.
5. Brand and logo last (`fade` 500), never before the title.

Budget 3.6 s. Transition into the cover (a show's first page, a video's first page): `fade`
from black 900 (v1).

### 4.3 Section divider (deck `section`)

The page that changes the subject gets the deck's second transition (`X2`, 7.5) and the
strongest signature use after the cover: the section number `count-up` or `flip-board`
when it is a number ("02", "Part III" stays a fade), then the heading `S` if the family has
a title signature, else `T`; an accent shape or rule `R` across. Nothing else. 2.0 s.

### 4.4 Title and bullets (deck `content`, `agenda`)

- Title `T` (700) at 0; body `rise` at +200.
- A `list` of 2–5 paragraphs builds by paragraph on click (v1); each paragraph `rise` 400
  (`text-rise` by line in families with a title signature). An `agenda` page's numbered
  items: the numbers `count-up` (0 → n, 300) with their text, 120 apart, with the page
  (an agenda is a map, not a reveal).
- A picture beside the text gets `P` at 0 (before the title, v1 order).

### 4.5 Data and stat groups (deck `stats`)

- A stat group: the figure `count-up` (or `odometer` in families that suit it, `flip-board`
  for times and prices), its label +300 (v1). A figure with a unit ring, bar or gauge beside
  it `sync`s it (`progress-fill`).
- Two or three groups: one click each (v1); four or more in one band: the band on one
  click, groups 100 apart (`grid-ripple` from the reading start).
- The largest figure on a page (1.5 times the others or more) is the hero: it counts with
  `S`'s easing and 1600 ms, its label after.

### 4.6 Chart

`chart-grow` (1200) as the hero when the chart is the page's largest element; its title and
axis labels first (`rise`), then the marks, then the legend (`fade`), then any callout or
annotation `R` at the mark it names. A chart with one highlighted series grows the others
first, the highlight last with `pulse` once. PowerPoint: wipe (the chart as one object).

### 4.7 Timeline, roadmap, route

Detection as v1 (a rail and three or more nodes along it), extended to a route: a
connector or ornament-line with a `path` that passes near three or more nodes (within 6 %
of the page), or a dashed path across a map picture.

1. 0: the title block (`T`), with the page.
2. +300: the rail or route `route-draw` at constant speed (600 px/s, at most 2600 ms; a
   straight rail 1200, as v1); a route gets a **follower**: a 16 px dot in the accent colour
   with a 3 px ring in the page colour, or the route's own icon when an icon or small
   picture sits at its start; the follower stops on the last node and stays (it is part of
   the final state only while the show plays; static exports leave it out).
3. Each node appears when the head passes it (`sync`): shapes `squash-pop` (or the family's
   `scale-in`), pictures `iris`, text `rise`; its labels follow +100 (v1's label rule).
4. A destination mark (a flag, a pin, a summit) `draw-on` 500 after the head arrives, then
   an optional `wiggle` loop (video, title pages).

Timelines play with the page in every category (v1); 4.0 s budget. A vertical timeline
draws top to bottom (`wipe from: top`). A Gantt chart's bars `progress-fill` row by row,
120 apart, after the time axis `R`.

### 4.8 Comparison (deck `comparison`, two-column pages, before and after)

Left side at 0, right side on click (presentations) or +600 (other categories). Matching
rows on both sides take the same effect. A before/after pair of pictures: the after
picture is revealed by a draggable-looking divider: `wipe` from the centre line with a
2 px rule riding the edge (`sweep-follow`), and in video the divider sweeps back to the
middle and rests (a "slider" reveal). Two-panel memes: 4.24.

### 4.9 Quote (deck `quote`, quote posts)

The quotation mark first (`scale-in` or the family's ornament `draw-on`, 400), the quote
`text-blur` by word in calm families or `text-rise` by line otherwise (900; long quotes by
line only), the attribution +500 (`rise`). A portrait beside it `iris` at 0. No click.

### 4.10 Team and person cards (deck `team`)

A collection of items with a picture and a name: `grid-ripple` from the reading start,
80 per step of grid distance; each portrait `iris` (round or shaped pictures) or `P`; the
name +150 `rise`, the role title +100. Twelve or more people: rows, not cells, 100 apart.
One person page: the portrait `S`, the name `T`, the bio `rise`.

### 4.11 Gallery

Three or more pictures of similar size: `grid-ripple` (diagonal), each `P` (`iris` when
round, `focus-in` otherwise), 100 apart; captions follow their pictures. A full-page
gallery in video keeps its grid (auto-animate never moves elements to new places) and gets
a slow `drift` camera.

### 4.12 Map

A map picture (a `cartographic` style picture, a picture whose subject is a map, or a
page with `location` texts over a picture): the map `ken-burns` towards the first pin
(`focus` at the pin), pins `drop` one by one from the reading start (or along a route,
4.7), labels follow; a route is 4.7. Website map sections: pins drop on scroll reveal,
the map does not parallax (it would misalign the pins).

### 4.13 Product showcase

A single cut-out product with a title and a price: the product `light-sweep` (or the
family's `S`), with `depth` 0.4 and a soft shadow that tightens as it lands; the name `T`;
the price `flip-board` or `count-up` when it is a number; feature callouts `R` (leader
lines `draw-on`) with their labels; the CTA last `scale-in`. Video: the camera `push-in`
1.00 → 1.06 on the product.

### 4.14 Pricing table

A collection whose items each hold a `price`: tiers left to right 120 apart (`rise`); the
featured tier (the one with an accent fill, a badge or the largest box) last, with
`scale-in` and a `pulse` once; prices `count-up`; feature lists `rise` by line 40 apart.
Websites: hover lifts a tier (`hover-lift`) when it is a large card, else its shadow deepens (9.31).

### 4.15 Closing and call to action (deck `closing`, CTA sections)

The closing line `T`, the CTA `scale-in` with `overshoot` +400 and an `underline-draw`
under its text +300, contacts `rise` 100 apart. Presentation contacts may be a click (as the
reference template does). The closing page's transition is the deck's `X2`.

### 4.16 Website hero, sections and footer

Section 6 gives the mechanics. Choreography per section kind (`section` field):

- `nav`: fades in at 0 (200); links never stagger. Sticky navs shrink on scroll (6.4).
- `hero`: as a cover (4.2), all at load, 1.6 s budget; the hero picture gets
  `scroll-parallax` (6.3: a ground picture at 0.3 of the scroll, cut-outs at 0.12).
- `features`: on reveal, heading `T`, then items `grid-ripple` 100 apart (`rise`, icons
  `scale-in`).
- `gallery`: 4.11 on reveal; six or more pictures in a row become `h-scroll` (6.7).
- `testimonial`: 4.9 on reveal.
- `pricing`: 4.14 on reveal.
- `team`: 4.10 on reveal.
- `faq`: rows `rise` 60 apart; nothing else.
- `cta`: 4.15 on reveal.
- `contact`: `rise`; a map 4.12.
- `footer`: never animates (v1).

### 4.17 App screens

Section 6.8. A screen's entrance: header at 0 (`rise` 8 px, 280), content blocks 40 apart
(at most 8 staggered, the rest with the last), the primary button `scale-in` last; total
≤ 600 ms. Status bar, tab bar and home indicator never animate. Buttons, cards, rows and
tabs press (`tap-press`) and link to the screen they open (7.13).

### 4.18 Video pacing (`advanceAfter`)

Video, mobile video and story pages are timed; every page gets `advanceAfter`:

1. **A time label on the page wins.** A text matching a time range (`0–4초`, `00:00-00:10`,
   `0:12–0:18`, `4–8 s`, in any digits) gives the page's slot; the page's time is the slot
   minus the incoming transition (so the exported video's timestamps match the labels).
   Labels are checked for consistency across pages (each starts where the previous ended);
   if they disagree, they are ignored and the report says so.
2. Else v1: the end of the sequence plus reading time (250 ms a word, CJK 120 ms a
   character, 2.5 s at least, 8 s at most), rounded to 100 ms.
3. Stories: at most 15 s a page (the platforms' frame limit).
4. The sequence ends within 45 % of the page's time; longer sequences are compressed
   (delays first, then durations to 70 %).
5. The last page holds 1.0 s longer than its time; a video never ends on a transition.
6. Rhythm: consecutive pages' times differ by at least 300 ms unless labelled, so a reel
   does not tick like a metronome (the shorter page is the one with fewer words).
7. Transitions: the family's `X` between pages, `X2` at chapter changes (a page whose
   title style or layout differs from the previous one); a cut (no transition) every third
   page in `photo-cinematic`, `meme` and `neo-brutal` reels.
8. Hand-made video templates (`video`, `mobile-video`, `social-story`; no `motion.version`)
   set their own times: every page is timed and lasts at least 0.4 s, the motion checker's
   shot-length floor (checker.md, `shot-length`), so short montage shots are allowed; the
   first auto entrance starts within 1 s. Other hand-made timed templates keep pages over
   2 s. Acceptance (`flagship-motion-crafts.test.ts`):
   `<id> times every page and opens with motion in its first second`.

### 4.19 Story (social story, by the video rules)

A story is a vertical page read in 3–8 s: the hero `S` at 0, the headline `T` at 300, the
rest within 1.6 s, the CTA or sticker (`scale-in`, `wiggle` once) last; then the page's
loop (`L`) for the rest of its time. Multi-page stories use the video rules (4.18) with
the family's transition; a progress row (if the template draws one) `progress-fill`s with
the page's time.

### 4.20 Posts, banners, invitations, cards, announcements, and every design shown on screens

A short intro (2.5 s budget) and then stillness, except at most two subtle loops (7.13; one
until 2026-10-22). One considered entrance sequence, no clicks. The same rules hold for
quote cards, posters, flyers, infographics, photo collages and YouTube thumbnails, with
their own choreography (7.13):

- **Post (square, portrait):** hero `S`, headline `T`, details `rise` 100 apart, the handle
  or footer still.
- **Banner (wide, short):** left to right along its length (or the reading direction): the
  picture `P` with a slow `drift`, the headline `T`, the CTA `scale-in`; 2.0 s.
- **Invitation:** the frame or border first (`draw-on`, from the centre outwards), then the
  ornaments (`S` of the family), the names or title (`T`, `track-in` for formal families),
  the date and place `rise`, the RSVP last. Wedding and gala families may add one `sheen` or
  `fall-loop` petals.
- **Card (greeting, thank-you):** the picture `S`, the greeting `T`; celebratory subjects
  (birthday, award, congratulations, new year) a `confetti` burst at the greeting's end.
- **Announcement:** the news word or date first (`stamp` or `flip-board`), then the headline
  `T`, then details.

### 4.21 Logo reveal

Logo templates (and `logo` elements on covers) reveal in at most 1.5 s, 2.4 s with a
family signature:

1. The mark: an inlined SVG mark `draw-on` (outlines, 700) then its fills `fade` (300);
   a raster or complex mark the family's `S` (`stamp`, `ink-roll`, `plate-register`,
   `neon-on`, `stitch`…).
2. +500: the wordmark (`brand`) `track-in` or `text-rise`, by grapheme only for short Latin,
   Cyrillic or Greek names; a right-to-left wordmark `rise` whole (no segmented effect,
   7.11, and no letter-spacing, which breaks Arabic joining).
3. +300: the descriptor (`subtitle`) `fade`.
4. Optional end: `sheen` once (gold, foil, glass).

Example, `logo-marola-repair-stamp-g7037` (surf-retro, flat-vector; a stamp-like round mark
over "marola", "Reparação de pranchas"): 0 the mark (`asset:w2-surf-g7037.svg`) `stamp`
(rotation −8° to its own, lands at 120 ms, ink spread 300); 450 "marola" `text-rise` by
grapheme (6 graphemes × 40, 600); 950 "Reparação de pranchas" `fade` 400. Ends at 1350.

### 4.22 Picture page (deck `picture`)

The picture is the page: `S` at `scene` length, or `ken-burns` with `focus-in`; its caption
by `sweep-follow`; title after. In video the picture's `ken-burns` spans the page's time.

### 4.23 Two-content page

The picture side `P` at 0, the text side `T` +300 (v1 order), each side's parts in reading
order; nothing on click unless the text side is a list.

### 4.24 Meme and joke formats

Detected by the template's tags, its page name or its layout (the planned meme templates
carry the format in their tags: `tier list`, `alignment chart`…). All in the `meme` family
unless the template's style says otherwise.

| Format                               | Choreography                                                                                                                                                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two-panel comparison ("this / that") | Top or left panel with its caption at 0 (`P`, caption `caption-slam`), hold 900, the second panel `crash-zoom`-in or a hard cut with `shake`, its caption slams +200. Presentations: the second panel on click    |
| Tier list                            | Row labels (S, A, B, C, D) `block-slam` from the left, 80 apart; then the items `tier-drop` into their rows from the best row down, 140 apart; the last item in the worst row lands with a `shake` and a `wiggle` |
| Alignment chart                      | The 3 × 3 grid `draw-on`; axis labels `rise`; cells `grid-ripple` from the centre ("true neutral" first), captions `typewriter`                                                                                   |
| Starter pack                         | Title `caption-slam`; items `drop` (cut-outs) one by one in reading order with a seeded tilt, 160 apart; each label `typewriter` after its item                                                                   |
| Iceberg                              | The page is tall: the camera `descend`s level by level (stops 900 at each band), each level's items `rise` as the camera arrives; the deepest level's text `glitch-in`                                            |
| Galaxy brain                         | Panels top to bottom one per beat (click in presentations, 900 apart elsewhere); each brain picture `glow-up` one level brighter than the last, the final one with `fireworks`-like sparkles (`glitter`)          |
| Bingo                                | Grid `draw-on`, cells `grid-ripple`; on clicks (presentations) or after the grid (video), seeded cells get a `stamp` dauber mark; "BINGO" `caption-slam` when a line completes                                    |
| Joke flowchart or Venn               | Boxes in flow order `scale-in`, arrows `annotate` (arrow) between them as the flow reaches them; Venn circles `iris` one by one, the overlap's label last with `wiggle`                                           |
| Fake chat                            | Bubbles `chat-pop` in order with typing dots before each (700 seeded), sides from geometry; timestamps `fade`; the punchline bubble gets `shake`                                                                  |
| Fake error dialog                    | The window `popup-slam` with a shake, its icon `blink` twice, the buttons `rise`; a second dialog may slam on top 600 later (cascading dialogs, offset 24 px)                                                     |
| Fake headline                        | The masthead `fade`, the headline `newsflash` transition in decks or `caption-slam` on the page, the photo `halftone-develop`, the subhead `typewriter`                                                           |
| Fake receipt                         | The receipt feeds out of the top edge on twos (`fly-down` steps), lines `typewriter` 80 apart, the total `odometer`, a `stamp` ("PAID", "NOPE") at the end                                                        |
| Joke award                           | The frame `draw-on` from the centre, the award title `wordart-bounce` or `track-in` + `sheen` by family, the name `text-pop`, the seal `stamp`, `confetti`                                                        |
