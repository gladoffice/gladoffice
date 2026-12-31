<!-- SPDX-License-Identifier: Apache-2.0 -->

# Developer docs

Reference pages for developers and AI agents at gladoffice.com/docs: GladOffice's own file
formats, how their versions work, sample files, the format changelog, the command line, the
MCP server, the AI operations of each editor and the guide for agents that write GladOffice
files, and the pages for developers: the extension bridge, exported websites, the npm
packages, licences and assets, the architecture, contributing and security. Owner decisions, 2026-12-01: the site has exactly two information sections, `/help`
for users ([help-site.md](help-site.md)) and `/docs` for developers and AI; the docs are
English first and translated by delivery, like Help.

## Rules

- **One Astro project.** The docs are built inside `apps/styles-site`, like the style and
  Help sites (styles-site.md; help-site.md, One Astro project), with their own configuration
  (`astro.docs.config.mjs`: `srcDir` `src/docs`, `outDir` `dist-docs/`, assets in
  `docs/_assets/`). `bun run build:docs-site` (`scripts/build-docs.mjs`) gathers the sources
  (`scripts/docs-data.ts`, under Bun), runs that `astro build`, writes the page script, the
  samples and `_headers`, and prints the file count. `bun run build:site` runs it after the
  Help site.
- **Top bar.** The main site's top bar, footer, theme switch and language menu, from the same
  renderer (`sectionChrome({ section: 'docs' })`, `apps/web/config/site-pages.ts`): the
  section "/ Docs" links to the docs' home, and the site links are Styles, Help, Docs,
  Licenses, Privacy, About, Open GladOffice on every site page (help-site.md, Name). The
  language menu lists only the published languages (Languages).
- **Generated, never a second copy** (owner decision, 2026-12-01). Every page is made at build
  time from the sources the repository already keeps (Sources); no page text is written in
  the docs' own project: the developers' pages are `docs/developers/*.md` and `SECURITY.md`, which GitHub
  shows too. Where a source is wrong, the source is fixed. The format changelog is
  `docs/format/CHANGELOG.md`.
- **Plain technical docs** in the site's tokens (`@gladoffice/ui/tokens.css`), light and dark
  with the theme switch: the contents on the left on a wide screen and above the page on a
  phone, each page's own sections in "On this page", code and tables scrolling inside
  themselves, nothing scrolling sideways at 390 px. Raw colours only on custom-property lines
  (`check:theme-colors`). Search engines index every page like any other (canonical,
  `hreflang`, a `TechArticle` JSON-LD node, a sitemap per published language).
- **Brand.** No internal project name and no former product name on any page (AGENTS.md,
  Brand); the test reads every built page. GenOffice is not named here.
- **No third-party requests.** Scripts, styles and fonts come from our own origin; a link to
  another site opens in a new tab with `rel="noopener noreferrer"`. The pages carry no raw
  HTML from a source: a source's HTML is shown as text, its comments dropped.

## URLs

| Page                                | English                          | A delivered language                    |
| ----------------------------------- | -------------------------------- | --------------------------------------- |
| Home                                | `/docs`                          | `/<lang>/docs`                          |
| File formats                        | `/docs/file-formats`             | `/<lang>/docs/file-formats`             |
| A format's specification            | `/docs/file-formats/<format id>` | `/<lang>/docs/file-formats/<format id>` |
| Versions and compatibility          | `/docs/versioning`               | `/<lang>/docs/versioning`               |
| Sample files                        | `/docs/samples`                  | `/<lang>/docs/samples`                  |
| Format changelog                    | `/docs/changelog`                | `/<lang>/docs/changelog`                |
| Command line                        | `/docs/cli`                      | `/<lang>/docs/cli`                      |
| MCP server                          | `/docs/mcp`                      | `/<lang>/docs/mcp`                      |
| AI operations                       | `/docs/ai-operations`            | `/<lang>/docs/ai-operations`            |
| An editor's operations              | `/docs/ai-operations/<domain>`   | `/<lang>/docs/ai-operations/<domain>`   |
| AI guide (writing GladOffice files) | `/docs/ai-guide`                 | `/<lang>/docs/ai-guide`                 |
| Design guide, design check          | `/docs/ai-guide/design`, `check` | `/<lang>/docs/ai-guide/design`, `check` |
| A page for developers               | `/docs/<id>`                     | `/<lang>/docs/<id>`                     |
| A sample file                       | `/docs/samples/<file>`           | (the same file)                         |

