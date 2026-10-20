# Task: English search tags for design templates

`input.json` in this directory is an array of design templates (posters, social posts, cards,
presentations, resumes, apps, websites…) from a template gallery. For each one, write its
**complete, final list of English search tags** and save all of them to `output.json` in this
directory as one JSON object: `{ "<template id>": ["tag", "tag", …], … }` — every id of
`input.json`, nothing else. Do not modify or create any other file. Do not run network commands.

Evidence per template: `category`, `name`, `description`, current `tags`, `styles` (art-style ids with
their English names), `looks` (layout and visual-trait ids with their English names), `palette` (hex colours), `text` (an excerpt of the words on the design, any
language), and `pictures` (the artwork it ships: kind, description and the art direction it was
generated from: subject, medium, mood). Read the evidence carefully; the pictures and the on-canvas
text tell you what the template really shows and is for.

## What the tags are for

People type a few words into the gallery search box ("retro concert poster", "cute kids
worksheet", "watercolor wedding invitation", "coffee shop menu", "real estate flyer",
"Diwali", "black and white resume"). Tags are what makes the template come up for the searches it
deserves. Every tag must be a word or short phrase a real user would plausibly type.

## Cover these facets (when the evidence supports them)

1. **Subject and objects** — what is depicted or discussed: `coffee`, `ceramics`, `bicycle`,
   `mountains`, `vinyl`, `cat`, `bowl`, `botanical`.
2. **Use and occasion** — what someone would make with it: `event promotion`, `workshop`,
   `class schedule`, `sale`, `wedding`, `birthday party`, `grand opening`, `fundraiser`,
   `product launch`, `pitch deck`, `job application`.
3. **Audience and industry** — `small business`, `restaurant`, `nonprofit`, `kids`, `students`,
   `teachers`, `real estate`, `healthcare`, `tech startup`, `fitness`.
4. **Mood and character** — `calm`, `playful`, `elegant`, `bold`, `warm`, `cozy`, `festive`,
   `serious`, `whimsical`, `nostalgic`.
5. **Notable composition features** — only distinctive ones: `top-down`, `large numeral`,
   `full-bleed photo`, `circle frame`, `grid`, `collage`, `split layout`, `big headline`.
6. **Style words people search** — when the template has `styles`, include the plain words people
   use for those styles: `hand-drawn`, `doodle`, `retro`, `vintage`, `watercolor`, `crayon`, `cute`,
   `minimalist`, `linocut`, `woodcut`, `gouache`, `collage`, `photo`, `illustrated`, `3D`,
   `flat`, `line art`, `pixel art`, `art deco`, `ink`. They must agree with the styles and the
   pictures (no `watercolor` on a template whose styles and pictures say photograph).
7. **Colour** — only when it is meaningful for search: a dominant scheme (`pastel`,
   `black and white`, `earth tones`, `neon`, `gold`, `navy and gold`) or a clear main colour
   (`blue`, `pink`). Do not list every palette colour, do not translate hex codes into rare paint names.
8. **Place and culture** — real places and cultures the template is about (`Oaxaca`, `Mexico`,
   `Seoul`, `Ghana`, `Lunar New Year`), and the language of the design if the current tags name it.

About **12–20 useful tags** is the guide. It is not a quota: a sparse template may honestly have
9; never pad with vague or repeated ideas just to reach a count. Hard maximum 22.

## Keep, fix, remove

- **Start from the current tags.** Keep every current tag that is accurate and searchable, exactly
  as written, except for the fixes below.
- Keep current tags that equal the category id (e.g. `social-post`, `business card`) and current
  language names (e.g. `English`, `Arabic`). Do not **add** tags that only repeat the category id or
  its plain form (`poster` on a poster, `social post` on a social-post) — the category already
  covers that.
