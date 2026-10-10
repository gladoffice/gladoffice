<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs root parity routes

The native Docs root connects the existing controls to the current document and
host. These tests cover integration routes that isolated component tests do not
exercise. They mount `Docs.svelte`, use its real controller and commands, and check
the resulting document or serialized archive.

Quick access preserves the distinction between requesting persistence and
acknowledging it. Save sends current edited bytes; a failed host response leaves
the document dirty and its undo history available. The desktop AutoSave toggle
persists its preference and enables or disables the existing blur save trigger.

Page Number Format opens from both Insert and Header & Footer. It changes the
section targeted by the launcher, including the trailing section. Restart writes
the selected format and start; continuing removes the explicit start. Other
sections retain their numbering. Header/footer editing does not disable this
section-level command. The header/footer launcher uses the edited header/footer's
section, even when the saved body caret belongs to another section.
Once opened, the dialog retains that document and section while its draft and
focused input survive live language changes and body-caret movement. A replaced
document or revoked editing permission disables application, including an already
captured controller callback, and leaves the current document's numbering intact.

Context-menu launchers open the native Font, Paragraph and Table Properties
dialogs. Applying changes uses the captured selection, closes the dialog and
remains undoable. These routes do not depend on a formatting dialog having been
opened earlier.

Acceptance criteria:

- `Docs quick Save sends edited bytes without acknowledging a failed write`
- `Docs quick AutoSave toggle controls the desktop blur save trigger`
- `Docs Insert page-number format saves only the selected section numbering`
- `Docs Header Footer page-number format continues the final section numbering`
- `Docs Header Footer page-number format targets the edited header section instead of the body caret`
- `Docs page-number format retains its draft and captured section across language and body-caret changes`
- `Docs page-number format rejects a replaced document even through a captured callback`
- `Docs page-number format rejects read mode even through a captured callback`
- `Docs root context Font dialog applies to its captured selection and undoes`
- `Docs root context Paragraph dialog applies to its captured paragraph and undoes`
- `Docs root context Table Properties dialog updates the selected table and undoes`

Existing native-root tests cover quick Undo/Redo and file shortcuts. Existing
Page Number Format component tests cover all formats, input validation, live
language drafts and stale ownership. Context-menu component and core suites cover
the remaining command catalogue. Those checks are not duplicated here.
