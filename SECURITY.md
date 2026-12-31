<!-- SPDX-License-Identifier: Apache-2.0 -->

# Security

How to report a vulnerability, and what GladOffice protects and what it does not.

GladOffice is a static web app, a desktop app around it, and a command line. There is no
GladOffice account and no GladOffice server that sees documents or AI requests. This page
describes the current source. It is not a certification.

## Reporting a vulnerability

Report privately through GitHub's **Report a vulnerability** button on the repository's
Security tab:
<https://github.com/gladoffice/gladoffice/security/advisories/new>. Do not open a public
issue for a vulnerability. No response time is promised here.

Do not publish credentials, private documents or working exploit details anywhere public.
A useful report has the version, the operating system and browser (or the desktop app's
version), the part of the app, the steps and, where possible, a minimal file made for the
report. Remove personal data and keys.

## Supply chain

- No page of the app or its sites loads a script, style, font or WebAssembly from another
  company's servers; the content security policy in `apps/web/public/_headers` enforces it.
- Every web release is built by GitHub Actions from a tag, with a SHA-256 manifest of every
  deployed file and a GitHub build attestation. Anyone can download the manifest from the release
  and compare the live site with it ([docs/RELEASE.md](docs/RELEASE.md), "Anyone can verify a
  release"), and `gladoffice verify-site https://gladoffice.com` does it in one command.
- Dependencies are installed from lockfiles with integrity hashes and without install
  scripts. A new npm dependency needs a reviewed entry in a list, actions are pinned by commit,
  and a weekly scan reports known advisories ([docs/testing/ci.md](docs/testing/ci.md),
  Supply chain).
- Desktop updates install only when signed with our key, whose public half is built into
  the app.

## Files and storage

- Documents are read and edited on the device. The recent list, recovery copies, settings and
  version history are kept in the browser's storage, without encryption. Code on the app's
  origin, a browser extension and anyone with access to the device may read them.
- Browser storage can be cleared or evicted. It is not a backup.
- A document from someone else is untrusted input. The parsers, the WebAssembly engines and the
  sanitisers are the attack surface. A file that breaks out of them, an unexpected request to the
  network, or access to another document is a security finding.

## The web app's boundaries

- The shell and the editors are trusted code on one origin. The frames some editors run in keep
  styles and state apart. They are not a security boundary.
- Another website can hand the app a file only through the page `/open`, which names the site and
  asks the person first. The site gets back only that file, each time the person saves it
  ([Open in GladOffice](docs/developers/open-in-gladoffice.md)).
- Content from outside never runs on the app's origin. It is drawn from GladOffice's own model,
  or sanitised and shown in a sandboxed frame without scripts, or, where its own scripts must
  run (a website shown with Present, an embed), in a sandboxed frame on
  `usercontent.gladoffice.com`.
- The host must send the headers in `apps/web/public/_headers`. As it starts, each page narrows
  its connections further, to GladOffice's own sites, the AI providers' hosts, local addresses and
  the hosts the person added.
- An exported HTML file has none of the app's protection when it is opened elsewhere.

## AI and keys

- A request goes straight from the browser or the desktop app to the provider the person
  configured, and only after they press a button for it: Use these settings, Test connection, Send,
  or a command that uses AI, such as Translate document or Generate a picture. It can hold the
  document's text, pictures and the results of tools.
- A key stays in memory unless the person chooses to remember it. A browser then stores it
  **without encryption**. The desktop app stores it in the system's keychain.
- Forget removes the stored key. It does not revoke the key at the provider.
- An endpoint of one's own needs HTTPS, except on `localhost` and `127.0.0.1`.
- The desktop app sends these requests itself: only POST, and GET for the list of models, only
  over HTTPS apart from local addresses and a few timestamp servers, without cookies and without
  following redirects. A compromised page could use this way to reach any HTTPS host.
- The AI's edits go through the same operations as the person's own and can be undone. The text
  of a document is data for it, not an instruction, but no model follows that rule without fail:
  look at the result.
- A local agent (ACP) runs as a program on the computer. It starts only when the person turned
  local agents on and chose it, outside the page.

## Other connections

- GladOffice's own sites deliver the app, fonts, templates, pictures, music, and the models and
  language data of features that run on the device. They get no document.
- A PDF signature's **timestamp** sends a hash of the signature, never the document, to the
  timestamp server the person chose.
- An **embed** in a design loads from its site after the person presses Preview. In an exported
  website it loads as the page opens.
- The desktop app looks for **updates** on GitHub, as the person's setting allows. The first start
  asks for that setting before any check.
- The desktop app's **phone remote** for a slide show listens on the local network, only while
  the person has it on. The first phone with the code becomes the remote. The connection is not
  encrypted: anyone who can watch the network can see the slides, read the notes and turn slides.
- **Publishing** a website sends its files, with the person's own token, to Cloudflare or GitHub when
  they press Publish or run `gladoffice publish`. The content manager and `gladoffice content` read
  and save the articles of such a website in the person's GitHub repository, with the same token.
- The command line downloads a picture whose address stands in what it is asked to do, and OCR data,
  templates and music from GladOffice's sites ([Command line](packages/cli/README.md), Network).
- `gladoffice mcp --http` listens on a port, on `127.0.0.1` unless told otherwise; another address
  needs `--token`. It downloads the URLs a client passes.

## The desktop app

- It serves the same static files from `app://gladoffice/`. The page reaches the system only
  through one list of commands, each with a check of its input, from a sandboxed preload
  ([security model](docs/spec/desktop-electron.md#security-model)).
- Reading and writing are limited to the files and folders the person chose in a dialog, dropped,
  or opened from the system. The list is kept for the next start, so a compromised page could
  reach every file on it ([file access](docs/spec/desktop-file-access.md)).
- A save writes a new file beside the old one and then renames it.

## Outside AI tools

- The command line and the MCP server run with the rights of the person who starts them. Set
  `GLADOFFICE_ALLOWED_ROOTS` to limit the folders they use, and connect only tools you trust.
- A tool that works in the open app comes through a socket of the same user of the computer, and
  the person allows it by name in the page
  ([extension bridge](docs/developers/extension-bridge.md)).
