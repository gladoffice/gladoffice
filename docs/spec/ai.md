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
    Forget, and, once a provider is configured, the Decisions choice (below). It has no
    chat and never sends a request; conversations run in the agent panel.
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
- **Prompt caching.** Requests keep a stable prefix and mark it for caching
  (`requests mark a stable prefix for caching`):
  - Order: tool definitions, then the system prompt, then the conversation, whose user
    turns carry the document summary and selection as context. Tools keep the editor's
    catalog order; the system prompt is the editor's prompt, the reply-language
    directive and last the date, captured once per run (no time of day, no ids).
  - History is append-only between turns and runs. A restored conversation keeps each
    message as it was sent (an assistant turn with tool calls and no text stays without
    text), so the next run reuses the previous run's prefix. Compaction rewrites it.
  - Anthropic: `cache_control: {type: "ephemeral"}` on the last tool, on the system
    block and on the last content block of the last message (three of the four
    breakpoints allowed); the next turn reads the cache up to the previous last message.
  - OpenAI, Gemini and custom endpoints cache stable prefixes automatically; no extra
    field is sent, except `stream_options.include_usage` to OpenAI itself.
  - Each completion reports its usage when the provider does: input and output tokens,
    cache reads (Anthropic `cache_read_input_tokens`, OpenAI
    `prompt_tokens_details.cached_tokens`, Gemini `cachedContentTokenCount`) and cache
    writes (Anthropic `cache_creation_input_tokens`). There is no usage UI.
- **Decisions.** Steps that choose rather than write (the user's intent, a page's role,
  which template or layout fits, an element's role) go through one interface,
  `decide(state, questions)` in `@gladoffice/ai-web/decide`. Questions and answers have
  the shapes of TypeSafe's System One API (Jev):
  - `noul` (yes/no, optional `criteria` `{true, false}`) answers `{type, noul}`, the
    probability of yes; `choice` (`criteria` maps each option to a description or null)
    answers `{type, choice, probabilities, confidence}`; `score` (`criteria` is the
    ordered list of levels) answers `{type, score, legend, probabilities, confidence}`,
    levels counted from 0.
  - Default: the chat model answers all questions in one forced tool call. The chosen
    option has probability 1 (`noul` is 1 or 0) and confidence is omitted
    (`decisions answer with the user's model without a Jev key`).
  - Jev through OpenRouter, when the user chose it in the settings dialog and gave an
    OpenRouter key: `POST https://openrouter.ai/api/v1/systemone`,
    `Authorization: Bearer <key>`, body `{model: "jev-latest", state, questions}`
    (OpenRouter routes the bare id to `~typesafe/jev-latest`); the response is
    `{model, answers, usage}` (`decisions call Jev through OpenRouter in the browser`).
    TypeSafe's own API (`api.typesafe.ai/v1/systemone`) refuses browser origins (CORS,
    checked 2026-10-14), so the browser never calls it.
  - The OpenRouter key follows the main key's rules: in memory unless Remember is
    ticked, cleared by Forget. Its section is hidden until a provider is configured.
  - Errors: 401 or 403 is a configuration error in the panel's language
    (`error_decisionsKeyRejected`); 429 and 529 are retried with exponential backoff (four
    attempts in all) within the same user action, then reported; any other failure is
    a fixed message, never the response body.
  - Node: `packages/ai-web/src/jev.ts` has no runtime imports, so development scripts
    import it directly and call `api.typesafe.ai` with a key from `TYPESAFE_API_KEY` or
    `~/.config/typesafe/key`. `packages/templates/tools/decide-roles.mjs <id…>` asks
    Jev each text and image element's role and prints where it disagrees with the
    template's `role`; it exits with a message when there is no key, and `--dry-run`
    prints the first request without sending it.
- **Network.** The only outgoing requests are the user's provider, after Send, and Jev
  through OpenRouter when the user chose it for decisions. Tests use a mocked provider;
  real CORS against each provider is a manual release check.

The editor side is the `AgentSurface` in [agent-rpc.md](agent-rpc.md): inspect,
begin a run, execute a tool, end the run, undo the run.

## Planned: content-first generation and template tools (2026-10-14)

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
- **Pictures (optional).** Where the user's provider generates images (OpenAI, Gemini),
  "Generate a picture" fills a picture frame on request; otherwise frames stay empty.
- Content first and the template tools use decisions (In-app agent, Decisions) for the
  steps that choose; prompt caching (In-app agent) keeps their prefix stable.
- Acceptance (test names): `a deck generated from a topic is content applied to a
template`, `the agent searches templates and applies one keeping the content`.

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
- `requests mark a stable prefix for caching`
- `decisions answer with the user's model without a Jev key`
- `decisions call Jev through OpenRouter in the browser`
