<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sources of the arm prompts

The third-party arms are not committed: assemble each into `arms/third-party/<ARM>.md`
(ignored by git) from the commit named below, following the routing and the drop list.
Section names of the Chinese huashu-design files are given in English here.

All texts are copied verbatim from shallow clones (2026-11-08); only whole files, whole
sections or whole paragraphs were dropped. Sizes are UTF-8 bytes of the assembled file
(each part is preceded by a `<!-- ===== path ===== -->` marker). Cap: about 80 KB.

## N (baseline)

No design prompt.

## OURS: GladOffice design guide

- Source: `packages/artboard/src/agent/design-guide.ts` (`DESIGN_GUIDE`), read by `arms.mjs` at
  run time, so a run always uses the guide of the checkout. In rounds 7-21 it was 22,798 bytes
  (last commit touching it 4aebedfc14).
- Licence: Apache-2.0 (GladOffice).

## V1b, V1c, V1d: our guide variants

- Candidate edits of OURS, committed as `arms/V1b.md`, `V1c.md`, `V1d.md` (Apache-2.0).

## IMP: Impeccable

- Repo: https://github.com/pbakaus/impeccable, commit 924bbd194d02e5e15a227e75b5901fb0d7a4ecad. Licence: Apache-2.0.
- Routing followed: SKILL.md "Otherwise: general design work" -> new surface -> `reference/new-work.md`;
  mode Persuade (product launch / marketing surface) -> surface brief `reference/mode-persuade.md`
  (what `impeccable context` loads); step 3 -> `reference/craft-floor.md` before any UI edit.
  Used the built plugin copy (`plugin/skills/impeccable/`, v4.8.1, placeholders resolved).
- Files (bytes of each part): SKILL.md 8,649 (of 11,641); reference/new-work.md 63,478;
  reference/mode-persuade.md 3,638; reference/craft-floor.md 4,516. Total IMP.md 80,458 bytes.
- Dropped: YAML front matter; SKILL.md Setup step 1 (run the `impeccable context` launcher),
  the "Launcher unavailable" paragraph, and the Pin/Unpin, Hooks and Doctor paragraphs (CLI only).
  new-work.md kept whole although much of it describes CLI/browser steps (concept-seed,
  serve-question page, subagent finish reviewer) woven into the rules; not trimmed to avoid
  editorialising. All other command references (critique, audit, polish, live, ...) are for other tasks.
- Note: new-work.md asks for a direction round with the user before building; left as is.

## TASTE: taste-skill (tasteskill 2.5.1)

- Repo: https://github.com/leonxlnx/taste-skill, commit f6b76575f949707b4e3c37cd86cb44b0b98643e8. Licence: MIT.
- Routing followed: the only skill is `skills/taste-skill/SKILL.md` (a website skill; no deck route).
  Its section 3 says "Read copy.md, copy-voice.md, system.md, layout-v4.md and sections.md in full
  before the first page"; those five plus SKILL.md are ~151 KB.
- Files: SKILL.md 26,988 (of 30,970); references/layout-v4.md 23,591; references/system.md 16,078;
  references/copy.md 14,747. Total TASTE.md 81,570 bytes.
- Dropped: front matter (Stop hook); fenced bash blocks in SKILL.md (gate/deal/check commands).
  Over the cap, so dropped two of the five "read in full" files: references/sections.md (53,916:
  website section plans, a quarter of it the Place plan) and references/copy-voice.md (11,902:
  the copy-drafting procedure); kept the layout, system and copy rules as the visual core.
  Asset-family references (photos, effects, moments, scenes, cards, icons...) not loaded: they
  depend on the kit's files and scripts.

## HUASHU: huashu-design (v3.2.0)

- Repo: https://github.com/alchaincyf/huashu-design (canonical: the author's own repo, ~top result
  of `gh search repos huashu-design`; the others are forks, mirrors such as
  pc-software-org/huashu-design-en, or unrelated), commit b2460b031c33ff32d2bf3b97263527daa231e4de. Licence: MIT.
