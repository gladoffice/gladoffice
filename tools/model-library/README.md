<!-- SPDX-License-Identifier: Apache-2.0 -->

# tools/model-library

Developer tools for the model library (`packages/model-library`, docs/spec/scene3d.md,
Model library): `import.mjs`, `picks.mjs`, `thumbs.mjs`, `scene-thumbs.mjs` and
`translate.mjs`. Nothing here runs in the app. Tests: `node --test tools/model-library/tests/`.

## translate.mjs

Names and tags in the 19 translated interface languages for three sets, one flag each:

| Flag                               | Set                                                        | Spec                                          |
| ---------------------------------- | ---------------------------------------------------------- | --------------------------------------------- |
| (none)                             | the model library, `packages/model-library/translations/`  | scene3d.md, Model library                     |
| `--samples`                        | the SVG editor's samples, `apps/svg/samples/translations/` | svg-editor.md, Samples (d)                    |
| `--svg-library[=<library folder>]` | the SVG asset library, `apps/svg/library/translations/`    | svg-asset-library.md, Import into the library |

`export <batches>` writes one `<lang>.json` per language with a missing or stale name or
tag; `merge <batches>` checks the finished batches, writes `translations/<lang>.json`
(sorted, with `license` and the source hashes), takes complete languages off
`translations/pending.json` and runs `tools/zh-tw.mjs` when zh was merged; `check` exits 1
on a missing, stale or unknown name or tag outside the pending list. zh-TW is never
translated: `node tools/zh-tw.mjs` generates it from zh.

The merge refuses a text of three words or more left as in English. Where the language does write
it so ("Golden Gate Bridge", "pastel de nata"), the reviewer adds `"same": true` to the entry.

## Runbook: translating the SVG asset library

After the owner-approved assets are imported (`tools/svg-assets/import.mjs`, which puts
every language on `apps/svg/library/translations/pending.json` when names or tags are new),
from the checkout root:

1. Export the batches:

   ```bash
   node tools/model-library/translate.mjs export ../tmp/svg-library-tr --svg-library
   ```

2. Before any Codex job, check its quota (`rate_limits` in the newest `~/.codex/sessions`
   log). Translate with Codex Sol; it fills only the `translation` fields:

   ```bash
   codex exec -m gpt-6.1-sol -c model_reasoning_effort=xhigh --sandbox danger-full-access \
     "In ../tmp/svg-library-tr/ every <lang>.json is a translation batch. For each file, \
   follow its rules and glossary and set every entry's translation to the text in the \
   file's language. Change nothing else: no other field, no other file, no code. Do not \
   add, download or vendor any third-party code or library. Then run \
   node tools/model-library/translate.mjs merge --svg-library ../tmp/svg-library-tr \
   and fix the entries it reports until it merges every batch."
   ```

   Only if Codex refuses (quota): a Claude Sonnet subagent (`model: "sonnet"`) with the
   same batch folder, the same instruction and docs/spec/i18n.md.

3. Merge (again, if the translator did not) and check:

   ```bash
   node tools/model-library/translate.mjs merge ../tmp/svg-library-tr --svg-library
   node tools/model-library/translate.mjs check --svg-library
   ```

4. Generate zh-TW (merge does this when zh was merged; run it after any later zh change):

   ```bash
   node tools/zh-tw.mjs
   ```

5. The library folder is the release pack `svg-library` (git-ignored): repack and pin it as
   for the other packs (docs/spec/architecture.md, Large files outside git). Remove
   `../tmp/svg-library-tr/` afterwards.
