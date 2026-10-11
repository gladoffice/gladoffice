<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF Svelte features and document creation

New PDF controls mount in the current React island through one PDF-local
`SvelteFeature` adapter. The adapter keeps one Svelte instance while props change,
updates props shallowly, and releases the instance when its owner unmounts. PDFium
documents, buffers and host callbacks keep their caller-owned identities. Svelte
effects own their event listeners and pending UI callbacks; asynchronous document
operations still validate their captured document and host before committing.
The PDF test and type-check commands compile actual Svelte components.

- `PDF feature props preserve raw document identity across live language updates`
- `PDF feature unmount disposes its Svelte instance and pending callbacks`

## New documents

An empty PDF island initializes a real one-page A4 document using the existing
PDFium creator. File > New blank PDF and a delivered Ctrl/Cmd+N ask the shell for a
new PDF tab through its own New route (an `gladoffice-new-request` event of kind
`pdf`), the route Home and the command palette use: the shell opens an untitled PDF
tab, which starts clean as an empty island. The source document, history, edits and
selection are untouched. A disposed or replaced island refuses the request.

Generated documents (N-up, grid split, from images, from HTML) use the shared PDF platform's optional
`openNew(OpenedFile): boolean`, which opens the bytes in a new tab through the
owning shell's `context.openNew`. A missing capability, changed owner or disposed
island refuses the request; it never falls back to overwriting the source or
downloading a copy. New documents receive a fresh identity and the existing shell
save path chooses their first destination. Existing Open remains a distinct
command. Browser-reserved New Window shortcuts cannot be intercepted, so the
visible File command is required.

- `PDF empty islands initialize editable blank documents`
- `PDF New asks the shell for a new document without replacing the dirty source`
- `PDF New refuses a disposed host`
- `PDF delivered New shortcuts use the same document creation action`
- `PDF generated-document capability refuses calls after its host is disposed`

## File menu placement

The PDF-owned File wrapper anchors the shared panel at logical inline-start,
neutralizing its physical left offset. LTR keeps the left-side anchor; RTL opens
inward from the right-side trigger. At 320px and 390px, the full menu and every
command remain within the viewport. The shared component, command callbacks,
keyboard movement and Escape/focus return are unchanged.

- `PDF file menu uses logical placement in LTR and RTL without changing keyboard routes`
- `PDF phone tabs and command groups remain reachable before and after resize`

## Regional glyph forms

CJK glyph preference has four values: automatic, SC, TC and JP. Automatic derives
the region from the current UI language, then browser language for other UIs.
An explicit preference survives a live language switch and reopening the app.
Invalid or inaccessible storage falls back safely; a storage failure still lets
the current session use its chosen preference. Changes affect subsequent glyph
selection through the existing regional font loader, cache and checksums. They
never rewrite existing embedded glyphs, change document bytes, or add undo steps.
File > CJK glyph forms opens a keyboard-accessible native dialog. Its selection
applies immediately; Escape and Close return focus to the File launcher. The
same select stays mounted during a language switch. The island releases its
preference controller on disposal, so a captured obsolete controller cannot
change a later editor's glyph region. A click on the backdrop closes the dialog; a
click on its own padding does not.

- `PDF explicit CJK preference survives language changes and reinitialization`
- `PDF automatic CJK preference follows UI and browser language`
- `PDF CJK preference tolerates invalid and unavailable storage`
- `PDF Svelte file controls preserve preference and focus across live language changes`
- `PDF island CJK choices preserve source bytes and history across live language changes`
- `PDF CJK dialog closes on a backdrop click but not on a click in its padding`

The existing English `welcome.new` key labels creation. CJK labels are supplied by
the delegated translation work; this implementation does not own dictionaries.

## Reading identity and save safety

The web host installs the shell's OfficeFile.id as readingKey before loading bytes.
Untitled tabs receive one stable local ID. Recovery capture and byte replacement
retain it. Successful Save As copies the latest reading record before adopting
its new ID; disposal flushes before releasing the stage.

The host distinguishes save({background:true}) from user save before serialization.
XFA source risk uses sourceGeneration, not the saved file ID or transient PDFium
pointer. Its stable revision token includes document and editor revisions. All
user paths await the same exact-state confirmation before currentDocumentBytes;
recovery never opens or dismisses a confirmation. A canceled confirmation throws
AbortError before serialization. A source change during serialization rejects the
result without persisting or clearing dirty state. An edit within the same source
during serialization (revision, document wrapper or change count) serializes once
more; if another edit lands, a user save rejects with `app.saveFailed`, never an
AbortError the shell would treat as a cancel, and the tab stays dirty. Original bytes
remain saveable while a password/error prevents opening them.

Only user captures produce a save-completion receipt. Receipt identity, source
lifetime and revision are checked before accepting saved bytes. Edits made during
serialization or subsequent adoption cannot be lost; Save As still adopts the new
file name/ID when the source is unchanged. Disposed callbacks cannot adopt into a
new document. Platform exports use the shell's exportFile route and remain distinct
from New/generated-document routing.

- `PDF host installs stable reading identity before load and copies it on Save As`
- `PDF user save cancellation occurs before XFA serialization and preserves dirty state`
- `PDF background capture does not disturb a pending user XFA confirmation`
- `PDF stale serialization and saved receipts cannot clean or replace a newer source`
- `PDF host disposal cancels pending saves and cannot reopen a released document`
- `PDF save retries once when an edit lands during serialization`
- `PDF save reports a failure, not a cancel, when edits keep landing during serialization`

## Shared AI island lifecycle

A PDF island with a shell-minted `agentSessionId` exposes the PDF agent surface
([pdf-agent.md](pdf-agent.md)) on its editor handle. A mount without that
identifier does not advertise an agent. The AI controls start hidden and follow
`setAi`; mounting must not initiate a provider call. Disposal aborts the surface
synchronously before tearing down the PDF document. Replacing the source stops
the active run, so an old run cannot edit a later document in the frame.
The production shared panel dock remains a separate shell-owner integration.

Explicit AI launch actions carry a fresh shell-facing request ID. Transport retries
retain that ID; a second intentional click receives a new ID. The shared launcher
rejects changed payloads under a previously used ID and never silently recaptures
selection after focus moves.
