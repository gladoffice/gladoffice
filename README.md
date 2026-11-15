<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

A local-first browser office suite for documents, spreadsheets, presentations,
PDF, Markdown and HTML. The homepage opens directly into the working suite.
No account, application server, advertising or analytics is required. AI is
optional and uses a key you supply to your chosen provider directly.

Based on GenOffice by Mainfunc, Inc., Apache-2.0. Original history is preserved
under the `upstream` remote; see UPSTREAM.md for the exact baseline.

## Set up for development

For a fast clone, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice`
fetches the files of older commits only when a command needs them.

After cloning, and again after each pull, run both commands from the repository
root:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git does not hold the template pictures and hosted fonts (packs.json pins them to
packs on the repository's `assets-*` releases), so `bun install` alone leaves them
missing and the build stops with an error. The first fetch downloads about 5.8 GB;
other clones and worktrees on the same machine reuse the downloaded packs. Then
`bun run dev` starts the dev server.

## Build on Ubuntu

Use Node 22.12+ (24 recommended), Bun 1.4+, Rust stable, the wasm32 target, and
wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    bun run assets:fetch    # template pictures and hosted fonts, kept out of git (packs.json)
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

The static site is emitted to `dist/`. Serve through an HTTP server; opening
index.html as a file does not provide the required module/service-worker APIs.
Production needs HTTPS. See apps/web/STATIC-HOSTING.md for cache/MIME/header
configuration. No website has been deployed by this project task.

## Desktop app

The desktop app for Linux (AppImage and `.deb`) and Windows (installer) is on the
GitHub Releases page; macOS follows in the Beta release. It works offline after
installation, including the converter for older formats, text recognition and Remove
Background; templates, the picture library and GladOffice fonts load from our own sites
when used. Building it: `docs/spec/desktop.md`.

The Windows installer is not signed yet. Windows SmartScreen then says "Windows protected
your PC": click **More info**, check that the app is GladOffice, then **Run anyway**. The
installer installs for the current user only and needs no administrator rights.

The AppImage and the Windows app update themselves (About › Updates and storage sets
how). The `.deb` asks whether to add the GladOffice apt repository, so your system's
software updater installs new versions. To add it yourself on the command line:

    curl -fsSL https://apt.gladoffice.com/gladoffice.gpg | sudo tee /usr/share/keyrings/gladoffice.gpg >/dev/null
    echo "deb [arch=amd64 signed-by=/usr/share/keyrings/gladoffice.gpg] https://apt.gladoffice.com stable main" | sudo tee /etc/apt/sources.list.d/gladoffice.list
    sudo apt update && sudo apt install gladoffice

## Files and privacy

Open local files or drop them into the suite. Browser File System Access is used
where supported; Firefox/Safari fall back to file selection and explicit
download. Recent documents, settings and recovery snapshots use browser-local
IndexedDB. Browser storage may be cleared or quota-limited, so keep downloaded
copies of important documents. Offline use requires assets to have been loaded
and cached previously; opening an editor for the first time needs its assets.

AI keys default to memory-only and can be remembered locally by explicit choice.
They are never sent to a GladOffice server. The selected provider receives the
content you submit and may charge for API use. Browser/provider CORS policies
may prevent some custom endpoints. Do not expose your key on an untrusted host.

## Verification and limitations

This is an in-progress port, not a claim of complete browser parity. Read
docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md and each editor's web
README for measurements and explicit unsupported native features. The final
handoff report distinguishes passed, failed and unrun checks. Existing native
source/tests may remain outside the enforced browser build graph for comparison;
Electron, native CLI, update services and enterprise code are not web dependencies.

    bun run check:web
    bun run test:e2e:web

Playwright's supported browsers and Linux system dependencies must be installed
on the test machine. Run `bunx playwright install --with-deps chromium firefox webkit`
before the three-browser suite. Do not treat a missing browser as a passing test.

## Licensing

Upstream-derived source stays Apache-2.0 (LICENSE-APACHE), and changed upstream
files are marked. New original GladOffice code is Apache-2.0 (LICENSE-APACHE). Third-party
fonts, libraries and vendored code retain their own copyright and licenses.
Templates (`packages/templates`) are MIT with an additional permission: works made
from them need no notice or attribution (`packages/templates/LICENSE`). Pictures are CC0-1.0. Music library
score files are CC0-1.0; synthesizer code, instrument parameters and sound-effect
recipes are Apache-2.0. The additional permission in LICENSE covers works made with
GladOffice's templates, pictures, icons, music and sounds, including commercial
use without attribution or licence notices. See the Licences & credits page
(`/licenses`) for details.
NOTICE and generated third-party notices accompany the static distribution.
The enterprise `ee/` directory is removed. Legal attributions and exact upstream
provenance are retained even where they name the original project.