- **The language first**, English without a segment, as on the Help and style sites (owner
  decision, 2026-12-01). One function makes every address (`docsPathOf`,
  `src/docs/lib/links.ts`). The format ids are `glad`, `gladdoc`, `gladsheet`,
  `gladmusic` and `gladsound`; `.gladaudio` and `.gladimage` have no page here yet, and links to
  their descriptions go to GitHub. The domains are the op catalogues' (`slides`, `docs`,
  `sheets`, `design`, `text`, `music`, `svg`, `audio`, `subtitles`, `image`, `pdf`).
- The site's own files are under `/docs/_assets/`; the sitemaps, `sitemap-docs-<lang>.xml`,
  sit at the root. The JSON Schemas are the app's (`/schema/<name>.json`, pinned
  `/schema/<name>-<major>.<minor>.json`; architecture.md, Site metadata), which the format
  pages link.

## Sources

`scripts/docs-data.ts` gathers into `.cache/docs.json` (`DocsData`, `src/docs/lib/data.ts`):

1. **File formats**: `docs/format/<id>.md` for each own format, as written; the overview is
   `docs/format/README.md` without its version sections. Each format page shows the version
   GladOffice reads and writes and links the JSON Schema, current and pinned. The version
   comes from the code's version modules (`glad-version.ts`, `gladdoc` and `gladsheet`
   `fields.ts`, `music-core` `file-version.ts` and `sfx/sound-fields.ts`), read as text (they have
   no imports).
2. **Versions and compatibility**: README.md's sections "Status: compatible from Alpha on" and
   "Versions and extensions" (how versions work, what an older app does with a newer file,
   what a writer writes), with a table of each format's current version and schemas.
3. **Sample files**: each format's "A minimal file" section as a file (`hello.<id>`): the
   ZIP formats as a package with `mimetype` first and stored (the media type from README's
   table), `.gladmusic` and `.gladsound` as their JSON; and the repository's fixtures
   `e2e/web/fixtures/glad/photo.glad` and `fixtures/music/morning-light.gladmusic` as they are. Served from
   `/docs/samples/<file>` with `Content-Disposition: attachment`. Each opens with no issue in
   `gladoffice <format> check`.
4. **Format changelog**: `docs/format/CHANGELOG.md`, newest first per format; a test holds
   the newest entry of each format to the version the code reads and writes.
5. **Command line**: `packages/cli/README.md`'s Install and "Results and errors" sections, the
   version (`gladoffice --version`), and every command of `gladoffice --help` with its own
   `--help` parsed (`parseHelp`): its usage's alternatives, its description, its sub-commands
   and its options.
6. **MCP server**: the README's "MCP server" section (how to connect it), the result envelope,
   the error codes with their exit codes from `packages/cli/api/contract.json`, and every tool
   of the contract with its parameters (name, type and range as the contract types them,
   whether required) and its annotations (read-only or not); the words of each tool and
   parameter come from the server itself, listed over stdio with `tools/list` as a client does.
7. **AI operations**: each domain of the contract's `ops`, as
   `gladoffice guide <domain> --json` prints it: its groups with their summaries, each op with its fields' signature, its
   note and its examples.
8. **AI guide**: `apps/web/public/agents.md`, the design guide
   (`gladoffice guide design design`) and the design check (`gladoffice guide design check`), the parts that already
   ship to users. Nothing else of the template rules is published.
9. **Pages for developers** (`DEVELOPER_SOURCES`, `src/docs/lib/data.ts`): `docs/developers/<id>.md`
   (`extension-bridge`, `open-in-gladoffice`, `exported-sites`, `npm-packages`, `architecture`, `contributing`,
   `assets`) and `SECURITY.md` (`security`), as written. A page's title is its level-1 heading and
   the line under it in lists is its first paragraph, one sentence. The licences and credits
   themselves stay at `/licenses`, which `assets` links.

Links between these sources become docs addresses (`linkFor`, `src/docs/lib/model.ts`): the
format pages, the changelog, the CLI README and agents.md link each other's docs pages; any
other repository file links its source on GitHub
(`github.com/gladoffice/gladoffice/blob/main/<path>`), in a new tab; gladoffice.com links become paths of the site.

## Languages

The docs are translated like Help (owner decision, 2026-12-01): English is the source, the
translation goes to Dot, and nothing is translated here.

- **What is translated.** The prose only: each Markdown block (a heading, a paragraph, a
  list, a table, a quote) of a source, each description of a command, an option, a tool, a
  parameter, an op group and an op, and each line of the design check. Those are the page's
  **units** (`docsPages`, `src/docs/lib/model.ts`). Identifiers stay as they are in every
  language: op names, parameters, JSON keys, commands and options, usages and code samples are
  never units.
