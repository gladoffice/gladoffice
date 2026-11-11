# Design guide benchmark

Result of 2026-11-10 (rounds r36-r42). How to rerun: `tools/design-bench/README.md`; each
round's blind folders, keys and scores stay in `../tmp/design-bench/r<N>/`.

**Method.** DeepSeek v4-pro at the API's full output limit writes three pieces per arm and
round, all fresh; "with review" runs the GladOffice design review (docs/spec/ai.md, Design
review) on every arm's own drafts. Two independent Opus reviewers score every piece of a round
blind (random ids) from 1 to 10. With three pieces per arm, differences under about 0.3 are
noise. Sizes are the guide text sent with the brief; tokens are about bytes / 4.

**Dimensions.** The rounds below scored hierarchy, layout, distinct, content, defects and
overall. From 2026-11-11 the reviewers score originality (the former distinct: made for this
subject, with a fresh visual idea, memorable, not a generic AI/SaaS template) and a new
aesthetics (visual beauty and craft); `tally.mjs` reads older score files' distinct as
originality and shows their missing aesthetics as "-".

## Against other skills (r36-r37, 2026-11-09)

The earlier blind test: two briefs (Lanterna, Harbor Notes), all eight arms.

One shot:

| Arm | Hier. | Layout | Distinct | Content | Defects | Lanterna | Harbor | **Overall** | Size | Tokens | Output tokens | Complete |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| open-design | 7.8 | 6.3 | 5.5 | 7.5 | 8.4 | 6.97 | 7.00 | **6.99** | 50.9 KB | ~13,000 | 27k | 6/6 |
| **GladOffice short rules** | 7.4 | 6.7 | 7.3 | 8.3 | 5.6 | 7.25 | 6.58 | **6.92** | 2.8 KB | ~700 | 29k | 6/6 |
| Impeccable | 7.8 | 7.6 | 7.7 | 5.8 | 5.8 | 6.83 | 6.89 | **6.86** | 78.6 KB | ~20,100 | 45k | 6/6 |
| huashu-design | 7.6 | 6.5 | 6.0 | 6.7 | 7.8 | 7.06 | 6.56 | **6.81** | 79.9 KB | ~20,400 | 24k | 6/6 |
| **GladOffice full guide** | 7.1 | 7.0 | 8.1 | 6.6 | 5.0 | 6.69 | 6.58 | **6.64** | 18.9 KB | ~4,800 | 38k | 5/6 |
| taste-skill | 7.0 | 5.7 | 4.3 | 5.4 | 7.5 | 6.61 | 5.17 | **5.89** | 79.7 KB | ~20,400 | 13k | 6/6 |
| Hallmark | 5.2 | 3.9 | 4.2 | 7.0 | 5.1 | 4.50 | 5.25 | **4.88** | 73.7 KB | ~18,900 | 25k | 6/6 |
| No guide | 5.8 | 4.2 | 3.4 | 4.0 | 4.6 | 4.89 | 3.72 | **4.31** | 0 | 0 | 16k | 6/6 |

With the GladOffice review:

| Arm | Hier. | Layout | Distinct | Content | Defects | Lanterna | Harbor | **Overall** | Size | Tokens | Review tokens |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **GladOffice short rules** | 7.2 | 6.8 | 7.2 | 8.4 | 7.3 | 6.58 | 7.89 | **7.24** | 2.8 KB | ~700 | 71k |
| **GladOffice full guide** | 7.2 | 7.1 | 7.8 | 7.6 | 6.3 | 6.31 | 7.83 | **7.07** | 18.9 KB | ~4,800 | 78k |
| huashu-design | 7.5 | 6.8 | 6.3 | 6.9 | 8.2 | 7.36 | 6.75 | **7.06** | 79.9 KB | ~20,400 | 155k |
| open-design | 7.3 | 6.4 | 5.8 | 7.3 | 8.6 | 7.22 | 6.75 | **6.99** | 50.9 KB | ~13,000 | 97k |
| Impeccable | 7.4 | 7.4 | 7.8 | 5.7 | 5.2 | 6.64 | 6.56 | **6.60** | 78.6 KB | ~20,100 | 122k |
| Hallmark | 6.1 | 4.8 | 4.8 | 7.8 | 7.7 | 5.94 | 6.03 | **5.99** | 73.7 KB | ~18,900 | 133k |
| taste-skill | 6.8 | 5.8 | 4.6 | 5.8 | 7.2 | 6.19 | 5.69 | **5.94** | 79.7 KB | ~20,400 | 118k |
| No guide | 6.1 | 5.2 | 3.8 | 4.8 | 6.6 | 5.39 | 4.97 | **5.18** | 0 | 0 | 76k |

Output tokens: DeepSeek's average completion per deck, reasoning included; review tokens: the
review's average prompt + completion per deck.

- With the review, both GladOffice arms rank first and second, level with huashu-design and
  open-design at a quarter to a sixth of their size, with the cheapest reviews.
- One shot, the full guide draws the most distinctive decks of all arms but leaves more defects
  than the others until the review fixes them; the review helps every arm except Impeccable,
  whose drafts carry the most invented facts and collisions.
- The short rules' lead here (+0.17) is within noise; the five-brief test below settles it.

## Full guide or short rules (r38-r42, 2026-11-10)

The latest blind test: five briefs, only the two GladOffice arms. Briefs: Harbor Notes
(`brief.txt`), Lanterna repair cafés (`brief-repair.txt`), a Chinese deck (`brief-zh-deck.txt`),
the Brasa Verde restaurant deck (`brief-restaurant.txt`) and a one-page 1080x1350 poster
(`brief-poster.txt`, `FORMAT=poster`).

| Arm | Mode | Hier. | Layout | Distinct | Content | Defects | Harbor | Lanterna | Chinese deck | Brasa Verde | Poster | **Overall** | Size | Tokens |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Full guide** | with review | 7.37 | 6.90 | 7.03 | 8.00 | 7.07 | 6.67 | 7.17 | 7.00 | 6.33 | 6.67 | **6.77** | 18.9 KB | ~4,800 |
| Short rules | with review | 6.90 | 6.23 | 6.43 | 8.43 | 6.90 | 6.00 | 6.50 | 5.33 | 6.83 | 6.33 | **6.20** | 2.8 KB | ~700 |
| Full guide | one shot | 6.60 | 6.13 | 6.93 | 7.27 | 4.83 | 4.83 | 6.83 | 6.00 | 4.67 | 4.67 | **5.40** | 18.9 KB | ~4,800 |
| Short rules | one shot | 5.93 | 5.57 | 6.30 | 6.40 | 3.90 | 4.50 | 5.50 | 4.50 | 5.83 | 3.17 | **4.70** | 2.8 KB | ~700 |

Hier. to Defects are means over all five briefs (both reviewers, 30 scores each; Defects 10 =
none); the brief columns and Overall are the overall score.

- The full guide wins four of five briefs, one shot (+0.70) and with the review (+0.57). The
  in-app agent keeps the full guide; the short rules stay the first-read summary for outside
  agents and the styles site's optional short guide.
- The review raised both arms on every brief (defects 4.83 to 7.07 for the full guide, 3.90 to
  6.90 for the short rules).
