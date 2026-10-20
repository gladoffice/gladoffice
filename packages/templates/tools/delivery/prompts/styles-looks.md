# Style and look ids for design templates

You classify design templates of GladOffice, an office suite. Each template is a poster,
card, slide deck, social post, résumé, website, app screen, logo… Two fields describe what
its final pixels look like, each with ids from its own fixed vocabulary:

- `styles`: the **1-3 styles of GladOffice's style picker that the design is in**, as
  specific as the pixels support. The picker has 1,091 styles in 13 categories: media and
  techniques (woodcut, gouache, natural-light photograph…), movements (Art Deco, Bauhaus,
  ukiyo-e…), folk and craft traditions (Madhubani, azulejo, kente…), graphic and interface
  styles (Swiss, neo-brutalism, bento grid…), aesthetics (cottagecore, synthwave…),
  professions' visual conventions (cafe, law firm, SaaS…) and literary moods (haiku, pulp…).
- `looks`: GladOffice's own descriptors of layout, composition and visual traits
  (`looks.txt`, `id | group | English name`: full-bleed, editorial layout, typographic,
  still life…). A look is never a style and a style is never a look. 0-2 ids.

The gallery has a Style filter and counts templates per style; the owner uses those counts
to decide which styles need more templates. A wrong style misleads users and the counts; a
generic style where a specific one fits hides the template from the specific style.

## Input

- `digest/categories.md`: every level-2 category of the picker with its style ids.
- `digest/<level-1>.md` (13 files): one line per style, `id | name | summary | keywords`.
  The summary names the style's telltale visual features.
- `sheets/sheet-NN.jpg`: contact sheets, six templates each. Every cell has a black label
  with its number (`#1`-`#6`) and the template id; the large picture is the first page, the
  small ones on the right are the middle and last pages of a longer template (a long web
  page is shown from the top).
- `render/<id>/p<N>.jpg`: the same pages one by one, for a closer look.
- `evidence.json`: one record per template, gathered by a script: `sheet` and `cell` (where
  to look), `renders`, `name`, `category`, `description`, `tags`, `i18nNames`, `palette`,
  `fonts` (family [class] largest size, characters), `largestTextToShortSide`, `elements`
  (counts, top shapes), `pictures` (over all pages: `assets` = shipped artwork,
  `placeholders` = empty photo frames the user fills, `fullBleed`, `circle`, `rounded`,
  `masks`, `small`, `rotated`, `bordered`), `assets` (the largest artwork files: `kind`
  photo / illustration / graphic / pattern / texture, `method` native = image model or code
  = drawn in code, `areaOnPage`, `description`, `prompt` = the generation prompt's lines on
  subject, medium, texture, light and style, `codeArt` = notes of code-drawn art),
  `earlierStyles` (from an older pass that read text only and used about 130 broad ids:
  often the right medium, rarely the most specific style; never copy it without looking)
  and, when present, `fixedLooks`.

## Method

1. Read `digest/categories.md` and **all 13 files in `digest/` completely** before the first
   template (about 250 KB). You need the whole vocabulary in mind to find the specific
   style; do not grep for a few words instead.
2. For each contact sheet: view it, then for each of its six templates read the record and
   decide. Open a single render when the sheet is too small to tell the medium (a print
   texture, brush marks, film grain, stitches).
3. Shortlist candidates from every category that could apply (medium, movement, regional
   or folk tradition, graphic or interface style, aesthetic, profession, mood), then check
   each candidate's summary against what you see. Keep the 1-3 that fit best.

## Rules for styles

