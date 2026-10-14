<!-- SPDX-License-Identifier: Apache-2.0 -->

# AI and agents

GladOffice has no AI server, account or credits. AI runs in two places:

- **In the app.** The user brings their own key (BYOK). The browser calls the provider
  directly, only when the user acts.
- **Outside the app.** A coding agent (Claude Code, Codex, Cursor, …) drives the Node CLI
  or MCP server, which reads and writes files on disk.

Both use the same operation catalogs, so anything one can do the other can do.

## Operation catalogs (one source of truth)

| Format                    | Catalog                                                                                         | Lives in                                                                                             |
| ------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| DOCX                      | Block and inline edit ops, comments, revisions, page setup, header/footer, tables, fields       | `packages/docs-core` (`ai/`, `editor/`), shared by the Docs UI and the CLI without React (phase 6a). |
| XLSX                      | Workbook DSL: cells, formats, charts, tables, filters, validation, …                            | `packages/xlsx-gateway`                                                                              |
| PPTX                      | Slide ops and page specs                                                                        | `packages/pptx-ops`, `packages/pipelines`                                                            |
| Design, Web & App, Slides | Artboard ops: add/update/remove element, restyle, recolour, fill template fields, set text runs | `packages/artboard/src/agent` ([agent-editors.md](agent-editors.md))                                 |
| Text                      | Replace a range, insert, apply a unified diff                                                   | `apps/code/src/agent` ([agent-editors.md](agent-editors.md))                                         |

Every op has a JSON schema and a short description. `guide <domain>` prints them for
outside agents. The in-app agent gets the same descriptions as tool definitions.

## In-app agent (BYOK)

- **Settings.** Users pick a provider (Anthropic, OpenAI, Gemini, or a custom
  OpenAI-compatible endpoint), a model and a key, all in `packages/ai-web`.
  - The key stays in memory unless the user ticks "remember". In that case it is stored
    unencrypted in IndexedDB, and the UI says so.
  - Until a provider is configured, no AI control is visible anywhere.
  - The settings dialog (`panel.ts`) holds only the provider, model, key, Remember and
    Forget. It has no chat and never sends a request; conversations run in the agent panel.
  - Its status messages are in the panel's language: a known configuration problem
    names the problem, any other failure says the settings could not be saved, never
    with host exception text. Test: `an unexpected settings failure is shown in the
panel language, never as host text`.
- **Agent panel.** Each editor that exposes `EditorHandle.agent` gets a side panel. It
  runs `packages/agent-core` (a ReAct loop) with:
  - the editor's catalog as tools;
  - the document's structured summary and the current selection as context;
  - document text treated as untrusted data.
- **Edits.**
  - Each tool call applies an edit through the editor's own undoable operations and
    shows it in the panel. One run is one undo group: "Undo run" undoes it while it
    is still the latest change; otherwise the user undoes in order with the editor's
    Undo ([agent-rpc.md](agent-rpc.md)).
  - A tool that derives a new document opens it as a new unsaved tab, undone or
    closed on its own.
  - The panel never saves files; saving stays a user action.
- **Generation.**
  - "Describe a design or deck" asks the provider for an `.gladoffice` document that follows
    the template schema in `packages/templates`.
  - The result is validated with the same validator CI uses.
  - Images are placeholders unless the user supplies them.
- **Web & App.** "Generate semantic code" sends the design's structured description and
  a rendered PNG. It returns HTML and CSS, which open in Code & Text.
- **Network.** The only outgoing request is the user's provider, after Send. Tests use a
  mocked provider; real CORS against each provider is a manual release check.

The editor side is the `AgentSurface` in [agent-rpc.md](agent-rpc.md): inspect,
begin a run, execute a tool, end the run, undo the run.

## Planned: content-first generation, template tools, decisions (2026-10-14)

Owner decisions, 2026-10-14. To build once template roles and keeping content
([template-semantics.md](template-semantics.md)) are in.

- **Content first.** Generating a deck, design, website or app from a topic asks the
  model for content only, by role: an outline, then each page's role and its titles,
  body, lists, quotes, stats and collection items, never coordinates or styles. GladOffice
  picks a template (the model searches the catalogue, or the user picks one), applies
  the content with Keeping content and fits text with Pretext. Changing the look is
  applying another template or restyling; the content stays. This replaces "Describe a
  design" (`write_design`, the model laying out every element) as the default; it stays
  for free-form requests.
- **Template tools** for the in-app agent and MCP: `template_search {query, category?,
kind?}` (the catalogue search, ids with names, categories, page roles and sizes) and
  `apply_template {id, keepContent}`; `write_content {pages: [{role, content by role}]}`
  for content-first generation.
