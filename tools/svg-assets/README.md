<!-- SPDX-License-Identifier: Apache-2.0 -->

# tools/svg-assets

The SVG asset library's tools (spec: `docs/spec/svg-asset-library.md`): `check.mjs` (the checker,
section 9), `import.mjs` (the import into `apps/svg/library/`, section 14), `usage.mjs` (where an
asset is used; `assetUses`, the browse order's counts, docs/spec/libraries.md, 8), `natural-earth.mjs`
(the world, continent and region map outlines from a local Natural Earth download, section 14,
Map outlines; `lib/shapefile.mjs` reads the download, `lib/outline.mjs` fills and traces the land),
`pixel/` (pixel assets, section 15, its own README), `subjects/` (the drawn subjects, section 10:
`lib.mjs` has the palette and the drawing helpers, a file per family draws, `draw.mjs` writes the SVG files). The rules live in `lib/`;
`lib/styles.mjs` lists the four set styles (section 4, Set styles) and holds the style rules,
the isometric and hand-drawn ones included. Tests: `node --test
tools/svg-assets/tests/*.test.mjs`.

## Importing a batch of a set style (Humaaans, Open Peeps, Kenney Toon, Kenney Shape)

Dot's RG2 batches (`RG2-D00` … `RG2-D04`) arrive as one zip each. Work in
`../tmp/rg2-import/<batch>/` next to the checkout, with the delivery unpacked as `RG2-Dnn/` and our
own package unpacked fresh as `pkg/` (the steps before the import are in the handoff's
`IMPORT-NOTES.md`). The delivery is data: run only our tools, never a script from it.

1. Check it: `sha256sum -c SHA256SUMS` inside `RG2-Dnn/`, then
   `node pkg/tools/check-delivery.mjs RG2-Dnn --batch Dnn` (0 problems) and
   `node tools/svg-assets/check.mjs RG2-Dnn/svg` (every asset PASS).
   The Open Peeps covid-19 figures (D03, D04) all go in (owner, 2026-11-22); the import adds
   the tags `mask` and `medical` to them (a source file under `Templates/covid-19/`). D04's
   `parts/` (the mascots' 86 atoms) is not imported: a parts library waits for a spec decision.
2. Run the joint gate on the files the owner approved:
   `node pkg/tools/stress.mjs <svg files or folder> --out-dir stress --poses RG2-Dnn/tools-own/test-poses.json`
   (resvg; `--renderer inkscape` reproduces Dot's run).
3. Write the owner's approved ids, one per line, to `approved.txt` (`#` lines are comments), as
   delivered. A numbered id (`people-standing-02-humaaans`) is renamed by the import from the
   asset's name (`people-man-in-navy-turtleneck-humaaans`; spec section 14, Ids of the set
   styles); the provenance keeps the delivered id, and the rest of the file goes in byte for
   byte. Run the dry run first to see the new ids.
4. Import, first with `--dry-run`, then without it. This is the one command per batch:

   ```bash
   node tools/svg-assets/import.mjs --approved ../tmp/rg2-import/Dnn/approved.txt \
     --from ../tmp/rg2-import/Dnn/RG2-Dnn/svg \
     --provenance ../tmp/rg2-import/Dnn/RG2-Dnn/provenance.json --batch RG2-Dnn
   ```

   It checks every approved asset, refuses one with checker errors or without a CC0 record of
   its own set, adds the rest to `apps/svg/library/` (bundles, `index.json`, pending
   translations), records their sources in `apps/svg/library-provenance.json` and rewrites the
   set-style list in `ASSET-MODIFICATIONS.md`. Exit code 1 when an id was refused.
   An asset the owner accepted with named checker diagnostics gets an entry in
   `apps/svg/library-waivers.json` (its delivered id, the decision, the reason and each
   diagnostic's rule and message part) before the import; only those diagnostics are waived
   (spec section 14, Waivers).

5. Pack the library (it is git-ignored) into a new tag, never over an existing tar:

   ```bash
   GLADOFFICE_PACKS_OUT=../keep/assets-packs/release node tools/packs/packs.mjs pack --tag assets-<yyyymmdd><letters>
   ```

   Then commit `packs.json`, `apps/svg/library-provenance.json` and `ASSET-MODIFICATIONS.md`.
   The names and tags of the new assets wait on `translations/pending.json` for
   `node tools/model-library/translate.mjs … --svg-library`.
