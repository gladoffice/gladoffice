<!-- SPDX-License-Identifier: MIT -->

# Importing re-scored video sound

A re-scored video template gets its sound as one MP3 beside its pictures
(`docs/spec/template-semantics.md`, Sound and captions, Sound file). A delivery (Dot SR1, SR2…)
holds one folder per template with `master.wav` (the mastered mix, about -16.8 LUFS) and the
`.glad` made from the template (its `template` field is the template id; its one music clip
gives the clip's name and timing). Visuals are not imported: only the template's `audio` changes.

One batch, from the repository root of a worktree on the batch branch:

```bash
# 1. check everything first (writes nothing)
node packages/templates/tools/import-sound.mjs <delivery>/unz --dry
# 2. import: assets/img/<id>.mp3 and each template's audio block
node packages/templates/tools/import-sound.mjs <delivery>/unz
# 3. review: git diff --stat (only the "audio" blocks), listen to a few MP3s
# 4. pack the MP3s straight into the shared release folder and pin them
GLADOFFICE_PACKS_OUT=../tmp/assets-packs/release \
  node tools/packs/packs.mjs pack --tag assets-YYYYMMDD<batch>
# 5. validate the touched templates and commit (templates, packs.json)
(cd packages/templates && node scripts/validate.mjs <id>.json …)
```

Per template the tool encodes LAME VBR V2 at 44.1 kHz, refuses an MP3 whose integrated loudness
is more than `--tolerance` (0.1) LU from the master or over the size cap (1.5 MB), replaces every
old clip (library piece, built-in sounds) with `asset:<id>.mp3`, runs the sound checks and refuses
a change that makes the template's translations staler. A failed folder is reported and skipped;
the others are imported (exit 1). `--only wing,nye` limits the run to some folders.

After merging: the batch's candidate fetches the new pack with
`bun run assets:fetch --from ../tmp/assets-packs/release`, and the
owner uploads it (release tag `assets-YYYYMMDD<batch>`). Motion previews (poster, clip) do not
change: they are muted.
