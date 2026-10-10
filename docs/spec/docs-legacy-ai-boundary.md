<!-- SPDX-License-Identifier: Apache-2.0 -->

# Temporary Docs AI boundary

Phase 6b uses native Svelte editor chrome and a host-injected document controller.
The existing React AI panel and selection popover remain behind a small Svelte
boundary until their phase 9b replacement, following the phased Sheets approach.
This boundary introduces no AI prompts, tools, transport or provider behavior.

`LegacyAiSurfaces` receives a structural subset of the document controller, the
live language, an explicit `aiAvailable` gate and a `panel` or `ask` mode. Each
surface receives the same props and callbacks as the existing App composition.
Blank documents keep their numbering fallback, queue capacity uses the existing
limit, and comments, notes, page setup, header/footer and document extras retain
their existing access objects. Settings, presets, queue entries and file paths
update without rebuilding the panel.

The AI panel remains mounted while collapsed so its draft, transcript and active
run survive. A changed `aiPanelKey` or editor owner remounts the surface; changing
language or save path does not. A controlled provider uses the existing React
locale context; the boundary sets the module translator before rendering. It does
not add language listeners or replace the host API.

No AI surface is mounted without a configured provider and an open document.
Revoking availability, destroying the editor, or disposing the Svelte owner
unmounts the React surface and releases its existing effects and listeners.
Late updates to a disposed boundary are ignored.

The temporary React AI code still uses its existing iframe-local `window.desktop`
and project API. The editor entrypoint binds these APIs in that iframe before
mounting; this boundary never installs globals, and refuses a target from another
document. The native controller and editor chrome continue to receive their host
explicitly. Delete the boundary and controlled compatibility provider when phase
9b replaces the AI surfaces; do not grow new editor chrome inside it.

## Acceptance criteria

- `AI surfaces stay absent until availability and an open document are present`
- `all 21 live languages preserve the real AI composer draft and focused element`
- `collapsing and expanding preserves the real AI composer state`
- `save paths and provider settings refresh without remounting the conversation`
- `a stable reactive controller updates AI props without replacing its identity`
- `a changed key remounts the real AI surface`
- `a changed editor remounts the real AI surface`
- `panel props preserve every existing action access object and blank numbering fallback`
- `ask props preserve queue capacity and all selection actions`
- `disposing panel releases its React effects and editor listeners`
- `disposing ask releases its React effects and editor listeners`
- `editor destruction unmounts the AI surface and disposed boundaries ignore late updates`
- `the legacy boundary refuses another document and never overwrites its host API`

Tests use local mocked host/provider services only. Existing AI user-behavior
tests remain authoritative for prompts, queued edits, rollback and tool execution.
