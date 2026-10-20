# Task: search-lexicon terms in LANGNAME (`LANGCODE`)

A design-template gallery (posters, social posts, cards, presentations, resumes, apps, websites…)
searches English tags. So that people who type in LANGNAME find the same templates, every English
**concept** (a tag that several templates share) maps to the LANGNAME words a user would type for
it.

`input.json` here is an array of `{ "concept": "<English tag, lowercase>", "seen": ["<template name> (<category>)", …] }`.
The `seen` entries show where the tag is used, so you can tell which sense is meant (`dates` the
fruit on a Ramadan menu, not calendar dates; `pitch` a sales pitch or a football pitch).

Write `output.json` here: one JSON object `{ "<concept>": ["term", "term", …], … }` with every
concept of `input.json`, nothing else. Do not modify or create any other file. Do not run network
commands.

## Rules for the terms

- 1–3 terms per concept, the most common search word first: the natural word a LANGNAME speaker
  would actually type into a search box for this idea, plus at most two common alternatives
  (a synonym, the plural if people search it, the everyday spelling). Not a dictionary gloss, not
  an explanation.
- Lowercase, as people type in a search box (scripts without case are unaffected). Keep correct
  accents and native spelling.
- Proper nouns (places, peoples, festivals, real people) use the standard LANGNAME name; if
  LANGNAME uses the Latin name unchanged, give that.
- Short: usually 1–3 words. For a concept that is itself a phrase, translate the idea naturally
  (`adult workshop` → the usual LANGNAME phrase), not word by word.
- A term identical to the English concept is fine only when LANGNAME speakers really use the English
  word (e.g. a loanword); still give it, then the native alternative if there is one.
- If a concept is a colour, a style or a mood, give the word as used for designs.
- No hashtags, emoji, quotes, or parenthesised notes.

## Style of the existing lexicon (same language)

These entries already exist; match their style and level of detail:

```json
SAMPLE
```

## Before you finish

Check `output.json` with a small script: it parses, has exactly the concepts of `input.json`, every
value is an array of 1–3 non-empty, trimmed strings, no duplicates within an entry. Fix and
rewrite if anything fails.
