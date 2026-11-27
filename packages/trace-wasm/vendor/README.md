<!-- SPDX-License-Identifier: MIT -->

# Vendored curve tracer

`vtracer/` is the crate `vtracer` 1.0.0-alpha.4 from https://github.com/visioncortex/vtracer,
package path `crates/vtracer`, source commit `82fedd1a9effeaf835d47518db8da60c4f3edaa7`
(2026-11-23). It is not on crates.io at this version, so its source is kept here.

The source (`vtracer/src`) is unchanged. `vtracer/Cargo.toml` is marked Modified by
GladOffice: it writes out the fields the upstream manifest inherits from its workspace and
drops the test-only dev-dependencies; the original manifest is `vtracer/Cargo.toml.orig`.
The tests and the other crates of the upstream workspace are not copied.

The upstream licence is MIT OR Apache-2.0. Both texts are kept from the same commit:
`vtracer/LICENSE-MIT` (the repository's `LICENSE`) and `vtracer/LICENSE-APACHE` (the
repository's `webapp/LICENSE-APACHE`, its only copy of the Apache-2.0 text). This folder is
third-party source, not GladOffice-authored code. Its crates.io dependencies are locked in
`../rust/Cargo.lock`; the web build's notices list every crate with its licence
(`tools/gen-web-notices.mjs`).
