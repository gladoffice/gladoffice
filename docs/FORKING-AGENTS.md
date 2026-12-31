<!-- SPDX-License-Identifier: Apache-2.0 -->

# Forking GladOffice: for a coding agent

The commands and file lists behind [FORKING.md](FORKING.md). Read that first: it says which way fits
and what the licence asks. Then, in this order: `node tools/parts.mjs <part>`, the part's
`README.md`, the spec it names, [spec/architecture.md](spec/architecture.md) (Editor contract).

Facts that save time:

- Bun installs and runs scripts (`bun install`, `bun run`); never `bun test`. Vite and Vitest run on
  Node 22.15 or newer. TypeScript, Svelte 5 with runes; Sheets still has some React.
- Every editor and viewer exports `mountEditor(container, context)` and returns a handle with
  `save`, `saved`, `dispose` and more: `EditorContext` and `EditorHandle` in
  `packages/platform/src/types.ts`. That is the seam between a part and the page around it.
- Packages export TypeScript source. There is no build step per package; the page's Vite build
  compiles them.
- `AGENTS.md` holds the rules of our repository. In a fork they are advice: keep the technical ones
  (exports only, no cycles, outside content never on the app's origin), drop who pushes and who
  translates.
- Before you publish, do the [licence list](#licence-list).

## The parts one by one

No part has a build or a page of its own. In the whole repository every one runs inside the shell:
`bun run dev`, then the address below. Alone, it runs in a page you write (way 2). Its tests run
alone: `bun run --filter @gladoffice/<name> test`, and `typecheck` in the place of `test`.

| Part                                  | What it is                                             | Starts in                         | Address in the shell                |
| ------------------------------------- | ------------------------------------------------------ | --------------------------------- | ----------------------------------- |
| `apps/docs`                           | Word documents                                         | `src/web/index.ts`, in a frame    | `#/new/doc`                         |
| `apps/sheets`                         | Excel workbooks (Univer grid, Rust engine)             | `src/web/index.ts`, in a frame    | `#/new/sheet`                       |
| `apps/pdf`                            | PDF files                                              | `src/web/index.ts`, in a frame    | `#/new/pdf`                         |
| `packages/artboard`                   | Slides, Design, Website & App, Video                   | `apps/web/src/artboard-island.ts` | `#/new/slides`, `#/new/design`      |
| `apps/code`                           | Text, Markdown, HTML and source code                   | `src/index.ts`                    | `#/new/text`                        |
| `apps/music`                          | Scores and songs                                       | `src/index.ts`                    | `#/new/music`                       |
| `apps/audio`                          | Sound files                                            | `src/index.ts`                    | `#/new/audio`                       |
| `apps/subtitles`                      | Subtitle files                                         | `src/index.ts`                    | `#/new/subtitles`                   |
| `apps/svg`                            | Vector drawings and animations                         | `src/index.ts`                    | `#/new/svg`                         |
| `packages/image-editor`               | Pictures                                               | `src/shell.svelte.ts`             | `#/new/image`                       |
| `apps/scene3d`                        | 3D scenes, switched off (`GLADOFFICE_FEATURE_3D=on`)   | `src/index.ts`                    | `#/new/3d`                          |
| `packages/ebook`, `packages/viewer-*` | Viewers, each for one family of files                  | `src/index.ts`                    | open a file                         |
| `packages/cli`                        | The `gladoffice` command and the MCP server            | `bin/gladoffice`                  | none; `node packages/cli/build.mjs` |
| `apps/desktop`                        | The Electron app around the web build                  | `electron/`                       | none; see its README                |
| `apps/extension`                      | The browser extension that connects agents to the page | `src/`                            | none; see its README                |
| `apps/styles-site`                    | The Styles, Help and developer sites                   | `scripts/build*.mjs`              | none; see its README                |

## Way 1: the whole repository

```bash
git clone --filter=blob:none https://github.com/gladoffice/gladoffice mysuite
cd mysuite
git remote rename origin gladoffice
bun install
bun run assets:fetch      # about 9 GB; without it templates, fonts and models are missing
bun run build:wasm        # Sheets and Trace image; Rust, see docs/developers/contributing.md
bun run dev
```

`bun run build:web` writes the static site to `dist/`; it needs up to 8 GB of memory.

### Hide or remove an editor

A **kind** is one editor or viewer (`docs`, `pdf`, `cad`, …). The SVG editor already has a switch
that takes it out (`GLADOFFICE_FEATURE_SVG=off`); follow what it does for the others.

**Hide it: five edits** (read from the code, not yet tried). The code stays, the build leaves the
editor out:

1. `kindsWith` in `apps/web/src/shell-registry.ts`: let the filter also refuse the kind. The build's
   list of editors and most of file opening come from it. To keep only a few, write the list of
   kinds to keep there.
2. `apps/web/src/file-kind.ts`: `viewerKinds`, `pageViewers` and `mimeKinds` list every kind, hidden
   or not (`Object.keys(editors)`); start them from `editorKinds`.
3. `apps/web/src/open-with-choices.ts`: take the kind out of every `editors` list. The first one left
   opens the file; without this a `.csv` still asks for a hidden Sheets.
4. `apps/web/src/home-cards.ts`: take its card out. Design has three: Design, Website & App, Video.
5. `apps/web/src/page-editors.ts`: take its line out. Docs, Sheets, Slides, Design and PDF have no
   line there; they run in a frame.

Convert still offers what the hidden editor would write: `offered` in
`packages/platform/src/conversions.ts` has to refuse the kind too.

**Remove it.** Take its name out of `EditorKind` in `packages/platform/src/types.ts` and run
`bun run --filter @gladoffice/web typecheck`: it names the typed tables that still hold it. It
needs the fetched assets and more memory than Node takes by itself
(`NODE_OPTIONS=--max-old-space-size=7000`). The type
check does not see text, so search too: `rg -w <kind>` and `rg <package name>`. For the CAD viewer
that gives:

- typed tables: `shell-registry.ts` (`kindRegistry`, `kindBuild`), `page-editors.ts`, `icons.ts`,
  `convert-plan.ts`, all in `apps/web/src/`;
- plain lists: `kind-build-rules.ts` and `home.css` beside them, the colours `--kind-cad*` in
  `packages/ui/src/tokens.css`, `tools/zh-tw.mjs`, `tools/i18n-untranslated.mjs`,
  `tools/check-web-build/viewers.mjs`, `test:all` and `typecheck:all` in `package.json`;
- made from the others: `packages/platform/src/conversions.json` (`bun run gen:conversions`, after
  its line in `tools/gen-conversions.ts` is gone);
- the strings `label_cad` and the like in `apps/web/src/i18n/`, the tests that name it, the formats
  in `apps/web/public/manifest.webmanifest`, the desktop app's file types
  (`apps/desktop/electron-builder.json`), and the command line's commands in `packages/cli/src/`.

Delete the folder only when `node tools/parts.mjs <part>` prints no other "Needed by". Music, SVG,
3D and Code & Text are used inside other editors: remove the kind and keep their folder. The order of
work for a new kind, [spec/map.md](spec/map.md), row 1, read backwards, is the full list.

### Languages

The languages are `Lang` and `LANGS` in `packages/i18n/src/index.ts`. Take one out of both, run the
type check, and delete its dictionaries (`<lang>.ts` in every `i18n/` and `locales/` folder).
English must stay: it is the source of the keys and what is shown when another language lacks
something. `zh-TW` is made from `zh` by `tools/zh-tw.mjs` after `bun install`; without Chinese, take
that call out of `postinstall` and the scripts.

### AI

There is no build switch. Nothing is sent anywhere until a user sets up a provider or connects an
agent, and most AI controls stay hidden until then. To take the visible rest away, remove the AI
buttons in `apps/web/src/components/TopBar.svelte` and `BarMenu.svelte` and the links to AI settings.
Do not try to delete `packages/ai-web`: editors import types and helpers from it. The models that run
on the device (text recognition, remove background, speech) are separate and send nothing.

## Way 2: one part in a project of its own

The example is the subtitle editor under the name CueDesk. Follow the steps in order; every one of
them was needed.

### 1. Copy

```bash
# in a clone of GladOffice, on a release tag
PART=subtitles
NEW=../cuedesk
mkdir -p $NEW
git archive HEAD $(node tools/parts.mjs $PART --dirs) \
  tools patches fixtures docs/i18n docs/spec docs/format docs/FORKING.md docs/FORKING-AGENTS.md \
  package.json bun.lock tsconfig.base.json .gitignore \
  LICENSE NOTICE.md ASSET-MODIFICATIONS.md | tar -x -C $NEW
COMMIT=$(git rev-parse HEAD)
cd $NEW
git init
git add .
git commit -m "GladOffice $COMMIT"
git branch gladoffice     # our files as they are: updates start from here
```

`tools` is needed by the type check and by the script that runs after an install; `patches` by the
install; `fixtures` by tests; `docs/i18n` by the script that makes Traditional Chinese. A test that
reads `e2e/` needs that folder too.

### 2. Take out what was not copied

Every `package.json` still names packages that are not there, and `bun install` would ask the npm
registry for them. Save this as `prune.mjs` in the new folder, run `node prune.mjs`, and keep it for updates:

```js
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'

const files = ['package.json', ...globSync('{apps,packages}/*/package.json')]
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const here = new Set(files.map((file) => read(file).name))
for (const file of files) {
  const json = read(file)
  for (const field of ['dependencies', 'devDependencies'])
    for (const name of Object.keys(json[field] ?? {}))
      if (name.startsWith('@gladoffice/') && !here.has(name)) delete json[field][name]
  if (json.name === 'gladoffice' && file === 'package.json') {
    // only what the copied tools use; the rest are tools of the whole suite
    const keep =
      /^(@gladoffice\/.*|@typescript\/native|fast-check|opencc-js|typescript|svelte|vite|vitest)$/
    for (const name of Object.keys(json.devDependencies))
      if (!keep.test(name)) delete json.devDependencies[name]
    Object.assign(json, { name: 'cuedesk', version: '0.1.0', description: 'A subtitle editor' })
    delete json.repository
    json.scripts = {
      postinstall: 'node tools/zh-tw.mjs',
      dev: 'vite apps/cuedesk',
      build: 'vite build apps/cuedesk',
      preview: 'vite preview apps/cuedesk',
    }
  }
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
}
// the dictionaries that Traditional Chinese is made from
const list = 'tools/zh-tw.mjs'
const missing = (line) => {
  const path = /^ {2}'((?:apps|packages)\/.+)',$/.exec(line)?.[1]
  return path && !existsSync(path)
}
const lines = readFileSync(list, 'utf8').split('\n')
writeFileSync(list, lines.filter((line) => !missing(line)).join('\n'))
```

Tests of a package you copied may use one that was left out (`node tools/parts.mjs <part>` lists
them under "Only in devDependencies"). Copy those too if you want to run such tests.

### 3. The page around the editor

`apps/cuedesk/package.json`:

```json
{
  "name": "cuedesk-app",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "dependencies": {
    "@gladoffice/i18n": "*",
    "@gladoffice/platform": "*",
    "@gladoffice/subtitles": "*",
    "@gladoffice/ui": "*",
    "svelte": "^5.57.2"
  },
  "devDependencies": { "@sveltejs/vite-plugin-svelte": "^6.2.4", "vite": "^7.3.1" }
}
```

`apps/cuedesk/tsconfig.json`:

```json
{ "extends": "../subtitles/tsconfig.json", "include": ["main.ts"] }
```

`apps/cuedesk/vite.config.ts` (`license` writes the notices of the npm packages in the build):

```ts
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [svelte()],
  base: './',
  build: { outDir: '../../dist', emptyOutDir: true, license: { fileName: 'licenses.md' } },
})
```

`apps/cuedesk/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>CueDesk</title>
  </head>
  <body>
    <main id="editor"></main>
    <footer>
      CueDesk · <a href="./licenses.md">Licences</a> · Based on
      <a href="https://github.com/gladoffice/gladoffice" target="_blank" rel="noopener noreferrer"
        >GladOffice</a
      >
    </footer>
    <script type="module" src="./main.ts"></script>
  </body>
</html>
```

`apps/cuedesk/host.css` (an editor fills the nearest positioned box, so its place needs
`position: relative`):

```css
html,
body {
  height: 100%;
  margin: 0;
}
body {
  display: grid;
  grid-template-rows: 1fr auto;
  font-family: var(--font-ui);
  background: var(--surface);
  color: var(--text-primary);
}
#editor {
  position: relative;
}
footer {
  padding: 4px 12px;
  font-size: 12px;
}
```

`apps/cuedesk/main.ts`:

```ts
import { normalizeLang } from '@gladoffice/i18n'
import {
  isPlatformCancellation,
  platform,
  type EditorHandle,
  type EditorSaveOptions,
  type OfficeFile,
} from '@gladoffice/platform'
import { mountEditor } from '@gladoffice/subtitles'
import '@gladoffice/ui/tokens.css'
import '@gladoffice/ui/fonts/ui.css'
import '@gladoffice/ui/form-controls.css'
import '@gladoffice/ui/menu-select.css'
import '@gladoffice/ui/dialog-frame.css'
import './host.css'

const host = document.getElementById('editor')!
const accept = ['.srt', '.vtt', '.ass', '.ssa', '.sbv', '.ttml', '.lrc']
let editor: EditorHandle | undefined
let revision = 0
let savedRevision = 0

const unsaved = () => revision !== savedRevision

async function show(file?: OfficeFile) {
  editor?.dispose()
  host.replaceChildren()
  revision = savedRevision = 0
  editor = await mountEditor(host, {
    ...(file ? { file } : {}),
    lang: normalizeLang(navigator.language),
    platform,
    onEdit: (rev) => (revision = rev),
    onDirty: () => {},
    onTitle: (title) => (document.title = `${title} - CueDesk`),
    exportFile: async (exported) => {
      await platform.files.export(exported)
      return true
    },
    request: run,
  })
}

async function open() {
  const [file] = await platform.files.open({ accept })
  if (file && (!unsaved() || confirm('Drop the changes that are not saved?'))) await show(file)
}

async function save(options?: EditorSaveOptions) {
  const captured = await editor!.save(options)
  const file = await platform.files.save(captured, options?.format ? { saveAs: true } : undefined)
  editor!.saved?.(file, captured.rev)
  savedRevision = captured.rev ?? revision
}

function run(command: string) {
  const jobs: Record<string, () => Promise<void>> = {
    open,
    save: () => save(),
    // the editor's own format; offer `editor.saveFormats()` in a list for the others
    'save-as': () => save({ format: editor!.saveFormats!()[0]!.id }),
    new: () => show(),
  }
  void jobs[command]?.().catch((cause: unknown) => {
    const cancelled = cause instanceof DOMException && cause.name === 'AbortError'
    if (!cancelled && !isPlatformCancellation(cause)) alert(String(cause))
  })
}

// the file keys are the page's: an editor only asks through `request`
addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  const key = event.key.toLowerCase()
  const command = key === 'o' ? 'open' : key === 's' ? (event.shiftKey ? 'save-as' : 'save') : ''
  if (!command) return
  event.preventDefault()
  run(command)
})

addEventListener('beforeunload', (event) => {
  if (unsaved()) event.preventDefault()
})

run('new')
```

### 4. Install, build, test

```bash
mkdir -p apps/cuedesk/public
cp LICENSE NOTICE.md packages/ui/src/fonts/*-OFL.txt apps/cuedesk/public/   # they go with the site
git add . && git commit -m "CueDesk: a page around the subtitle editor"
bun install               # not --frozen-lockfile: the lock file loses what you left out
bun run build             # dist/, a static site
bunx svelte-check --tsconfig apps/cuedesk/tsconfig.json
bun run --filter @gladoffice/subtitles typecheck
bun run --filter @gladoffice/subtitles test
bun run --filter @gladoffice/subtitles-core test
bun run preview
```

The page has no tabs, no recovery copy after a crash, no theme button and no AI. The theme follows
the system until you set `data-theme` on `<html>`. AI stays away as long as the context has no
`agentSessionId`. For fewer languages delete the dictionaries of the others (`git ls-files | grep '/fr\.ts$'`
shows where French has them) and run `node prune.mjs` again; the editor shows English where a
language is missing. Keep `en.ts`. `tools/zh-tw.mjs` makes `zh-TW.ts` from `zh.ts`.

### Other parts this way

- The entry is the package itself (`exports["."]`) for Subtitles, Music, Code & Text, 3D, Audio, SVG
  and the viewers; the image editor's is `@gladoffice/image-editor/shell`.
- Docs, Sheets and PDF are entered through `src/web/index.ts` and expect settings of our web build:
  `apps/web/vite.config.ts`, and for PDF `apps/pdf/vite.gladoffice.ts`. Slides and Design are entered
  through `apps/web/src/artboard-island.ts`. Way 1 is less work for these five.
- An editor may read files that the web build puts beside the page (fonts, models, libraries). Look
  for `import.meta.env.GLADOFFICE_` in what you copied, and at `apps/web/config/`.
- `node tools/packs/packs.mjs fetch --group <group,...>` fetches only the data named by `parts.mjs`;
  copy `packs.json` for it.

## Name, logo and colours

- **Shown name:** `apps/web/src/wordmark.ts`, `logo.ts`, `index.html`, `editor.html`,
  `public/manifest.webmanifest`, `public/*.svg|png|ico`, `site/` (About, Privacy, Licences), and the
  word in the dictionaries: `rg -l GladOffice apps packages -g 'en*.ts'`, then the same key in the
  other languages. `apps/desktop/scripts/icons.mjs` draws every icon size from one SVG.
- **Desktop app:** `appId`, `productName`, `executableName` and `publish` in
  `apps/desktop/electron-builder.json`, and `rg -i gladoffice apps/desktop` for the installers.
  Another `appId` keeps your app and ours apart on one computer.
- **Command line:** `name` and `bin` in `packages/cli/package.json`.
- **Colours:** `packages/ui/src/tokens.css`, light and dark; `--kind-*` is the colour of each editor.
- **Leave:** the package names `@gladoffice/*` (renaming them makes every update a conflict), the
  names of the file formats, their MIME types and `https://gladoffice.com/ns/…` in files (names, not
  addresses that are called), copyright lines, `NOTICE.md`, licence texts.

## Addresses

A fork should not use our sites while it runs: we may change or close them, and your users did not
choose us. With none of these variables the web build loads everything from its own folder, but its
links and install commands still lead to us. The desktop app and the command line load from our
sites until you change them.

| Variable or place                                                                                                               | What                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GLADOFFICE_SITE_URL`                                                                                                           | Your site: page addresses, sitemap, and which site may show the content frames. The default is ours: set it            |
| `GLADOFFICE_USERCONTENT_URL`                                                                                                    | The second origin for outside content (`dist-usercontent/`); without it `usercontent.<your host>`                      |
| `GLADOFFICE_TEMPLATES_URL`, `_IMAGES_URL`, `_FONTS_URL`, `_MUSIC_URL`                                                           | Only to put these files on sites of their own (`dist-tmpl/`, `dist-img/`, `dist-font/`, `dist-music/`)                 |
| `GLADOFFICE_MODELS_URL`                                                                                                         | Only for the desktop app: where it fetches models                                                                      |
| `wrangler*.toml`, `.github/workflows/`                                                                                          | Our hosting and releases: replace or delete                                                                            |
| `apps/desktop/scripts/app-web.mjs`, `electron/spell.ts`                                                                         | The desktop app's asset sites and spelling dictionaries                                                                |
| `apps/desktop/electron/updates.ts` (`REPOSITORY`), `publish` (above)                                                            | Updates. Change both, or your users would be offered our version                                                       |
| `apps/desktop/native/core/src/updates.rs` (`RELEASES`, `PUBLIC_KEY`)                                                            | The same for the native part: your releases and the public half of a signing key of your own                           |
| `apps/desktop/apt/`, `flatpak/`, `homebrew/`, `scripts/apt-repo.mjs`, `scripts/flatpak.mjs`                                     | Linux packages. The `.deb` adds **our** package source to the user's system (`apt/postinst`): change it or take it out |
| `apps/web/src/install-offer.ts`                                                                                                 | The Install dialog offers our desktop app                                                                              |
| `apps/web/config/site-pages.ts`, `packages/ai-web/src/acp-settings.ts`, `packages/cli/connector/`, `packages/cli/src/launch.ts` | The contact address, and commands (`npx gladoffice`) that install our program from npm                                 |
| `apps/web/public/llms.txt`, `robots.txt`                                                                                        | What search engines and AI tools read about the site                                                                   |
| `packages/cli/src/library-site.ts`, `packages/cli/src/formats/ocr-node.ts`                                                      | Templates, music and text recognition data of the command line; `GLADOFFICE_LIBRARY_SITE` overrides the first          |
| `packages/bridge-protocol/src/constants.ts`, `apps/extension/src/browser.ts`                                                    | The site that the browser extension trusts                                                                             |
| `packages/platform/src/error-report.ts`                                                                                         | Where bug reports go: send them to yourself                                                                            |
| `apps/web/src/site-links.ts`, `components/TopBar.svelte`, `BarMenu.svelte`, `UpdateReadyPrompt.svelte`                          | Links to Help, styles and the source code                                                                              |
| `packs.json` (`repo`)                                                                                                           | Our data releases, used when you build. Mirror them: `bun run assets:fetch --from <address or folder>`                 |

To find what is left:
`rg -n 'gladoffice\.com|github\.com/gladoffice|npx (-y )?gladoffice' apps packages -g '!**/tests/**'`.
How to serve the folders, with headers: [STATIC-HOSTING.md](../apps/web/STATIC-HOSTING.md).

## Updates

**Way 1.** Merge our release tags; never rebase:

```bash
git fetch gladoffice --tags
git merge v1.2.0
bun install && bun run assets:fetch
bun run test:affected -- --run
```

**Way 2.** The branch `gladoffice` from step 1 holds nothing but our files, so Git knows the common
ancestor:

```bash
git switch gladoffice
git rm -rq .              # only this branch's files; yours are on your own branch
# here the same `git archive … | tar -x -C` as in step 1, from the new release tag
git add .
git commit -m "GladOffice <new commit>"
git switch -
git merge gladoffice
node prune.mjs
bun install
```

A package that a part begins to need appears in `node tools/parts.mjs <part>` of the new version.

Where to put your own code, best first: a package of your own that calls ours; a new file in our
package with one call to it; a change in our lines. Mark each of the last kind, both for the merge and
for the licence, and keep a list of them with the reason, as [UPSTREAM.md](../UPSTREAM.md) does.

## Checks to run

- The changed package: `bun run --filter @gladoffice/<name> test` and `typecheck`.
- Way 1: `bun run test:affected -- --run`, `bun run typecheck:all`, `bun run lint`,
  `bun run check:imports`, `check:cycles`, `check:licence-headers`; after a build
  `node tools/check-web-build.mjs`, which knows our editors and size limits: change its lists with
  yours. End-to-end tests: [testing/e2e.md](testing/e2e.md).
- Way 2: the tests of every package you changed, the build, and once in a browser: open a file, change
  it, save it, open it again, with no request to another site.
- Not for a fork: `check:upstream`, `check:author-names`, `check:repo-growth`, the release gate.

## Licence list

Before the first public copy, source or program:

1. `LICENSE` is there, unchanged, in the source and beside the program.
2. Your `NOTICE.md` holds the "GladOffice" and "GenOffice" blocks of ours and the entries for the
   parts, fonts, models and libraries you took. Leave out what you did not take.
3. Every file of ours that you changed says so near the top, for example
   `// Modified by CueDesk.`. Files that cannot hold a comment (JSON): name them in `NOTICE.md`.
   `git diff --name-only --diff-filter=M gladoffice` lists them in way 2.
4. The SPDX and copyright lines are still in the files.
5. The program shows or carries the notices: a page, or files beside it, with the licences of the npm
   packages, fonts and models in the build.
6. `packages/audio-core` holds the AAC encoder with rules of its own ([FORKING.md](FORKING.md#other-parts)):
   keep `tools/aac-wasm/LICENSE-FDK-AAC.txt` and the source offer in `NOTICE.md`, or take it out.
7. Name and logo are your own. Asked for, not required: "Based on GladOffice" with a link.
