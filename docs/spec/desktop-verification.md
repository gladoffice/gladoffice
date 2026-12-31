<!-- SPDX-License-Identifier: Apache-2.0 -->

# Desktop verification and packaging preflight

The desktop app must accept every file extension it advertises through its file
associations (`fileAssociations` in `apps/desktop/electron-builder.json`), provided that extension already has a shell editor route.
This includes the existing Sheets routes for xlsx, xlsm, xls, xlsb, ods, csv and
tsv; this work does not modify their converters. Native launch routing preserves
argument order and ignores command options/missing paths/directories. The shell
matches extensions case-insensitively and recognizes extensionless text from its
bytes. The same pure production function accepts existing files for initial
launch, single-instance file-open events and operating-system open events.

The grant checks (`granted_paths.rs`) are dependency-free, so their real filesystem tests
also run under `rustc --test` when Cargo dependency resolution is unavailable.
The launch routing (`launch_files.rs`) serializes with `serde`, so its tests run only in
the Cargo test (`cargo test -p gladoffice-desktop-core launch_files`). These tests are
explicitly narrower than the complete app test/build and OS association acceptance. The full
Cargo test of `apps/desktop/native` remains an independent gate.

The Tauri app's read-only preflight (`scripts/preflight.mjs`) was deleted with the Tauri
project in step 9 of [desktop-electron.md](desktop-electron.md). Its routing check, that the
shell opens every extension the packages associate, is a test of `electron-builder.json`
(`scripts/electron-builder.test.mjs`); the payload mappings are checked there and by the deb
inspector, on what a build actually produced.

The deb inspector extracts a requested build into its own temporary directory
without installing it or executing any packaged code. It validates package name,
version/architecture, launcher identity (the desktop file named by the Linux app id,
`com.gladoffice.GladOffice.desktop`, with that `StartupWMClass`; desktop.md, The Linux app id),
exact `Exec=/opt/GladOffice/gladoffice %F`, MIME associations,
resolved template values and the executable ELF. It also checks these Linux-only
payload requirements, which `scripts/package.mjs` hands electron-builder as the `.deb`'s
`fpm` file mappings (the `.rpm` gets the same, and the inspector reads it too):

- `apps/desktop/resources/com.gladoffice.GladOffice.xml` is installed at
  `/usr/share/mime/packages/com.gladoffice.GladOffice.xml`.
  This package-owned shared-MIME definition binds `*.glad` case-insensitively to
  `application/vnd.gladoffice.design+zip`, with `application/zip` as its superclass and a
  magic rule for the stored `mimetype` entry a `.glad` package starts with (a ZIP local
  header, then `mimetypeapplication/vnd.gladoffice.design+zip` at offset 30, as EPUB's rule;
  editors/design.md, The .glad file).
  The same file defines GladOffice's other own types (`.gladdoc`, `.gladsheet` and
  `.gladaudio` the same way, `.gladmusic` as JSON) and, as the one exception to "own types
  only" (owner decision, 2026-12-16; desktop.md, File associations), MusicXML's
  `application/vnd.recordare.musicxml+xml` (`*.musicxml`, superclass `application/xml`) and
  `application/vnd.recordare.musicxml` (`*.mxl`, superclass `application/zip`), which the
  distribution's database lacks, so file managers offer GladOffice in Open With.
  It does not redefine other system MIME types, install generated MIME caches, set a
  default application or add maintainer scripts. The distribution's shared-MIME
  database integration remains responsible for its normal installed update.
- The complete build-produced `dist/licenses` directory is copied unchanged into
  `/usr/share/doc/gladoffice/licenses`, preserving nested source attribution, NOTICE.md,
  the root LICENSE, modification records and generated third-party notices.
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
inspection does not prove installation, double-click delivery, app startup or
save-in-place. Those remain explicit owner/platform checks.

The packaged app's Electron fuses (`electronFuses` in `electron-builder.json`) turn off
running as Node, `NODE_OPTIONS` and the inspect arguments, and load the app only from its
integrity-checked asar; `apps/desktop/scripts/electron-builder.test.mjs` checks them (`the
fuses turn off running as Node and load the app only from its checked asar`). Chromium's OS
sandbox shows only in a packaged run, never under Playwright's launcher
([desktop-electron.md](desktop-electron.md), Step 1 probe).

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
- `custom MIME definition compiles to a case-insensitive gladoffice glob, ZIP superclass and magic`
- `custom MIME definition adds MusicXML scores by glob, as XML and ZIP`
- `deb inspection preserves the complete build license inventory byte for byte`
- `deb inspection rejects <case> custom MIME metadata` (missing, wrong glob, wrong
  MIME type, malformed XML, no MusicXML types)
- `deb inspection rejects <case> payload` (missing NOTICE.md, altered nested license,
  extra, empty, symlinked or executable license, symlinked license directory)
- `deb inspection fails closed on expected build inputs: <case>` (missing directory,
  missing root license, empty notices)

Run one scheduled heavy build at a time. The reproducible Linux sequence is the
supported toolchain setup, `bun install --frozen-lockfile`, generated WASM, the full Cargo
tests of `apps/desktop/native`, the app's web build (`scripts/app-web.mjs --desktop`),
`node apps/desktop/scripts/package.mjs --out <dir> --linux deb,AppImage`, then the deb
inspector ([desktop-electron.md](desktop-electron.md), Building the packages). Do not start a
second web build in parallel or claim a stale dist verifies the current source. macOS/Windows
CI, signing/notarization and installed OS integration remain distinct gates.

## Commands and remaining integration hooks

Run from the repository root after dependency setup:

```sh
node --test apps/desktop/scripts/verify-deb.test.mjs apps/desktop/scripts/launch-check.test.mjs
rustc --edition=2021 --test apps/desktop/native/core/src/granted_paths.rs -o /tmp/gladoffice-granted-paths-tests
/tmp/gladoffice-granted-paths-tests
cargo test --locked --manifest-path apps/desktop/native/Cargo.toml --workspace
node apps/desktop/scripts/package.mjs --out /absolute/path/to/out --linux deb,AppImage
node apps/desktop/scripts/verify-deb.mjs /absolute/path/to/gladoffice.deb
```

`package.mjs` runs the launch check on the unpacked Linux app (desktop-electron.md, Launch
check). The `.deb` inspector exits nonzero on missing/wrong metadata, architecture, launcher or ELF.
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

The
[shared-MIME specification](https://specifications.freedesktop.org/shared-mime-info/latest/ar01s02.html)
defines package XML, subclassing and case-insensitive glob matching. Source tests
use `update-mime-database` only against an isolated temporary directory when that
Linux tool is available; they never update the host's databases. File-manager
association, defaults and installed application behavior remain unverified until
an explicitly authorized installation test on the target platform.