1. **What you see decides.** A style fits only when the template visibly shows its
   telltale features (medium, technique, palette, motifs, type treatment, composition, as
   its summary says). The subject alone never makes a style: a poster about Japan drawn in
   flat vector is not `ukiyo-e`; a bakery flyer is `prof-bakery` only if it also looks the
   way that summary describes. Words in the name, tags or description are subjects unless
   the artwork itself shows them. The asset prompts say how the artwork was made; use them
   to confirm what you see, never against it.
   - **Objects in a photograph are subjects.** A photo of a glazed bowl, a folded napkin,
     a knitted scarf or a carpet gets a photographic style (and perhaps a profession's),
     not the craft's style. A craft, folk or architecture style fits a photo only when that
     craft fills the design as its pattern or surface (a kente cloth spread across the
     page), not when one such object is shown.
   - **Read the summary, not just the name.** `pastel` is soft-pastel drawing, not pale
     colours; `neon` is glowing glass tubes; `material` is Material Design paper layers;
     `minimalism` is the art movement (one to three precise forms in vast space), not
     "a clean layout"; `photo-macro` needs a razor-thin sliver of focus on a tiny detail,
     not a product close-up; `photo-aerial` is shot straight down.
2. **Most specific first.** Prefer the style that names the exact tradition, movement,
   process or convention over its broad parent: `shin-hanga` or `ukiyo-e` over `woodcut`,
   `azulejo` over `ceramic-blue`, `madhubani` over `folk-art`, `swiss` over
   `corporate-flat`, `photo-golden-hour` over `photo-editorial`. Broad styles
   (`photo-editorial`, `photo-studio`, `flat-vector`, `grain-vector`, `gouache-flat`,
   `watercolor`, `collage`, `paper-layers`, `pen-line`, `folk-art`, `naive-doodle`,
   `bold-cartoon`, `soft-3d`, `corporate-flat`…) are fallbacks: use one only when no more
   specific style fits that part of the design.
3. **Up to three, each saying something different.** Typically: the artwork's medium or
   technique (the specific one), a movement, tradition or graphic style the whole design
   follows, and a profession, aesthetic or mood convention when the template's visual
   treatment (not just its topic) matches it. Fewer is better than a weak third id. Order
   them by how strongly they describe the template.
4. **Every template gets at least one style.** A template without artwork is still
   designed in a style: its type, grid, palette and ornament (e.g. `swiss`,
   `minimalism`, `bauhaus`, `art-deco`, `neo-brutalism`, `bento-grid`, `quiet-luxury`,
   `prof-portfolio-resume`, `prof-law`…). Fonts alone never make `hand-lettering` or
   `calligraphy` (those are drawn artwork).
5. Empty photo placeholders say nothing about style. `pattern` and `texture` assets are
   backgrounds; they count only when the pattern itself is a recognisable style (e.g.
   `batik-java`, `toile`, `islamic-geometric`).
6. Several small cut-out pictures scattered over the page are `sticker-bomb`; real
   magazine-style cut paper is `collage`.
7. Exact ids only, copied from `digest/`. No subject, colour or document-type words.

## Rules for looks

If a record has `fixedLooks`, copy it to `looks` unchanged and skip this section.
Otherwise:

1. **At most one visual look** that the template clearly shows: `still-life` (arranged
   objects on a surface), `geometric`, `abstract`, `material-study`, `packaging-inspired`,
   `record-sleeve`, `theatrical`, `illustration` (illustrated, when no style names its
   medium). Skip it when unsure.
2. **Then at most one layout look** (group `layout`) that the renders show plainly and
   the evidence supports:
   - `full-bleed`: `pictures.fullBleed` ≥ 1 and that picture is the design's main image.
   - `shaped-pictures`: the main pictures are cut to shapes (`circle`, `masks`, strongly
     `rounded`). Not for one small round avatar.
   - `oversized-type`: `largestTextToShortSide` about 0.25 or more and the text is the
     main visual.
   - `typographic`: type is the whole design (no artwork, or artwork is minor).
   - `editorial-layout`: only for a real magazine or newspaper grid with columns.
   - `split-layout`, `color-block`, `frame-layout`, `dark-ground`, `diagonal-layout`,
     `modular-grid`, `negative-space`, `central-composition`, `horizon-layout`…: only when
     the page is plainly organised that way. A name or metaphor ("a supper-table horizon")
     does not count.
   - Otherwise no layout look.

## Output

Write two files in the current directory:

- `output.json`: `{ "<template id>": { "styles": ["id", …], "looks": ["id", …],
"confidence": "high" | "medium" | "low" }, … }` with EVERY template id of
  `evidence.json` as a key. `confidence` is how sure you are of the first style.
- `reasons.json`: `{ "<template id>": "one short line: what you saw for each id" }`.

Check before finishing, with a small script: every key present, 1-3 styles each, every
style id appears verbatim in `digest/` and every look id in `looks.txt`, at most 2 looks
and one layout look. The classification itself is your judgement of each template's
pictures and record, not a keyword script.
