<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF image tools and visual signatures

P06 adds image crop, background removal and opacity. The tools
capture one selected, unlocked image and its document before reading pixels.
Previews use an immutable copy of those pixels and do not modify the PDF, dirty
state or history. Apply rechecks document identity, image identity, selected
target, original object/matrix and live edit permission. Cancel, disposal,
selection changes and document replacement invalidate pending work.

Crop coordinates use the original image's top-left pixel grid. Cropping removes
pixels and composes the retained unit rectangle with the original full affine
matrix. Rotation, reflection and shear remain correct for page-level images;
an axis-aligned bounding box is insufficient. Nested Form images use a
copy-on-write serialized Form subtree, including inline images and standard
content-stream filters. Only the selected invocation and its ancestor resources
are copied, so reused Forms and later siblings retain their original contents and
stacking. The native replacement is validated before the original Form is detached;
undo retains the original Form, and redo reuses the prepared replacement. Inherited
image alpha is baked once into pixels, then reset for that occurrence to avoid
multiplying it twice. Source Form matrices, clipping, and page rotation/crop survive.
Malformed streams, singular placement, or unrelated ungenerated native sibling
changes fail before the swap rather than silently dropping content. Details and
saved-output cases are in [nested image tools](pdf-nested-image-tools.md).
The existing replacement command retains its default placement behavior and
accepts an optional target matrix; ordinary nested replacement uses the same safe
backend and never lifts an inactive child into a page overlay.
Pixels and placement change together in one history step, with the original
object retained for exact undo and the replacement reused on redo. A failed
replacement leaves the original untouched.

Source-space pixel extraction renders at the intrinsic dimensions with the native
matrix temporarily normalized inside one synchronous call, restoring it in
`finally` before returning. It does not generate or publish the temporary placement.
Image masks and clipping are baked into alpha. This uses PDFium's rendered bitmap
because its raw bitmap explicitly ignores masks; the default existing rendered
extraction path is unchanged. See the [PDFium image bitmap contract](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/public/fpdf_edit.h).

