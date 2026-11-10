# Design guide benchmark

Final result, 2026-11-09 (rounds r36 and r37). How to rerun: `tools/design-bench/README.md`.

**Method.** Two briefs: a 6-slide launch deck for "Harbor Notes" (`tools/design-bench/briefs/brief.txt`)
and a 6-slide council deck for "Lanterna" repair cafés (`briefs/brief-repair.txt`). DeepSeek
v4-pro at the API's full output limit, three decks per arm and brief, all generated fresh. Two
independent Opus reviewers score every deck blind (random ids, one shared scale) from 1 to 10;
one blind round per brief and table, 24 decks each. "With review" runs the GladOffice design
review (docs/spec/ai.md, Design review) on every arm's own drafts, so both tables treat all
arms alike. Scores compare only within a table; with three decks per arm, differences under
about 0.3 are noise.

Sizes are the guide text sent with the brief; tokens ≈ bytes / 4. "Output" is DeepSeek's
average completion per deck (reasoning included); "review" the average prompt + completion
tokens the review spent per deck.

## One shot

| Arm | Hier. | Layout | Distinct | Content | Defects | Overall | Repair | Harbor | **Mean** | Size | Tokens | Output | Complete |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| open-design | 7.8 | 6.3 | 5.5 | 7.5 | 8.4 | 6.4 | 6.97 | 7.00 | **6.99** | 50.9 KB | ~13,000 | 27k | 6/6 |
| **GladOffice short rules** | 7.4 | 6.7 | 7.3 | 8.3 | 5.6 | 6.2 | 7.25 | 6.58 | **6.92** | 2.8 KB | ~700 | 29k | 6/6 |
| Impeccable | 7.8 | 7.6 | 7.7 | 5.8 | 5.8 | 6.6 | 6.83 | 6.89 | **6.86** | 78.6 KB | ~20,100 | 45k | 6/6 |
| huashu-design | 7.6 | 6.5 | 6.0 | 6.7 | 7.8 | 6.3 | 7.06 | 6.56 | **6.81** | 79.9 KB | ~20,400 | 24k | 6/6 |
| **GladOffice full guide** | 7.1 | 7.0 | 8.1 | 6.6 | 5.0 | 6.1 | 6.69 | 6.58 | **6.64** | 18.9 KB | ~4,800 | 38k | 5/6 |
| taste-skill | 7.0 | 5.7 | 4.3 | 5.4 | 7.5 | 5.4 | 6.61 | 5.17 | **5.89** | 79.7 KB | ~20,400 | 13k | 6/6 |
| Hallmark | 5.2 | 3.9 | 4.2 | 7.0 | 5.1 | 3.8 | 4.50 | 5.25 | **4.88** | 73.7 KB | ~18,900 | 25k | 6/6 |
| No guide | 5.8 | 4.2 | 3.4 | 4.0 | 4.6 | 3.8 | 4.89 | 3.72 | **4.31** | 0 | 0 | 16k | 6/6 |

## With the GladOffice review

| Arm | Hier. | Layout | Distinct | Content | Defects | Overall | Repair | Harbor | **Mean** | Size | Tokens | Review |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **GladOffice short rules** | 7.2 | 6.8 | 7.2 | 8.4 | 7.3 | 6.5 | 6.58 | 7.89 | **7.24** | 2.8 KB | ~700 | 71k |
| **GladOffice full guide** | 7.2 | 7.1 | 7.8 | 7.6 | 6.3 | 6.4 | 6.31 | 7.83 | **7.07** | 18.9 KB | ~4,800 | 78k |
| huashu-design | 7.5 | 6.8 | 6.3 | 6.9 | 8.2 | 6.7 | 7.36 | 6.75 | **7.06** | 79.9 KB | ~20,400 | 155k |
| open-design | 7.3 | 6.4 | 5.8 | 7.3 | 8.6 | 6.4 | 7.22 | 6.75 | **6.99** | 50.9 KB | ~13,000 | 97k |
| Impeccable | 7.4 | 7.4 | 7.8 | 5.7 | 5.2 | 6.1 | 6.64 | 6.56 | **6.60** | 78.6 KB | ~20,100 | 122k |
| Hallmark | 6.1 | 4.8 | 4.8 | 7.8 | 7.7 | 4.8 | 5.94 | 6.03 | **5.99** | 73.7 KB | ~18,900 | 133k |
| taste-skill | 6.8 | 5.8 | 4.6 | 5.8 | 7.2 | 5.4 | 6.19 | 5.69 | **5.94** | 79.7 KB | ~20,400 | 118k |
| No guide | 6.1 | 5.2 | 3.8 | 4.8 | 6.6 | 4.7 | 5.39 | 4.97 | **5.18** | 0 | 0 | 76k |

## Reading

- With the review, as GladOffice ships it, the short rules (7.24) and the full guide (7.07)
  rank first and second, the full guide level with huashu-design (7.06), at a fraction of
  the size (2.8 KB and 18.9 KB against 51-80 KB) and with the cheapest reviews.
- One shot, the arms within about 0.35 of each other (open-design 6.99 to the full guide
  6.64) are close; the full guide draws the most distinctive decks (8.1) but leaves the most
  defects (5.0) until the review fixes them, and once ran out before finishing (5/6).
- The review helps every arm except Impeccable, whose drafts carry the most invented facts
  and collisions (content 5.7, defects 5.2).
- The two briefs rank arms differently (the full guide with review: 6.31 on the repair-café
  brief, 7.83 on Harbor Notes); judge by the mean, not by one brief.

## Full guide or short rules (2026-11-10, rounds r38-r42)

Five briefs, the full guide against the short rules only, each one shot and with the review,
three pieces per arm, two blind Opus reviewers per round (12 pieces each). Briefs: Harbor Notes,
Lanterna, a Chinese deck (`brief-zh-deck.txt`), a Portuguese restaurant deck
(`brief-restaurant.txt`) and a one-page 1080x1350 poster (`brief-poster.txt`, `FORMAT=poster`).
New drafts, so scores compare only within this table.

| Brief | Full guide | Full guide + review | Short rules | Short rules + review |
|---|---|---|---|---|
| Harbor Notes | 4.83 | **6.67** | 4.50 | 6.00 |
| Lanterna | 6.83 | **7.17** | 5.50 | 6.50 |
| Chinese deck | 6.00 | **7.00** | 4.50 | 5.33 |
| Brasa Verde | 4.67 | 6.33 | 5.83 | **6.83** |
| Poster | 4.67 | **6.67** | 3.17 | 6.33 |
| **Mean** | 5.40 | **6.77** | 4.70 | 6.20 |

- The full guide beats the short rules on four of five briefs, one shot (+0.70) and with the
  review (+0.57); over all seven briefs (with r36 and r37) with the review, 6.86 against 6.50.
  The in-app agent keeps the full guide; the short rules stay the first-read summary for outside
  agents and the styles site's optional short guide.
- The review raised every arm on every brief (defects 4.83 to 7.07 for the full guide, 3.90
  to 6.90 for the short rules).
