<!-- SPDX-License-Identifier: Apache-2.0 -->

# npm packages

What GladOffice publishes on npm, and how to build its libraries from the source.

## gladoffice

[`gladoffice`](https://www.npmjs.com/package/gladoffice) is the command line and the MCP server.
It needs Node 22.12 or newer.

```bash
npx -y gladoffice --version
npm install --global gladoffice
```

It is a program, not a library: there is nothing in it to import. Call it with `--json` from
another program and read the one JSON object it prints
([Command line](../../packages/cli/README.md)).

npm also installs a package with native code for your system,
`@gladoffice/cli-<system>-<processor>`, when the version has one for it. It makes some
work on pictures and sound faster. Without it the same commands use WebAssembly. You never
install or import it yourself.

Until 1.0 the versions are test builds such as `1.0.0-alpha.1`. Name the exact version in
a script that depends on it.

## The libraries

These packages in the repository run in Node and in a bundler, without a web page. They are
**not on npm yet**.

| Package                       | What it does                                                |
| ----------------------------- | ----------------------------------------------------------- |
| `@gladoffice/docx-engine`     | reads a Word file and writes edits back into it             |
| `@gladoffice/pptx-engine`     | reads a PowerPoint file and writes edits back into it       |
| `@gladoffice/pptx-ops`        | edits a PowerPoint file by operations                       |
| `@gladoffice/pptx-render`     | lays a PowerPoint slide out as shapes and text in pixels    |
| `@gladoffice/xlsx-gateway`    | reads an Excel file and writes edits back into it           |
| `@gladoffice/ooxml-repair`    | repairs Office files                                        |
| `@gladoffice/music-core`      | the `.gladmusic` score, its operations and the synthesizer  |
| `@gladoffice/bridge-protocol` | the messages of the [extension bridge](extension-bridge.md) |
| `@gladoffice/agent-core`      | the loop that runs an AI agent with tools                   |
| `@gladoffice/pipelines`       | builds a presentation from a plan of its slides             |
| `@gladoffice/math-latex`      | equations: LaTeX to Word's form and back, and to MathML     |
| `@gladoffice/diagram-core`    | SmartArt diagrams                                           |
| `@gladoffice/gladformat`      | what GladOffice's own formats share                         |
| `@gladoffice/platform`        | files and packages, for the packages above                  |
| `@gladoffice/zip-gate`        | limits on what a ZIP file may unpack to                     |

To use one, pack it from a checkout and install its folder:

```bash
git clone --filter=blob:none https://github.com/gladoffice/gladoffice
cd gladoffice
bun install
bun run pack:packages bridge-protocol
npm install --prefix ../my-project ./dist-packages/bridge-protocol
```

`pack:packages` writes the package, and each GladOffice package it needs, to `dist-packages/`
with type declarations. Install those folders too. Without a name it packs all of them. They are
ES modules only, so CommonJS code loads them with `import()`. Their interfaces can change with
any version before 1.0.

Each package's own README names its exports. All are under the Apache License 2.0
([Licences and assets](assets.md)).
