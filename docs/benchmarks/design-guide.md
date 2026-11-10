# Design guide benchmark

Result of 2026-11-10 (rounds r36-r42). How to rerun: `tools/design-bench/README.md`; each
round's blind folders, keys and scores stay in `../tmp/design-bench/r<N>/`.

**Method.** DeepSeek v4-pro at the API's full output limit writes three pieces per arm and
round, all fresh; "with review" runs the GladOffice design review (docs/spec/ai.md, Design
review) on every arm's own drafts. Two independent Opus reviewers score every piece of a round
blind (random ids) from 1 to 10. With three pieces per arm, differences under about 0.3 are
noise. Sizes are the guide text sent with the brief; tokens are about bytes / 4.

## Results

Every score of rounds r36-r42 on one page: seven rounds, five briefs (Harbor Notes and Lanterna
twice, with new drafts), three pieces per arm and round, two blind Opus reviewers per round, overall
score 1-10. Rounds r38-r42 ran only the two GladOffice arms. Briefs: Harbor Notes
(`brief.txt`), Lanterna repair cafés (`brief-repair.txt`), a Chinese deck (`brief-zh-deck.txt`),
the Brasa Verde restaurant deck (`brief-restaurant.txt`) and a one-page 1080x1350 poster
(`brief-poster.txt`, `FORMAT=poster`). Each round's reviewers saw only that round's pieces, so
compare arms within a column; the means are a guide, not one shared scale.

| Arm | Mode | Lanterna r36 | Harbor r37 | Harbor r38 | Lanterna r39 | Chinese deck r40 | Brasa Verde r41 | Poster r42 | **Mean** | Size | Tokens |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **GladOffice full guide** | with review | 6.31 | 7.83 | 6.67 | 7.17 | 7.00 | 6.33 | 6.67 | **6.85** (7) | 18.9 KB | ~4,800 |
| **GladOffice short rules** | with review | 6.58 | 7.89 | 6.00 | 6.50 | 5.33 | 6.83 | 6.33 | **6.49** (7) | 2.8 KB | ~700 |
| **GladOffice full guide** | one shot | 6.69 | 6.58 | 4.83 | 6.83 | 6.00 | 4.67 | 4.67 | **5.75** (7) | 18.9 KB | ~4,800 |
| **GladOffice short rules** | one shot | 7.25 | 6.58 | 4.50 | 5.50 | 4.50 | 5.83 | 3.17 | **5.33** (7) | 2.8 KB | ~700 |
| huashu-design | with review | 7.36 | 6.75 | | | | | | 7.06 (2) | 79.9 KB | ~20,400 |
| open-design | with review | 7.22 | 6.75 | | | | | | 6.99 (2) | 50.9 KB | ~13,000 |
| Impeccable | with review | 6.64 | 6.56 | | | | | | 6.60 (2) | 78.6 KB | ~20,100 |
| Hallmark | with review | 5.94 | 6.03 | | | | | | 5.99 (2) | 73.7 KB | ~18,900 |
| taste-skill | with review | 6.19 | 5.69 | | | | | | 5.94 (2) | 79.7 KB | ~20,400 |
| No guide | with review | 5.39 | 4.97 | | | | | | 5.18 (2) | 0 | 0 |
| open-design | one shot | 6.97 | 7.00 | | | | | | 6.99 (2) | 50.9 KB | ~13,000 |
| Impeccable | one shot | 6.83 | 6.89 | | | | | | 6.86 (2) | 78.6 KB | ~20,100 |
| huashu-design | one shot | 7.06 | 6.56 | | | | | | 6.81 (2) | 79.9 KB | ~20,400 |
| taste-skill | one shot | 6.61 | 5.17 | | | | | | 5.89 (2) | 79.7 KB | ~20,400 |
| Hallmark | one shot | 4.50 | 5.25 | | | | | | 4.88 (2) | 73.7 KB | ~18,900 |
| No guide | one shot | 4.89 | 3.72 | | | | | | 4.31 (2) | 0 | 0 |

The number after a mean is how many rounds it covers.

- **Full guide or short rules:** over all seven rounds the full guide leads, with the review
  (6.85 against 6.49, ahead on five of seven) and one shot (5.75 against 5.33). The in-app agent
  keeps the full guide; the short rules stay the first-read summary for outside agents and the
  styles site's optional short guide.
- **Against other skills** (r36-r37 only): with the review, the full guide (7.07 on those two)
  is level with huashu-design (7.06) and open-design (6.99) at a quarter to a sixth of their size.
- **The review** raised both GladOffice arms on every brief of r38-r42 (defects 4.83 to 7.07
  for the full guide, 3.90 to 6.90 for the short rules) and helped every other arm except
  Impeccable, whose drafts carry the most invented facts and collisions. It cost the
  GladOffice arms 71-78k tokens per deck against 97-155k for the other skills.
- One shot, the full guide draws the most distinctive decks of all arms but leaves more defects
  than the others until the review fixes them.

