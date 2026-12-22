<!-- SPDX-License-Identifier: Apache-2.0 -->

# tools/packs

The packs of files kept out of git (template pictures, hosted fonts, the model library, the SVG
asset library): `packs.mjs` (the CLI: `fetch`, `status`, `hint`, `pack`, `prune`, `upload`; its
header lists every flag), `packs-lib.mjs` (the library), `optional.mjs` (groups whose files may be
missing: a pack not published yet, or one the push tier's web build does not fetch),
`snapshots.mjs` (the template data and the music library, each pinned as one pack). The packs are releases of the separate repository `gladoffice/assets`
(`packs.json` `"repo"`; owner decision, 2026-12-18), so this repository's Releases hold only app
releases. Spec: `docs/spec/architecture.md` › Large files outside git. Tests:
`node --test tools/tests/packs.test.mjs tools/tests/snapshots.test.mjs`.

## Template data and the music library

While `packs.json` has no `snapshots` entry for a group, its files are in git and are edited in
place. Once it has one, git ignores them and `assets:fetch` brings them like the pictures.
To change the templates, their translations or the lexicon:

```bash
git clone https://github.com/gladoffice/assets ../assets   # once, beside the main checkout
bun run assets:edit templates             # writable copies of the clone's files
bun run assets:save templates             # back into the clone; review and commit there
bun run assets:pack --snapshot templates  # one new pack, pinned in packs.json
bun run assets:upload                     # then commit packs.json
```

Packing the templates rebuilds their index first. That needs the pictures and fonts
(`bun run assets:fetch --group img,fonts`), about 6 GB of memory and up to an hour. When the
rebuild changes `assets/library.json`, it asks for another `assets:save` and commit.

The same for `music`. Until its first save the clone has no file of it, and the edit starts from the pack.

## Shared hard links

`bun run assets:fetch` extracts each pack once, read-only and checked against `packs.json`, into
`<machine cache>/extracted/<pack>/` (`~/.cache/gladoffice/packs/extracted/` on Linux), and hard-links
the files into the checkout, so any number of worktrees cost directories only. The files are shared
hard links: **never edit them in place** (they are read-only; replace a file instead of writing
into it). The fetch refuses an existing file with other bytes, and `--replace` swaps it for a
fresh link. A copy is made where a link is impossible (another volume, a file system without
links); `--copy` always copies, and so does CI's `--no-cache`, which deletes each pack once its files
are out. A failed, cut or damaged download is tried three times.

A tool that writes into a fetched folder (the picture, font, model and SVG library importers,
thumbnails, the translation merges, the font slicer) uses `unshared.mjs`
(`writeFileUnshared`, `copyFileUnshared`; `unshare` in `packages/fonts/tools/slice.py`), which
removes a hard link shared with the store before it writes, so a re-import replaces the file
and never reaches the other worktrees. A file nothing else links to is written in place.
