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

## Full matrix (rfull, 2026-11-11)

Seven briefs (Harbor Notes, Lanterna, a Chinese deck, Brasa Verde, a 1080x1350 poster, the
Kestrel annual impact report with a process and charts, and the creative brief "The Shape of
Sound"), all eight arms, one shot and with the GladOffice review, three pieces each (334
pieces; the poster's IMP2 rendered nothing). Each brief scored blind by two Opus reviewers on
seven dimensions, `originality` (was `distinct`, now including a fresh visual idea) and the new
`aesthetics`. Overall is the mean of the brief means; originality, aesthetics, defects and
content are means over all briefs.

| Arm | Harbor | Lanterna | Chinese | Brasa | Poster | Impact | Creative | **Overall** | Originality | Aesthetics | Defects | Content |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Short rules, with review** | 7.33 | 6.67 | 5.83 | 7.83 | 6.67 | 6.67 | 6.17 | **6.74** | 7.19 | 6.95 | 7.14 | 8.50 |
| **Full guide, with review** | 7.17 | 6.67 | 6.67 | 6.50 | 6.83 | 7.17 | 5.67 | **6.67** | 7.26 | 6.98 | 6.88 | 8.07 |
| Impeccable, with review | 6.17 | 6.33 | 6.33 | 6.67 | 6.00 | 6.67 | 6.33 | **6.36** | 6.93 | 6.97 | 5.89 | 7.21 |
| Impeccable | 6.67 | 6.33 | 6.17 | 6.00 | 6.00 | 6.17 | 6.00 | **6.19** | 6.93 | 6.95 | 5.74 | 6.69 |
| huashu-design, with review | 5.50 | 6.67 | 5.50 | 5.67 | 5.83 | 6.17 | 6.17 | **5.93** | 5.62 | 6.71 | 7.50 | 7.12 |
| open-design, with review | 5.83 | 6.17 | 5.83 | 5.83 | 5.67 | 5.67 | 6.33 | **5.90** | 4.95 | 6.86 | 7.95 | 7.29 |
| open-design | 5.67 | 6.00 | 5.83 | 5.83 | 5.50 | 5.50 | 5.83 | **5.74** | 4.95 | 6.76 | 7.31 | 6.98 |
| Full guide | 5.33 | 6.00 | 5.83 | 5.33 | 4.67 | 6.83 | 5.67 | **5.67** | 7.19 | 6.48 | 5.33 | 7.24 |
| huashu-design | 5.17 | 6.50 | 5.33 | 4.83 | 5.17 | 6.17 | 5.67 | **5.55** | 5.62 | 6.64 | 6.67 | 6.43 |
| Short rules | 5.00 | 6.67 | 4.67 | 6.67 | 2.50 | 6.50 | 6.17 | **5.45** | 7.02 | 6.29 | 5.02 | 7.14 |
| taste-skill, with review | 4.83 | 5.83 | 5.33 | 5.00 | 4.83 | 4.67 | 6.33 | **5.26** | 4.67 | 6.29 | 6.55 | 7.10 |
| Hallmark, with review | 5.00 | 4.33 | 4.50 | 3.67 | 5.83 | 5.50 | 6.00 | **4.98** | 4.45 | 6.10 | 7.24 | 8.00 |
| No guide, with review | 4.17 | 5.00 | 4.33 | 5.00 | 6.17 | 4.00 | 5.17 | **4.83** | 3.86 | 5.86 | 6.50 | 5.86 |
| taste-skill | 4.83 | 5.50 | 5.33 | 4.33 | 2.83 | 4.17 | 6.33 | **4.76** | 4.67 | 6.00 | 5.50 | 6.22 |
| Hallmark | 4.17 | 3.33 | 4.17 | 4.00 | 4.50 | 5.00 | 5.50 | **4.38** | 4.41 | 5.69 | 5.33 | 7.59 |
| No guide | 3.17 | 3.50 | 2.67 | 4.50 | 3.50 | 3.50 | 4.33 | **3.60** | 3.74 | 5.14 | 4.33 | 4.81 |

Creative brief only, originality and aesthetics (mean of the two): huashu-design with review
7.08, taste-skill, Impeccable 7.00, Impeccable with review, huashu-design 6.92, taste-skill with
review 6.83, short rules (both modes), open-design (both modes) 6.58, Hallmark with review 6.50,
Hallmark 6.33, full guide 6.00, full guide with review 5.92, no guide 5.33.

- With the review, both GladOffice arms lead overall (6.74 and 6.67, within noise of each
  other) and have the highest originality of all arms; their one-shot drafts carry the most
  defects, which the review removes.
- On the open creative brief the GladOffice arms fall to the middle and the full guide near the
  bottom for originality (5.33): its facts-first, restrained rules hold back a bold idea when
  the brief asks for one. A guide line for open briefs is the next thing to test.
- Short rules one shot lost its poster (2.50); the other briefs put it level with the full guide.
- Raw tables per brief: `../tmp/design-bench/full-tally.txt`.

## One-shot guide candidates (rv2, 2026-11-11)

Can a guide change make one-shot designs lead on originality and aesthetics? Two candidates,
`V2F` (full guide, 21.3 KB: aesthetics and collision rules, an open-brief clause, a CSS-grid
build section, a self-check) and `V2R` (short rules, 3.2 KB, the same in brief), against the
current guides, Impeccable and open-design. One shot only, three briefs (the creative brief,
Harbor Notes, the poster), three pieces per arm, two blind Opus reviewers per brief, seven
dimensions. Arms: `tools/design-bench/arms/V2F.md`, `V2R.md` (branch bench/guide-v2).

Means over the three briefs:

| Arm | Hier. | Layout | Originality | Aesthetics | Content | Defects | **Overall** | Creative | Harbor | Poster |
|---|---|---|---|---|---|---|---|---|---|---|
| **Full guide (current)** | 7.00 | 6.78 | 6.83 | 7.11 | 7.72 | 6.11 | **6.22** | 6.83 | 6.33 | 5.50 |
| Short rules V2R (candidate) | 6.95 | 6.17 | 6.22 | 6.50 | 8.61 | 6.78 | **5.89** | 6.50 | 5.50 | 5.67 |
| Impeccable | 7.11 | 6.61 | 7.06 | 6.95 | 5.83 | 5.33 | **5.84** | 6.67 | 6.17 | 4.67 |
| Short rules (current) | 6.72 | 6.67 | 6.67 | 6.56 | 7.28 | 5.28 | **5.72** | 5.00 | 5.50 | 6.67 |
| Full guide V2F (candidate) | 6.61 | 5.67 | 6.11 | 6.17 | 7.78 | 6.00 | **5.39** | 5.50 | 6.00 | 4.67 |
| open-design | 7.22 | 5.72 | 4.34 | 6.61 | 5.89 | 7.83 | **5.28** | 6.33 | 4.67 | 4.83 |

Creative brief ("The Shape of Sound"):

| Arm | Hier. | Layout | Originality | Aesthetics | Content | Defects | **Overall** | Overall A | Overall B |
|---|---|---|---|---|---|---|---|---|---|
| Full guide (current) | 7.00 | 6.83 | 6.33 | 7.50 | 7.33 | 8.33 | **6.83** | 6.67 | 7.00 |
| Impeccable | 7.50 | 7.33 | 7.17 | 7.00 | 5.50 | 6.50 | **6.67** | 7.00 | 6.33 |
| Short rules V2R (candidate) | 7.17 | 7.00 | 6.33 | 6.83 | 8.00 | 7.00 | **6.50** | 6.67 | 6.33 |
| open-design | 7.83 | 6.67 | 5.67 | 7.00 | 4.67 | 7.33 | **6.33** | 6.33 | 6.33 |
| Full guide V2F (candidate) | 6.50 | 5.83 | 5.67 | 6.00 | 6.33 | 6.67 | **5.50** | 5.67 | 5.33 |
| Short rules (current) | 6.17 | 6.17 | 6.33 | 5.67 | 7.00 | 4.50 | **5.00** | 5.33 | 4.67 |

Harbor Notes:

| Arm | Hier. | Layout | Originality | Aesthetics | Content | Defects | **Overall** | Overall A | Overall B |
|---|---|---|---|---|---|---|---|---|---|
| Full guide (current) | 7.17 | 7.17 | 7.83 | 7.33 | 6.17 | 5.17 | **6.33** | 6.33 | 6.33 |
| Impeccable | 7.33 | 7.50 | 7.50 | 7.67 | 3.83 | 5.33 | **6.17** | 6.00 | 6.33 |
| Full guide V2F (candidate) | 7.17 | 6.17 | 6.83 | 7.00 | 8.50 | 6.33 | **6.00** | 6.00 | 6.00 |
| Short rules V2R (candidate) | 7.00 | 5.83 | 6.50 | 6.50 | 8.17 | 6.17 | **5.50** | 5.67 | 5.33 |
| Short rules (current) | 6.50 | 6.67 | 6.50 | 6.67 | 6.17 | 4.83 | **5.50** | 5.33 | 5.67 |
| open-design | 6.83 | 5.67 | 2.67 | 6.67 | 5.67 | 8.67 | **4.67** | 4.67 | 4.67 |

Poster (1080×1350):

| Arm | Hier. | Layout | Originality | Aesthetics | Content | Defects | **Overall** | Overall A | Overall B |
|---|---|---|---|---|---|---|---|---|---|
| Short rules (current) | 7.50 | 7.17 | 7.17 | 7.33 | 8.67 | 6.50 | **6.67** | 6.67 | 6.67 |
| Short rules V2R (candidate) | 6.67 | 5.67 | 5.83 | 6.17 | 9.67 | 7.17 | **5.67** | 5.67 | 5.67 |
| Full guide (current) | 6.83 | 6.33 | 6.33 | 6.50 | 9.67 | 4.83 | **5.50** | 5.67 | 5.33 |
| open-design | 7.00 | 4.83 | 4.67 | 6.17 | 7.33 | 7.50 | **4.83** | 5.00 | 4.67 |
| Full guide V2F (candidate) | 6.17 | 5.00 | 5.83 | 5.50 | 8.50 | 5.00 | **4.67** | 4.67 | 4.67 |
| Impeccable | 6.50 | 5.00 | 6.50 | 6.17 | 8.17 | 4.17 | **4.67** | 5.00 | 4.33 |

- The current full guide is first overall (6.22) and first on aesthetics (7.11); Impeccable leads
  originality (7.06 against 6.83). Both candidates lose to their current guides on originality
  and aesthetics; V2F is the lowest of our four (5.39): its many hard layout rules made pages
  stiffer. V2R gains a little on defects and content (5.89 against 5.72 overall), within noise.
- Between this round and the full matrix the same current guide moved by up to a point on one
  brief (creative originality 5.33 there, 6.33 here): with three pieces per arm, single-round
  differences under about 0.5 are noise.
- Decision (2026-11-11): the in-app guide and the short rules stay as they are. Further one-shot
  work tests one or two rules at a time with five or more pieces per arm.
- Raw tables: `../tmp/design-bench/rv2-tally.txt`.
