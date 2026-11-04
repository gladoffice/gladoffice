# Task: label design templates with use cases

You label GladOffice design templates with the USE CASES they serve (what a person would be
making it for; docs/spec/template-semantics.md, Uses).

Files in this directory:

- `vocab.txt`: the use-case vocabulary, one per line: `id [group] Name: definition`. ONLY these ids are valid.
- `input.jsonl`: one template per line: `id`, `c` (category: website, presentation, poster, social-post, card, resume …), `n` (English name), `d` (description), `t` (tags), optionally `o` (dated occasions/holidays it was made for) and `x` (the uses it carries now, when it is being relabelled).

Write `output.jsonl`: exactly one line per input line, same order, compact JSON:
`{"id":"<template id>","u":["use-case-id", ...]}`

Rules:

- 1 to 3 use-case ids per template, most fitting first: every template has at least one use case. Use [] only when truly nothing fits.
- Work through ALL lines in batches of about 50, reading each batch and writing its labels. Judge each template yourself from its name, category, description and tags. Do NOT write a keyword-matching script; read and decide like an editor would. (A small script just to write the output file or check it is fine.)
- Label the PURPOSE the template is for, not its subject or visual style: a café website -> `cafe`; a poster for a jazz night -> `concert-gig`; a résumé for a chef -> `resume` (not `restaurant`); a quarterly sales deck -> `quarterly-review`. A small-business logo/business card -> that business type, else `small-business-generic`.
- Holidays and dated occasions are not use cases (they have their own `o` field), but sending a greeting for one is: a Christmas, Eid or Mother's Day card or post that greets someone -> `holiday-greetings`. A holiday template that does something else gets that use case first: a Christmas party invitation -> `holiday-party`, a holiday sale -> `sale-promotion`, a Mother's Day brunch menu at a restaurant -> `restaurant`.
- Jokes, memes and light-hearted social posts (a funny cat post, an office parody, a comic reel) -> `fun-and-memes`.
- `holiday-party` is only for generic end-of-year, office or seasonal parties; a page about a named holiday or awareness day gets the use case of what it actually does (e.g. `awareness-campaign`, `neighbourhood-event`) or [].
- Sports use cases (group `sports`) apply when the template is for a sports PURPOSE: a club or team, a match, a league or tournament, a race, a camp or coaching, fans, stats and rosters, awards, a sports day, a gym, a workout plan or a fitness challenge (esports and chess count as sport). Individual sports are tags, not use cases. A sport merely shown in a picture does not make a template a sports one; yoga and pilates studios stay `yoga-studio`.
- When a line has `x` (the uses it carries now), keep the ones that are still right and replace the wrong ones.
- Event-type use cases (concert-gig, fundraising-event, craft-workshop …) apply to posters/flyers/posts/sites promoting that event.
- Teaching use cases by subject: painting, drawing and other visual-art lessons -> `art-class`; hands-on craft making (ceramics, textiles, paper, printmaking, woodwork) -> `craft-workshop`; mending, repair cafés and upcycling -> `repair-workshop`; music -> `music-lessons`; dance -> `dance-classes`; photography -> `photography-course`.
- An organiser's working plan, budget, guest list or checklist -> `event-planning`; the programme or schedule an audience reads -> `event-programme`.
- Generic content templates (motivational quote, photo collage of a trip, planner page) use the generic ids (`motivational-quote`, `travel-journal`, `personal-planner` …).
- Prefer the more specific id over the generic one; add the generic one second only if it really also applies.

When done, check: line count equals input, every id is in vocab.txt, ids match the input in order. Then stop. Print only a one-line summary.
