<!-- SPDX-License-Identifier: Apache-2.0 -->

# Store listing: GladOffice Bridge

Text and answers for the Chrome Web Store, Microsoft Edge Add-ons and Firefox Add-ons
(AMO). The design is in [docs/spec/browser-bridge.md](../../docs/spec/browser-bridge.md)
(Extension, Security model). The owner uploads; nothing here is automated.

## Packages

```bash
bun install
bun run --filter @gladoffice/extension build
```

- `apps/extension/dist/gladoffice-bridge-chrome-<version>.zip`: Chrome Web Store and
  Edge Add-ons (the same zip).
- `apps/extension/dist/gladoffice-bridge-firefox-<version>.zip`: AMO.
- `dist/dev-chrome/` and `dist/dev-firefox/` are development builds (they also run on
  `localhost` and `127.0.0.1`, and the Chrome one has a fixed id). Never upload them.

The version is `version` in `apps/extension/package.json`; raise it before each upload
after the first.

## Listing

- **Name:** GladOffice Bridge
- **Category:** Tools, under Productivity (Chrome); Productivity (Edge); Other (AMO, which
  has no productivity category).
- **Summary:** Chrome and Edge take it from the manifest (`extDescription`, 132 characters
  at most). AMO's (250 at most): Lets AI tools on your computer, such as Claude Code or
  Codex, work in your GladOffice tabs, with your approval. GladOffice is in alpha.
- **Description** (Edge needs at least 250 characters):

  ```text
  GladOffice is in alpha: it is at an early stage, so expect rough edges and keep copies of important files.

  GladOffice Bridge connects the GladOffice tabs in your browser to AI tools that run on your own computer (Claude Code, Codex or any MCP client). With it, such a tool can open, edit and save documents in GladOffice, using the same actions as GladOffice's own AI assistant.

  What you need
  - GladOffice at https://gladoffice.com
  - The GladOffice connector, a free program you install on your computer: https://gladoffice.com/connector (it needs Node.js 22.12 or newer). The extension does nothing without it.
  - An AI tool of your own. It may need its own account or paid plan.

  How it works
  The extension talks only to the connector. The first time a tool asks to connect, GladOffice asks you ("<tool> wants to control GladOffice"), and it shows a "Disconnect" button while a tool is connected. A tool you have allowed reads and edits without asking again. A program on your computer that names a file by its full path can learn, without asking, whether that file is open in GladOffice with unsaved changes.

  Optional, off until you turn it on in the extension's settings: GladOffice can start AI agents installed on your computer, such as Codex, for you to use in its AI panel.

  Your data
  The extension runs only on gladoffice.com. It has no analytics and no tracking, loads no remote code and sends nothing to any server. It passes document content between your GladOffice tab and the connector on your computer. What your AI tool then sends to its AI provider is up to that tool and that provider.
  ```

- **Language:** the listing is English; the extension itself (description and popup)
  is in GladOffice's 21 languages.
- **Icons:** `icons/icon-128.png` (store icon); 16, 32 and 48 are in the package.
- **Screenshots** (1280×800): GladOffice's approval prompt; the "Outside AI connected"
  indicator; the popup with connected tabs; the popup when the connector is missing.
- **Website:** `https://gladoffice.com`; **support:**
  `https://github.com/gladoffice/gladoffice/issues`.
- **Privacy policy URL:** `https://gladoffice.com/privacy` (its extension section, P7).

## Chrome Web Store: Privacy tab

- **Single purpose:** Connects GladOffice tabs to AI tools on the same computer. The
  extension relays messages between GladOffice pages and the GladOffice connector program
  installed on that computer, so that those tools can work in GladOffice and, if the user
  turns it on, GladOffice can use AI agents installed there.
