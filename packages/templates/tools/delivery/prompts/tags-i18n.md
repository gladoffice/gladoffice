# Task: Chinese and French search tags for design templates

`input.json` in this directory is an array of design templates (posters, social posts, cards,
presentations, resumes, apps, websites…) from a template gallery. For each one, write its
**complete, final list of Simplified Chinese search tags and of French search tags**, and save all
of them to `output.json` in this directory as one JSON object:

```json
{ "<template id>": { "zh": ["…", "…"], "fr": ["…", "…"] }, … }
```

Every id of `input.json`, nothing else. Do not modify or create any other file. Do not run network
commands.

Evidence per template: `category`, `name`, `description`, `tags` (the final **English** tags, already
reviewed: they describe the subject, use, audience, mood, composition and colour), `styles` (the
template's art styles with English and Chinese names), `looks` (its layout and visual traits, named
the same way), and the current `zh` and `fr` entries (`name`
and `tags`).

## What the tags are for

Chinese and French users type a few words into the gallery search box. Tags are what makes the
template come up for the searches it deserves. Write the words **a Chinese user in mainland China
would actually type** and **a French-speaking user would actually type** for this template — natural
search words, not word-for-word translations of the English tags. Cover the same ideas as the English
tags (subject and objects, use and occasion, audience and industry, mood, notable composition,
meaningful colour, places and culture); where an English tag has no natural local equivalent that
anyone would search, leave it out rather than inventing a calque; where local users commonly search a
different or additional word for the same idea, use that.

Count: roughly the same number as the English tags (usually within ±3 of it), at most 20 per
language. No padding with vague or repeated ideas.

## Keep, fix, remove

- **Start from the current `zh` / `fr` tags.** Keep every current tag that is accurate, natural and
  searchable, as written, except for the fixes below.
- Keep current tags that name the category (a poster's word for "poster", etc.) and language names;
  do not **add** tags that only repeat the category — the category is already searchable.
- **Remove**:
  - process or meta words ("editable", "original artwork", "artwork image", "design", "template"
    and their Chinese/French equivalents such as 可编辑, 艺术图像, 模板, modifiable, illustration
    originale, modèle);
  - the template's own full name copied as a tag (the name is already searchable);
  - tags that only restate one of the template's `styles` (style names are searchable in every
    language already) — but keep subject words;
  - invented business or brand names from the sample copy, and tags that contradict the English
    tags or the description;
  - long descriptive phrases nobody would type.
- Real places: use the usual local form (Chinese: the standard Chinese name of the city or country
  when one is in common use, otherwise the Latin name; French: the French exonym, e.g. Londres,
  Pékin, Le Caire). Real people keep their names.
- **Chinese**: Simplified Chinese only (never Traditional characters); short words, usually 2–6
  characters; no spaces inside Chinese words; Latin only for names, acronyms and brands people type
  in Latin (AI, UI, DJ, YouTube…).
- **French**: lowercase except proper nouns and acronyms; correct accents; the apostrophe as
  written in the current tags (’ or '), not mixed within a template; short words or phrases of at
  most 4 words.
- **No duplicates** within a language (case-insensitive); avoid near-duplicates (singular and plural
  of the same word, two spellings of the same idea).
- No hashtags, emoji, or sentence punctuation.

## Example of what to fix (from the current data)

A pottery workshop card has English tags `card, workshop, pottery, ceramics, clay, bowl, handmade,
pottery class, craft workshop, class invitation, Oaxaca, Mexico, Spanish, calm, earthy, sage green`
and current tags zh `邀请卡, 陶土, 工坊, 手印, 可编辑, 艺术图像` and fr `carte, argile, atelier,
empreinte, modifiable, illustration`. The output keeps the good current tags, removes `可编辑`,
`艺术图像`, `modifiable` and `illustration` (process words; the picture is a photograph), and adds
the natural local search words for the ideas of the English tags (pottery, ceramics, bowl,
handmade, pottery class, Oaxaca, Mexico, Spanish, calm mood, earthy colours…) — about 14–18 tags
in each language.

## Before you finish

Check `output.json` with a small script: it parses as JSON, has exactly the ids of `input.json`,
each has `zh` and `fr` arrays of 3–20 non-empty strings, no case-insensitive duplicates within a
language, every `zh` tag contains Chinese characters unless it is a name or acronym, no Traditional
characters, and none of the removed process words. Fix and rewrite it if anything fails.
