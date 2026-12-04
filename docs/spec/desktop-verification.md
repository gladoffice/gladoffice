<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop verification and packaging preflight

The native shell must accept every file extension it advertises through Tauri
file associations, provided that extension already has a shell editor route.
This includes the existing Sheets routes for xlsx, xlsm, xls, xlsb, ods, csv and
tsv; this work does not modify their converters. Native launch routing preserves
argument order and ignores command options/missing paths/directories. The shell
matches extensions case-insensitively and recognizes extensionless text from its
bytes. The same pure production function accepts existing files for initial
launch, single-instance file-open events and operating-system open events.

The grant checks (`granted_paths.rs`) are dependency-free, so their real filesystem tests
also run under `rustc --test` when GTK/WebKit/Cargo dependency resolution is unavailable.
The launch routing (`launch_files.rs`) serializes with `serde`, so its tests run only in
the Cargo test (`cargo test --lib launch_files`). These tests are explicitly narrower than
the complete Tauri app test/build and OS association acceptance. The full Cargo test
remains an independent gate.

The desktop preflight is read-only. It checks advertised format routing, the Linux
payload mappings, required source/icons, Node/Rust versions, installed CLI and
Linux native prerequisites. It does not compare `tauri.conf.json` with copies of
its own values; the deb inspector checks what a build actually produced. Missing build output and
missing toolchain/system dependencies are reported separately. It never installs
packages, downloads a toolchain, starts a server, runs a build or changes settings.
Probes have bounded execution time and preserve command errors in the report.

The deb inspector extracts a requested build into its own temporary directory
without installing it or executing any packaged code. It validates package name,
version/architecture, launcher identity, exact `Exec=gladoffice %F`, MIME associations,
resolved template values and the executable ELF. It also checks these Linux-only
payload requirements through Tauri's supported `bundle.linux.deb.files` mapping:

- `resources/gladoffice.xml` is installed at `/usr/share/mime/packages/gladoffice.xml`.
  This package-owned shared-MIME definition binds `*.glad` case-insensitively to
  `application/vnd.gladoffice.design+zip`, with `application/zip` as its superclass and a
  magic rule for the stored `mimetype` entry a `.glad` package starts with (a ZIP local
  header, then `mimetypeapplication/vnd.gladoffice.design+zip` at offset 30, as EPUB's rule;
  editors/design.md, The .glad file).
  It does not redefine system MIME types, install generated MIME caches, set a
  default application or add maintainer scripts. The distribution's shared-MIME
  database integration remains responsible for its normal installed update.
- The complete build-produced `dist/licenses` directory is copied unchanged into
  `/usr/share/doc/gladoffice/licenses`, preserving nested source attribution, NOTICE,
  root license texts, modification records and generated third-party notices.
  These texts already exist in the embedded frontend; this is an additional,
  separately inspectable copy, not replacement legal text or a claim of complete
  native-dependency license compliance.
- The inspector requires the exact build's source MIME resource and license
  directory. It compares extracted regular, readable non-executable metadata
  files and every nested license file byte-for-byte, reports SHA-256 hashes,
  and fails closed on missing, changed, extra, empty or symlinked payloads and
  missing build inputs. Source preflight checks mappings and the tracked MIME
  resource without requiring a frontend build. Synthetic fixtures are clearly
  identified as inspector tests, never as package acceptance.

The actual built artifact is
required; inspecting the template alone cannot satisfy this gate. A successful
inspection does not prove installation, double-click delivery, webview startup or
save-in-place. Those remain explicit owner/platform checks.

Acceptance criteria (`<case>` names one test per listed case):

- `accepts every advertised spreadsheet extension and case variant` (Rust)
- `ignores_missing_option_and_directory_arguments` (Rust)
- `desktop associations have shell routes in production sources`
- `desktop preflight detects missing shell routes`
- `desktop preflight reports missing native dependencies without running a build`
- `desktop preflight detects unsupported Node and Rust versions`
- `desktop preflight requires the custom MIME and existing license directory mappings`
- `desktop preflight requires the Linux native notice hook and separate payload`
- `deb inspection accepts a structurally valid extracted launcher and executable`
- `deb inspection rejects an Exec line missing the file-list placeholder`
- `deb inspection rejects an unresolved launcher template`
- `deb inspection rejects a mismatched package <case>` (name, version, architecture)
- `deb inspection rejects an executable script in place of the ELF binary`
- `deb inspection rejects missing advertised MIME associations`
- `deb inspection rejects a missing application launcher`
- `custom MIME definition compiles to a case-insensitive gladoffice glob and JSON superclass`
- `deb inspection preserves the complete build license inventory byte for byte`
- `deb inspection rejects <case> custom MIME metadata` (missing, wrong glob, wrong
  MIME type, malformed XML)
- `deb inspection rejects <case> payload` (missing NOTICE, altered nested license,
  extra, empty, symlinked or executable license, symlinked license directory)
- `deb inspection fails closed on expected build inputs: <case>` (missing directory,
  missing root license, empty notices)

Run one scheduled heavy build at a time. The reproducible Linux sequence is the
supported toolchain setup, `bun install --frozen-lockfile`, generated WASM, full Tauri Cargo tests,
`cd apps/desktop && bunx tauri build --bundles deb`, then the deb inspector. The
Tauri beforeBuildCommand already invokes the web build. Do not start a second web
build in parallel or claim a stale dist verifies the current source. macOS/Windows
CI, signing/notarization and installed OS integration remain distinct gates.

## Commands and remaining integration hooks

Run from the repository root after dependency setup:

```sh
node --test apps/desktop/scripts/preflight.test.mjs apps/desktop/scripts/verify-deb.test.mjs
node apps/desktop/scripts/preflight.mjs
rustc --edition=2021 --test apps/desktop/src-tauri/src/granted_paths.rs -o /tmp/gladoffice-granted-paths-tests
/tmp/gladoffice-granted-paths-tests
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib
(cd apps/desktop && bunx tauri build --bundles deb)
node apps/desktop/scripts/verify-deb.mjs /absolute/path/to/gladoffice.deb
```

The preflight's nonzero exit reports dependency/configuration gaps; passing it
does not mean a build passed. Its native prerequisite gate currently
covers Linux; macOS/Windows remain pending their platform checks. The `.deb`
inspector exits nonzero on missing/wrong metadata, architecture, launcher or ELF.
Run it from the exact source/build checkout used for the artifact; an unrelated
`dist/licenses` directory cannot establish provenance. Its tests create small synthetic packages with the host's existing `true` binary;
they verify the inspector, not a GladOffice release artifact. The package is never
installed and the copied binary is never executed.

The coordinator may add the Node tests to desktop CI before the Cargo tests and
run the inspector after the Linux bundle build. Those package/workflow registry
edits are outside this lane. Full Cargo tests include the same launch module plus
the remaining IPC/save tests. Keep macOS/Windows bundle jobs, signing and manual
installed-platform checks separate from these Linux results.

## Linux metadata references

The [Tauri Debian guide](https://v2.tauri.app/distribute/debian/) documents the
absolute destination-to-source `files` mapping. The
[shared-MIME specification](https://specifications.freedesktop.org/shared-mime-info/latest/ar01s02.html)
defines package XML, subclassing and case-insensitive glob matching. Source tests
use `update-mime-database` only against an isolated temporary directory when that
Linux tool is available; they never update the host's databases. File-manager
association, defaults and installed application behavior remain unverified until
an explicitly authorized installation test on the target platform.
