<!-- SPDX-License-Identifier: Apache-2.0 -->

# PDF form filling

P08 adds document-wide Previous/Next, required-field completion, and check/cross
marks. Form values continue through `formActions.setValue` and `runDocumentOp`;
there is no additional document, history, or pending-value store.

Outside the app, `gladoffice pdf read` lists the fields and `pdf apply` fills, resets and
flattens them with the same engine functions ([pdf-agent.md](pdf-agent.md#command-line-and-mcp));
form scripts do not run there. Reset empties every field, read-only ones too; a default value in the
file (`/DV`) is not read (`Reset empties a form that has lists of several choices, filled, empty or
read-only`, `apps/pdf/tests/engine/headless-form-fields.test.ts`).

Navigation uses page order then widget annotation order. Read-only fields,
unknown fields and push buttons are excluded. Widgets sharing a fully qualified
field name and type form one logical field; unnamed widgets remain independent.
Radio groups count once and prefer their checked widget. Progress is one-based
when a logical field is active, and zero before the first field is visited.
Previous/Next wrap. Focus requests remain pending while a virtual page mounts,
then focus the exact matching widget and scroll it into view. New requests,
document replacement and disposal invalidate stale focus work.

A value belongs to the field, not to the widget it was typed in: every widget of the field, on
whatever page, is redrawn with it (`setFieldValue`, which form scripts, XFDF import, the agent
and the CLI fill through too). Acceptance (`apps/pdf/tests/engine/form-text.test.ts`): `a field
shown on two pages shows the typed value on both`.

A check box or radio button that is ticked or cleared shows the file's own drawing for that state;
only one whose file has none for "on", or an empty one, is drawn by PDFium, whose circle can be
larger than the others of the group (`forms.test.ts`: `a ticked button keeps the drawing its file
has for it, as the others of its group do`).

Forms › Reset, like `reset` in `pdf apply`, empties every field: texts and drop-downs, check
marks and radio choices, and lists of one or several choices. Acceptance
(`apps/pdf/tests/engine/forms.test.ts`): `Reset clears list boxes of one and of several choices,
chosen or not`.

A drop-down shows the label of its choice and stores the choice's export value (`FR` for
France), as Acrobat does: the control, the appearance and `pdf_read` give the label, and the
file, XFDF and form scripts have the export value. A fill takes either: the label first, and the
export value first in an XFDF import and a form script, as one may be another choice's label. A drop-down whose field
allows typing (the Edit flag) is a text input that offers its choices, and stores other text as
typed. Acceptance: `a drop-down stores the export value of its choice and shows the label`
(`form-text.test.ts`), `an editable drop-down takes typed text and offers its choices`
(`apps/pdf/tests/app/page-layers.test.ts`).

Finish first awaits the focused control's actual commit, including any blur
commit already running. A rejected validation script cannot report success.
A validation script sees the proposed value as the text typed (`event.value`), so a
postal code `02108` or a long identifier reaches it unchanged; a field's `value` is still
read as a number where it looks like one, as in Acrobat (2026-12-16 review; `a
validation script sees the typed text`, `apps/pdf/tests/engine/formScripts.test.ts`).
After commit, it reads the current document rather than a draft or stale cache.
Empty required logical fields are reported once, and the first missing writable
widget receives focus. Whitespace-only text and empty choices are incomplete;
unchecked checkboxes and radio groups with no selected widget are incomplete.
Read-only and nonfillable fields are excluded. A required signature is complete
only when its own digital signature verifies against current bytes, its
certificate is valid, and nothing changed after the last signature
([pdf-digital-signatures.md](pdf-digital-signatures.md#forms)). A visual signature, arbitrary nonempty `/V`, or a valid
signature on a different field never satisfies it. Trust-chain acceptance remains
the existing signature panel's separate responsibility. "Verifies" means the RSA
signature decrypts to exactly the canonical DigestInfo of the signer's digest
algorithm (`rsaSignatureVerifies`, `apps/pdf/src/engine/sign/verify.ts`), not
whatever node-forge's lenient parser accepts (digitalbazaar/forge#1149). Acceptance
(`tests/engine/rsa-strict-verify.test.ts`): `rejects extra data hidden in the algorithm
identifier`, `rejects another digest and another digest algorithm`.

Field UI registrations contain only control callbacks and focus identity, never
shadow field values. They are removed with the control. Async completion captures
source identity, then rechecks the current document and permission after each
await; document switching, revocation or disposal cannot focus or mutate a new
source. Mutation-time checks use the existing document operation authority.
Field commits run one at a time: a commit made while another is saving (another
field, or newer text in the same field) waits for it and then applies, instead of
being refused by the busy document pipeline and its control text reset. Field
controls retain their DOM identity through same-source commits. Finishing an older
commit preserves a newer focused draft, caret and focus; undo synchronizes a clean
control with the restored field value, while a new source resets its draft.

Check/cross marks are small transparent image stamps generated from deterministic
line geometry, independent of installed fonts or canvas glyph support. The existing
stamp tool places, selects, moves, resizes, deletes and undoes them. They do not
create AcroForm fields or alter any digital signature field value. The existing
annotation permission is required when choosing or placing a mark. The chosen
mark (and a QuickSign signature) keeps a translation key, so the Stamp button names
it in the live language.

New controls are Svelte hosted by the PDF-local feature bridge. They accept live
translated labels and preserve focus on label updates. The integrator owns Forms
ribbon/toolbar mounting, page-stage navigation, document-source identity, save
boundaries and translation delegation.

Acceptance criteria:

- `PDF Previous and Next field wrap through document order and focus a virtualized target with progress`
- `PDF Finish reports each empty required field once and focuses the first missing field`
- `Finish awaits a blur validation and rejects the script-rejected draft without changing history`
- `PDF Finish aggregates radio groups across pages and checks actual selections`
- `PDF Finish reports each empty required field once and skips read-only/nonfillable fields`
- `visual marks and arbitrary signature values never satisfy required digital signatures`
- `flat-form stamps use ordinary annotation history for exact undo`
- `flat marks use 24pt stamp placement with a captured current-permission guard`
- `PDF form controls preserve focus and update labels without remounting`
- `a password field of several lines hides its text and keeps its lines`
- `PDF field commits made while another is saving apply in order instead of being dropped`
- `PDF a second edit of the same field during its save is committed, not wiped`
- `PDF chosen mark labels follow a live language switch`
- `PDF an older field commit preserves a newer focused draft until it is saved`
- `PDF clean form controls follow undo and reset drafts when a new source opens`

## Flatten

Forms › Flatten (`flattenForms`, also `pdf_fields_flatten` in the agent, the CLI and MCP)
bakes every visible form field into its page as fixed content and removes the widgets.
Comments and the other annotations stay as they are, still editable (owner decision
pending, 2026-12-17; before, the page-wide flattener baked them in too and a sticky note's
text was lost). Hidden, invisible and non-viewable widgets are removed without ink, as in
N-up ([pdf-page-tools.md](pdf-page-tools.md#n-up)). Flattening everything, comments
included, stays in Compress › Flatten annotations and form fields. The flattened fields and
their values leave the file too (PDFium keeps them in `/AcroForm /Fields`, where any tool
could still read a value, a hidden field's included), by the full rewrite `deleteField`
uses; on a signed document they stay, since that rewrite would break the signatures.
A form with `/NeedAppearances` is drawn first as a save draws it (editors/pdf.md, Text in any
script), so an amount, a date and a telephone number keep their formats; a value with another format script is baked in bare.

A single check box with a non-Off value keeps its tick even if its normal appearance is an empty stream; one shown as Off stays without.

- `Flatten draws stored button values without a usable appearance`
- `PDF Flatten bakes the fields into the page and keeps the comments`
- `Flatten bakes in the number and date formats in a form that has readers draw its fields`

## Source-session identity

`DocumentState.sourceGeneration` increments synchronously when `openBytes` starts
and when the document closes. It stays stable through `replaceBytes`, undo, and
`setFile` (including Save As). Late open results/errors cannot replace a newer
source or clear its loading state. Late replacement candidates are disposed when
another open/close or replacement supersedes their captured source/document.
These lifetime checks are shared by forms, XFA and root save/mutation integration.

## Form-data export authority

Export writes XFDF; Import data takes XFDF and FDF.
XFDF is a derived copy of field data. Export requires copy permission or an
owner-unlocked source; permission to fill fields alone does not authorize copying
their values. Capture the live source session, document, revision/page revisions
and filename before waiting for pending edits. Recheck that capture and current
copy permission before reading fields and immediately before opening the derived
export picker. Loading, disposal, source switches, edits and permission revocation
cancel the request. User cancellation leaves source bytes, identity, dirty state
and history unchanged.

The buttons of one name are one field: its value is the export value of the one that is on, or
`Off`. A list gives the export value of every choice taken, and an import takes the export value
or the label. A button's export value is the one in `/Opt` where there is one: its states are then
0, 1, 2, and a state counts on import only when no button of the name has that value. A check box
whose name has one state also takes any other word for on, and no, false, 0 and off in any case. A
value that no button or option has changes nothing; the number of fields said to be filled leaves it
out, as it does push buttons and signatures. The file is read as XML (`parseXml`), so line breaks in
tags, prefixes, entities, CDATA and comments are what XML says, and an empty `<value/>` empties the
field.

FDF, the older form of the same data, is told by its `%FDF-` header and read by `parseFdfValues`
(`engine/forms/fdf.ts`): the values of `/Fields` with their `/Kids`, as names, texts and lists, also
where the objects are packed in object streams. It
fills by the same rules, but a button's value there is the name of its state, as in the PDF, so
that goes before the export value. A file that is neither, or a protected FDF, fails with the
error dialog and changes nothing.

- `XFDF carries the chosen button of a radio group, whichever it is`
- `XFDF has the export value of every choice in a list, and fills by it`
- `buttons whose values stand in /Opt can be ticked, and XFDF fills them by state or by value`
- `of two buttons with one value in /Opt, the one that is ticked is on`: PDFium's value setter ticks
  the first button that has the value, so the later one is ticked by a press of Space. Form data
  names the value only, and ticks the first.
- `XFDF ticks a check box by any word for on, and counts only the fields it filled`
- `XFDF is read as XML, however another program writes it`
- `FDF fills the fields it names, nested, in Unicode and in lists`
- `FDF is read with its values as raw bytes, and with its objects packed`
- `XFDF export refuses fill-only documents and accepts an owner-unlocked source`
- `XFDF export cancels stale source, revision and permission captures before delivery`
- `XFDF export delivers current field values without changing source identity or history`

## Field names

A field that is made or renamed never takes the name of another one: readers show one value in two
fields of one name, so the other's would be lost. The app says so in the error dialog
(`forms.nameTaken`) and keeps the field selected under its old name; the assistant, the command line
and MCP refuse the op with the name. The buttons of a radio group share theirs (2026-12-24;
`freeName`, `engine/pdfium/forms.ts`). A file that comes with two such fields stays as it is.

A field of a group (`addr.zip`) stays in it: `post` and `addr.post` both rename it to `addr.post`,
and the name of a group (`addr`) is taken too. A new name with another dot is refused
(`forms.nameDot`), as PDFium cannot make groups; a field that has such a name without a group keeps
it until it is renamed. After a rename or a refusal the Name box shows the field's full name.

- `a new or renamed field is refused the name of another, with a sentence, and stays selected`
- `a field of a group keeps its group when it is renamed, and no field takes the name of one`
- `a field whose own name has a dot can lose it`
- `the assistant and the command line are told that the name is taken`
  (`apps/pdf/tests/app/form-field-names.test.ts`)

## Field tooltips on signed documents

A field tooltip (`/TU`, `alternateName`) is written by a full rewrite, which would
invalidate every digital signature. On a signed document, the field properties
refuse the tooltip edit with the error dialog `forms.tooltipSigned` and leave the
bytes, history and dirty state unchanged. `PdfDocument.save({ incremental: true })`
with a pending tooltip throws `UNSUPPORTED` instead of silently rewriting.

- `formActions.update refuses a tooltip change on a signed PDF and keeps the signature`
- `a signed document never falls back to a full rewrite for a field tooltip`
