# artboard

Installs the [Artboard](https://artboard.com) desktop app, a free, open-source design
editor, on your computer:

```bash
npx artboard
```

or

```bash
npm install -g artboard
artboard
```

It picks the build for your operating system and processor from the matching
[GitHub release](https://github.com/artboard/artboard/releases), checks its SHA-256
checksum and installs it for your user account. No admin rights are needed. The package has no
dependencies; it only needs Node.js 20 or newer.

## Options

| Flag              | What it does                                                                  |
| ----------------- | ----------------------------------------------------------------------------- |
| `--latest`        | Install the newest release instead of the one matching this package version   |
| `--system`        | macOS only: install into `/Applications` instead of `~/Applications`          |
| `--dry-run`       | Show the file, download URL and destination, then stop without downloading    |
| `-h`, `--help`    | Show the help                                                                 |
| `-v`, `--version` | Print the installer version                                                   |

By default `artboard@X.Y.Z` installs app release `vX.Y.Z`, so `npx artboard@0.1.0`
always gives you Artboard 0.1.0.

The installer asks the GitHub API for the release, without a token. If you hit GitHub's hourly limit
for anonymous requests, set `GITHUB_TOKEN` to any GitHub token and run it again.

## Supported platforms

| OS      | Processors                       | What is downloaded                  |
| ------- | -------------------------------- | ----------------------------------- |
| macOS   | Apple silicon (arm64), Intel (x64) | the app bundle (`.app.tar.gz`)    |
| Windows | x64, arm64                       | the per-user installer (`setup.exe`) |
| Linux   | x64, arm64                       | an AppImage                         |

## Where it goes, and how to uninstall

| OS      | Installed to                                                                                      | Uninstall                                                    |
| ------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| macOS   | `~/Applications/Artboard.app` (`/Applications/Artboard.app` with `--system`)                | Delete `Artboard.app`                                     |
| Windows | Runs the installer silently for the current user; by default `%LOCALAPPDATA%\Artboard`, with a Start menu entry | Settings > Apps > Installed apps > Artboard > Uninstall |
| Linux   | `~/.local/bin/artboard-app`, plus the menu entry `~/.local/share/applications/artboard.desktop` | Delete both files                                            |

Running the installer again replaces the installed app with the downloaded version. Your designs
are not touched: they live in the app's own storage, not in the files above.

Notes:

- Linux AppImages need FUSE 2 (`libfuse2`, or `libfuse2t64` on Ubuntu 24.04 and later).
- Until the builds are code-signed, Windows SmartScreen or macOS Gatekeeper may warn the first time
  you open the app.

## How the download is checked

Every release publishes a `SHA256SUMS` file next to the installers. The installer downloads it,
hashes the app file while downloading it, and installs nothing if the two SHA-256 values differ.
The download goes to a temporary folder that is deleted afterwards.

## License

[MIT](LICENSE)
