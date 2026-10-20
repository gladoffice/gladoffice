# Style and look ids for design templates

You classify design templates of GladOffice, an office suite. Each template is a poster,
card, slide deck, social post, résumé, logo… with artwork pictures. Two fields describe what
the final pixels look like, each with ids from its own fixed vocabulary
(`id | group | English name`):

- `styles` (`styles.txt`): the styles of GladOffice's style picker the artwork is in: its
  medium, technique, genre or movement (woodcut, watercolour, natural-light photograph, Art
  Deco…). 0-3 ids.
- `looks` (`looks.txt`): GladOffice's own descriptors of the layout, composition and visual
  traits (full-bleed picture, editorial layout, typographic, still life…). A look is never a
  style and a style is never a look. 0-2 ids.

The template gallery has a Style filter, a Looks filter and a multilingual search built on
these ids: a wrong id misleads users, a missing one only hides a template. **When the
evidence is thin, write fewer ids, never guesses.**

## Input

`evidence.json` is an array, one record per template, gathered by a script:

- `name`, `category`, `description`, `tags`, `i18nNames`: what the template is about. These
  say what the design shows, rarely how it is drawn; never take a medium from a subject word
  (a tag "watercolour" on a paint-shop flyer is a subject, unless the artwork itself is
  described as watercolour).
- `fonts`: families with their AUTHORING.md class, largest size and character count.
- `largestTextToShortSide`: the largest font size divided by the page's short side.
- `elements`: counts of text, shape, line, group elements and the most used shape ids.
- `pictures` (over all pages): `assets` = pictures with shipped artwork; `placeholders` =
  empty photo frames the user fills (NOT artwork, say nothing about style); `fullBleed` =
  pictures covering at least 85 % of a page; `circle` = pictures cut to a circle or
  ellipse; `rounded` = strongly rounded corners; `masks` = organic shape outlines (blob,
  heart, arch…); `small` = pictures under 4 % of the page; `rotated`; `bordered`.
- `assets`: each artwork file the template uses: `kind` (photo / illustration / graphic /
  pattern / texture), `method` (native = image model, code = drawn in code), `generator`,
  `areaOnPage` (largest share of a page it covers), `uses`, `png` (often a transparent
  cut-out), `description`, `prompt` (the lines of the generation prompt about subject,
  medium, texture, light, style and mood) and `codeArt` (the art-direction notes and what
  the SVG/HTML source draws).

## Rules

1. **Styles: the medium of the artwork first**, only what the asset records support (`kind`,
   `prompt`, `description`, `codeArt`).
   - A **photo** gets a photographic id when one fits the prompt: `photo-editorial`
     (natural-light editorial or documentary photograph), `photo-studio` (studio photograph
     on a plain coloured backdrop or seamless), `photo-macro` (macro), `photo-aerial`
     (top-down or aerial), `photo-architecture`, `photo-film`, `photo-golden-hour`,
     `photo-lowkey`, `photo-highkey`, `photo-cinematic`, `photo-bw`, `photo-flash`… Use the
     light and medium lines: "medium-format editorial photograph", "natural window light"
     → `photo-editorial`; "studio backdrop", "seamless paper", "studio strobe" →
     `photo-studio`. `photo-macro` only when the prompt says "macro" or "extreme
     close-up"; a "close crop", "close-up" or "cropped close" is not macro. Arranged objects on a surface (product, food, tools) also
     get the look `still-life`. If the prompt says only "photograph" with nothing about
     light or setting, give no photographic id rather than guess one (the look `still-life`
     may still apply).
   - An **illustration** gets its drawing, painting, print or craft medium as the prompt or
     code notes name it: gouache → `gouache-flat`; watercolour → `watercolor`; linocut,
     woodcut, wood-block or relief print → `woodcut`; wood engraving → `wood-engraving`; pen and ink, ink line with wash → `pen-line`; ink wash
     (Chinese/sumi) → `ink-wash`; coloured pencil → `colored-pencil`; crayon → `crayon-book`;
     marker → `marker-sketch`; doodle → `naive-doodle`; brush pen → `brush-pen`; screen print
     → `gig-poster`; risograph → `risograph`; paper cut-out layers → `paper-layers`;
     collage or torn paper → `collage`; clay → `clay`; folk art → `folk-art`; a diorama of toy
     figures → `toy-diorama`; hand lettering → `hand-lettering`; calligraphy →
     `calligraphy`; sign painting → `sign-painting`; enamel sign → `enamel-sign`; embroidery →
     `embroidery`; flat vector → `flat-vector`; grainy vector → `grain-vector`; isometric →
     `isometric`; bold outline cartoon → `bold-cartoon`; kawaii is not an id (use the
     medium); 3D render soft and toy-like → `soft-3d`; and so on through the vocabulary.
     If an illustration names no medium at all, give no style; the look `illustration` is
     the honest fallback.
   - **Code-drawn art** (`method: code`): take the medium from its notes; flat SVG shapes
     with no other description → `flat-vector`; a geometric pattern → the look `geometric`.
   - A **graphic** asset (badge, emblem, icon, ornament) has a medium only if described.
   - `pattern` and `texture` assets are backgrounds, not the artwork; they support at most
     the look `pattern-field`.
   - Several assets in different media (decks, mobile videos): name the dominant medium
     (largest `areaOnPage`, most `uses`) and at most one more; never one id per asset.
   - A template with no artwork assets gets no medium id.
   - **Fonts never give a medium.** A script or hand-drawn font does not make the design
     `hand-lettering` or `calligraphy` (those are drawn artwork). Fonts can only support
     the looks `typographic` or `oversized-type`.
   - Then at most one design style when the prompt or description names it (`swiss`,
     `scandi`, `memphis`, `bauhaus`, `isotype`, `cartographic`…). Skip it when unsure.