- **Permission justification, `nativeMessaging`:** The extension passes messages between
  GladOffice pages and the GladOffice connector, a native program the user installs
  (https://gladoffice.com/connector, or `npx gladoffice setup`). AI tools on the same
  computer connect to it, and it starts the local AI agents the user has ticked. Native
  messaging is the only way an extension can talk to such a program.
- **Permission justification, `storage`:** The options page keeps the user's choice of
  local AI agents (whether GladOffice may start them, which ones, and an optional command
  line) on this computer, where web pages cannot change it. Nothing is synced.
- **Host permission justification (content script on `https://gladoffice.com/*`):** The
  content script forwards messages between the GladOffice page and the extension, and tells
  it the tab's title and focus. It runs on GladOffice's own site only. There are no other
  host permissions, no `tabs` permission and no access to other sites.
- **Remote code:** No, I am not using remote code. Every script is in the package,
  bundled from the repository's TypeScript sources, not minified; there is no `eval`
  and nothing is loaded from the network.
- **Data usage:** tick **Website content** only (document contents and file names go
  between the GladOffice page and the program on the same computer; nothing goes to the
  developer), and certify all the statements.

## Notes for the reviewers (Chrome test instructions, Edge certification, AMO)

```text
No account is needed. The extension connects to a native messaging host (com.gladoffice.bridge) that the user installs from https://gladoffice.com/connector. Without it, the popup says how to install it.

To test:
1. Install Node.js 22.12 or newer.
2. Run in a terminal: npx gladoffice setup
3. Open https://gladoffice.com in the browser (reload it if it was already open).
4. Run: npx gladoffice live call document_new '{"kind":"docs"}'
5. GladOffice asks "gladoffice CLI wants to control GladOffice." Select Allow. A new document opens.
```

Chrome and Edge accept the extension only once their id is in the published connector (see
below); submit for review after that release, or step 4 reports `forbidden`.

## Edge Add-ons

The same zip and the same answers as Chrome.

## Firefox Add-ons (AMO)

- **Id:** `bridge@gladoffice.com` (`FIREFOX_EXTENSION_ID`); minimum Firefox 140. Desktop
  only: Firefox for Android has no native messaging.
- **Data collection:** the manifest declares
  `data_collection_permissions: { required: ["websiteContent"] }`. Mozilla's policy counts
  what native messaging hands to a program as data transmission.
- **Site access:** Firefox shows the content script's site (`gladoffice.com`) in the
  install prompt and grants it there (Firefox 127 and later). If a user revokes it later,
  the popup lists no connected tabs.
- **Licence:** Apache License 2.0.
- **Privacy policy text:**

  ```text
  GladOffice Bridge passes messages between GladOffice pages (https://gladoffice.com) and the GladOffice connector, a program you install on your own computer. These messages carry what an AI tool you allowed reads and changes: document contents, file names and tab names. The extension keeps your local AI agent settings in the browser's storage. It has no analytics and sends nothing to us or to any server. What your AI tool sends to its AI provider is up to that tool and that provider. Full policy: https://gladoffice.com/privacy
  ```

- **Source code:** the scripts are bundled, so upload the source (200 MB at most). This zip
  holds what the build reads, from the release commit:

  ```bash
  git archive --format=zip -o gladoffice-bridge-source-<version>.zip HEAD -- \
    package.json bun.lock patches LICENSE NOTICE.md apps/extension packages/bridge-protocol \
    tools/zh-tw.mjs tools/packs/unshared.mjs ':(glob)apps/*/package.json' \
    ':(glob)packages/*/package.json'
  ```

- **Build instructions for reviewers** (in the notes field, and in the zip's README):

  ```text
  Requirements: Bun 1.4.2 (npm install -g bun@1.4.2) and Node.js 22.15 or later; Linux, macOS or Windows.
  1. bun install --frozen-lockfile --ignore-scripts
  2. bun run --filter @gladoffice/extension build
  The package is apps/extension/dist/gladoffice-bridge-firefox-<version>.zip; the unpacked files are in apps/extension/dist/firefox/. The build is reproducible.
  Sources: apps/extension/src (TypeScript), packages/bridge-protocol/src, apps/extension/_locales (Traditional Chinese is generated from Simplified Chinese by tools/zh-tw.mjs). Bun's bundler only joins these modules into one file per script; nothing is minified.
  The other package.json files are there only because the lockfile covers the whole repository: https://github.com/gladoffice/gladoffice
  ```

## The ids

Each store assigns the extension an id. Chrome shows it for an uploaded draft, before any
review; Edge's documentation does not say whether a draft shows its CRX ID. Add both to
`CHROME_STORE_EXTENSION_IDS` in `packages/bridge-protocol/src/constants.ts`, so
`gladoffice setup` lists them in the native host's `allowed_origins`; users then run
setup again. Until then the store builds show "does not accept this extension"
(`forbidden`) with "Update the GladOffice connector", the download and the setup
command. Firefox's id is fixed by the manifest and needs nothing.
