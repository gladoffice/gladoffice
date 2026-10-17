<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared Sheets agent

The Sheets editor exposes the shared [`AgentSurface`](agent-rpc.md) on
`EditorHandle.agent` when the shell supplies an agent session ID. It is built with
`createAgentSurface` (`apps/sheets/src/renderer/ai/shared-agent.ts`) over the
existing workbook tools (`tools.ts`), the DSL validation and plan builder
(`proposeOperations`), the live readers (`workbook-readers.ts`,
`workbook-search.ts`, `formula-audit.ts`, `aggregate-range.ts`) and the Univer
operation executor (`applyChangePlan`). Provider configuration stays in `ai-web`.
Opening, inspection and launch requests never call a provider.

The mount binding stays small: it creates the controller on the first agent
inspection or explicit launch. Opening a workbook alone does not import the tools,
readers or DSL planner. Ribbon edits load the shared operation executor when needed;
undo batching and structural formula-deletion checks remain available at startup.
A failed module load reports its error and a later request can retry. Closing the
editor while loading disposes the eventual controller without launching the dock.

## Edits and undo

- A run captures the selection and active sheet when the dock inspects.
- Each editing tool call builds one change plan and applies it with
  `applyChangePlan`, which validates the whole plan before anything changes and
  applies it inside one Univer undo batch, whose undo runs newer commands first (as
  for ribbon actions) so a value and a format written to the same cell both revert. Invalid DSL leaves the workbook, the edit
  journal and the history unchanged. Formulas recalculate as for a manual edit, in
  fully loaded and streaming (lazy) workbooks alike.
- Stop is checked between operations of a plan; operations already applied stay.
- Undo: Univer's history has no public way to merge entries, so each tool call is
  one undo step and a run is that run's steps. "Undo run" replays the editor's
  native undo for them while they are still the newest entries of the workbook's
  history; after a manual edit it answers `not-latest` and the user undoes with
  Ctrl/Cmd+Z in order. Replacing the source (opening another file in the tab)
  makes earlier runs `gone`.
- An edit is not a save: the adapter never calls save, Save As, download or export.
  The shell's recovery capture keeps its existing policy.

## Render

`render {range?, print?, scale?}` returns the visible grid as the user sees it
(Univer's canvas with the floating charts and pictures over it; in WebKit, which
taints that canvas, the visible cells laid out as printed), or, with `range` (A1
on the active sheet) or `print`, the active sheet laid out as it prints through the
Print/Export PDF layout in a frame of its own (`preparePictureFrame`: a print the
user started keeps the shared print frame), its first four pages. See
[agent-editors.md](agent-editors.md#render).

## CSV output

`create_document {type: 'csv', sheetId?, title?}` copies one worksheet's displayed
values into a new CSV document and opens it with `EditorContext.openNew` as a new,
unsaved tab. The workbook is unchanged. The output tab is independent: undoing the
run does not close it; the user closes or undoes it there. The tool is advertised
only when the mount has `openNew`.

## Merging attached workbooks

`merge_attached_workbooks` imports every sheet of the run's spreadsheet
attachments (xlsx, xlsm, xls, csv, tsv) into the current workbook through the Data >
Merge Workbooks core (`mergeSourcesIntoCurrent`). Input `indexes` names
attachments by their zero-based place in the Send's attachment list; without it
every attachment is tried and the others are skipped by index ("not a
spreadsheet"). The structure lock is checked before any attachment is read. Bytes
come only from the shell host's `readAttachment` (see `workspace-agent-host.md`,
Run attachments): the files the user attached to that run, while it runs. Each
source opens as a secondary session (csv/tsv/xls convert as a normal open does)
and closes afterwards; formulas arrive as computed values. The import is native
history, part of the run's undo like any other tool call.

The manifest lists the tool, and the system prompt its guidance (call it first,
never rebuild sheets from extracted attachment text), only when the workbook is
editable and the shell host can read run attachments.

## Acceptance

- `a render frame never replaces or removes the print frame`
- `shared Sheets Send applies real DSL cells and recalculates cross-sheet formulas`
- `Sheets run undo reverts the run while it is the latest change`
- `Sheets run undo reverts a value and a format written to the same cell in one plan`
- `Sheets run undo answers not-latest after a manual edit`
- `Sheets edits apply in a streaming workbook`
- `Sheets invalid DSL leaves model, journal and history unchanged`
- `Sheets inspect, provider changes and reads never save or request a provider`
- `Sheets mount registers the canonical surface without changing manual save behavior`
- `Sheets agent loads on first use and shares that load between requests`
- `Sheets agent reports a load failure and retries on the next request`
- `closing Sheets during an agent load prevents the pending launch`
- `manual sheet insertion stays undoable before the first AI request`
- `create_document opens the sheet as a new unsaved CSV tab`
- `imports every sheet of the attached spreadsheets and undoes with the run`
- `chosen indexes refuse a non-spreadsheet attachment without opening anything`
- `a locked workbook structure refuses the merge before reading or importing`
- Chromium `the dock merges attached spreadsheets into the open workbook`
