<!-- SPDX-License-Identifier: Apache-2.0 -->

# AI and agents

GladOffice has no AI server, account or credits. AI runs in two places:

- **In the app.** The user brings their own key (BYOK). The browser calls the provider
  directly, only when the user acts.
- **Outside the app.** A coding agent (Claude Code, Codex, Cursor, …) drives the Node CLI
  or MCP server, which reads and writes files on disk.

Both use the same operation catalogs, so anything one can do the other can do.

## Operation catalogs (one source of truth)

| Format                        | Catalog                                                                                         | Lives in                                                                                                                                   |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| DOCX                          | Block and inline edit ops, comments, revisions, page setup, header/footer, tables, fields       | `apps/docs/src/renderer/{ai,editor}` today. Moves to `packages/docs-core` in phase 6, so the Svelte UI and the CLI share it without React. |
| XLSX                          | Workbook DSL: cells, formats, charts, tables, filters, validation, …                            | `packages/xlsx-gateway`                                                                                                                    |
| PPTX                          | Slide ops and page specs                                                                        | `packages/pptx-ops`, `packages/pipelines`                                                                                                  |
| Design, Web & App, new Slides | Artboard ops: add/update/remove element, restyle, recolour, fill template fields, set text runs | `packages/artboard` (new, phase 4)                                                                                                         |
| Text                          | Replace a range, insert, apply a unified diff                                                   | `apps/code` (new, phase 2)                                                                                                                 |

Every op has a JSON schema and a short description. `guide <domain>` prints them for
outside agents. The in-app agent gets the same descriptions as tool definitions.

## In-app agent (BYOK)

- **Settings.** Users pick a provider (Anthropic, OpenAI, Gemini, or a custom
  OpenAI-compatible endpoint), a model and a key, all in `packages/ai-web`.
  - The key stays in memory unless the user ticks "remember". In that case it is stored
    unencrypted in IndexedDB, and the UI says so.
  - Until a provider is configured, no AI control is visible anywhere.
- **Agent panel.** Each editor that exposes `EditorHandle.agent` gets a side panel. It
  runs `packages/agent-core` (a ReAct loop) with:
  - the editor's catalog as tools;
  - the document's structured summary and the current selection as context;
  - document text treated as untrusted data.
- **Edits.**
  - Each tool call applies one undoable edit group and shows it in the panel. The user
    can undo the whole run in one step.
  - The panel never saves files; saving stays a user action.
- **Generation.**
  - "Describe a design or deck" asks the provider for an `.oab` document that follows
    the template schema in `packages/templates`.
  - The result is validated with the same validator CI uses.
  - Images are placeholders unless the user supplies them.
- **Web & App.** "Generate semantic code" sends the design's structured description and
  a rendered PNG. It returns HTML and CSS, which open in Code & Text.
- **Network.** The only outgoing request is the user's provider, after Send. Tests use a
  mocked provider; real CORS against each provider is a manual release check.

```ts
interface AgentSurface {
  domain: 'docs' | 'sheets' | 'slides' | 'artboard' | 'text'
  describe(): Promise<string> // structured summary for the prompt
  selection(): Promise<string | null>
  tools(): ToolDefinition[] // from the catalog
  run(call: ToolCall): Promise<{ output: string; isError?: boolean }>
  undoGroup(id: string): void
}
```

## Outside agents: CLI and MCP

`packages/cli` becomes a published npm package, `gladoffice` (`npx gladoffice …`). It runs on
plain Node 22+, with no Electron.

- **Kept:**
  - `info`, `convert`, `create`, `merge`;
  - `docs`, `sheet` and `slides` (read, apply, check);
  - `pdf read`, `guide`;
  - `mcp` (stdio and HTTP), `mcp install` and `skill install`.
- **Added:** `design read|apply|check|export` for `.oab`, and `text` for plain files.
- **Removed:**
  - Genspark cloud commands: `search`, `image`, `media`, `capabilities`.
  - `selection` and `open`, which needed the running desktop app.
  - Electron-based `render`. It comes back on top of PDFium plus the artboard renderer
    under jsdom only if that proves reliable; otherwise the CLI returns a clear
    "unsupported" result.
- The bundled skill (`skills/gladoffice`) teaches agents the workflow: read, apply ops,
  check, re-read.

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
- `the MCP server lists the same tools as the in-app catalog`
- `no request leaves the page without a configured provider`