- **Prompt caching.** Requests keep a stable prefix (system prompt, tool definitions,
  document summary) and mark it for caching: Anthropic `cache_control` breakpoints;
  OpenAI and Gemini cache stable prefixes automatically. Context is sent by page and
  summary, not as whole documents.
- **Decisions.** Steps that choose rather than write (the user's intent, a page's
  role, which template or layout fits, an element's role) go through one decision
  interface answering typed questions (yes/no, a choice among options, a score). The
  default answers with rules and one small structured call to the user's model. With
  a Jev key (TypeSafe's discriminative model: typed answers with probabilities, no
  generated text, about $0.04 per million input tokens) it calls Jev instead.
  - TypeSafe's API (`api.typesafe.ai/v1/systemone`) refuses browser origins (CORS,
    checked 2026-10-14); OpenRouter's Jev endpoint (`openrouter.ai/api/v1/systemone`)
    allows them. So the browser uses Jev through an OpenRouter key; the CLI, MCP and
    development tools may call TypeSafe directly.
  - Development: Jev double-checks the roles inferred for every template; where it
    disagrees with the rules, a model looks at the render. The key is read from
    `~/.config/typesafe/key`, never from the repository.
- **Pictures (optional).** Where the user's provider generates images (OpenAI, Gemini),
  "Generate a picture" fills a picture frame on request; otherwise frames stay empty.
- Acceptance (test names): `a deck generated from a topic is content applied to a
template`, `the agent searches templates and applies one keeping the content`,
  `requests mark a stable prefix for caching`, `decisions answer with the user's model
without a Jev key`, `decisions call Jev through OpenRouter in the browser`.

## Outside agents: CLI and MCP

`packages/cli` is the npm package `gladoffice` (`npx gladoffice …`). It runs on plain Node
22+, with no Electron and no desktop app.

- **Package.** `build.mjs` bundles the CLI and the workspace engines into
  `dist/gladoffice.cjs` and copies the runtime assets beside it (PDFium and the
  spreadsheet WASM, the skill, the design validator catalog, licenses and
  `THIRD-PARTY-LICENSES.txt`). jsdom is the only runtime dependency. Spreadsheets run
  on `packages/xlsx-wasm` in process (the browser's engine).
- **Kept:**
  - `info`, `convert`, `create`, `merge`;
  - `docs`, `sheet` and `slides` (read, apply, check; `slides audit`);
  - `pdf read`, `guide`, `render` for PDF pages (PDFium);
  - `mcp` (stdio and HTTP), `mcp install|list|uninstall` and `skill install|list|path`.
    HTTP without `--token` refuses requests whose `Origin` is not a loopback host
    (`refuses a browser page from another origin, so a website cannot fill the disk`,
    `still serves the MCP SDK client without a token`).
- **Added:**
  - `design read|apply|check|create` for `.gladoffice`. Ops: `addElement`, `updateElement`,
    `removeElement`, `setText`, `setRichText`, `setFill`, `move`, `resize`, `addPage`, `removePage`,
    `fillFields`. `check` is `validateDocument` from
    `packages/templates/scripts/validate-core.mjs`, the template validator CI runs.
    `create` takes a template (library id in a checkout, or a template file) or
    `--blank WxH`.
    `read` includes canonical `paragraphs` when a text element has run overrides.
    `setText` replaces content in the base style and removes those overrides;
    `setRichText` takes paragraphs of styled runs and updates both the runs and the
    plain-text mirror through the artboard text helpers. Its typed schema is shared
    by the CLI guide and MCP. Invalid run structure or style values reject the batch.
    `fillFields` uses the artboard's `replaceText`: runs keep their styles when each
    placeholder fits inside a run; placeholders crossing runs use its plain-text
    fallback. Unknown fields remain unchanged.
  - `text read|apply` for plain files. Ops: `replaceLines`, `insert`, `replaceText`,
    `applyDiff` (unified diff). Line endings, BOM and final newline are kept: in a file
    with mixed endings every line the ops leave alone keeps its own terminator, and new
    or changed lines take the ending most lines use
    (`keeps each line's own terminator in a file with mixed line endings`).
    Operations carry those terminators with their lines, including long deletions,
    repeated text and unchanged context in a unified diff; saving never guesses line
    identity from a search window.
    Only UTF-8 is read, with the editor's strict decoder (`@gladoffice/platform`
    `decodeText`); UTF-16, binary and other encodings answer `unsupported` and the
    file is left alone (`refuses a file that is not UTF-8 and leaves its bytes alone`).
  - The same ops as MCP tools (`design_*`, `text_*`) and `guide design|text`.