- Routing followed: SKILL.md routing table -> `references/modules/deck.md` (slides/PPT), plus the
  narrow-bridge references every module shares and deck.md points to: directions.md (three-direction
  gate, full process), workflow.md (form five questions per page), content-guidelines.md (scale spec
  named in deck.md hard rules), slide-decks.md (design patterns), design-styles.md (PPT style
  library + colour derivation protocol, used by the gate's style roulette). Chinese text, as shipped.
- Files: SKILL.md 11,618 (of 16,840); references/modules/deck.md 4,394; references/directions.md 12,686;
  references/workflow.md 10,921; references/content-guidelines.md 11,791;
  references/slide-decks.md lines 509-569 "Slide design patterns" 2,279 (of 36,181);
  references/design-styles.md lines 1-61, 234-406, 886-894 27,606 (of 108,231). Total HUASHU.md 81,773 bytes.
- Dropped: front matter; SKILL.md sections "Three things before starting" and "Three things when finishing" (python scripts), the
  "DeepSeek Harness desktop" tool bullets, "About the author", "Version check" (git version check).
  slide-decks.md: everything except "Slide design patterns" (delivery-format checkpoint, multi-file
  architecture, deck_stage.js, export scripts, speaker notes: tooling/JS, conflicts with no-JS single file).
  design-styles.md: web/infographic/app/East Asian/Xiaohongshu style libraries and image-generation
  sections (other media). Not loaded for size: typography.md (18,751) and materials.md (5,679),
  both listed as optional ("open ground: reference, not a quota") or tier docs; editable-pptx / pptx-from-rendered (PPTX export only).
- Note: SKILL.md mandates the three-direction gate ("stop and wait for the user") even in weak
  runtimes; kept as is (core rule). It conflicts with the run's system instruction to answer with one deck.

## OD: open-design (OD Next strategy, ppt profile)

- Repo: https://github.com/nexu-io/open-design, commit 87a4f91c308170a8270458fc40fc66a86ed69aac. Licence: Apache-2.0
  (the od-next-strategy plugin manifest says MIT).
- Routing followed: docs/prompt-composition.md says OD Next is the default generation path; its
  bundled scenario `plugins/_official/scenarios/od-next-strategy/SKILL.md` loads, in order,
  `assets/core-system-prompt.md`, `assets/general-orchestration.md`, and one task profile;
  `references/task-profile-mapping.md` maps task type `ppt` / project kind `deck` to `assets/task-profiles/ppt.md`.
- Files: core-system-prompt.md 26,343; general-orchestration.md 13,785; task-profiles/ppt.md 11,827.
  Total OD.md 52,114 bytes. Nothing trimmed inside these files.
- Dropped: the host deck-framework directive (`packages/contracts/src/prompts/deck-framework.ts`,
  injected as `.od-frames/deck-framework.md`): a host runtime contract (deck-stage element,
  postMessage paging, `data-od-deck-protocol`), JavaScript that the OD host consumes; it conflicts
  with the no-JavaScript single-file instruction and carries no design rules of its own.
  No brand DESIGN.md from `design-systems/` added: none is chosen for a request without a brand.
  The legacy prompt stack (apps/daemon/src/prompts/system.ts, core-slim.ts, discovery.ts) and the
  ~70 html-ppt design templates / deck-* skills are alternative paths, not used.

## HALL: Hallmark (v2.0.0)

- Repo: https://github.com/nutlope/hallmark, commit 407fa689f4a276f2fd389208d271d0fef08f5058. Licence: MIT.
- Routing followed: `skills/hallmark/SKILL.md` (a website/page skill; no deck route). Step 1: the
  brief is a headless run, so no questions. Step 3: no theme named, no custom ask -> deal a theme;
  the dealer is a script (`theme.mjs deal`), and SKILL.md says "No Node: pick from
  references/themes/index.json by hand". Picked by hand, mechanically: the theme whose index
  keywords match most brief words (word-boundary match): Coral (product, pricing, team; next:
  Bloom 2, others 1). "Once a theme is dealt, its genre wins" -> genre modern-minimal.
  Job: "join the beta" = anatomy "try (an app)". Step 4 load list: layout.md, anatomy.md (the
  job's part), imagery.md, craft.md, genres/<genre>.md, themes/<slug>.md, gates.md § 1-4.
- Files: SKILL.md 17,683 (of 18,239); references/themes/coral.md 7,966; references/genres/modern-minimal.md 1,551;
  references/anatomy.md intro + "try" + "How pages end" 2,452 (of 7,037); references/craft.md 19,279;
  references/gates.md § 1-4 (lines 1-172) 26,070 (of 39,061). Total HALL.md 75,436 bytes.
- Dropped: front matter; Floor item 16 (run `sloplint.mjs`; tool only). For the ~80 KB cap, two
  of the Step 4 files: references/layout.md (16,258: website compositions, navs, footers, hero
  postures, fold rules) and references/imagery.md (14,343: photo library, `capture.mjs`
  screenshots, photo slots); with them the set is ~106 KB. gates.md § 5-6 wait for the sweep and
  reviews (Step 7, tool/subagent driven). Theme picture (coral.jpg) not sent (text-only chat).
  Other SKILL.md tool steps (scaffold, draw, log, sweep) kept as written in SKILL.md.
