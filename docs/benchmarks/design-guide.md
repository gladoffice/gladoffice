# Design guide benchmark

Result of 2026-11-10 (rounds r36-r42). How to rerun: `tools/design-bench/README.md`; each
round's blind folders, keys and scores stay in `../tmp/design-bench/r<N>/`.

**Method.** DeepSeek v4-pro at the API's full output limit writes three pieces per arm and
round, all fresh; "with review" runs the GladOffice design review (docs/spec/ai.md, Design
review) on every arm's own drafts. Two independent Opus reviewers score every piece of a round
blind (random ids) from 1 to 10. With three pieces per arm, differences under about 0.3 are
noise. Sizes are the guide text sent with the brief; tokens are about bytes / 4.

## Full guide or short rules (r38-r42, 2026-11-10)

The latest blind test: five briefs, only the two GladOffice arms. Briefs: Harbor Notes
(`brief.txt`), Lanterna repair cafés (`brief-repair.txt`), a Chinese deck (`brief-zh-deck.txt`),
the Brasa Verde restaurant deck (`brief-restaurant.txt`) and a one-page 1080x1350 poster
(`brief-poster.txt`, `FORMAT=poster`).

| Arm | Mode | Harbor | Lanterna | Chinese deck | Brasa Verde | Poster | **Mean** | Size | Tokens |
|---|---|---|---|---|---|---|---|---|---|
| **Full guide** | with review | 6.67 | 7.17 | 7.00 | 6.33 | 6.67 | **6.77** | 18.9 KB | ~4,800 |
| Short rules | with review | 6.00 | 6.50 | 5.33 | 6.83 | 6.33 | **6.20** | 2.8 KB | ~700 |
| Full guide | one shot | 4.83 | 6.83 | 6.00 | 4.67 | 4.67 | **5.40** | 18.9 KB | ~4,800 |
| Short rules | one shot | 4.50 | 5.50 | 4.50 | 5.83 | 3.17 | **4.70** | 2.8 KB | ~700 |

- The full guide wins four of five briefs, one shot (+0.70) and with the review (+0.57). The
  in-app agent keeps the full guide; the short rules stay the first-read summary for outside
  agents and the styles site's optional short guide.
- The review raised both arms on every brief (defects 4.83 to 7.07 for the full guide, 3.90 to
  6.90 for the short rules).

## Against other skills (r36-r37, 2026-11-09)

The earlier blind test: two briefs (Lanterna, Harbor Notes), all eight arms.

| Arm | One shot | With review | Size | Tokens | Review tokens per deck |
|---|---|---|---|---|---|
| **GladOffice full guide** | 6.64 | **7.07** | 18.9 KB | ~4,800 | 78k |
| **GladOffice short rules** | 6.92 | **7.24** | 2.8 KB | ~700 | 71k |
| huashu-design | 6.81 | 7.06 | 79.9 KB | ~20,400 | 155k |
| open-design | 6.99 | 6.99 | 50.9 KB | ~13,000 | 97k |
| Impeccable | 6.86 | 6.60 | 78.6 KB | ~20,100 | 122k |
| Hallmark | 4.88 | 5.99 | 73.7 KB | ~18,900 | 133k |
| taste-skill | 5.89 | 5.94 | 79.7 KB | ~20,400 | 118k |
| No guide | 4.31 | 5.18 | 0 | 0 | 76k |

- With the review, both GladOffice arms rank first and second, level with huashu-design and
  open-design at a quarter to a sixth of their size, with the cheapest reviews.
- One shot, the full guide draws the most distinctive decks of all arms but leaves more defects
  than the others until the review fixes them; the review helps every arm except Impeccable,
  whose drafts carry the most invented facts and collisions.
- The short rules' lead here (+0.17) is within noise; the five-brief test above settles it.