- **Removed:**
  - Genspark cloud commands: `search`, `image`, `media`, `capabilities`.
  - `selection`, `open` and `install-cli`, which needed the desktop app.
  - Everything that printed through the app: PDF output (`convert --to pdf`,
    `create --type pdf`), `html→docx`, `render` of Office documents, `slides render`
    and `create --render`. They answer `unsupported`. Design export (PNG, PDF, HTML)
    needs the artboard renderer in a browser and is not in the CLI.
- The bundled skill (`skills/gladoffice`) teaches agents the workflow: read, apply ops,
  check, re-read.
- **Spreadsheet caches.** After `sheet apply`, evaluate formulas in the resulting
  workbook, including existing formulas dependent on edited values and formulas on
  other sheets. Refresh their stored OOXML values in final row/column positions while
  preserving formulas, styles and unrelated members. The reported `formulas` count
  remains the number explicitly written by the batch. A formula the local engine
  cannot evaluate (`#NAME?`, an unknown function, or `#ERROR!`, a reference it cannot
  parse) loses its stored value only when it is _dirty_: the batch wrote it, or it
  references, directly or through other formulas, a cell the batch wrote. A formula
  whose references the CLI cannot follow (defined names, table or external references,
  `INDIRECT`, `OFFSET`) or that sits in a reference cycle counts as dirty, and so does
  every such formula when the batch inserts, removes or moves rows or columns or removes a
  sheet. Every other unsupported formula keeps its stored value untouched and is not
  reported. Dirty ones are reported in the existing warnings (`uncached`, `unparsed`),
  and `cached_values` is false when a dirty formula was left without a value (and, as
  before, when the engine could not run). A sheet with more formula cells than the
  engine's formula index holds (100,000) leaves every cache of the batch unrefreshed,
  with a warning.
- **Writes.** Workbooks are written with the CLI's atomic writer (`writeOutput`), like
  the other edited documents: a temp file in the same directory renamed over the target,
  keeping an existing file's permissions. If a locked target still refuses replacement
  after retrying, the edit fails without truncating the original. The temporary file is
  removed, and the error tells the user to close the locking program or choose `--out`.
- **Path policy.** `GLADOFFICE_ALLOWED_ROOTS` confines every file the CLI reads or writes,
  including the images next to a template file given to `design create --template`
  (`a template file's images outside the allowed roots are refused`).
- **Audit log.** Every command appends one JSON line to `cli-audit.jsonl` in gladoffice's
  config folder (`gladofficeConfigDir`; `GLADOFFICE_CONFIG_DIR` overrides it, as for the skill
  ledger). `GLADOFFICE_AUDIT_LOG` moves or disables it
  (`defaults under the gladoffice config folder and honours GLADOFFICE_AUDIT_LOG`).

## Authoring prompts (development time)

- `.claude/skills/make-templates/` (from artboard) remains the procedure for adding
  templates with Claude Code or Codex. It writes JSON, runs the validator and builds the
  index.
- `docs/prompts/` holds reusable prompts:
  - new template batch;
  - new deck template;
  - web/app template;
  - translation batch;
  - op-catalog extension.

## Acceptance (test names)

- `no AI control is visible until a provider is configured`
- `agent run applies catalog ops as one undo group (mocked provider)`
- `generated design is schema-valid or rejected with a message`
- `the CLI applies docs/sheet/slides/design ops and re-reads the result`
- `design read exposes canonical styled paragraphs`
- `design setText removes stale runs from the saved file`
- `design fillFields preserves run styles through save and reload`
- `design fillFields uses the plain-text fallback for placeholders spanning runs`
- `design setRichText saves canonical paragraphs and their plain-text mirror`
- `design setRichText rejects malformed runs atomically`
- `sheet apply recalculates existing and cross-sheet dependent formula caches`
- `sheet apply refreshes formula caches after row shifts and sheet renames`
- `sheet apply keeps a literal replacement and recalculates its dependents`
- `sheet apply clears stale caches for unsupported dependent formulas`
- `sheet apply refreshes the caches of shared formula followers`
- `sheet apply keeps caches of unsupported formulas that do not depend on the edits`
- `sheet apply keeps the workbook's file mode`
- `sheet apply reports cached values when only independent unsupported formulas remain`
- `sheet apply clears coordinate-dependent unsupported caches after inserting rows`
- `sheet apply clears coordinate-dependent unsupported caches after inserting columns`
- `a locked CLI output keeps the original intact and explains how to save`
- `text apply keeps untouched terminators after a long deletion and another edit`
- `text apply keeps the surviving repeated line's own terminator`
- `text apply keeps unchanged diff context terminators after a long deletion`
- `changed formulas follow references across sheets and treat unresolvable ones as changed`
- `changed formulas follow a reference chain as long as the sheet`
- `the MCP server lists the same tools as the in-app catalog`
- `no request leaves the page without a configured provider`