2. **Looks: at most one visual look** that the evidence clearly shows: `still-life`,
   `geometric`, `abstract`, `material-study`, `packaging-inspired`, `record-sleeve`,
   `theatrical`, `illustration`. Skip it when unsure.
3. **Then at most one layout look** (group `layout`) where the facts show it:
   - `full-bleed`: `pictures.fullBleed` ≥ 1 and that picture is the design's main image.
   - `shaped-pictures`: the main artwork pictures are cut to shapes (`circle` or `masks`, or
     strongly `rounded` for most pictures). Not for one small round avatar on a big page.
   - `oversized-type`: `largestTextToShortSide` about 0.25 or more and the text is the
     main visual.
   - `typographic`: type is the whole design (no artwork, or artwork is minor).
   - `editorial-layout`: ONLY when the description or tags explicitly mention a magazine,
     editorial layout, newspaper, columns or editorial grid. It is never a default.
   - `split-layout`, `color-block`, `frame-layout`, `dark-ground`, `diagonal-layout`,
     `modular-grid`, `negative-space`, `central-composition`…: only when the description
     says so explicitly (e.g. "split", "colour blocks", "framed", "on a dark ground").
   - Descriptions are written in a figurative house style ("a bold schoolbook horizon",
     "a supper-table horizon", "framed by botanicals"). A layout word counts only when it
     describes the physical arrangement of the page: `horizon-layout` needs a real horizon
     or horizontal division line that organises the page (e.g. landscape artwork across the
     page with text above or below the line); a name or metaphor using "horizon",
     "frame", "column" or "diagonal" does not count.
   - Otherwise no layout look.
   - Several (about 3+) small cut-out pictures (often `png`, `small`, `rotated`) scattered
     over the page are the style `sticker-bomb`, not a look.
4. **Exact ids only**, style ids copied from `styles.txt`, look ids from `looks.txt`. No subject, colour or document-type words.
   Never use groups `world-folk`, `art-movement`, `literature`, `profession`, `genre`,
   `east-asian`, `world-contemporary`, `animation`, or design styles other than those in
   rule 2, unless an asset's prompt names that style or clearly describes it (e.g. "ukiyo-e
   woodblock print", "Art Deco poster").
5. **0-3 styles and 0-2 looks per template**, styles ordered media first, looks visual
   first, then layout. No duplicates. Empty lists are allowed when nothing is supported (e.g.
   no artwork and no clear layout fact).

## Output

Write two files in the current directory:

- `output.json`: `{ "<template id>": { "styles": ["id", ...], "looks": ["id", ...] }, ... }`
  with EVERY template id of `evidence.json` as a key (empty arrays when nothing is
  supported).
- `reasons.json`: `{ "<template id>": "one short line: the evidence for each id" }`.

Check before finishing: every key present, every style id appears verbatim in `styles.txt`
and every look id in `looks.txt`, at most 3 styles and 2 looks, at most one layout look. A small script is fine for that check; the
classification itself is your judgement over each record, not a keyword script.
