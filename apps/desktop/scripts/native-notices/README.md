<!-- SPDX-License-Identifier: Apache-2.0 -->

# Version-bound native license supplements

The locked Cargo graphs (the Tauri app's and the Electron addon's) select nineteen published
crates whose crate archives omit a full conventional license file. `provenance.json` binds each
supplement to its exact crate version, published Git revision, declared license
expression and original text SHA-256. The generator verifies all four before using
it and never fetches legal text during a build. Source texts are preserved as
received; do not insert a GladOffice Apache-2.0 header into third-party license files.

- bitcode_derive 0.6.9 (in the graph through IronCalc, the spreadsheet engine run
  natively; docs/spec/native-compute.md, Sheets): the MIT text, selected from its
  dual-license offer, copied from the cached bitcode 0.6.9 archive, whose
  `.cargo_vcs_info.json` names the same revision (the web notices do the same,
  tools/web-notices/README.md).
- alloc-stdlib 0.3.0: upstream repository-root BSD-3-Clause text at the published
  revision, fetched from the official Dropbox repository.
- defmt-parser 1.0.0: upstream repository-root MIT and Apache texts at the published
  revision, fetched from the official knurling-rs repository.
- defmt 0.3.101 (in the graph through faster-hex, which gitoxide uses; git folders,
  2026-12-01) and defmt 1.1.1: the same repository-root MIT and Apache texts, byte for
  byte (same SHA-256) at both published revisions, so they share defmt-parser's files.
  0.3.101's archive has none; once a crate name has a supplement every version of it
  needs one, so 1.1.1 is listed too.
- dlopen2 0.8.2 and dlopen2_derive 0.4.3: shared upstream repository-root MIT text
  at their identical published revision, retaining all three copyright holders.
- libappindicator-sys 0.9.0: MIT and Apache texts copied from the cached
  libappindicator 0.9.0 archive. Both packages declare the same dual-license
  expression and their `.cargo_vcs_info.json` files identify the same revision.
- tauri-plugin 2.7.1: MIT and Apache texts copied from the cached tauri 2.12.1
  archive, which shares the exact upstream revision and declared dual-license
  expression. Repository-root source URLs are included in the manifest.
- flo_curves 0.3.1 (through visioncortex, Trace image's tracer, native-compute.md): its
  archive predates the repository's LICENSE; the Apache-2.0 text is the one the same
  repository's 0.8.1 archive carries (also in the graph, through vtracer), copied from the
  cached 0.8.1 archive, with its repository-root URL at 0.8.1's revision. Both declare
  Apache-2.0; 0.8.1 is listed too, since every version of a supplemented name needs one.
- profiling 1.0.18 and profiling-procmacros 1.0.18 (through rav1e, the native AVIF encoder;
  native-compute.md): upstream repository-root MIT and Apache texts at their shared published
  revision, fetched from the official aclysma repository.
- napi 3.17.0, napi-derive 3.8.0, napi-derive-backend 9.0.0, napi-build 2.7.0 and napi-sys
  3.4.1 (the Electron app's Node addon, docs/spec/desktop-electron.md, Rust layout): the
  upstream repository-root MIT text, byte for byte the same (same SHA-256) at their three
  published revisions, fetched from the official napi-rs repository, so they share one file.
- selectors 0.38.0: its published `lib.rs` explicitly applies MPL 2.0 and names
  Mozilla's license URL. The full unchanged text comes from Mozilla's official
  plaintext license. The crate's exact published revision is still required.

The generator preserves all other legal notices found in these crates. These
supplements do not relabel dependency code as MIT or assert that distribution
obligations are complete. A crate update requires renewed review, not loosening
its version/revision/hash checks. The generated inventory includes exact crate
source archive URLs for all registry components, with an explicit MPL source
availability section. Public release must ensure the corresponding source remains
available and any covered modifications are included.

Authoritative MPL references:

- https://www.mozilla.org/media/MPL/2.0/index.txt (full license, especially 3.1–3.4)
- https://www.mozilla.org/en-US/MPL/2.0/FAQ/ (questions 8–11)

System libraries, linker choices, packaging helpers and non-Linux installers
remain separate review; this directory is not a complete legal-compliance signoff.
