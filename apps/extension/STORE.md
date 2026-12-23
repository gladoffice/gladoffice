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

The version is `version` in `apps/extension/package.json`; raise it before each upload.

## Listing

- **Name:** GladOffice Bridge
- **Category:** Productivity (Chrome, Edge); Other or Productivity (AMO)
- **Summary** (132 characters at most): Lets AI tools on your computer, such as Claude
  Code or Codex, work in your GladOffice tabs, with your approval.
- **Description:**

  > GladOffice Bridge connects the GladOffice tabs in your browser to AI coding tools
  > that run on your own computer (Claude Code, Codex or any MCP client). With it, such
  > a tool can open, edit and save documents in the GladOffice tab you have open, using
  > the same actions as GladOffice's own AI assistant.
  >
  > How it works: the extension talks only to the GladOffice connector, a small program
  > on your computer. The extension's popup links its download page
  > (https://gladoffice.com/connector); developers can run `npx gladoffice setup`
  > instead (it needs Node.js 22.12 or newer).
  > When a tool asks to connect, GladOffice asks you first ("<tool> wants to control
  > GladOffice"), and shows a "Disconnect" button for as long as it is connected.
  >
  > The extension runs only on gladoffice.com. It sends nothing to any server: no
  > analytics, no tracking, no remote code. Documents go only between your GladOffice
  > tab and the program you allowed, on your computer.

- **Language:** the listing is English; the extension itself (description and popup)
  is in GladOffice's 21 languages.
- **Icons:** `icons/icon-128.png` (store icon); 16, 32 and 48 are in the package.
- **Screenshots** (owner, 1280×800 or 640×400): the popup connected with two tabs; the
  popup when the connector is missing; GladOffice's approval prompt; the "Outside AI
  connected" indicator.
- **Website:** `https://gladoffice.com`; **support:** the GitHub issues page once the
  repository is public.
- **Privacy policy URL:** `https://gladoffice.com/privacy` (its extension section, P7).

## Chrome Web Store: Privacy practices tab

- **Single purpose:** Lets AI tools on this computer work in GladOffice tabs. The
  extension relays messages between GladOffice pages and the GladOffice connector program
  installed on the same computer; it does nothing else.
- **Permission justification, `nativeMessaging`:** The extension's only job is to pass
  messages between GladOffice pages and the GladOffice connector, a native program the
  user installs (https://gladoffice.com/connector, or `npx gladoffice setup`) that AI
  tools on the same computer connect to.
  Native messaging is the only way an extension can talk to such a program.
- **Permission justification, `storage`:** The options page keeps the user's choice of
  local AI agents (whether GladOffice may start them, which ones, and an optional
  command line) on this computer, where web pages cannot change it. Nothing is synced or
  sent anywhere.
- **Host access (content script on `https://gladoffice.com/*`):** The content script
  forwards messages between the GladOffice page and the extension. It runs on
  GladOffice's own site only, reads nothing else from the page and is not injected
  anywhere else. There are no host permissions, no `tabs` permission and no access to
  other sites.
- **Remote code:** No, I am not using remote code. Every script is in the package,
  bundled from the repository's TypeScript sources, not minified; there is no `eval`
  and nothing is loaded from the network.
- **Data usage:** the extension collects none of the listed data types. Tick none, and
  certify all three statements (no selling or transfer to third parties, no use
  unrelated to the single purpose, no use for creditworthiness or lending).

## Edge Add-ons

The same zip and the same answers as Chrome. Edge asks for the description, the privacy
policy URL and a "Notes for certification":

> The extension connects to a native messaging host (`com.gladoffice.bridge`) that the
> user installs from https://gladoffice.com/connector or with `npx gladoffice setup`.
> Without it, the popup says how to install it. To test: install Node.js 22.12 or newer,
> run `npx gladoffice setup`, open https://gladoffice.com, then run
> `npx gladoffice live status` in a terminal.

## Firefox Add-ons (AMO)

- **Id:** `bridge@gladoffice.com` (`FIREFOX_EXTENSION_ID`); minimum Firefox 140.
- **Data collection:** the manifest declares
  `browser_specific_settings.gecko.data_collection_permissions: { required: ["none"] }`;
  answer the form the same way (no data collected or transmitted).
- **Site access:** Firefox shows the content script's site (`gladoffice.com`) in the
  install prompt and grants it there (Firefox 127 and later). If a user revokes it later,
  the popup lists no connected tabs.
- **Source code:** the scripts are bundled, so upload the source as AMO asks: a zip of
  the repository at the release commit, or the link to that commit on GitHub
  (`https://github.com/gladoffice/gladoffice/tree/<commit>`).
- **Build instructions for reviewers:**

  > Requirements: Bun 1.4 or later (https://bun.sh) and Node.js 22.15 or later, on Linux,
  > macOS or Windows.
  >
  > 1. `bun install --frozen-lockfile` in the repository root.
  > 2. `bun run --filter @gladoffice/extension build`
  > 3. The package is `apps/extension/dist/gladoffice-bridge-firefox-<version>.zip`, and
  >    the unpacked files are in `apps/extension/dist/firefox/`. The build is
  >    reproducible: the same sources give the same zip.
  >
  > Sources: `apps/extension/src` (TypeScript), the protocol in
  > `packages/bridge-protocol/src`, strings in `apps/extension/_locales` (Traditional
  > Chinese is generated from Simplified Chinese by `tools/zh-tw.mjs`). Bun's bundler
  > only joins these modules into one file per script; nothing is minified.

## After the first upload

Each store assigns the extension an id (Chrome Web Store, Edge Add-ons). Add both to
`CHROME_STORE_EXTENSION_IDS` in `packages/bridge-protocol/src/constants.ts`, so
`gladoffice setup` lists them in the native host's `allowed_origins`; users then run
setup again. Until then the store builds show "does not accept this extension"
(`forbidden`) with "Update the GladOffice connector", the download and the setup
command. Firefox's id is fixed by the
manifest and needs nothing.