- **Remove**:
  - process or meta words: `editable`, `original artwork`, `original`, `artwork`, `practical`,
    `material`, `design`, `template`, `layout`, `content`, `high quality`, `customizable`,
    `print-ready`, `four colours`, `three colors`, `a`, `and`, and similar words that describe how the
    template was made rather than what it is;
  - bare language codes (`en`, `fr`, `zh`, `ar-SA`);
  - sentences, slogans or headlines copied from the on-canvas text (`A good record. A shared
evening.`, `SIDE A · ACCRA`, `Reserve your seat`) — the on-canvas text is already searchable;
  - invented business, product or brand names that only exist in the sample copy (`Barro y Brote`,
    `Silkrail`), and words that only come from them;
  - tags that contradict the pictures, the styles or the purpose (a style word the picture does not
    have, a subject that is not there).
- **Casing**: lowercase, except proper nouns (places, languages, nationalities, holidays and
  festivals, real people): `Paris`, `Japanese`, `Christmas`, `Diwali`, `Lunar New Year`. Style
  and art-movement words stay lowercase (`art deco`, `bauhaus`). You may fix the casing of a
  current tag that is a proper noun (`dunhuang` → `Dunhuang`).
- **No duplicates**, comparing case-insensitively; avoid near-duplicates that add nothing
  (`flower` and `flowers` — keep one; `cafe` and `café` — keep `cafe`).
- **Prefer short common words over long compounds.** Tags are mostly 1–2 words, at most 3
  (`coffee shop`, `birthday party`, `pottery class`). Instead of `hand-pinched clay bowl study` write
  `clay`, `bowl`, `pottery`. A useful specific word (`highlife`, `kente`, `matcha`) is good; a long
  descriptive phrase that nobody would type is not.
- English only (proper nouns may keep their diacritics: `Zürich`, `São Paulo`). No hashtags, no
  emoji, no punctuation except hyphens, apostrophes and `&`.

## Examples

Input (abbreviated):

```json
{
  "id": "accra-vinyl-listening-astra150",
  "category": "social-post",
  "name": "Accra Highlife Listening Room",
  "description": "Accra Highlife Listening Room. Retro print graphics with Syne and Outfit typography, editable artwork and practical content.",
  "tags": [
    "social-post",
    "en",
    "Accra",
    "music",
    "retro",
    "vinyl",
    "English",
    "A good record. A shared evening.",
    "SIDE A · ACCRA"
  ],
  "palette": ["#783F32", "#FFF0D8", "#EDBA73", "#985B45", "#CFD0AC"],
  "text": "SIDE A · ACCRA | A good record. A shared evening. | Highlife listening session Bring one record you love. | Friday · 7 pm · Osu"
}
```

Output:

```json
"accra-vinyl-listening-astra150": ["social-post","Accra","Ghana","music","retro","vinyl","English","highlife","records","listening party","music night","event promotion","community","African music","vintage","warm"]
```

Input (abbreviated):

```json
{
  "id": "mobile-app-muscat-trail-parcel-outdoor-notebook-g4542",
  "category": "mobile-app",
  "name": "Muscat Trail Parcel Outdoor Notebook",
  "tags": [
    "Muscat",
    "Arabic",
    "outdoor preparation",
    "packing notebook",
    "equipment notes",
    "packaging",
    "gouache",
    "large numeral",
    "four colours"
  ],
  "styles": ["gouache-flat (Flat gouache)"],
  "looks": ["typographic (Typographic)"],
  "text": "Trail Parcel | 09:41 | جهّز أغراضك للخطة الفعلية | … | ثلاثة أمور مفيدة للتحقّق | …",
  "pictures": [
    {
      "kind": "illustration",
      "subject": "A small plain canvas pouch with a folded brimmed hat, an unmarked reusable water bottle and a paper sleeve, original hand-painted packaging study…",
      "medium": "Original tactile gouache still lifes of unbranded reusable outdoor packaging…"
    }
  ]
}
```

Output:

```json
"mobile-app-muscat-trail-parcel-outdoor-notebook-g4542": ["Muscat","Oman","Arabic","outdoor preparation","packing notebook","equipment notes","packaging","gouache","large numeral","packing list","checklist","trip planner","hiking","outdoor","travel","hand-painted","still life","illustrated","typographic","app UI"]
```

Input (abbreviated):

```json
{
  "id": "quote-local1000-typographic-editorial-g20989",
  "category": "quote",
  "name": "On Character. Theatre Type Quote",
  "tags": [
    "quote",
    "style",
    "character",
    "Rachel Zoe attribution",
    "theatre poster",
    "didone",
    "typographic",
    "coral",
    "cool grey",
    "editorial",
    "curtain",
    "square card"
  ],
  "styles": ["woodcut (Linocut and woodcut)"],
  "looks": ["typographic (Typographic)", "editorial-layout (Editorial layout)"],
  "text": "ON CHARACTER | Style is a way to say who you are without having to speak. | Style | Rachel Zoe | THE STYLED ALMANAC · ISSUE No. 04",
  "pictures": [
    {
      "kind": "illustration",
      "subject": "Create an original tall, narrow theatre-print artwork: a dramatic single side-stage curtain gathered by a hidden tie… seen close up from backstage. Three broad sculptural folds, woven fabric grain…"
    }
  ]
}
```

Output:

```json
"quote-local1000-typographic-editorial-g20989": ["quote","style","character","Rachel Zoe","theatre","theatre poster","stage curtain","curtain","fashion quote","inspirational quote","didone","serif","typographic","editorial","woodcut","printmaking","coral","cool grey","square card"]
```

Input (abbreviated):

```json
{
  "id": "card-barro-workshop-imprint-g13142",
  "category": "card",
  "name": "Barro Workshop Imprint Card",
  "description": "One thumb-marked clay bowl fills a calm workshop card like a collector’s object label.",
  "tags": ["card", "barro", "workshop", "imprint"],
  "styles": [
    "photo-editorial (Natural-light editorial photo)",
    "photo-aerial (Top-down and aerial photo)"
  ],
  "looks": ["still-life (Still life)"],
  "palette": ["#DDE2D8", "#305B59", "#A96549"],
  "text": "Barro y Brote | Cerámica a mano, sin prisa. Deja que la imperfección te guíe. | Sábado 12 de septiembre · 11 h | Estudio Terracota, Oaxaca También por Zoom | 14 plazas · $680 MXN Barro incluido | Imparte Lucía Mendoza, alfarera | Reserva tu lugar",
  "pictures": [
    {
      "kind": "photo",
      "subject": "One hand-pinched unfinished clay bowl, small seedling beside it, on a pale gray-green ceramics table, top down with the bowl central and very large, visible thumb marks, soft north-window light. Dark green and earthy clay accent…"
    }
  ]
}
```

Output:

```json
"card-barro-workshop-imprint-g13142": ["card","workshop","pottery","ceramics","clay","bowl","handmade","pottery class","craft workshop","class invitation","Oaxaca","Mexico","Spanish","still life","top-down","photo","calm","earthy","sage green"]
```

## Language of templates marked `detectedLang: "und"`

The language detector could not tell the language of some templates (short copy, names, logos);
their records carry `"detectedLang": "und"`. For each of them only, also decide the language the
on-canvas copy (`text`) is written in and save all of them to `lang.json` in this directory as
`{ "<template id>": "<ISO 639-1 code>", … }` (`en`, `es`, `id`, `de`…). Judge by the words, not by
the place the template is about. Write no `lang.json` when no record is marked.

## Before you finish

Check `output.json` with a small script: it parses as JSON, has exactly the ids of `input.json`,
every list has 3–22 non-empty strings, no case-insensitive duplicates, no bare language codes and
none of the removed process words; `lang.json`, when written, has exactly the marked ids and
two-letter codes. Fix and rewrite it if anything fails.
