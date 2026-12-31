<!-- SPDX-License-Identifier: Apache-2.0 -->

# Architecture

How GladOffice is built: one static web app, an editor for each kind of document, and shared packages without a user interface.

[The specification](../spec/architecture.md) has the details and the reasons.

## The parts

| Folder             | What                                                                        |
| ------------------ | --------------------------------------------------------------------------- |
| `apps/web`         | the shell: Home, tabs, files, settings, the AI panel, and the static build  |
| `apps/*`           | most editors, such as `docs`, `sheets`, `pdf`, `music`, `svg` and `audio`   |
| `apps/desktop`     | the desktop app: Electron around the same static build, with a part in Rust |
| `apps/extension`   | the browser extension ([Extension bridge](extension-bridge.md))             |
| `apps/styles-site` | the Styles, Help and Docs sites                                             |
| `packages/*`       | the file engines, the core packages, the shared interface and the viewers   |
| `packages/cli`     | the command line and the MCP server                                         |

Two editors are packages: `packages/artboard` is Design, Website & App, Video and Presentation, and
`packages/image-editor` is Image.

There is no server program. The web app is a folder of static files, and documents are opened,
edited and saved on the person's device.

## From a file to a tab

1. The shell finds the kind of a file in one table, `apps/web/src/shell-registry.ts`. A kind is
   one entry there.
2. It loads that kind's editor. No editor is part of the first load.
3. The editor's `mountEditor(container, context)` gets the file and gives back a handle with
   `save()`, `dispose()` and, for the AI, `agent`.
4. On a save the editor only makes the bytes. The shell writes the file through
   `packages/platform`, which holds the access to files and storage.

The Document, Spreadsheet, Presentation, Design and PDF editors run in a frame of the same site, to
keep their styles and global state apart. The others run in the shell's own page. The shell and the
editors are written in Svelte 5, and the spreadsheet's grid uses React.

## One core, thin shells

What a feature does lives in a core package without a web page or a user interface. The editor, the
AI panel and the command line call the same code, so an operation has the same name and the same
result in each.

```text
editor ──────┐
AI panel ────┼── operations in a core package ── the document
CLI and MCP ─┘
```

The operations of each app are listed under
[AI operations](https://gladoffice.com/docs/ai-operations).

## Rules a check enforces

| Rule                                                      | Command                   |
| --------------------------------------------------------- | ------------------------- |
| A package is imported only through its `exports`          | `bun run check:imports`   |
| Packages form no cycles                                   | `bun run check:cycles`    |
| Core packages use no web page and no interface code       | `bun run check:core-env`  |
| The design model and renderer do not depend on the editor | `bun run check:layers`    |
| A source file has at most 1,000 lines, a test 2,000       | `bun run check:file-size` |

A few older exceptions are listed in each check.

## Engines

The Word, PowerPoint and Excel engines started as the open-source GenOffice code and take over its
later fixes ([UPSTREAM.md](../../UPSTREAM.md)). GladOffice's additions stay in other packages, or in
an engine's `src/glad/`.

## Where to change something

[The map](../spec/map.md) names the files for common changes: a new editor kind, a text, a style, an
export format, an AI operation. Every app and package has a README with its interface and tests.