- **Where a translation goes.** The site's own words are `src/docs/i18n/<lang>.ts`,
  `satisfies Record<keyof typeof en, string>` against `en.ts`; a page's units are
  `src/docs/content/<lang>/<page>.json` (`home`, `file-formats--glad`, `ai-operations--design`
  …), `{ "<unit id>": "<text>" }`, the id the first 16 hex digits of the English unit's
  SHA-256, so a changed English unit is untranslated again. Traditional Chinese is generated
  from Simplified Chinese (`tools/zh-tw.mjs`, `DOCS_ZH`), git-ignored.
- **Published only when delivered.** A language is published when its dictionary exists and
  every unit of every page is translated (`isDelivered`, `src/docs/lib/translations.ts`).
  Until then it has no page under `/<lang>/docs`, no sitemap and no `hreflang` entry, so no
  English page stands in for it; its routes answer the docs' 404 page. Test:
  `a language that is not delivered has no page, no sitemap and no hreflang`.
- **The list for a package.**
  `bun apps/styles-site/scripts/docs-untranslated.ts [<lang>…] [--out <dir>]` writes, per language, the UI strings its dictionary lacks and every unit it
  has not translated, each with its page, id and English text, and where the delivery goes;
  without `--out` it prints the counts. The UI strings are also one of the dictionary sets of
  `tools/i18n-untranslated.mjs` (`newFile`: no language has a file yet).

## Build and hosting

- `dist-docs/` holds its files at the paths they are served at (`docs.html`, `docs/cli.html`,
  `docs/file-formats/glad.html`, `docs/samples/hello.glad`, `docs/_assets/…`,
  `sitemap-docs-en.xml`, `404.html`, `_headers`). It deploys as a static-assets Worker of its
  own, `gladoffice-docs` (`wrangler.docs.toml`; architecture.md, Build and hosting, Hosting):
  routes `/docs` and `/docs/*` in English and under each other language's code, and the root
  sitemaps `/sitemap-docs-*` (`sectionRoutes('docs', LANGS)`). A language not delivered yet
  has its routes and no pages: its paths answer `dist-docs/404.html` with status 404.
- **Not found.** `dist-docs/404.html`: the docs' layout, a heading, one line and links to the
  docs' home and the app; `noindex`, no canonical, hreflang or JSON-LD.
- **Head data.** Title, description, canonical, `hreflang`, Open Graph and Twitter tags with the
  main site's share picture (`OG_IMAGE`), and a `TechArticle`. A page's description is its line
  in lists, else its first paragraph, and an op catalogue's what its groups of operations do
  (`pageDescription`, `src/docs/lib/model.ts`): sentences the docs already have, so a
  translation covers them. An op catalogue is titled with its section too (`Spreadsheet · AI
operations`), and a title that names GladOffice has no brand after it (2026-12-31).
- **Headers.** One site-wide `/*` rule, built as the style site's (`site-headers.mjs`), with
  the docs' own content security policy (inline scripts by hash), `/docs/_assets/*` immutable
  and `/docs/samples/*` downloaded as attachments.
- **File count.** One HTML file per page and published language, one stylesheet, the page
  script, the two wordmark fonts and the samples: about 50 files in English, a few
  hundred with every language, far within the Worker's 99,000 (architecture.md). The build
  refuses more than 9,000.
- **The command line builds first.** The data script runs `packages/cli/bin/gladoffice`,
  which builds the CLI from the checkout when its bundle is missing or stale (it needs
  `packages/xlsx-wasm/generated`, `bun run build:wasm`).

## Acceptance (test names)

Unit (`apps/styles-site/tests/docs.test.ts`):

- `every page comes from a source of the repository, at /docs/<id>`
- `the newest changelog entry of each format is the version the code reads and writes`
- `a link between the sources is a docs address; another file of the repository is on GitHub`
- `no page skips a heading level after its title`
- `identifiers and code are never translation units; prose is, block by block`
- `a language is published only when delivered in full, and the untranslated list is complete`
- `a page is described by its line, its first paragraph or what its operations do`
- `the built docs pass the head audit`
- `a language that is not delivered has no page, no sitemap and no hreflang`
- `every format has a minimal sample from its page, and the fixtures are there`
- `the command help and the contract types read as the docs show them`
- `no docs page names an internal project or the former product name`

Deploy and routing (`tools/tests/wrangler-config.test.mjs`, `tools/tests/check-deploy.test.mjs`,
`apps/web/tests/local-sites.test.ts`): `each section's routes are its sitemaps, then the section
in every language, the language first`, `a file at another Worker's address is never
deployed`, `the local servers answer the style, Help and docs paths from dist-styles,
dist-help and dist-docs`.
