<!-- SPDX-License-Identifier: Apache-2.0 -->

# Shared local text attachments

The shared browser session accepts a trusted `AgentAttachmentRegistry` through
`AgentSessionOptions.attachments`. The host creates one registry with the mounted
source's `sessionId`, calls `register(files)` only for user-picked/pasted local
`File` objects, and supplies the returned references to the panel's existing
`prepareAttachments` port. Registration is local metadata work: it does not read
bytes, send a provider request, fetch URLs, or resolve filesystem paths.

The registry supports UTF-8 text (including BOM) and BOM-marked UTF-16 text.
Supported text extensions are txt, md, markdown, csv, tsv, json, jsonl, xml, html,
htm, css, js, jsx, ts, tsx, yaml, yml, log, ini, toml and svg, or a text/* MIME
type. CSV and TSV stay text: their rows already are bounded sheet text. Invalid
encoding, NUL/binary control bytes and unsupported formats fail explicitly. Raw
HTML/SVG is plain untrusted text, never rendered or executed.

It also reads documents, locally and lazily, with the parsers GladOffice already ships
(see "Documents, PDF and OCR" below): Word (docx, docm, dotx, dotm), PowerPoint
(pptx, pptm, ppsx, ppsm, potx, potm), Excel (xlsx, xlsm, xltx, xltm, xls, xlsb, ods)
and PDF, pictures (png, jpg, jpeg, webp, bmp; see "Pictures" below), and sound and
video files (mp3, m4a, aac, wav, ogg, oga, opus, flac; mp4, m4v, webm, mov; see "Sound
and video" below; each editor tool narrows them to what it takes). Other formats (legacy doc/ppt, odt, rtf,
archives, other media, executables) are rejected at registration. The type comes from the extension, then the MIME type;
a text extension with a binary document or image MIME type is rejected as
unsupported, except csv and tsv reported as an Excel MIME type (as Windows
browsers do), which stay text. The bytes must then match the type (zip, OLE2, `%PDF-` or image
signatures); a mismatch fails at read time.

Score files (MusicXML, MXL, MIDI and ABC) can be attached for the Music editor's
`importScore` op. The importer receives the original bytes up to 16 MiB. Text extraction
from ABC and MusicXML (including .xml) accepts up to 2 MiB.

Bounds are fixed: 2 MiB per text file, 16 MiB per document or image file, 16 MiB
and 32 files per registry, at most one active capture, and 24,000 UTF-16
characters per read. The retention budget also
counts every unresolved native byte read, text extraction and exact-bytes reads for
an editor tool (`capture.file`) alike, including canceled reads whose capture has
already closed. A canceled File ID cannot be recaptured until its native read
settles; other registered files remain usable within the aggregate limits.
Registering a batch is
atomic. IDs are opaque, never paths, never reused, and scoped to the registry.
There is no serialization, persistence, external upload or network lookup.

Send synchronously captures an immutable allowlist before its first await and
rejects unknown, removed, duplicate or wrong-session text references before a
provider call. Canonical filenames come from registered Files, not caller labels.
Removing a draft reference or registering another file cannot change that run's
captured files or index order. Removal excludes later sends and frees the file's
budget once no capture or read holds it. The panel model calls its
`releaseAttachment` port for an ID as soon as no pending Send holds it and neither
the composer nor "Use last prompt" offers it (a removed chip, a newer accepted Send,
New chat); the host
maps that port to `registry.remove`, so a long tab session never fills the
registry with files the user can no longer see. Attachments in a submitted prompt
stay registered while the editor inspects the selection or prepares a queued
batch, even if the user removes their composer chips. An accepted ordinary Send
keeps those references available to "Use last prompt"; a settled queued Send or
rejected preparation releases references that no remaining prompt offers.
Captures release at settlement; session disposal closes the
registry and releases its stored/captured File references. Outstanding native
reads remain accounted until their underlying work settles. Stop, source deactivation, provider
revocation/Forget and disposal reject late reads. File APIs cannot always abort an
underlying byte-read; its bounded late result must be discarded, never published
or cached after cancellation.

The session composes the existing editor skill with a local `read_attachment`
skill. The tool retains the inherited `{index, offset?}` contract: index is the
zero-based position in this Send's attachment list; offset is a nonnegative safe
integer character position, default zero. No coercion, URL, path, arbitrary ID,
length or extra argument is accepted. Results give the filename, total character
count, range and next offset/end-of-file status. Offset at EOF returns an empty
page; past EOF rejects. Decoding is cached only for the current run. All attachment
names and contents are untrusted data. Read-only attachment calls neither invoke
`AgentSurface.execute` nor change the editor, and are excluded
from the editor response verifier's executed-tool list. A colliding editor
`read_attachment` tool rejects the send rather than gaining local-file authority.

## Pictures

A picture registers like any other file, with or without OCR. Its metadata carries
`picture: true`, and the attachment list the model receives marks it the same way.

- **For editor tools.** Its exact bytes reach an executing editor tool through
  `capture.file` / `AgentHostPort.readAttachment` (PDF signatures and pictures,
  Docs and Sheets picture insertion, picture backgrounds, the design editors' picture
  `src`, the Image tab's `insertPicture` and the SVG editor's `addImage`), within the
  same limits as every attachment (16 MiB per file and in total).
- **For the model.** `read_attachment` on a picture returns it as a tool-result image
  (docs/spec/agent-rpc.md, Images in tool results), which each provider receives as
  described in [ai.md](ai.md) (Images in tool results). In the browser the picture is
  decoded and drawn at most 1,568 px on its long side, as PNG or, when that is over
  the per-image budget, JPEG (`agent-attachments-picture.ts`); where no canvas exists
  (Node), PNG, JPEG and WebP pass unchanged within the budget and BMP fails. The
  bytes must be a PNG, JPEG, WebP or BMP picture; anything else fails explicitly.
- **OCR adds text.** With OCR on at Send, the same result also carries the
  recognized text, paged like any attachment text; with OCR off it says so and
  carries the picture only.

## Sound and video

Owner-approved 2026-11-30 (the design editors and Video use the user's own files, as
Audio does). A sound or video file registers like a picture, by metadata only, within
the same limits (16 MiB per file and in total). It has no text: `read_attachment` on one
says that it is a sound or video file an editor tool takes as `attachment:<index>`, and
reads no bytes. Its exact bytes reach an executing editor tool only through
`capture.file` / `AgentHostPort.readAttachment`, as a picture's do; the editor checks
them before the file joins the document (the design editors read a video's container
and a sound's length, [video.md](video.md), 11; Audio decodes it). A dotLottie file
(`.lottie`, a zip) registers the same way, for the SVG editor's `importLottie`, and a song
(`.gladmusic`) for Audio's `addTrack`, `join` and `replaceSound`.

## Documents, PDF and OCR

Registration stays metadata-only for every type. The first `read_attachment` call
for a document reads its bytes once, extracts plain text, caches it for the run and
pages it like text, so a document never enters the context as a whole: the model
continues at the reported end offset. Extraction modules load on that first read
only (dynamic import); the shell's initial JavaScript and the attachment registry
chunk carry none of them.

- Word: `file-parse`'s `docxToText`, a scan of the document's XML without its layout
  (headings, list items, tables as `|` rows, text boxes, content controls, SmartArt, WordArt,
  chart titles, footnotes and endnotes). As in Docs' plain text, an equation is `$LaTeX$`, a
  footnote's mark `[1]` and an endnote's `[i]`; a form's check box is ☒ or ☐. Tests:
  `packages/file-parse/tests/glad/other-text.test.ts`.
- PowerPoint: `file-parse`'s `pptxToText`, one `## Slide N` section per slide in
  presentation order, with its `### Notes`.
- Excel: `file-parse`'s `xlsxToText`, one `# Sheet` section per sheet, cells joined
  by `|`. xls, xlsb and ods first go through the Sheets WASM converter
  (`XlsxWorkerClient.convertWorkbook`) in its own worker.
- PDF: the text layer from pdf.js (the build the Docs image export already
  loads), one `--- Page N ---` section per page.

Office parsing runs in a dedicated module worker that is terminated when the read
ends, is canceled or runs out of time (a worker error or an answer that cannot be
deserialized ends the read as unreadable at once); pdf.js parses in its own worker and the
Sheets converter in its worker. Nothing is uploaded or fetched from another origin:
pdf.js, its worker, CMaps and standard fonts, the Sheets WASM and the OCR files are
served from the page's own origin.

Extraction limits (`ATTACHMENT_LIMITS`): 1,000,000 extracted characters per
attachment, 1,000 PDF pages, 20 OCR pages per PDF, OCR rendering at 150 dpi capped
at 4,096 pixels per side, 60 seconds per extraction without OCR and 300 seconds
with OCR. Text past the character or page limit is cut at that point and ends with
an explicit `[Text extraction stopped: ...]` line. Documents are extracted one at a
time per registry.

OCR is an explicit opt-in. A host passes
`createAgentAttachmentRegistry(sessionId, { ocr: () => settings | null })`; the
getter returns `{ languages }` while the user has turned text recognition on and
`null` otherwise. Languages are limited to the bundled tessdata codes (the PDF
editor's list, eng by default); anything else is dropped. The getter is sampled at
capture (Send), and `capture.ocr` tells the run's tools; a run never changes its
setting. Pictures register whatever the setting.
With OCR on, images are recognized as a whole and PDF pages whose text layer has
fewer than 10 non-space characters are rendered and recognized (up to the OCR page
limit). With OCR off, such PDF pages read as `[Page N has no text layer; text
recognition (OCR) is off.]`. tesseract.js, its worker, its core and the language
data load only when a recognition actually starts, always from the page origin, through
the shared OCR package (`@gladoffice/ocr` and its `browser-assets`: the files the PDF and image
editors use); in the desktop app its own Tesseract reads (native-compute.md, OCR; `the
desktop app’s own OCR, which answers words only, gives the same kind of text`). Stop terminates the OCR
worker, and the recognition in flight settles as canceled at once (tesseract.js
never settles it on termination), so the next document in the tab is extracted and
the file's charge is released.

Cancellation and the time budget end extraction by terminating its worker
(pdf.js: destroying its loading task). The existing accounting still applies: the
file stays charged to the registry until the byte read and the extraction have
settled, and a late result is discarded.

Read failures are explicit English tool results for the model and never carry
parser or host exception text: content that does not match the type,
password-protected documents, unreadable documents, time budget exceeded, OCR off
for an image read as text. Registration failures throw `AgentAttachmentError` with a `code`
(`unsupported`, `fileTooLarge`, `totalTooLarge`, `tooMany`, `unavailable`); `agent-attachments-strings.ts` has the user-facing English text per
code (and the OCR toggle label) with lazily loaded dictionaries for the other 20
languages, for the panel to show instead of the generic attachment error.

Existing trusted inline `AgentImage` inputs remain unchanged. Their indexed
read result explains that the image was already sent, without trying text
extraction. Image loading/conversion stays with the trusted host, outside this
text registry.

## Acceptance test names

- `registration is metadata-only, bounded and atomic`
- `unknown, removed, duplicate and wrong-session references cannot be captured`
- `capture freezes file order and contents while later draft registration changes`
- `read_attachment returns bounded pages and exact EOF ranges`
- `invalid indexes, offsets and path or URL arguments never read bytes`
- `UTF BOM text decodes locally while binary, malformed and unsupported files fail`
- `Office, PDF and image attachments register by type without reading bytes`
- `a picture attachment registers without OCR and its bytes reach an editor tool`
- `read_attachment shows a picture as an image, without OCR text when OCR is off`
- `with OCR on a picture also brings its recognized text`
- `a picture whose bytes are not a picture fails explicitly`
- `a sound or video file registers and reaches an editor tool as exact bytes`
- `read_attachment says a sound or video file has no text`
- `a dotLottie file registers and reaches an editor tool as exact bytes`
- `docx, pptx and xlsx attachments extract bounded text`
- `xls and ods attachments convert locally before sheet text extraction`
- `PDF attachments read the text layer page by page`
- `PDF pages without a text layer are marked unless OCR was turned on`
- `OCR runs only when opted in and only for images and pages without text`
- `OCR and pdf.js assets come only from the page origin`
- `extracted text stops at the character and page limits`
- `content that does not match the file type fails explicitly`
- `password-protected documents fail explicitly`
- `Stop and the time budget cancel extraction and keep the charge until settled`
- `Stop and the time budget settle a recognition whose terminate never rejects it`
- `attachment error codes have localized messages in every language`
- E2E (`e2e/web/agent-attachments.spec.ts`): `docx and pdf attachments reach the
mocked provider as extracted text only`, `pptx and ods attachments are read in
workers without leaving the page`
- `abort and disposal settle pending reads and discard late bytes`
- `read errors never expose host exception details`
- `explicit Send composes local attachment reads without editor effects`
- `attachment reads keep subsequent editor changes across domains`
- `Send captures trusted file references before asynchronous preparation`
- `unregistered and cross-session text attachments reject before provider requests`
- `Stop and Forget prevent pending attachment content reaching another model turn`
- `next Send cannot read attachments from a previous allowlist`

## Integration and evidence limits

Unit tests run the real parsers on small fixtures in Node (Office parsers in-thread
instead of the worker, the Sheets WASM converter instantiated directly, pdf.js with
its in-process worker, tesseract.js with the repository's tessdata); the browser
worker, pdf.js worker and own-origin asset paths are covered by the Chromium E2E,
which attaches a docx and a PDF in the shell dock, and a picture with the dock's OCR
toggle off (sent as an image only) and on (sent as an image with the text recognized
in the browser from own-origin tessdata). No real provider is used.

## Shell dock OCR toggle

The dock's panel shows a checkbox labelled with `ocrToggle` beside Attach for each
tab session with an attachment registry. It is off when the session starts and
applies to that session only. The workspace mount passes
`ocr: () => (on ? { languages } : null)` to the registry; the languages are the
tessdata code of the shell's current UI language followed by `eng` (just `eng` for
English); all 21 UI languages have bundled tessdata. Registration failures show the
localized message for their code (`loadAgentAttachmentStrings(lang)`); any other
failure keeps the panel's generic attachment error.

- `the OCR toggle is off by default and forwards the per-session choice`
- `attachment failures show the localized reason for their code`
- `a panel without an OCR port shows no toggle`
- `without localized attachment strings the English reason is shown`
- `workspace OCR is off by default and set per session with the UI language`
- `a picture reaches the provider as an image, with its recognized text only when OCR is on`

Additional bounded-resource acceptance:

- `removed but captured files still count toward registry retention limits`
- `removing a chip frees its registry budget unless Use last prompt still offers it`
- `a newer Send and New chat release the attachments nothing offers any more`
- `removing an attachment during Send preparation keeps Use last prompt readable`
- `removing an attachment during queued preparation keeps the submitted file readable`
- `canceled unresolved byte reads retain their byte and file-count budget until settlement`
- `a canceled File ID cannot start overlapping native reads through repeated captures`
- `a canceled exact-bytes file read keeps its budget until the native read settles`
- `one run decodes each file once and releases its cache at settlement`
- `empty files and oversized or inconsistent byte reads fail or end explicitly`
- `malformed tool input never throws or resolves a file`

The registry never contacts a service itself. After explicit Send, a successful
tool's returned text page enters the conversation and is sent to the configured
BYOK provider in the next model turn, just like other requested document context.
Local parsing must not be described as keeping requested content off the provider.

A minimal trusted text-file adapter is:

```ts
import { createAgentAttachmentRegistry } from '@gladoffice/ai-web/agent-attachments'

const attachments = createAgentAttachmentRegistry(sessionId)
const session = createAgentSession({ surface, sessionId, attachments })
const model = createAgentPanelModel(session, {
  prepareAttachments: async (files) => attachments.register(files),
})
```

The shell's agent dock (docs/spec/shell.md, Agent dock) mounts this adapter for
the panel's file picker and paste. A complete picker adapter must handle
image conversion separately, keep metadata needed by Retry, remove abandoned
references, and dispose the old model/session when its source is replaced.
