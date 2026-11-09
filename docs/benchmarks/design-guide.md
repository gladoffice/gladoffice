# Design guide benchmark

Final result, 2026-11-09 (round r25). How to rerun: `tools/design-bench/README.md`.

**Method.** One brief (a 6-slide launch deck for "Harbor Notes", `tools/design-bench/briefs/brief.txt`),
DeepSeek v4-pro, three decks per arm. Two independent Opus reviewers score every deck blind
(random ids, one shared scale) from 1 to 10; the table averages both. Scores compare only within
one round.

| Arm | Hierarchy | Layout | Distinct | Content | Defects | Overall | Mean |
|---|---|---|---|---|---|---|---|
| **GladOffice guide + design review** | 7.5 | 6.5 | **7.3** | **7.8** | 8.0 | **6.7** | **7.31** |
| open-design | 7.7 | 6.3 | 4.2 | 6.7 | **9.0** | 5.7 | 6.58 |
| huashu-design | 7.7 | 6.5 | 6.2 | 4.5 | 6.7 | 5.8 | 6.22 |
| GladOffice guide, one shot | 6.7 | 6.7 | 6.8 | 3.8 | 3.5 | 4.3 | 5.31 |

- Content: every fact of the brief present, nothing invented. Defects: 10 means no clipped,
  overlapping or crossed text, no leftovers or placeholders.
- The design review (docs/spec/ai.md, Design review) turns the same three one-shot drafts from
  5.31 into 7.31: invented facts removed, lines through text fixed, emptied space tidied.
- open-design scores highest on defects with a cautious, generic look (distinct 4.2); the
  GladOffice guide keeps the most distinctive design.
- Other arms are one shot. Earlier rounds gave them the previous review instead, which lowered
  huashu-design and open-design; Impeccable, taste-skill and Hallmark scored below these arms in
  round r19 and were not rerun.