Background removal in the editor (the image's **Remove background**) opens the shared
Remove Background dialog (`openRemoveBackground` of `@gladoffice/cutout`: One-click remove
or By color; [design-slide-tools.md](editors/design-slide-tools.md), Remove Background);
its result replaces the image's pixels through the same replace command, one undo step.
The agent op `pdf_image_cutout` keeps the edge-connected path: it reuses the shared pure
edge flood-fill implementation and its 0–100 tolerance, and preserves enclosed matching
regions and existing alpha.
Opacity multiplies the original alpha by a 0–100 percentage. Changing a preview
value never compounds a preceding preview. Alpha is stored in the PDF image and
survives save/reopen.

The Svelte tools receive live language/labels and an explicit captured session.
Crop supports pointer handles, arrow-key adjustment, Enter to apply and Escape
to cancel. Dialog focus is trapped and returned to the connected launcher.
Language changes preserve the preview and focused controls. Chrome uses shared
theme tokens; image pixels and signature ink do not use chrome colors.

P07 adds optional black-and-white cleanup for imported visual signature images.
White paper becomes transparent and dark ink becomes black; partial source alpha
is multiplied, never made opaque. The source remains available when cleanup is
turned off. Draw, type, color, saved signature reuse/deletion and ordinary free
placement remain available.

An empty writable signature widget can open the visual-signature chooser with a
captured field target. Chosen ink fits inside an 8% inset while keeping its aspect
ratio. A persistent explicit association identifies the field across save/reopen
and remains independent of nearby stamp geometry. Placement uses the existing
document mutation/undo path and rechecks the field and document after asynchronous
image decoding. A field with a live associated stamp, read-only flag or digital signature value cannot
be replaced. Digital values inherited from parent fields also block placement. PDFium only
returns linked dictionaries with annotation type; plain field parents are checked
with the existing canonical-PDF reader over a synchronous saved snapshot, read once
per document (a committed change installs a new document), not once per field and
render. Signature completion follows the same parent chain over the same snapshot. An
unreadable parent chain fails closed and no snapshot is adopted into the document.
Deleting an associated stamp permits replacement even if its private widget ID remains.
Visual placement never writes a cryptographic signature value or reports digital
signature completion. Cancel and stale callbacks leave the document unchanged.

Acceptance criteria:

- `PDF crop keeps source pixels under the full affine placement`
- `PDF cutout removes only edge-connected background at the selected tolerance`
- `PDF opacity previews multiply original alpha without compounding`
- `PDF image replacement changes pixels and affine placement in one undo step`
- `a replacement leaving the history frees the object only it still holds`
- `commands that leave the history for good are disposed, and only then`
  (an undo step dropped past the history limit, a redo step a new edit discards, and
  every step of a cleared history free the image object they kept off the page)
- `closing a document frees its history before the document closes` (opening another
  document, closing, regrouping text and recovering from a broken step clear the
  history; the editor clears it while the document is still open)
- `nested image crop preserves transformed siblings and reused forms after save and reopen`
- `PDF image pixels and placement survive save and reopen`
- `PDF image tools reject stale selection document source permission and disposal`
- `PDF crop handles and Enter apply one edit while Escape cancels without mutation`
- `PDF image tool language changes preserve preview focus and session identity`
- `PDF signature cleanup removes white paper while preserving transparent dark ink`
- `PDF empty signature field placement fits and preserves its explicit association`
- `PDF visual signatures never overwrite or complete a digital signature`

Integration keeps the existing editor session and document mutation pipeline as
owners. The image launcher captures `captureImageToolsSession(editorStore,
{canEdit})`, then mounts `ImageTools.svelte` directly with the mode,
live language/labels, close callback and optional connected return-focus element.
`FormLayer.onSignField` supplies a `VisualSignatureTarget` to the existing dialog
state; `QuickSignDialog.target` selects field placement. Omitting it keeps free
stamp placement. The signature dialog invalidates asynchronous picking and
image decoding on close, disposal, target change or source document replacement.
The private `/GladOfficeVisualSignature` association never changes `/V`, required
field state or digital signing status.

Additional acceptance criteria:

- `image tool traps focus and restores its launcher on disposal`
- `signature cleanup previews transparent ink and toggles back to its untouched source`
- `signature cleanup preserves control focus and preview across live language changes`
- `moved visual signatures remain associated and deleting the stamp permits replacement`
- `signature fields inherit read-only and digital values from parent field dictionaries, read once per document`
- `visual field placement follows its page after insertion and stops after deletion`
- `visual field placement uses one document undo step and redo preserves the field association`
- `visual field placement rechecks disposal during the asynchronous document snapshot`
- `an empty writable signature widget launches its captured visual target`
- `a rendered signature launcher rejects a changed field before its next render`
- `imported signature cleanup survives live language changes and fills the captured field`
- `ordinary image signatures still use free placement and support saved reuse and deletion`
- `retargeting the signature dialog releases stale work without unlocking a newer operation`
- `image replacement rolls back pixels when writing its affine matrix fails`
- `repeated nested image edits preserve unrelated text and image identities`
- `ordinary nested image replacement keeps its default affine placement through save reopen undo and redo`
- `failed image tools leave history dirty state and original pixels unchanged`
- `nested image tools preserve transformed page overlays and removed pixels after save and reopen`
- `failed nested image preparation leaves saved bytes history and pixels unchanged`

Form completion reuses `signatureFieldValueStatus(document, pageIndex, index)`:
`empty`, `present`, or `unreadable`. This reports the inherited field value only,
not certificate validity. A visual stamp leaves the value empty; unreadable
ancestry blocks editing and cannot count as required-field completion.

- `signature value status distinguishes empty visual marks and unreadable fields`

## Image selection geometry

The image handle keeps its minimum 8 CSS-pixel hit area at low zoom. That
accessibility padding is never document geometry. Drag commits translate the
original bounds without changing their dimensions; resize commits apply the actual
gesture delta to the image's unpadded display bounds. Pointer-down/up, a click,
and a resize press released without a size change are selection-only operations,
including after a previous resize. They must not dirty the document or add history.
Crop-box offsets and page rotations continue to map through DisplayTransform.

Acceptance cases:

- `PDF image selection at 10% zoom leaves source bytes and history unchanged`
- `PDF image dragging preserves original dimensions below the minimum hit area`
- `PDF image resizing applies gesture deltas without committing hit-area padding`
- `PDF image no-move resizing stays inert after an earlier resize`

## Insert image

Owner decision, 2026-12-03: the Edit tab's **Image** button (`ribbon.edit.image.insert`)
is a menu of three: **Upload image…** (the file picker, as the button was before;
`ribbon-menu.edit.image.upload`), **Image library…** and **SVG asset library…**
(`ribbon-menu.edit.image.imageLibrary`, `ribbon-menu.edit.image.svgLibrary`). The two
libraries are the shell's (libraries.md), opened to insert into this PDF tab
(`EditorContext.openLibrary(…, { insert: true })`, kept in `linkHost.openLibrary`); they
show only where the host has them, and SVG library only with `FEATURE_SVG` on. The chosen
item comes back as `insertLibraryItem` and goes the uploaded image's way
(`placeImage`): decoded by the browser (an SVG asset rasterised at its
own size; the PDF holds no vector SVG), placed on the current page centred at 40 % of its
width, selected, one undo step (`InsertImageCommand`). A PDF that is not in edit mode (left
on its Home ribbon, or chosen from the library's mode dropdown) first waits for its document
to load, decodes the image (an undecodable one leaves the ribbon, the tool and the PDF as
they were, review round 4) and then enters the edit session as the Edit tab does
(`insertLibraryImage`; also from the Hand tool a session was left in). All or nothing: the
shell runs the last step only while the file is writable (libraries.md, 3, One write gate);
that one synchronous step checks the PDF open at that moment (edit preparation may have replaced the
object, which is no protection change) is the one the session edits and may be changed, and
places it. A PDF whose permissions forbid changes (installed meanwhile too), no session, or
an undecodable picture: `insertLibraryItem` answers `false` and the shell opens the item as a
new file with its notice (libraries.md, 3), never dropped in silence. The libraries' code loads with the
shell's library, never in the PDF editor's first open.

Upload and library insertion keep the page chosen before decoding. Only a picture on the
current page becomes selected. Replace keeps the
picture chosen before the picker opened. A closed document or removed picture takes no edit.

Acceptance cases (`apps/pdf/tests/app/cov-edit-object-ribbon.test.ts`):

- `Upload keeps its page while the picture decodes`
- `a library picture keeps its page until the write step`
- `a prepared picture cannot land in a reopened PDF`
- `Replace keeps the picture chosen before decoding`

- `Image inserts the picked file centred on the current page, selected, saved and undoable`
- `Insert image's Image library and SVG library open the shell's libraries to insert here`
- `a library picture sent to the PDF is placed on the current page as Upload image places it`
- `a library picture for a PDF outside edit mode enters the edit session first`
- `a library picture for a PDF left in the Hand tool goes back to editing first`
- `a PDF whose permissions forbid changes takes no library picture`
- `a protection installed while the picture decodes: nothing placed, refused`
- `a picture that cannot be decoded is refused, nothing placed`
- `an undecodable picture leaves a PDF on its Home ribbon as it was`
- `a file taken by another window while the item was prepared gets nothing`

## Object commands on the Edit tab

Delete, Lock/Unlock, the four order buttons, Rotate / flip, Align and Distribute act
on the whole selection as one undo step, however many objects are selected. Lock is
session-only: it never dirties the page or reaches the saved file. Locked objects stay
selectable but Delete, Rotate / flip, Align and Distribute leave them as they are
(the order buttons may still restack them). The Properties panel's picture X, Y,
width and height fields apply on blur or Enter, one undo step each; an empty or
non-numeric value, or a width or height of zero or less, changes nothing and the
field shows the picture's value again.

Acceptance cases:

- `locks the selection in one undo step, then Delete leaves it alone, and Unlock frees it`
- `brings two selected pictures forward as one undo step`
- `editing X, Y, width and height moves and sizes the picture, each one undo step`
