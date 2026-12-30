<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF XFA warning

P09 adds an explicit warning at document open and at user save. PDFium's
`FPDF_GetFormType` distinguishes full and foreground XFA (2 and 3) from ordinary
AcroForms and page text mentioning `/XFA`. Detection lives in
`engine/pdfium/xfa.ts` (`detectXfaForm`).

The controller receives a live snapshot containing the PDF document, logical
document key, revision, save permission and explicit `willRewrite` flag. The host calls `sync()` after relevant
changes. A logical key survives ordinary edits, undo and Save As; opening another
file starts a new key. XFA risk stays set for that key even if an edit rewrites the
document without the unsupported packets. The initial notice appears once per key.

`beforeSave('user')` resolves only after explicit confirmation when XFA is present
and the host will rewrite bytes. Untouched byte-for-byte saves need no loss warning.
A tab restored from its recovery copy opens bytes PDFium already wrote: the form's XFA
data in them does not hold the values filled in, and nothing in the document says so. The
shell tells the editor that its file opened unsaved (`EditorContext.unsaved`, sent to the
frame with `initialize`), and `willRewrite` stays true until a save completes, so the first
user save asks as it would have before the reload.
The host awaits it **before** serializing/flushing edits or changing dirty state,
and aborts the save when it returns false. It must recheck its own save target after
any subsequent asynchronous serialization. `beforeSave('recovery')` never opens or
waits for a warning. The controller does not serialize, mutate, persist or clean the
document. A positive result grants permission to continue a save; it does not report
that persistence succeeded.

Only one user-save request may be pending. A later request supersedes the previous
one. Responding requires the exact current state object, so detached controls cannot
approve a newer request. Document, key or revision changes, permission revocation,
dialog cancellation and disposal reject pending saves. The host disposes the
controller with the editor frame. The Svelte view uses a native modal dialog, focuses
the safe cancel/close button, restores its launcher, and accepts live translated
labels without remounting. Closing or unmounting the dialog cancels its request.

Root integration owns the real mount/save boundary, host document key and labels;
this feature does not edit App, Dialogs, stores or the web lifecycle. Recovery and
user persistence must be distinguished by that host rather than inferred from a
timer or the document's dirty flag. The English source labels are delegated for
translation; the component accepts explicit labels and has no English fallback.

Acceptance criteria:

- `PDFium detects full and foreground XFA but not ordinary forms or literal XFA text`
- `PDF XFA open notice appears once per logical document and survives rewritten bytes`
- `PDF user save requires a current explicit confirmation and cancellation preserves bytes and dirty state`
- `PDF background recovery never opens or waits for an XFA confirmation`
- `PDF stale XFA confirmations cannot approve saving`
- `PDF restored with unsaved edits asks before an XFA save, and no more once it is saved`
  (`apps/pdf/tests/app/pdf-host-lifecycle.test.ts`)
- `an editor frame is told that its file opened unsaved, or only to be converted`
  (`apps/web/tests/editor-runtime-unsaved.test.ts`)
- `PDF restored after a reload asks before it saves an edited XFA form` (E2E)
- `superseded and detached responses cannot approve the current save`
- `disposal, closed documents and revoked permission cannot approve saving`
- `PDF XFA dialog keeps focus across live labels and cancels on Escape`
- `unmount cancels the current request and restores its launcher`

Focused tests cover the real PDFium detector, controller lifetime and mounted Svelte
view. The integrated host's actual save/recovery wiring and browser modal behavior
remain root integration checks; this feature does not claim a browser run.

Recovery authorization is still bounded by a live document and current save
permission. A missing/disposed document or revoked permission returns false
without changing any warning UI. Disposed-document responses and a changed
rewrite plan also invalidate user-save confirmations. Hosts present a null
snapshot document while a new source is loading, because the previous wrapper
can still be displayed after `sourceGeneration` has advanced.
