<!-- SPDX-License-Identifier: MIT -->
# IronCalc browser dependency patch

Source: crates.io `ironcalc` 0.7.1; original repository https://github.com/ironcalc/IronCalc, source commit `5e90d02ed2dc60542d4f219e50c42715c40b390a`, package path `xlsx`.

The source is retained unchanged. `ironcalc/Cargo.toml` changes only the ZIP dependency to `default-features = false, features = ["deflate"]`. OOXML ZIPs use DEFLATE/STORED. This excludes unused bzip2/zstd C build dependencies and AES encryption from the browser module; password-encrypted/other-codec files are not supported.

Upstream dual license is MIT OR Apache-2.0. Both original license texts are retained. This vendor tree is third-party source, not new GladOffice-authored code. The manifest is marked Modified by GladOffice. The native sidecar still resolves the unmodified registry crate; only the WASM crate applies this patch.
