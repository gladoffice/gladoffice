<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs derived export lifecycle

HTML and embedded-image exports are derived outputs. They go through
`EditorContext.exportFile` when supplied, otherwise `platform.files.export`.
A canceled picker or false shell result returns cancellation without invoking a
save fallback. Neither route changes the source file identity, dirty state,
undo history, recovery copy, recent-file list or user-save receipts.

File › Export offers **HTML (single file)** and **HTML (website folder .zip)**
(owner, 2026-11-02), then **EPUB (.epub)** (owner, 2026-11-11; viewers.md, E-book › Docs and
Markdown export to EPUB), which follows the same lifecycle rules. Single file is the default for programmatic HTML export. Both
serialize the same document content and computed styles. The single file embeds its
pictures and used web fonts; the folder writes `index.html`, `css/site.css`,
`css/index.css`, `js/site.js`, `tokens.css`, and its used `fonts/` and `assets/` files,
with relative references. No other UI is added. Both formats follow the lifecycle
rules below, including when reading embedded resources takes time. Format labels use
the selected interface language and retain the HTML and .zip format names.

An export belongs to the editor that started it. HTML export captures the owning
editor and document generation before waiting for progressive loading. Closing
or replacing that document while waiting cancels the export before reading its
DOM or opening a destination. HTML bytes are fixed before the destination is
requested, so later edits cannot alter the requested output. Host results and
errors received after a source replacement or disposal must not publish stale
status into the current editor.

Save Image As captures its URL when invoked and reads only validated local
bytes. Disposal aborts its pending fetch and prevents a late read from opening
an export picker. Calls to a disposed browser host return cancellation, including
retained HTML/image callbacks. A result that arrives after disposal is canceled
at the editor boundary; this cannot undo an output already written by the host.
Ordinary IO errors remain visible while the owning editor is live.

The platform export capability writes via a selected File System Access handle,
the desktop app's path-backed handle, or the normal download fallback. It does not
create a file-save receipt or touch recents/recovery. Browser Print/Save as PDF
remains the system-print route. Automatic PDF and page-image export follow
[docs-pdf-export.md](docs-pdf-export.md) with the same destination and lifecycle
rules; headless export remains a desktop capability.

Acceptance criteria:

- `Docs File Export offers EPUB after the HTML formats and dispatches it`
  (`apps/docs/tests/document-commands.test.ts`)
- `Docs File Export offers both HTML formats and dispatches the chosen format: loaded=true`
- `Docs File Export offers both HTML formats and dispatches the chosen format: loaded=false`
- `Docs HTML website folder exports real document content, styles, fonts and pictures`
- `Docs single HTML embeds local pictures and used web fonts`
- `Docs HTML resource preparation cancels after source replacement`
- `Docs exports a real DOCX fixture in both HTML formats`
- `Docs HTML formats carry CSS and SVG picture resources`
- `Docs HTML export reports a font that could not be embedded and offers a retry`
- `Docs HTML export rejects closed and replaced sources before reading content`
- `Docs HTML export ignores stale completion and failure status`
- `Docs HTML export snapshots its bytes before later document edits`
- `Docs Save Image As cancels disposed hosts and delayed image reads`
- `Docs Save Image As cancels stale export results and late read failures`
- `Docs browser entry rejects retained HTML export callbacks after disposal`
- `Docs browser entry cancels HTML export completion after disposal`
- `Docs browser entry binds image exports to the owning source generation`
- `Docs HTML export cancels when a newer open starts before content capture`
- `Docs derived exports use the real platform without save receipts or storage mutations`
