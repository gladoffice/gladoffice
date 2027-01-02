<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: PDF

Part of [editors.md](../editors.md).

## PDF (`.pdf`)

- **Source:** the owner's PDF editor (React island), with its Tauri and LibreOffice desktop paths
  removed.
- **It gains from GenOffice:**
  - Browser-only conversion to Word, PowerPoint and Excel through `pdf2docx`
    (`rebuild`, `rebuild-pptx`, `rebuild-xlsx`). This replaces its
    LibreOffice-only path.
  - One PDFium WASM file, shared with `pdf2docx`.
- **One document per editor.** The shell owns tabs, recent files and New, Open and Save.
  A PDF made from the open one (from images, from HTML) opens in a new tab through the
  shell's `openNew`; it never replaces the open document. Insert (the Add files dialog,
  below) adds other files' pages to the open document as one undoable edit, through the
  same pipeline as every other page operation, so a password-protected document keeps
  its password.
- **Conversion in the browser** runs in a worker. It cannot read system fonts, so the
  converter skips line fitting and assumes the common Windows/macOS families. Word
  and PowerPoint automatically recognize image-only pages on a temporary copy, using
  the existing same-origin OCR. Recovered text replaces that page's images and artwork;
  see [Scanned PDF to Office](../pdf-office-ocr.md) for image fallback and language rules.
  Word uses native footnotes. Excel and PowerPoint keep the printed numbers as raised
  text in the body or table cell and before the note (`PDF to Excel and PowerPoint keeps raised footnote numbers in place`).
  Excel keeps its existing scan behavior. A notice names the pages that could not be rebuilt, as "1-3, 5":
  images in Word and PowerPoint, not converted at all in Excel, which holds no page images
  (`PDF to Office names the pages it could not rebuild`, `tests/app/convert-notice.test.ts`).
- **OCR:** tesseract. Every language's data, English included, is fetched from our origin
  the first time it is used (tessdata `fast`, the 21 UI languages; architecture.md, Heavy
  files on use); the desktop app carries all of them (desktop.md, What the app carries).
  The OCR dialog's hint under the language, "Language data is downloaded the first time
  it is used.", shows for every language, English included (owner, 2026-11-20, after the
  2026-10-23 Heavy files on use decision), and never in the desktop or mobile app
  (`filesInApp`, `@gladoffice/heavy-files/in-app`). Acceptance: `PDF OCR dialog names the
language download in a browser, never in the desktop app`
  (`tests/app/svelte-dialogs.test.ts`). The driver (word boxes, the best
  orientation) and its own-origin files are `@gladoffice/ocr`, shared with the image
  editor's Recognize text (image-editor.md); `src/engine/ocr/` keeps the PDF parts
  (rendering a page, the invisible text layer). OCR in the editor reuses warm workers
  (worker audit P5): pages are rendered and encoded in the editor's PDFium worker (PDFium
  off the page thread, below), in its copy of the open document when the page thread holds
  no change that copy lacks, else in a copy made for the run in that same worker; and the
  Tesseract workers of one language set are kept between runs and stopped after 2 minutes idle,
  after a failed run, or when another language set is used. Each run used to start a new
  PDFium worker and a new Tesseract worker and to serialize the whole document on the page
  thread. Pages are recognised in parallel ([native-compute.md](../native-compute.md),
  Multi-core OCR), on the web and in the desktop app alike: a run of n pages uses
  min(n, cores − 1, 4, what the device's memory allows) Tesseract workers, so a single page
  uses one; after a run one of them is kept warm under the same rules and the others end
  at once. The text layer is added
  in page order, the progress still reads page n of count (count of pages done), a page
  that fails to read is left without text while the others keep theirs and the closing
  message says how many could not be read (the run fails only when no page was read),
  a word the fallback fonts cannot write (Arabic, Hebrew, Thai, Korean; or any script without a
  connection) is added all the same, in a font without outlines that only says which
  characters it stands for (`src/engine/ocr/glyphless.ts`), so it is found and copied,
  and Cancel (the busy overlay's, or the AI run's stop) ends every
  worker at once. The overlay's Cancel also works while the code of OCR or of PDF to Word, Excel or
  PowerPoint still downloads (`Cancel ends … at once while its code downloads`,
  `tests/app/convert-cancel-load.test.ts`). Acceptance: `OCR keeps one Tesseract worker between runs and lets it go when
idle`, `OCR recognises pages on several workers and adds the text in page order`,
  `OCR keeps the other pages when one page fails`, `OCR adds text in scripts the fallback fonts
lack, and a page that cannot be written fails alone`, `cancelling OCR ends every worker`,
  `the OCR dialog names the pages that could not be read` (`tests/app/pdf-agent-ocr.test.ts`), `OCR renders through the caller's renderer when given one`
  (`tests/engine/ocr-warm.test.ts`), `PDF OCR renders in the worker's copy of the open
document` (`tests/app/page-mirror.test.ts`).
- For the chosen orientation, OCR retries each dense ink band at least 40 pt tall
  with no recognised word once, reduced to normal letter height. All returned words
  need a confidence of 80 or the page threshold, whichever is higher. Their boxes return to page coordinates
  in reading order. Acceptance: `recovers a large scanned title above body text at its original size`,
  `keeps a scanned picture out of the searchable text` (`tests/engine/ocr.test.ts`).
- **OCR language** (owner, 2026-11-20): the OCR dialog starts in the language last chosen
  in either OCR dialog, the PDF editor's or the image editor's (localStorage
  `gladoffice.ui.ocrLanguage`, `rememberedOcrLanguage` / `rememberOcrLanguage` in
  `@gladoffice/i18n/ocr-languages`, every read and write guarded); on first use, or with
  storage blocked, the UI language's tessdata, English when it has none. Choosing a
  language remembers it for both. The PDF dialog still recognises with the one chosen
  language. The OCR dialog loads when first opened (`Dialogs.svelte`), so the shared
  language module stays out of the PDF first open; the AI op's `pdf_ocr` enum keeps its own
  code list (`src/engine/ocr/languages.ts`, in the first open with the op catalog), checked
  equal to the shared one. Acceptance: `PDF OCR dialog starts in the remembered language,
else the UI language, and remembers a choice` (`tests/app/svelte-dialogs.test.ts`),
  `the PDF agent's OCR codes are the shared OCR language codes`
  (`tests/engine/ocr-languages.test.ts`).
- **Search keeps the window responsive.** Search (the search bar) searches one page at a
  time and gives the thread back between pages (`yieldToMain`), so typing and scrolling go
  on during a search of a long document. Its hits show as they are found, page by page, and
  the first one is shown as soon as it is found; until a search finds one or ends, the
  count is empty, never "No matches". The next keystroke, an option change or a
  new document stops the search in progress; its later pages are never searched. A page's
  text is loaded once for the search and every hit's rectangles (loading it again for each
  hit made a search of 160 text pages take about 60 s in Node; once, about 3 s). Pages are
  searched in the PDFium worker's copy (below, PDFium off the page thread).
  Acceptance: `searchDocument gives the thread back between pages and streams the hits`,
  `searchDocument stops at the next page once aborted`, `searchPage reads a page's text
once for all its hits` (`tests/engine/search-document.test.ts`), `PDF Find shows no
count while a search has found nothing yet` (`tests/app/pdf-find-mobile.test.ts`).
- **Print and export as pictures show their progress.** Both draw the pages on the page
  thread, which they give back between pages (`yieldToMain`), so the "n / total" count
  paints. Acceptance: `pages drawn to print or export give the thread back between pages`
  (`tests/engine/convert.test.ts`).
- **Loaded on use** (2026-12-25). Most files are never signed and most forms run no scripts, so
  the first open holds neither the signing code with node-forge (`engine/sign/index.ts`: a
  digital ID, signing, the check of signatures) nor the runner of form scripts with its Worker
  (`engine/forms/scriptRunner.ts`). Both are `onUseAfterOpen` parts: fetched after ten idle
  seconds, so they work offline too.
  - PDFium alone says whether a file is signed (`engine/pdfium/signatures.ts`): the status bar
    shows it at once, and a save keeps the signatures with no code to load.
  - The strings of an encrypted file are written in the save itself, at once, so the first open
    keeps node-forge's ciphers and digests, a fifth of it (`engine/pdfdoc/stringSecurity.ts`).
  - With the line lost before a part is there, the dialog or panel says that it could not be
    completed, in the interface's language, and nothing changes.
  - Acceptance (`tests/app/sign-on-use.test.ts`): `the PDF editor's first open holds neither
signing with its library nor the script runner` (the build checks it too, `onUseOpeningErrors`
    in `tools/check-web-build/graph.mjs`), `a signed PDF shows that it is signed, and is saved so,
without the code that checks it`, `the Signatures panel says in our words that the check could
not load`, `a digital ID whose code cannot load is not called unreadable`, `creating a digital ID
whose code cannot load says so and creates nothing`.
- **PDFium off the page thread** (worker audit 2026-11-24, P1 to P5). The PDF editor runs
  in a same-origin frame, so a long PDFium call froze the whole window: a page render took
  30 to 300 ms, and every operation re-rendered the visible pages and thumbnails.
  - **Two instances, one document of record.** The page's PDFium instance holds the open
    document; every edit, annotation, form, selection and the text editor work on it, as
    before. A PDFium worker (`src/engine/pdfium/pdfium.worker.ts`, `mirror.ts`) holds a
    read-only copy of it and draws and searches that copy. Making the worker the only
    instance would turn every synchronous engine read (annotations, fields, links, text
    selection, the text editor) into a message; the copy needs none of that.
  - **The sync point** (`src/app/render/pageMirror.ts`): the document store installs a
    document only from bytes (open, every operation, undo, redo, the edit-mode repairs),
    and its `file.bytes` are those bytes. Each time the store's document changes, the
    worker reopens a copy of them (moved, not cloned); requests sent after that reach the
    new copy, because the worker answers one request at a time, in order. The one change
    made in place, an edit-mode text or image edit, moves that page's revision: that page
    is drawn and searched on the page thread until the store installs the next document.
  - **Loading:** the worker starts once the document has opened and the page is idle
    (`requestIdleCallback`, at most 2 s), so the first pages of an opening are drawn on
    the page thread with no wait for the worker's PDFium; from then on every page and
    thumbnail is drawn in the worker and its bitmap is transferred back. The worker's
    client (`worker-client.ts`) and its script are not in the opening: they load then, and
    the idle preload fetches them as a likely part (`likelyAfterOpen` in the PDF
    `kindBuild` entry, `apps/web/src/shell-registry.ts`); the client shares the `pdf-idle`
    chunk with the client of the worker that finishes saves (`apps/web/config/shared-helpers.ts`,
    `pdfIdle`), and with nothing that another editor loads. A worker that
    fails, a copy that does not open, or an engine without workers leaves drawing and
    searching on the page thread. Closing the document stops the worker.
  - **Operations and recovery copies.** After an operation (and after undo or redo) the
    worker reopens the result and draws every visible page and thumbnail again, so that
    repaint no longer runs on the page thread. The recovery copy of a document with no
    edit-mode change in place hands over the stored bytes and serializes nothing (as
    before).
  - **What a save costs** (2026-12-24). PDFium writes into a buffer of ours, block by block
    (`write.ts`): its own file writer doubled in WASM memory that is never given back (1.9 GB
    for a 300 MB file, down to 0.6 GB before block reads). A save takes about the size of the file and
    three times its largest stream, which PDFium copies as it writes: 28 MB for 24 MB in 48
    pictures, 92 MB for one picture of 24 MB (143 MB before). The clean-up reads only the text
    around the streams (`compact.ts`), in Node and the CLI too.
  - **A save keeps the objects packed** (2026-12-25). PDFium writes every object in the open, so a
    file whose objects stood in object streams, as Word and most programs write them, came out up
    to three times as large. When the file's newest cross-reference is a stream, or names one as
    Word's does, the last rewrite of a full save puts all objects that are no streams into object
    streams of 200 and writes a cross-reference stream (`compact.ts`). A protected file, an
    appended revision and a file that had its objects in the open are written as before. Over 30
    files of the corpus a save went from 1.22 to 0.95 times the size of its file, in the same
    time. Our own readers of a save (`readCanonicalPdf`) ask for it with the objects in the open
    (`save({ open: true })`), and a copy read for its fields or pictures always has them so.
    Tests: `apps/pdf/tests/engine/packed-save.test.ts`.
  - **A picture is saved once, however often it is drawn** (2026-12-25). PDFium makes an object of
    its own for every copy of a watermark picture, and for a page's pictures and fonts with every
    page it copies. The rewrite of a full save, of Pages per sheet and of Split into grid writes
    pictures and font programs that are the same, byte for byte, as one object that all of them
    use (`rewriteCanonicalPdf` in `compact.ts`), except in a protected file. Tests:
    `a rewrite writes the same picture or font program once, and nothing that differs`
    (`compact.test.ts`), `saves a watermark picture once, however often it is drawn`
    (`decorations.test.ts`).
  - **Saves are finished in a worker** (2026-12-24). Only PDFium's write needs the page's
    instance. What follows, our own additions and taking out what was deleted, is bytes and
    plain data in, bytes out (`finish-save.ts`), and runs in a worker without PDFium for a Save, a
    recovery copy, an edit-mode save and an operation of 512 KB or more
    (`app/document/finishedSave.ts`). The bytes are moved, so at 300 MB the worker holds what PDFium wrote and the result, and the page
    no further copy.
    - The document and its revision are read in one step; an edit made while the worker
      finishes is a later revision, and an undo it overtakes gives way to it.
    - **One after the other** (`app/document/turns.ts`): an operation now lasts many tasks, so
      other requests arrive while it is open. An operation, an undo or a redo holds the document
      until it is through. A Save asked for meanwhile waits and has its result, however long that
      takes (it tells the shell that it is waiting); an undo or redo
      waits for another one; everything else that needs the document (a second operation, print,
      export, an assistant's operation) is refused as busy, under the overlay. A recovery copy
      does not wait: it is the document before the operation, whose change is a later revision.
      A Save asked for first is written without the operation, which stays unsaved. Bytes that no
      operation made (those of a finished save, which the document is opened from again, and edit
      mode's repairs) go in only when no operation, print or export is open, and never when the
      document has changed since; they hold the document too while they are opened, which is one
      task in the browser. Closing the tab asks while the overlay shows, as before.
    - Leaving a field, bookmark name or annotation untouched, or accepting document
      properties unchanged, keeps the original bytes and adds no undo step, even when
      the control cannot display the stored text exactly (`untouched PDF properties`).
    - **Typed text goes first.** An operation, an undo or a redo leaves the text being typed (a
      form field, a text box, a note, a reply, a property, a bookmark's name; a word an input
      method composes ends as it stands), waits until the document has it, and only then holds
      the document. From there to its end, given up or failed too, the editor is `inert` under
      the overlay, whose Cancel is outside it, and then the focus goes back where it was. So no
      text comes in the middle, and a text's page and index are those it was typed at. The pages
      do not scroll meanwhile, as the overlay covers them. The overlay shows from the moment the
      operation is asked for, as the text it waits for can take the 60 s of a silent worker (below).
    - The commit of a typed text leaves the editor open and shows no overlay, as tabbing through a
      form must stay quick and the press that left the text must arrive. So the person can go on
      while it is made, and one rule keeps what they do (2026-12-31): **a typed change is made on
      the newest document, and what is seen is what was asked for.** One that an edit of the page
      overtakes is made again on the document with that edit (`commitOp`), as often as it takes. An
      annotation shows its new place, text and style from the moment they are asked for
      (`pageAnnotations`), so the next change starts from them; one that could not be made shows
      the old again. A selection made meanwhile stays, a button acts on what was selected when it
      was pressed, and the draft of a reply goes only once the PDF has the reply. Texts are put in one
      after the other and are never refused: one left under the overlay of a print or an export
      waits for its end. When another file is open by then it goes nowhere. A text that could not
      be put in does not keep a Save back, except a value refused with a message. A refused value
      shows its message and an operation goes on without it.
    - A print or an export asked for while a typed text goes in waits for it, then takes the
      document. A dialog opened meanwhile names the open file (`sourceGeneration`), never its
      document: that is taken when Apply is pressed, as the text's commit replaces it.
    - A worker that fails, cannot start or gives no answer for 60 s, its loading included (a
      browser short of memory can end one without a word), leaves the clean-up to the page, from
      a new write: it is never skipped. After one that gave no answer, the page finishes the later
      saves of the session at once. When the page cannot do it either, as it is short of memory,
      the save fails with its message, before anything is written: the file on disk is as it was
      and the tab stays unsaved.
    - Recovery copies have a worker of their own, so a Save never waits behind one, and
      `stopRecoveryCopy` ends the one being made.
    - An undo that also keeps edits undone in edit mode writes those on the page.
  - **Operations by name** (`app/document/operations.ts`, `workerOperation.ts`): Rotate, Delete, Reorder
    with Reverse, Crop, Paper size, Duplicate, Flatten forms, Extract, Split, N-up and the grid split
    run whole in the PDFium worker for a document of 512 KB or more, and Insert from files and
    Replace for any, as what is
    inserted can be large, and every redaction (Apply redactions, the assistant's area and text
    redaction), as a page of 4,400 tiny pictures in a file of 254 KB takes PDFium 14 s: bytes, password and plain arguments in, finished bytes out. The page
    copies the document's bytes for it and opens the result; several files (Split) come as one ZIP.
    The worker and the page run the same
    function, so the bytes are the same, but for what every write makes anew: half of the file ID,
    the ciphers' first blocks, the date of a document that is created and the time in a ZIP.
    - **Small changes** (2026-12-31) are one operation, `edit` (`edits` in `operations.ts`, `runEdit`):
      a new, changed, answered or deleted annotation, a link, a mark for redaction, attachments,
      bookmarks, the Info, Remove metadata and Protect. PDFium writes every object of the document
      for each of them. The time is in the number of objects, about 25 to 45 µs each, not in the
      blocks handed over (1 to 2 % of it), in copies or in pages loaded, and the full rewrite is
      what the clean-up needs; so only the worker takes it off the page. Where the worker
      refuses, fails or has no memory for it, the page makes the change as it did before,
      with the save finished off the page.
    - **Marks on many pages** (2027-01-01) are one operation, `decorate` (`engine/pdfium/decorate.ts`),
      in the worker for a file of any size: watermarks, headers and footers, page numbers, Bates
      numbers, backgrounds, and a group of them taken out. Each `FPDFPage_GenerateContent` walks
      every object of the document to see what several pages share, so the time
      grew with the square of the pages. So PDFium draws the marks on the pages of a small document
      of their own (`MarkSheet`), those of 50 pages on one, as the time for one content grows with
      the square of its objects too. `addMarks` (`page-marks.ts`) then puts each page's part into the
      file as PDFium wrote it: a stream of its own before or after the page's, with resources under
      names no other has (`GladM<n>FX…`).
      - What a page has is not written anew: its streams stay as they are, between one of ours with
        `q` and one with `Q`, so gradients and spot colours need no help here. A page whose content
        closes more than it opens, leaves something open or cannot be read (`isClosed`) gets its marks
        from PDFium, in the same group; marks at the back need none of this.
      - Every mark is an `/Artifact`, as a tagged file needs, and a background covers what is seen of a
        turned or cropped page.
      - Pages of one size and turn share the drawing of a watermark or a background, and its picture.
      - **In any script.** A text with Arabic, Hebrew, Thai, Hindi or Korean in it, which PDFium
        cannot join, stack or order, or has no font for, is laid out as a field's is (Text in any
        script) and drawn as a form (`script-marks.ts`); any other text stays a PDFium text object.
        All texts of one decoration share one set of fonts, so a file whose pages each have their
        own number keeps each font program once. A character no font has is refused, as before.
        Tests: `apps/pdf/tests/engine/decoration-scripts.test.ts` (`a watermark in … is drawn in the
middle and read back`, `headers, footers, page numbers and Bates numbers take the same scripts`,
        `letters that join are no darker where they meet`, `pdftotext reads a watermark in … in its
order`). Poppler may read a space beside a letter whose dots are a glyph of their own.
      - A group is taken out of the contents by its marks (`cutMarks`), also where PDFium wrote them.
        The fonts and pictures that nothing draws with any more then go by the rule of every deletion
        (`dropUndrawn` in `scrub.ts`), from a table that pages inherit too; what a form without
        resources of its own draws with stays. Where a page's content cannot be read or
        a mark ends in another stream, PDFium takes the group out.
      - **A signed or a protected file** is left to PDFium, page by page, as it may only be added to or
        its contents are encrypted: as slow as before, but in the worker, which has 5 minutes from each
        page on. The overlay's Cancel, the dialog's closing and the assistant's Stop end it at once.
      - The worker gets the page's address, its CJK region and its Region, for the fonts and the dates.
      - The command line and MCP do the same (`headless/edit-ops.ts`), and so do the watermark
        and the Bates numbers of a batch (`engine/batch`), one operation for all pages of a file. Its
        progress names the file during them, not the page, and its Cancel ends them at once.
      - On 500 pages of 40 lines that share their resources, in Node, page numbers and a header
        and footer take 1.0 s (the numbers 16 s before, at load 30), a watermark 0.3 s, and taking
        the numbers out 0.7 s, at load 25; up to 4.5 s at load 50. In a protected file page numbers
        still take 8 s (2027-01-01).
    - PDFium has no glyphs for the text of some text boxes, and only the page has the fonts for it: a
      worker refuses such a change before it is written, and never draws `?` instead.
    - The operation holds the document as any other, is one step to undo, and what the worker sends
      is dropped when the document was closed or replaced meanwhile. Pages are drawn by the same
      worker, so a drawing asked for meanwhile waits for the operation, under its overlay.
    - Reorder appends a revision (`RawPdf`, `appendRevision`). The objects, the catalogue, the
      file ID, whether the file is protected and how many objects it counts come from its
      cross-reference tables and streams (a hybrid file's `/XRefStm` too) and their trailers, by the
      chain from `startxref`: a later revision wins, and a free entry is no object. The same words
      elsewhere are not read: the pages of a PDF attached uncompressed once took the place of the
      file's own, and an attachment's `/Size` made the next save list as many objects as the
      attachment has bytes. New objects are numbered above every revision's count.
      The new trailer repeats the `/Info` and the `/ID`, as many readers look in the newest one
      alone and showed no title, author or dates. Nothing is appended to a protected file: PDFium
      moves its pages and writes it whole.
    - Where the chain is broken, an entry does not lead to its object, or the catalogue, the page
      tree or a page it names is missing, the chain is read from the last section in the file; where
      that fails too, the whole file is searched for objects, the last of a number winning, and what
      is in a stream's data is stepped over. The new `/Prev` names the section really read, not a wrong
      `startxref`. Offsets count from the header, as readers do, and junk before it stays.
    - An assistant's operation asks its gate again once the worker has answered, and its bytes go
      in through the gate's one step (`docs/spec/agent-rpc.md`, Places).
    - What the worker refuses is done again on the page, which words the refusal, unless memory ran
      out: that ends every operation but a small change with its message. A worker that fails
      or gives no answer for 60 s leaves the operation to the page, which then draws and works alone
      until the file is closed.
    - N-up, the grid split and the redactions have 5 minutes and Cancel. After the limit, an error in the worker or
      its death they end with a message and are not begun on the page, which they would freeze; nor
      is the next one. A new worker takes the place of one that Cancel, the limit or a failure
      ended, also when another operation lost it or the document changed meanwhile. A worker that could not load the code of the
      operations, as when the connection was gone, is replaced after any operation: a worker keeps
      a failed `import()` failed for as long as it lives. The page does them only where no worker's script
      can run at all, a redaction also when the worker could not load the operations' code (kept for offline use,
      `workerPartsOnUse`), and N-up and the grid split for a document under 512 KB. The assistant's run the same way, under the
      same overlay, and end with its Stop; it is told when the person cancels its redaction, so it does not ask again.
    - The 5 minutes of a redaction count time without progress: the worker says at each page that it
      goes on, which starts them again, so long work on a slow device ends by itself or by Cancel,
      and only a silent worker is given up.
    - A redaction works on a document of its own and hands over its finished save or nothing: ended by
      Cancel, the limit, a refusal or the worker's death, the open document keeps its marks and all
      its content, and there is no step to undo. With the bytes come the pages that became pictures,
      the fields and notes that went and the redacted words, which the page then looks for elsewhere
      in the result (What redaction and Remove metadata take out). The JPEG of a marked scan is made
      by the browser's `OffscreenCanvas`, the same encoder on the page and in the worker.
    - PDFium reads blocks from the bytes each document already holds (`FPDF_LoadCustomDocument`).
      The page and the worker keep their own bytes, but neither copies the entire file into the
      2 GiB WASM heap on open. The heap never shrinks, so a new worker opens each version of a
      file of 100 MB or more. N-up and the grid split leave the document unchanged, so their
      memory stays with the worker until the next change or the closing.
    - A file of 200 MB or more is opened with a notice that it may be slow; on a phone or tablet
      (`pointer: coarse` and `hover: none`) one of 100 MB or more, as a tab there has less
      memory (`fileActions.ts`). The 100 MB is an estimate, not measured on a phone.
      A Save makes one copy of its result, the shell's own.
  - **What stays on the page:** the other operations: their working copy, their change and PDFium's
    write. These are form fields (their scripts run on the page), OCR, compression, Remove security, blank pages, and a save from
    edit mode, whose changes are only in the page's document. A highlight in 5,030 pages held the
    page for 1.2 s (25,000 objects), now for 0.09 s (Node, load 30 to 50, 2026-12-31). Thread time of the page in ms, in Node on a machine at load 30 to 50, without the
    clean-up, for a 50 MB scan of 100 pages and for 2,000 pages of text (5 MB):

    | Operation, now in the worker   | 50 MB: before, now | 2,000 pages: before, now |
    | ------------------------------ | ------------------ | ------------------------ |
    | N-up, two on a sheet           | 383, 47            | 60,141, 1                |
    | Grid split into four           | 463, 36            | 17,431, 1                |
    | Flatten forms                  | 296, 38            | 2,065, 64                |
    | Paper size                     | 138, 40            | 1,935, 62                |
    | Duplicate all pages            | 480, 127           | 1,771, 131               |
    | Insert a file as large as this | 526, 105           | 1,746, 109               |
    | Crop all pages                 | 141, 41            | 1,631, 51                |
    | Rotate all pages               | 179, 58            | 1,339, 60                |
    | Reorder, Reverse               | 913, 66            | 110, 54                  |
    | Split into files of 10 pages   | 235, 22            | 320, 1                   |
    | Delete half of the pages       | 52, 38             | 269, 27                  |
    | Extract half of the pages      | 201, 30            | 148, 5                   |
    | Replace a page                 | 100, 56            | 127, 57                  |

    What the page keeps of an operation in the worker is the copy of the bytes and the opening of
    the result: at 300 MB 0.3 s and 0.2 s, and 0.8 s to open twice the pages. In Chromium the longest
    task is 0.2 s at 50 MB; at 2,000 pages it was 0.4 to 1.1 s, nearly all of it the 2,000 page
    frames and layout of 2,000 thumbnails. The stage now has frames only near the screen
    (pdf-reading-ui.md), which takes its part from about 0.3 s to 0.05 s (stage alone, development
    build); with Pages open, about 0.4 s became 0.25 s before offscreen thumbnail
    layout was deferred (pdf-reading-ui.md).
    N-up of 2,000 pages took 79 s there, with no task over 0.1 s.

  - Acceptance: `a save takes the document again of PDFium memory, and a few times its largest
stream`, `an object is read whole wherever the text read at first ends`
    (`tests/engine/write.test.ts`); `a save finished in a worker has the bytes of one finished on the
page, and is moved there`, `a worker that dies leaves the clean-up to the page, never out`, `a
worker that never answers is given a minute, and later saves stay on the page`, `a clean-up short of
memory is an error, never the bytes with what was deleted`, `a save that the page cannot finish
either fails, and hands over nothing`, `a Save pressed while a page is deleted waits for that and is
without the page`, `a page deleted while a Save is finished or written stays deleted, and unsaved`,
    `a save being taken over holds the document: a deletion is refused, an Undo and a Save wait`, `a
save is taken over once the operation, print or export that was running is
through`, `random saves, undos, edits and closings during an operation lose nothing and save what
was there`, `a page deleted from a file protected in the same
session is in no object of the save`, `a Save does not wait behind a recovery copy, which stops
when it is told to`, `an edit made while an undo waits for its worker is kept, and the undo gives
way`, `random edits, saves, undos, edits during a save and dead workers save what was there`
    (`tests/app/finish-off-page.test.ts`); `an operation puts in the text being typed first, then
takes the input until it ends and gives the focus back`, `Undo pressed twice over a text being typed
takes the text back, then the step before it`, `closing the tab asks while an operation or an Undo
runs`, `Save writes the file when a text could not be put in`, `a new name, then a tooltip and a
value, with no other operation`, `text left during a print or an operation that is given up is kept,
and the input comes back`, `text left as another file is opened goes nowhere`, `a dialog opened by
the click that left a text applies to the document with the text`, `a signature asked for by the
click that left a text goes into its field, not into another file`, `a print, an export or a new tab
asked for while a typed text goes in has it`, `Save from a field, then Undo pressed on the page,
leaves the focus out of the field`, `an operation refused while another runs takes no focus from
it`, `a refused value shows its message and the operation goes on without it`, `a bookmark renamed
while a page is deleted`, `a bookmark renamed by the click that adds another keeps its new name`,
    `an Undo that waits for a typed text shows the overlay until it is through`
    (`tests/app/typed-while-busy.test.ts`); `a page operation and Undo first take the text being
typed, and give the input and the focus back` (`e2e/web/pdf-forms.spec.ts`); `PDF: an edit made while a save is finished is a later
revision, and the save still holds`, `PDF save copies the file once, for the shell, which may give
its copy away` (`tests/app/pdf-host-lifecycle.test.ts`); `warns from 100 MB on a phone or tablet`
    (`tests/app/openFile.test.ts`).
  - Acceptance of the operations by name (`tests/app/named-operations.test.ts`): `random operations,
undos and redos have the bytes of the same done on the page`, `notes, marks, bookmarks and metadata
of a plain document have the bytes of the same done on the page` (a protected and a signed one too),
    `a reply that an edit of the page overtakes is made on the newest document`, `Delete pressed while a
bookmark gets its name takes the one selected at the press`, `a bookmark selected while another gets its
name is still selected after`, `a rectangle resized while its move is made keeps the move`, `a comment
shows its new text while it is made, and the old one when it could not be`, `the draft of a reply goes
only once the PDF has it`, `PDF agent attaches a file to a large PDF in the worker, with its description`,
    `a new annotation made in the worker is selected`, `a document protected in the worker opens with its
password`, `a note that the worker has no memory for is made on the page`, `text that needs a font is
left to the page, as a worker has none`, `an operation in the worker is one
step, and what is asked for meanwhile waits or is refused`, `an assistant asks its gate after the
worker is done, and its write goes through the one step`, `pages in the order they have are no step,
and a protected document keeps its password`, `a document closed while the worker has its bytes gets
nothing of them`, `an operation the worker refuses says why, and changes nothing`, `a worker that dies
leaves the operation to the page, and the next file has one again`, `a large file inserted into a
small document goes to the worker`, `nup in the worker opens the bytes of the page`, `nup has five
minutes, then ends with a message and is not begun again; a cancelled one ends at once` (both for
    the grid split too), `Extract and Split in the worker save the files of the page`, `the assistant's
N-up runs in the worker under the overlay, and Stop ends it at once`, `an operation short of memory in the worker says so and is not begun again`,
    `nup ends with a message when its worker dies, and has a new one the next time, also after another
operation lost one`, `a worker that could not load the code of the operations is replaced for the
next one`, `N-up is done on the page where a worker is refused` (or fails before its script
    runs), `a worker that dies in N-up as the document changes is replaced, so later operations have
one`; of the redactions (`tests/app/redaction-worker.test.ts`): `redact ends with a message when its worker
dies, is short of memory or says nothing for five minutes, and leaves the document as it was` and
    `redact that goes on is not stopped after five minutes, only once it is silent for as long`,
    `Cancel ends redact at once and changes nothing` (all for `redactTexts` too), `the assistant's redaction in
the worker has the bytes of the page, words its refusals and ends with its Stop`, `a redaction tells of each page that it goes on`, `redact is done on the page when the
worker cannot load its code, as offline` (`redactTexts` too), `the assistant is told that the user cancelled its redaction`, `a JPEG is made where there is
no document, as in the worker`; `redaction-gone.test.ts` and `redaction-remainder.test.ts` redact each of their
    files in the worker and on the page and compare the bytes; `Apply redactions runs in the PDFium worker and stores a
photo as a JPEG` (`e2e/web/pdf-page-tools.spec.ts`); `the next version of a file of 100 MB or more gets a new worker, which draws it`
    (`tests/app/page-mirror.test.ts`); `PDF operations on a large document run in the PDFium worker`
    (`e2e/web/pdf-page-tools.spec.ts`); `a file with a 20 MB attachment, reordered twice and saved,
grows by the change only`, `a PDF attached uncompressed takes no page from a file with a table that is
reordered or reversed` (also with a cross-reference stream, and where `startxref` points
    nowhere), `a file with an update without /Prev is reordered twice, and its newest section is
sound` (also with a wrong or no `startxref`, junk before the header, a freed page, `/Kids` that
    is a reference and `/Encrypt null`) (`tests/engine/reorder.test.ts`); `the title, author and dates stay when pages move and the
PDF is saved: a table` (also a cross-reference stream and a protected file)
    (`tests/app/reverse-pages.test.ts`); `keeps the object that holds the length of a cross-reference
stream`, `has no object that a later revision freed, and one put to use
again`, `reads a hybrid file's hidden objects from the stream its table names`, `finds every object of
a file with an entry that leads nowhere`, `reads the root, the ID, the encryption
and the object count from trailers, not from an attached file`, `numbers past an earlier revision that
counted more objects than the newest` (`tests/engine/text/rawPdf.test.ts`).
  - Acceptance of marks on many pages: `… looks and reads as PDFium writes it on each page` for each
    kind, `PDFium writes one content for 50 pages`, `keeps what the pages have byte for byte, and a
picture once`, `the many marks of a page are one part, which sets its state once`, `a group is taken
out with what it drew with, others stay, and more can be added`, `PDFium takes such a group out too,
and a group that PDFium wrote is taken out here`, `a protected and a signed file get them from PDFium,
and stay what they are`, `a content that cannot be read gets its marks all the same`, `a
letterhead that draws the picture of a removed mark from the page keeps it`, `the picture of a removed
mark leaves the table that pages inherit`, `a mark after a picture in the content whose bytes open a
string is taken out`, `a number stands in its place after …`, `a background fills a page with …`,
    `marks are artifacts, for a tagged file`, `what is left of a mark that many pages share is in the
file once`
    (`tests/engine/page-marks.test.ts`); `a date is written as the page's Region writes it, and each page
is reported`, `a font that does not arrive is named as such, for the page to word`
    (`tests/engine/decorate-in-worker.test.ts`); `every decoration and its removal is made in the worker,
in a small file too`, `one that … stops changes nothing, and the next has a new worker` (its dialog, the overlay's Cancel),
    `a batch has its watermark and Bates numbers made in the worker, and its Cancel ends that`
    (`tests/app/decoration-worker.test.ts`).
  - Acceptance of the copy that is drawn: `the PDFium mirror renders, searches and rasterizes a copy opened from
bytes` (`tests/engine/pdfium-mirror.test.ts`); `PDF pages are drawn on the page thread
until the worker starts, then in the worker`, `a page changed in place is drawn on the
page thread until the next installed document`, `a new document reopens the worker's
copy and closing stops the worker` (`tests/app/page-mirror.test.ts`).
- **Languages:** the UI is translated from 4 languages to 21. The last requested
  language wins: a slower locale load that a later switch superseded (including a
  switch back to the current language) is discarded.
  Error dialogs never show an engine's or browser's English message: a failure the
  editor did not word for the user (a `UserFacingError`) reads a translated generic
  sentence, and the raw error goes to the console. Dates and file sizes are formatted
  in the UI language, not the browser's.
- **Browser parity:** editing an existing text object keeps its embedded font whenever
  that font contains the replacement glyphs. Redaction removes the underlying content;
  saving and reopening must confirm the removal through text extraction. Form creation,
  filling, flattening, sandboxed scripts, password protection, digital and visual
  signatures, CJK font loading, page layout and the remaining imported browser flows
  are exercised through the shell's file lifecycle. Scripted forms run only after the
  user enables scripts. A number typed with a decimal comma counts as one in Acrobat's own
  calculations (`AFSimple_Calculate`), `AFMakeNumber` and range checks: with both marks the last one is the decimal
  mark (1.234,56 and 1,234.56); a mark that repeats groups thousands (1.234.567); a lone comma is
  decimal (12,50) unless exactly three digits follow it (1,234), which are thousands. In a
  field whose number format has a decimal comma (`AFNumber_Format` style 2 or 3) 1,234 is decimal
  too. Spaces of any kind and apostrophes between groups of three, a currency before or after the
  amount and a percent sign are left out (CHF 1'234.50, 12,50 €; 50 % is 50), and a hyphen, minus
  sign (U+2212) or en dash before the amount or right after it makes it negative. A written script's
  `getField(…).value` and `event.value` are such a number only in a field whose format has a
  decimal comma; elsewhere a plain 1234.5 is a number and anything else is the typed text, and a
  validation script gets the typed text. In a total a text without a digit counts as 0, as in PDF.js.
  Digits that are no one amount (12.05.2024, 3 x 4, an amount in brackets) leave the total empty
  rather than count as 0. Other viewers differ (from the date PDF.js takes 12.05; in MuPDF neither
  text gives a total), and what Acrobat does with either has not been checked. A lone full stop is always decimal, as
  calculated results are written with one; but 1.500 typed into a text field whose format has a
  decimal comma, by a person, the assistant or the command line, is stored as 1500, as its format
  writes it (0.500, and a value left as it was, stay; a JSON number of `pdf_fields_set` is stored
  as given; 1.500,- is 1500 in every field; 2026-12-24; `a full stop typed before three
digits groups thousands in a field with a decimal comma`, `apps/pdf/tests/app/typed-number.test.ts`)
  (`a decimal comma counts as one, and a comma that groups thousands does not`, `an
amount is read with its currency, percent sign, spaces, apostrophes and minus`, `event.value is a
number in a field whose format has a decimal comma`, `reads the decimal comma from the format of a
field`, `apps/pdf/tests/engine/formScripts.test.ts`). A
  failed CJK font fetch preserves the original text.
  Downloaded font programs are hash-validated and persist across editor disposal and
  page reload through injected durable storage. Storage refusal may fall back to a
  network load; corrupted cached programs are discarded before retrying.
  HTML-to-PDF conversion completes in Chromium, Firefox and WebKit. Sanitization and
  a content security policy prohibit input scripts and external requests; the trusted
  renderer can finish loading its temporary frames. A kept stylesheet escapes every
  `<` it reads back from CSSOM, so an escaped `</style>` cannot end its element. Temporary frames are removed on
  completion or failure. The layout document has its page's width from the start, whatever width
  its frame has by then, and a page begins where the one before ended: no line is cut in two.
  A link annotation opens in a new browser tab only for an `http`, `https` or `mailto`
  address; any other scheme in the file is ignored.
  The PDF chrome maps its palette's white to the theme surface, so text on the red danger
  button uses `--pdf-on-accent` to stay light in the dark theme. Toasts are the editors'
  shared toast (shell.md › One editor toast; owner, 2026-11-20), and the dialogs use the
  shared `modal` action (quality.md › Web platform).
  Search hits, the active hit outline, text and redaction selections, measurement
  guides, page shadows and the no-colour checker use semantic tokens from
  `packages/ui/src/tokens.css` in light, explicit dark and system dark themes.
  Status palette classes map to semantic status tokens. Document colours, annotation
  previews and text editing masks keep the document's own colours.
  Filled auto-size form fields keep a valid default font and their text appearance
  when flattened. Annotation rectangles use PDFium's native left/top/right/bottom
  memory order while the document model exposes named coordinates.
- **Text stamps** use the embedded appearance fonts for text outside WinAnsi.
  Acceptance in `tests/engine/page-edits.test.ts`: `a stamp draws Chinese inside its frame`,
  `a stamp refuses a character without a font`.
- **Text in any script** (fields and text boxes). PDFium draws a form field or a text box in
  the field's own font and leaves out the characters that font lacks. The editor, the CLI and
  the MCP server then draw that text themselves (`engine/pdfium/missing-text.ts`), before the
  document is saved: PDFium's frame, fill, colour, alignment, comb cells and rotation stay, and
  the text is set in subsets of the fallback fonts (Noto Sans, the regional Noto Sans CJK, the
  Rare Han, and for Arabic, Hebrew, Thai, Devanagari and Hangul the fonts of
  `@gladoffice/fonts/scripts`) with a ToUnicode map, by the module the visible signature uses
  (`engine/fonts/embedded-text.ts`). Arabic letters are joined and right-to-left text is
  ordered. Each field embeds the glyphs of its own text only. Lines wrap at words, or inside a
  word wider than the box; an automatic size is the largest of PDFium's steps that fits. The stored value stays as it was typed. A field that its
  own font can draw is left to PDFium, and no font is loaded for it.
  - PDFium keeps a text box's font in a form dictionary, which it adds to a file without a form;
    the save gives it the `/Fields` it needs, as Poppler calls the file damaged without (`a text
box in a PDF without a form leaves a form dictionary with its /Fields`,
    `apps/pdf/tests/engine/annots.test.ts`).
  - `/NeedAppearances` asks readers to draw every field again in its own font, which would undo
    this. When the form has it, all its text, drop-down and list fields are drawn as such a
    reader would, once, a selected check box whose own drawing is empty loses that
    drawing, so a reader still draws its tick (`a fallback fill draws the drop-down and leaves an
undrawn tick to the reader`), and the saved file no longer
    asks for it; an incremental save writes
    that as part of its new revision, so signatures stay valid.
    PDFium draws the bare value of a field with a format script (`1234.5`), already when it
    opens such a form. Every redraw, also after a fill, shows what the format makes of it
    (`$1,234.50`): `formattedValue` reads the whole script without running it. The stored value
    stays, and a password stays hidden.
    `AFNumber_Format(…)` and `AFPercent_Format(…)` can put the currency or percent sign first
    or last. `AFDate_Format(…)` and `AFDate_FormatEx(…)` take three numbers in the format's
    order or with the year first, plus a time when the format has one. A year-first date also
    works when the format omits a part (`a month and year field shows an ISO date as month and year`).
    `AFTime_Format(…)` and `AFTime_FormatEx(…)` show a time alone. `AFSpecial_Format(…)` shows ZIP codes,
    telephone and social security numbers with the right digit count. A simple assignment to
    `event.value` can add literal text before or after it. With any other script the value shows
    bare (`a fill shows Acrobat formats and literal text around the stored value`).
    A negative amount in red shows a minus, in black.
    The field's length limit counts what is typed and does not cut the formatted number (`the length
limit of a field does not cut its formatted number`); a comb with too few cells, and a field
    that inherits its limit, show the bare value instead of a cut one. A number format leaves
    a value bare if it is no plain number or if a decimal comma makes it ambiguous, as in
    `1.500`, which may be either amount (`a form whose fields are all drawn again keeps the
number format of the others`, `apps/pdf/tests/engine/form-text.test.ts`; `filling a name in
another script keeps the number format of the amount beside it`, `e2e/web/pdf-forms.spec.ts`).
    Flatten uses the same redraw for a form with `/NeedAppearances`. Otherwise it keeps the
    file's own drawing.
  - A typed character that no font has refuses the change with the message that names the font
    problem (the CLI and MCP name the characters); text the file already had shows `?` for it.
  - A font that cannot be downloaded refuses the change with the connection message. The field
    is not left empty.
  - In a form without font resources PDFium draws no text in a field; its font then becomes
    Helvetica, in the size and colour it had, even when the previous value had a drawing
    (`a field without form resources replaces the drawing of its old value`).
  - Acceptance (`apps/pdf/tests/engine/form-text.test.ts`): `a Japanese value shows in a text
field` (and Polish and Cyrillic, Arabic, Hebrew, Thai, Korean), `joined letters take their
shapes and right-to-left text runs from the right`, `long text wraps in a multi-line field,
and an automatic size fits the box`, `alignment and comb cells are those of the field`,
    `a list box and a drop-down show choices in any script`, `a text box shows text in any
script`, `a syllable typed as separate Korean letters shows whole`, `a field whose own font is a
subset shows the characters outside it`, `a form that has readers draw its fields again keeps
the text drawn here`, `a field carries its own characters only, not those of the fields before
it`, `a field whose font the form does not define shows its text in any script`, `a character no font has is refused by name, and shows as ? when the file already
had it`, `without a connection the fill fails with a message, not with an empty field`.
- **Acceptance:**
  - `pdf opens, annotates, edits text and saves`
  - `pdf edits existing text in place and saves`
  - `pdf converts to docx, pptx and xlsx in the browser`
  - `redaction removes content`
  - `pdf selection replaces a word without substituting its font`
  - `loads an embedded font missing OS/2 with its original glyph metrics`
  - `pdf highlights, comments, draws and places visual signatures`
  - `pdf forms fill, export and flatten without losing their values`
  - `flattened auto-size text fields keep their filled value after save and reopen`
  - `switching a filled field to auto-size keeps its flattened text`
  - `moving and resizing an image stamp keeps its upright appearance`
  - `pdf form scripts run only after explicit enablement`
  - `pdf password protection survives save and rejects a wrong password`
  - `pdf digital signatures survive save and validate against a trusted certificate`
  - `pdf page layout operations survive save and reopen`
  - `PDF Insert adds other files' pages to a password-protected document and keeps its password`
  - `pdf CJK edits load self-hosted fonts and reuse their cache`
  - `pdf failed CJK font download keeps the original text`
  - `PDF font storage reuses validated programs across editor instances`
  - `PDF font storage rejects corrupt bytes and tolerates storage failures`
  - `pdf opens, paints pages, navigates and zooms`
  - `pdf Bates numbering and comparison expose saved and original differences`
  - `pdf calibrated measurements save annotations and labels`
  - `pdf batch exports sequential Bates files and a report`
  - `pdf HTML conversion paginates without executing scripts or requesting external resources`
  - `PDF HTML conversion keeps a stylesheet that unescapes to a closing tag inside its style element`
  - `PDF links open only http, https and mailto addresses`
  - `PDF operation failures show a translated message, never the engine text`
  - `PDF open failures show a translated message, never the engine text`
  - `PDF trust store refusals are translated, never engine text`
  - `PDF trust store loads and removes trusted certificates` (the list lives under
    `gladoffice.pdf.trustedCertificates`; the shell's stored-key migration moves older lists)
  - `PDF built-in stamp names follow a live language switch` (the names in the Stamp
    menu are translated; the stamp text on the page stays English, because it is drawn in
    a standard PDF font that has only Latin letters)
  - `PDF dates in properties and comments follow the UI language`
  - `PDF made from the open document opens in a new tab instead of replacing it`
  - `pdf images convert to a new file, export and print`
  - `pdf OCR adds a searchable text layer using self-hosted assets`
  - `pdf tabs preserve edits and ask before discarding them`
  - `pdf recent files reopen after reload without native file handles`
  - `pdf language switches live without losing an edit`
  - `PDF UI follows language and theme live`
  - `PDF danger button keeps light text in both themes`
  - `PDF find highlights follow semantic colours, the current hit and page zoom`
  - `PDF text and redaction selections use semantic colours while markup keeps its colour`
  - `PDF no-colour checker follows the theme and choosing a colour updates the swatch`
  - `PDF chrome defines its semantic colours for light, dark and system themes`
  - `the last requested language wins when an earlier locale loads more slowly`
  - `switching back to the current language cancels a pending locale load`

### Page work keeps the page and its form right (audit, 2026-12-24)

- **Crop** measures its margins on what the page shows: its crop box, else its media box, own
  or inherited from the page tree, unrotated (`getPageBoxes`). Remove crop gives the whole
  media box back.
- **Added pages** (Insert, Combine, Replace) bring their form fields and comments whole. The
  fields of a second copy of a form get names of their own, so two filled copies keep two
  people's answers (pdf-page-tools.md, Form fields in added pages).
- **Delete** (also Replace) takes the form fields only the deleted pages showed out of the
  file, with what was typed in them (`form-remove.ts`); a field with a widget on another page
  stays, and so does one that never had a widget. The save is a full rewrite that keeps only
  what the file still refers to, so its bytes hold no deleted value; the form's XFA data,
  which repeats every value, goes too. Undo brings the page and its fields back. A signed
  PDF is saved as a new revision to keep its signatures, so its earlier revision still holds
  the deleted pages and their values.
- **Properties**: a title or an author set on a PDF that had no Info dictionary is kept by the
  save, incremental and encrypted ones too (`linkInfo`: PDFium leaves the new dictionary out of
  the trailer).
- **Tests** (`apps/pdf/tests/engine/pages.test.ts`): `crops a rotated page that inherits its
boxes from the page tree`; (`pages-merge-forms.test.ts`): `deleted pages take the values of
their form fields out of the file`, `a deleted page leaves the fields of its duplicate and of a
protected PDF whole`, `replacing a page of a form keeps the new field’s name when the old one is
gone`; (`apps/pdf/tests/app/runDocumentOp.test.ts`): `a deleted page takes its form values out of
the file, and Undo brings them back`; (`metadata.test.ts`): `rotation keeps the Info after cross-reference repair`, `keeps the Info set on a PDF that had
none`.

### A save keeps nothing that was deleted (audit, 2026-12-24)

Every full save, of the document (`PdfDocument.save`) and of the text editor (`PdfiumSave`), ends in one
rewrite (`withoutDeleted`, `scrub.ts`) that keeps only the objects the file still refers to: PDFium also writes
the ones it made or replaced in the session, such as the drawing of a line deleted after an earlier save. The
rewrite also takes out what still refers to deleted content:

- **A deleted note** goes with its pop-up window (Acrobat writes one for each note), whose `/Parent` would keep it.
- **A changed note** has its formatted copy of the text (`/RC`, which Acrobat writes and shows) written anew from the new words, and
  its drawing made again (review, 2026-12-24).
- **Page edits** (`tests/engine/page-edits.test.ts`): `resize scales destinations on their target page`
  (XYZ, horizontal and vertical fits and rectangles, keeping null coordinates and zoom).
  `delete removes dead bookmarks and disables links but keeps headings over surviving children`.
  `delete prunes the tag tree and ParentTree but keeps content on surviving pages`:
  a content item follows its own or inherited page. Empty ancestors go with it.
- **A deleted page or picture**: the `/Alt`, `/ActualText`, `/E` and `/T` of its structure elements, and
  what shared resources name and nothing draws (`dropUndrawn`, below).
- **A page edited in the text editor**: its thumbnail and `/PieceInfo` (a program's private copy of the page), and the `/ActualText`, `/E` and `/T` of its elements,
  which repeat the old text. `/Alt` stays with every picture that is still there.
- **A changed title, author, subject, keywords or creator**: that entry of the document's XMP, which Acrobat
  shows. The XMP's other entries stay. An XMP that cannot be read (UTF-16, or in a protected PDF,
  whose XMP PDFium does not decrypt) goes whole.

PDFium takes the `/Filter` off a compressed XMP and leaves it compressed, so no reader could read it: the
rewrite unpacks it (`unpackXmp`; `a compressed XMP is saved readable, and loses only the title that
changed`).

A signed PDF is saved as a new revision, so its earlier revision keeps everything. A save whose structure
the rewrite cannot read stays as PDFium wrote it; a redaction fails instead. The rewrite adds about 1.5 seconds for
5,000 pages with 35,000 objects, and under 0.5 seconds for a 40 MB scan.
Extract and Combine read the fields they copy before the rewrite (`readForCopy`), as they find a page's
annotations by their place.
**Tests** (`apps/pdf/tests/app/deleted-content.test.ts`; `tests/engine/pages-merge-forms.test.ts`: `a page that lists
the pop-up of a deleted note before its fields`).

### What an edit keeps of its page (2026-12-25)

PDFium writes the whole content of a page anew when anything on it changes, and leaves out what it cannot name. Before it opens a
document whose pages it may write, `liftResources` changes what the pages' resources hold, in memory only; the page draws the same:

- **An inline gradient or pattern** gets an object of its own. PDFium names it by its object number, and an inline one became
  `0 0 R`: it was gone from the saved file.
- **A colour space of an array** (`Separation`, `DeviceN` of 1, 3 or 4 inks, `Lab`, `CalRGB`, `CalGray`, `Indexed`) becomes the
  alternate of an `ICCBased` one whose profile is no profile, only a mark of its own: PDFium takes profiles of equal data for one,
  and two inks would become the first of them. PDFium writes only device and ICC-based colours; every other fill, line and
  text became black. It draws with the alternate, as it cannot read the profile, and writes the colour's own numbers. The one
  function that has PDFium write a file (`writeDocument`) puts every space back (`withSpaces`, `scrub.ts`), so no save, copy,
  extract or split can hold the mark, and a spot colour stays one. A colour the user chose is the user's, in RGB.

What a full save puts right in a page whose text or pictures were edited or redacted (`placeActualText`, 2027-01-01):

- **The place of an `/ActualText`.** Chromium marks its ligatures with one, LibreOffice the syllables of Indian scripts.
  PDFium writes the mark round the whole object, and Poppler (Evince, Okular) then read such words at the corner of the page: a
  Hindi page was no longer one to search or copy from after any edit. The mark goes round the letters alone. Not in a
  protected file, whose contents cannot be read at that point. Tests (`apps/pdf/tests/engine/actual-text.test.ts`): `another
reader finds … where they stand`, `the page reads the same with …`.

The first two are done for the text editor (`prepareForEditing`), for a background, header and footer, page numbers, Bates numbers, watermark,
Compress, OCR, a redaction, flattened form fields, the split into a grid and a batch, and for every document the command line changes (`openToWrite`). The file that the app holds
is never the changed one: without an edit the saved bytes are the opened ones. A file without object streams
that names no gradient, pattern or such colour space is not parsed at all; of any other, the cross-references, the page tree and
the pages' resources are read, and the content of the pages that name an `Indexed` or `Lab` space.

Not kept:

- **What only a form without resources of its own draws** with its page's, such as a letterhead's logo: gone from the saved file. No
  real file was found that needs this (TODO.md has the numbers).
- **Signed files** are never changed before they are opened, and neither are files over 96 MB.
- **Protected files** whose objects are in object streams, and in any protected file an inline value that holds a string.
- `DeviceN` of 2 or more than 4 inks, as no ICC profile has that many: still black. `Indexed` and `Lab` also stay when a picture
  within the content of the page, or of a form that the page names, reads its colours by them.
- An uncoloured pattern on such a space (`[/Pattern [/Separation …]]`): still black.
- A `Separation` or `DeviceN` space that is chosen without a colour after it (`cs` alone) gets the profile's first colour, 0, not
  its own, 1: what it draws is then as white as no ink, so it can no longer be seen.
- Undo of a colour change gives the old colour in RGB.

**Tests** (`apps/pdf/tests/app/text/inline-resources.test.ts`): `a text edit keeps what the page draws with`, `a page written anew
keeps its gradients and colour spaces`.

### What redaction and Remove metadata take out (review, 2026-12-16)

A privacy command's result must not hold what the user asked to remove, in any copy the
file keeps. The same engine functions serve the editor, the in-app assistant and the
command line (pdf-agent.md).

- **Redaction** (`applyRedactions`) always saves as a full rewrite that keeps only reachable
  objects (`PdfDocument.save`, `compact.ts`), and that save also removes, on every page a
  redaction touched (including a page that held only a removed annotation, such as another
  widget of a removed field): the page's embedded thumbnail (`/Thumb`), and the `/Alt`,
  `/ActualText`, `/E` and `/T` of every structure element tied to that page (its own `/Pg`, else
  the one it inherits, or a marked-content or object reference on the page, at any depth).
  The marked pages' `/PieceInfo` (a program's private copy of the page) goes with the thumbnail.
  Any applied redaction drops the form's XFA data (`/AcroForm /XFA`, with the catalog's
  `/NeedsRendering`), so a hybrid form keeps only its AcroForm fields, which redaction
  cleans. A command-line batch continues from that save after each redaction op, so a later
  op that copies a page takes no thumbnail or alternate text along.
  **In place only what is surely removable; else the page becomes a picture** (`removable.ts`, decision
  2026-12-24, after three reviews each found a kind of content that stayed without a word). A mark is applied
  in place, by PDFium, only when all it touches is text and paths that the page itself draws, with fonts other than Type 3
  and graphic states of plain values. That is an allowlist: everything else (a picture, a stencil or
  inline picture, a form at any depth, a pattern, a soft mask, a shading, a Type 3 glyph, whatever is not on the list) turns
  the page into a picture. What is touched is known for certain: the objects that no mark touches are switched off, the
  page is written, and its resources then name just what the touched ones draw with. After applying, no letter may be left under
  a mark, and no path or clipping path may have a point there, or a curve whose handles' box reaches it (the top of a bar in a chart is a value);
  otherwise the page becomes a picture too. A straight line that crosses a whole mark may stay: it tells no more
  than its ends outside. A page with text used as a clip becomes a picture as well, as PDFium writes a page anew
  without that clip. The whole page is written once, black boxes included, and the letters are read back from that
  (`a redacted page is written whole once`): a Word table whose borders are 4,400 pictures took PDFium
  15 s to write, and a second writing of the same page 62 s.
  - **A page as a picture holds nothing of the old drawing**: the black boxes are laid over the marks, the page is drawn (200 dpi, 300
    where it has a sharper picture, at most 32 million pixels), every object is taken off it, and the picture is laid over the
    crop box, turned back by the page's rotation. A page that JPEG or JPEG 2000 pictures fill for more than half, a scan or a photo, is
    stored as a JPEG again (quality 85; the app's own encoder, on the command line the local browser's), which is about its old size;
    every other page, and every page where no browser can make a JPEG, is stored without loss. Pictures that would come to
    more than 500 MB, which no save can hold, are refused, after ten pages when those tell it, and nothing is changed. No text is
    written on it, also none that lay outside the marks: Recognize text makes the page searchable again. Links, fields and notes that no mark touches stay.
  - **A hidden text layer never tells where the printed letters are, so nothing is placed or kept by it** (review, 2026-12-24).
    A scan's recognized text lies only roughly over its print, by as much as a letter or a line in the layers that real programs write.
    Three designs that derived the place of the print from it each left a part of a redacted word readable, and nothing in the file could tell when.
    - A letter is unseen when the page drawn without its text looks the same at that letter, whatever the reason (`printCheck`, `scan.ts`),
      and always in an invisible render mode (3 or 7), as there only other text at the same place can differ. It is
      over print when, besides, the page without its text is not of one colour there, whatever draws the print: a picture, outlines, a pattern.
      A letter without a pixel on the page does not count. Only pages that are to be redacted are drawn for this.
    - A text mark is refused when one of its own letters is unseen: Mark text makes no mark and says that an area must be drawn over the
      words; `pdf_redact_text` names the phrase and its page, and changes nothing.
    - A page with a letter over print is a scan (`isScan`) and takes area marks only. A marked scan becomes a picture, so its whole layer goes.
    - An area mark covers exactly the area. Unseen letters that are not over print (chart or cell text cut off at an edge, white text) go where it
      touches them, and do not hinder marks on other text.
    - A layer at about 0.2 opacity counts as visible.
  - All phrases of one request, and all text and area redactions that follow one another in a batch, are marked before any is applied, as the
    page of the first can become a picture without text; when one is refused, nothing is changed.
  - Letters are read from the drawing (`readLetters`), never from an `/ActualText`, as PDFium puts all the words of one where the
    first text it stands for is.
  - **A form field or note goes whole** when a mark touches it, or when it holds the marked words as whole words, on any page
    (redacting "5" leaves the field "1500.00" and a note on "paragraph 15"; in Chinese, Japanese, Korean, Thai, Lao, Khmer and
    Burmese, where spaces do not end every word, anywhere in the text), with its replies and its window. Every one that goes is
    named, a field by its name, a note by its page: in the toast, the assistant's answer and the warning `redacted_fields_and_notes`
    (review, 2026-12-24). In a field's name the marked words stand as `…`, never the page in its place, which
    would say that its notes went (`a field named as the marked words is told as a field, not as the notes of its page`).
  - **The person is told which pages became pictures without text, why, and that Recognize text makes them searchable again**: the
    toast after Apply, the assistant's answer, and the command line's and MCP's warning `redacted_page_became_picture`.
  - **No other page changes**: a page's own text and paths are in its own contents, which PDFium writes anew; what pages can
    share (pictures, forms, patterns, tables of resources) is never written.
  - **Nothing that only the redacted parts used stays**: the save takes out of every table of resources (`/XObject`, `/Font`,
    `/Pattern`, `/ExtGState`, `/Shading`, `/Properties`) the names that no drawing of a page, form, pattern or Type 3 font says (`dropUndrawn`, `scrub.ts`), as pages may
    share one table (FPDI and other tools that merge PDFs write that), and then what nothing refers to. A drawing that cannot be
    read counts as drawing all its resources name. A logo that page 2 draws too stays there, and in the file.
  - Not covered: the outlines and the letter table of an embedded font stay while other text uses the font, so a letter that only
    the redacted words used can still be found there, though not the words. The help says so (apps/pdf, "Is redaction safe?").
- **Elsewhere**: a redaction removes nothing outside the drawn content of the page but says
  where the redacted text still stands (`findTextPlaces`): bookmarks, document properties,
  attachments and the pages by number, never the text itself. **Every string and stream of the
  file is searched for certain, or its place is named as not searched, but for the list "Neither searched nor named".** One walk visits every
  object; an object belongs to the page that reaches it first (its annotations, fields, links,
  layers, a page's alternative texts), else to the bookmarks (outline, named destinations),
  the attachments, or the properties (Info, XMP of every object, scripts, page labels and
  whatever else the document holds).
  - Read: strings (PDFDocEncoding, UTF-16, UTF-8; an address also with its escapes decoded; rich
    text also without its tags), names of destinations and button states, XMP that is
    well-formed XML in UTF-8 or marked UTF-16, attached `.txt`, `.csv` and `.tsv` files in those
    encodings, the text PDFium reads on each page, and in each form and pattern by itself: the
    drawing of a field, a stamp or a signature, whatever its value says. A field on no page counts as a property.
    Resources that pages share belong to the first of them, but a form in them is named only for words
    that no page's own text has, so a page is not named for what only another one draws.
  - Named as not searched: attached files of any other kind (by name, with `…` for redacted
    words) and those that are not surely text; XMP that cannot be read, as in a protected
    PDF, whose XMP PDFium does not decrypt; a JPEG or JPEG 2000 whose own bytes hold Exif, XMP, IPTC
    or a comment, but for an Exif block in which every byte is part of a number, as Word writes it, also one written into a
    drawing itself (`BI … EI`; `a picture inside a drawing that holds …`); a drawing that cannot be read, by its page; every other stream (a script or a field value
    kept as a stream, a program's private data, sound, 3D). A place that is already named as holding the text is not
    named again. When the file's structure cannot be read, every place is named.
  - Neither searched nor named: two things that only a drawing's instructions say, **the
    alternative text (`/Alt`) of marked content** and **text drawn under another replacement
    text (`/ActualText`)**, for which PDFium gives the replacement; text in a font without a map to
    letters; and what holds no words: fonts, colour spaces, functions, dates, ids, language and
    appearance settings.
  - Bounds: one text is held at a time, all terms are looked for in one pass over it, and one search decodes at
    most 16 MB; a stream past that is named.

  The app says it in the toast after Apply, the assistant in the tool's answer, the command line and MCP once for
  the finished batch as the warning `redacted_text_elsewhere`. It looks for each redacted run
  of text from two characters on, whatever its case (ß is SS, İ is I), spacing, ligatures, kinds of
  apostrophe and quotation mark, and hyphens, also one at the end of a line, and for a title or property (in XMP a Dublin Core value) of
  four characters or more that stands whole inside a longer redacted run. **No message does not
  prove the text is gone** outside the redacted places: a part of a redacted line that stands elsewhere among other words
  and text in pictures are not found.

- **Areas** must overlap the page's visible area (its crop box, inherited from the page
  tree when the page has none, clipped to the media box: `visibleBox`, in native PDF
  points): an area of `pdf_redact_area` outside it is refused, not counted as applied.
  `pdf_pages_list` (and `pdf read`'s page sizes) give each page's crop box as `box`
  (`left`, `bottom`, `right`, `top`), the space areas are given in.
- **Convert affected pages to images** makes a picture of every redacted page, whatever its marks touch (the
  page's other annotations stay, as above).
- **Remove metadata** (`clearMetadata`, also Compress's Remove document metadata) clears
  the Info dictionary but Producer and removes every XMP metadata stream (of the
  document, its pages and pictures, also where a reference leads to another one; not XMP inside a JPEG's own bytes), and the save is a full rewrite, so no earlier revision keeps the old Info.
  The save filters the linked Info dictionary itself, including escaped and non-text keys (`Remove metadata leaves only Producer`).
  On a signed PDF that rewrite makes the signatures invalid: Protect › Remove metadata asks
  first (a dialog saying so, Cancel or Remove metadata), and Compress shows the same warning
  under Remove document metadata while it is ticked; the assistant's and the command
  line's `pdf_metadata_remove`, and `pdf_compress` with `removeMetadata`, refuse a signed
  source, as redaction does there.
- **Remove hidden data** (Protect, `cleanPdf`, the same as `clean --remove all` of the command line;
  pdf-agent.md, Hidden data) lists by kind what a clean copy of the document as it is now leaves out,
  and Remove puts that copy in its place as one undoable step. Nothing can be chosen, as the file is
  written anew as a whole. The clean copy is made while the list is read, in the PDFium worker, with
  Cancel. The dialog refuses a signed PDF, one with redactions that are not applied, and
  one that cannot be written anew safely, and says why; for a protected one the command is off. A
  change made meanwhile (by the assistant) is never replaced: the dialog asks to look again, as it does
  when the document cannot be read now. Only Cancel closes it without a word (2027-01-01). Tests
  (`apps/pdf/tests/app/hidden-data.test.ts`): `Remove hidden data lists what the file holds, removes
it in one step and undo brings it back`, `Remove hidden data opened from the ribbon shows its list,
and says so when the file cannot be read now`, `Remove hidden data says why it refuses`, `Remove
hidden data never replaces a change made since the list was read`, `a large file is cleaned in the
PDFium worker, and Cancel closes the dialog`; in the browser, from the ribbon to the bytes of the
  saved file (`e2e/web/pdf-hidden-data.spec.ts`): `Remove hidden data leaves none of it in the saved
file`.
- **Compress** (`compressDocument`) redraws each picture above the preset's resolution, measured
  along the picture's own sides, as a smaller JPEG. A picture with transparency and a 1-bit one (a
  black and white scan, a stencil that takes a colour) stay as they are, as does one whose JPEG
  would be larger. A picture that several pages share is made once, for the largest place it
  is drawn (`apps/pdf/tests/engine/compress.test.ts`).
- **Signed PDFs**: the assistant and the command line refuse to redact one. In the app Apply
  redactions goes on: its dialog says that signatures become invalid, and the person decides.
- **Tests** (`apps/pdf/tests/engine/redaction-scrub.test.ts`): `redaction drops the thumbnail
and alternate text of a redacted page and keeps the others`, `redaction scrubs every page a
removed field's widgets were on`, `a batch that redacts and then copies a page keeps no
thumbnail of it`, `redaction drops hybrid XFA data`, `a redaction names every place that still
holds the text`, `a redaction names the plain XMP metadata that holds the text` (and the
  compressed), `a redaction names the attached files it could not search`, `an attachment without a file does not stop a redaction`, `rasterizing keeps
unrelated annotations and honours the crop box origin`, `an area outside the crop box is
refused`, `remove metadata drops the XMP and rewrites a signed PDF so no revision keeps the
old Info`, `remove metadata drops the XMP streams of the
document, its pages and pictures`; (`apps/pdf/tests/engine/text-places.test.ts`): a table of
  every place and encoding, and `a word hidden in any place, encoding and object stream is found,
or its place is named`; (`apps/pdf/tests/app/redaction-gone.test.ts`): `a redacted word is gone
from the saved file, or its place is named`; (`apps/pdf/tests/app/redaction-remainder.test.ts`): `nothing under a mark
is left, whatever it touches, and no other page changes`, for every kind of content, alone and in forms, shared and
  not, protected and with an older revision; (`apps/pdf/tests/engine/redaction-shared.test.ts`): `a redaction
changes nothing on another page`, for each thing pages can share; (`apps/pdf/tests/engine/redaction-picture.test.ts`): the
  picture of a page (rotation, crop box, links); (`apps/pdf/tests/engine/redaction-letters.test.ts`): the words found under a mark;
  (`apps/pdf/tests/engine/redaction-scan.test.ts`): `a phrase on a scan is refused` and `an area on a scan covers
exactly the area and leaves no hidden text`, for every kind of layer, and `is not a scan, and takes several phrases at once`; command line
  (`apps/pdf/tests/app/pdf-headless-redact.test.ts`): `pdf apply refuses metadata removal on a
signed source`, `pdf apply refuses an area outside the visible page`; assistant
  (`apps/pdf/tests/app/pdf-agent-redaction-area.test.ts`): `PDF agent refuses metadata removal
on a signed source`, `PDF agent refuses an area outside the visible page`.

### PDF ribbon and adding pages (owner decisions, 2026-11-02)

**Tabs**, in this order: Home, Pages, Convert, Edit, Review, Forms, Protect. There is no
New tab (File › New and Home's card make a new PDF). Pages was "Page Layout" (id
`pages`, `tab-pages`). Edit is always shown, like the others: choosing it starts editing
text and images (as Home › Edit does); choosing a tool
outside it (Hand, Select, Highlight…) ends editing as before. Tabs that do not fit the
strip go, from the end, into a "…" button at the strip's end whose menu lists them; the
current tab always stays in the strip (it takes the last visible place). The "…" button is
never cut off: where the current tab and "…" alone are wider than the strip (German at
320 px, after the Save, Undo and Redo group took its room), the current tab's label is cut
with an ellipsis and keeps its full name as its tooltip and accessible name (E2E
`e2e/web/pdf-mobile.spec.ts`: `PDF phone tabs and command groups remain reachable before
and after resize`). The model is `fitTabs` (`apps/pdf/src/app/components/ribbon/ribbon-layout.ts`).

**Panel.** The command panel has one fixed height and never scrolls vertically. Every
large button is 64 px wide; its label wraps to at most two lines and is cut with an
ellipsis after that, and its tooltip and accessible name carry the full label. When the
groups do not fit the panel's width, groups collapse from the last one back: a collapsed
group is one 64 px button with the group's icon and name that opens its commands in a
menu panel (`collapseGroups` in the same module). Only when every group is collapsed and
they still do not fit does the panel scroll sideways.

**Home** holds the most common actions:

| Group       | Commands                                                                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse      | Hand, Select, Zoom (one menu: Zoom in, Zoom out, Fit width, Fit page, Actual size, then the zoom steps), Search (was "Find": the search bar) |
| Pages       | Insert (the Add files dialog), Rotate (menu), Delete                                                                                         |
| Create      | Combine files (the Add files dialog making a new PDF)                                                                                        |
| Export      | Compress, To Word                                                                                                                            |
| Edit        | Edit (opens the Edit tab and starts editing, exactly as choosing that tab does)                                                              |
| Markup      | Highlight, Comment (a comment pinned to the page; was "Note"), Pen (freehand drawing)                                                        |
| Fill & sign | Fill (the first form field when the PDF has fields, else a text box to type on the page), Sign (the quick signature)                         |

The groups come in this order (owner decision, 2026-11-02); there is no separate Search
group. Type Text is not on Home (it is on the Edit tab). Facing pages and night
display move to the status bar, next to zoom; the status bar also has previous page,
the page number field and next page.

**Pages** groups: Add & remove (Insert, Delete, Extract, Replace), Adjust (Rotate, Crop,
Split, Reverse), Layout (Page size, N-up, Split into grid), Decorate (Header & footer,
Bates numbering, Page numbers, Watermark, Background), Navigation (Bookmarks, Links,
Attachments), Optimize (Compress, Batch). **Convert** keeps only PDF to other formats
(Word, Excel, PowerPoint, Images, Text), OCR and Extract (images, text); making a PDF
from other files is the Add files dialog.

**Dialogs that change or export the document** close once the work is done. When it fails (the
error dialog says why), is refused because another operation runs, or its save is cancelled, the
dialog stays open with what the user entered, so a mistyped owner password (which the error
dialog names as the reason) or range is one correction away. Closed while the work runs, it
ends without closing a dialog opened since (`whileMounted`, `@gladoffice/ui/while-mounted`); Watermark, Header & footer and Page numbers
abort their work instead (`decorationOperation`), and Create ID then opens no Sign dialog either.
Insert, Delete, Replace, Rotate and Reverse are off in a PDF whose permissions allow neither changing
it nor assembling its pages (that permission is for exactly these: turning, adding, deleting and
moving pages; protection of revision 2 has no such permission); Crop, Page size, Header & footer,
Bates numbering, Page numbers, Watermark and Background in one that forbids changing it, even where
it allows assembling; Extract and Split in one that forbids copying. The assistant, the command line
and MCP follow the same rule (`assemble` in `PdfAgentPermissions`): an assemble-only PDF takes their
page ops, `pdf_pages_resize` and `pdf_pages_crop` excepted. Home's Insert, Rotate and Delete, the Pages
panel's menu (Insert blank page and Duplicate too), its "+" and dragging of thumbnails, Extract's
"Delete the pages" option and command search follow the condition of assembling (`documentAllows`); files
dropped between thumbnails there are refused with a message before any is converted (`PDF Insert
refuses a document that forbids changes, before any file is converted, and Create still works`,
`apps/pdf/tests/app/add-files-build.test.ts`):
`PDF page buttons are off where the permissions of the document forbid their work`
(`apps/pdf/tests/app/ribbon.test.ts`), `PDF Pages panel menu rows are off only where the
document forbids their work` (`apps/pdf/tests/app/cov-pages-panel-menu.test.ts`), `PDF that allows only
assembling pages can turn, add, delete, replace and move them, and nothing else`
(`apps/pdf/tests/app/page-tools-actions.test.ts`). Print, OCR, Extract images and To images close first: a progress overlay
follows them. Acceptance: `PDF <name> dialog stays open when its work is refused and closes once
it is done` and `PDF <name> dialog closed while its work runs
leaves the dialog opened since` (one per dialog), `PDF Extract pages dialog stays open when the save is cancelled, and
its pages stay`, `PDF Remove security dialog stays open for another try after a wrong owner
password` (`apps/pdf/tests/app/dialog-keeps-input.test.ts`).

**Extract images** (Convert › Extract) opens a dialog like Extract text: the pages (All
(N), Current page, Selected when pages are selected, Range), then Skip tiny images (on
by default: images under 64 px on both sides, such as icons and decorations), Keep only
one of identical images (on by default: the same content, by hash, is saved once) and the
format (Keep original, the default: JPEGs as they are, other images as PNG; or Convert
all to PNG). The result is as before: one image is saved as itself, several as a ZIP.
The filtering is in the engine (`extractImages(doc, pages, onProgress, options)`).

**Select picks images too** (owner decision, 2026-11-02). With the Select tool and not
editing, a click on an image where there is no text chooses that image and outlines its
bounds (the engine's `imagePlacements`, topmost image first); it is never moved or
changed (that stays in Edit). Its context menu has Copy image (PNG on the clipboard) and
Save image as… (its own format); Ctrl/⌘+C copies it as PNG. A press on the menu belongs
to the menu, never to the page under it: an item over empty paper does not clear the choice
before it runs (the cause of a Save image as… that did nothing, 2026-11-02). Save image as…
goes through the shell's export, so a picker that needs a fresh click after a slow
extraction gets the shell's "file is ready" prompt; a save that fails for any reason other
than the user closing the picker shows an error toast, never nothing (Extract images too).
Escape, a click elsewhere or any edit of the document clears it. Select's tooltip says "Select text and pictures to
copy".

**Cut while editing.** Ctrl/⌘+X removes only what reached the clipboard. A picture chosen on
its own is written there as PNG first, and stays, with an error toast, when that is refused;
beside chosen text, or with other pictures, it stays: the clipboard holds the text, or one
picture. A selection change during the clipboard write cancels the deletion
(`a delayed Cut leaves a newly selected run alone`,
`Ctrl+X never deletes text added to the selection during the picture write`).
Acceptance (`tests/app/cov-edit-text-keys.test.ts`): `Ctrl+X on a picture writes it
to the clipboard before it goes, and keeps it when refused`, `Ctrl+X on text and a picture
together cuts the text and keeps the picture`.

**Scanned PDFs.** When none of the first pages (up to five) has text and at least one
has a picture, a bar above the pages says the PDF looks scanned and offers Recognize
text (the OCR dialog). Its close button hides it for that document until it is opened
again. Where the bar is narrow (a phone with the Pages panel open), Recognize text wraps
below the message; it never covers the text and the message never breaks a word per line.

**Add files dialog** (`apps/pdf/src/app/add-files/`): one dialog for every way pages
come in. It takes any number of files of these kinds, mixed: PDF; pictures (PNG, JPEG,
GIF, BMP, WebP); Word (`docx`, `docm`, `doc`, `odt`, `rtf`); Excel (`xlsx`, `xlsm`,
`xls`, `ods`, `csv`); PowerPoint (`pptx`, `pptm`, `ppsx`, `ppt`, `odp`); HTML (`html`,
`htm`); Markdown (`md`, `markdown`); and blank pages (a count and a size: the current
page's size when inserting, A4 or Letter). Other files are listed as skipped, by name.

- Each entry shows a thumbnail (a PDF's first page, the picture itself, or the kind's
  icon), its name, kind and page count (unknown for files that are converted first),
  and a page range for anything that can have several pages ("1-3, 5"; empty is every
  page; a range outside a known page count is an error on that row). Entries reorder by
  dragging or with Alt+↑/↓ on the focused row, and each has Remove.
- Options show only for kinds in the list: pictures choose the page size (fit the
  picture, A4 or Letter) and a margin (mm, on A4/Letter); HTML and Markdown choose the
  paper (A4 or Letter).
- Empty, it shows the supported kinds with their icons and a drop zone. Files dragged
  anywhere onto the dialog are added.
- **Create** mode (Home › Create › Combine files) builds a new PDF from the list and
  opens it in a new tab through the shell's `openNew`; it never replaces the open
  document. The open document is the list's first entry, which can be removed. Its latest
  bytes already include unsaved comments (`PDF Add files Create includes an unsaved comment without rewriting the open document`).
  Combine starts with zero pages. Deleting a temporary page would force a second copy of
  the output to fill gaps in the cross-reference table. The editor transfers the finished
  bytes to the shell, and the new tab uses the bytes it receives directly.
  With the first file open, combining two annotated scans of 16 MiB each took PDFium from
  124 MiB down to 77 MiB with block reads. Two such scans totalling 638 MB (1,216 pages)
  took 1,245 MiB of WASM memory and peaked at 4,581 MiB for the Node process during cleanup.
- **Insert** mode (Pages › Insert, Home › Pages › Insert) adds the pages to the open
  document as one undoable edit, at the start, the end, or before or after page N
  (after the current page by default).
- A "+" between page thumbnails opens Insert mode at that place; files dropped between
  thumbnails are inserted there at once with the default options. Files dropped on
  Home's PDF card open a new PDF tab made from them (`EditorContext.sources`).
- A right-click on a page thumbnail (or on the panel's empty part) opens its menu, which
  stays open after the button is released. Where the browser opens a context menu on
  the press (Linux), the release would light-dismiss it at once, so the menu opens after
  the release; every PDF context menu opens through one helper (`ActionMenu`'s
  `openAtPointer`). Acceptance: `a real right-click on a page thumbnail keeps its menu
open` (`e2e/web/pdf-layout.spec.ts`).
- Conversion happens first, behind a busy bar with Cancel and "Converting name (2 of
  5)"; the document changes only once everything converted. A file that fails stops
  the whole action and says which file and why; nothing is added. PDFs use their pages;
  pictures go through `imagesToPdf`; HTML through the HTML converter; Markdown is made
  HTML (`marked`) and then converted the same way; Word, Excel and PowerPoint go to the
  shell's `EditorContext.convertToPdf`, which opens the file in its own editor, out of
  sight, in a frame inside the asking editor's frame, and returns that editor's PDF
  export (the same export as File › Export PDF). Each converter loads on first use, so
  the PDF editor's first download does not grow.
- A PDF whose permissions do not allow copying asks for a password in its row, as a
  locked one does, and is refused like any failing file, with the editor's own check
  (`assertCopyAllowed`, `src/engine/pdfium/security.ts`), unless its owner password is
  typed there. In Create mode the open document is that entry
  with its own security and password, never a copy saved without security, so its copy
  permission is checked the same way. The error dialog names the permission
  (`dialogs.error.copyNotAllowed`), here and wherever the check refuses a source (Insert
  pages from file, Replace pages), instead of the generic message.
- The dialog's list model (`add-files/model.ts`) holds the entries, their order,
  ranges, blank pages, the options and the insert position, without the DOM.

**Shell drops.** The shell's full-window drop overlay lets a drag through to an
element marked `data-file-drop` (in the shell page or the active editor's frame) and
does not open those files; the island runtime does not forward a drop that such an
element took.

- **Acceptance:**
  - `PDF add-files model mixes kinds, skips unsupported files and keeps the order` (unit)
  - `PDF add-files model reorders, removes and validates page ranges` (unit)
  - `Create takes the open document as it is, without writing it again` (unit)
  - `PDF add-files model adds blank pages with their size` (unit)
  - `PDF add-files model resolves insert positions` (unit)
  - `Combine reads the input files without keeping a second copy in PDFium` (unit)
  - `PDF add-files build keeps the list order, ranges and blank pages in a new PDF` (unit)
  - `PDF add-files build names the file that fails and sends Office files to the shell` (unit)
  - `PDF Add files dialog inserts blank pages and chosen file pages with undo` (unit)
  - `PDF add-files build refuses a PDF that does not allow copying, naming it, unless the owner password is given` (unit)
  - `PDF Insert refuses pages of a PDF that does not allow copying and leaves the document as it was` (unit)
  - `PDF Add files Create asks for the owner password of an open document that does not allow copying` (unit)
  - `PDF Add files Create takes the open document with its own security and password` (unit)
  - `PDF ribbon layout keeps the current tab and moves the rest into the overflow menu` (unit)
  - `PDF ribbon layout collapses groups from the end until they fit` (unit)
  - `PDF ribbon tabs are Home, Pages, Convert, Edit, Review, Forms and Protect` (unit)
  - `PDF Home groups are Browse with Search, Pages, Create, Export, Edit, Markup and Fill & sign` (unit)
  - `PDF Pages tab groups add, adjust and lay out pages` (unit)
  - `PDF Convert tab keeps only PDF to other formats, OCR and Extract` (unit)
  - `PDF creates a two-page PDF from two pictures in a new tab` (E2E)
  - `PDF inserts a Word document's pages after page 1` (E2E)
  - `PDF ribbon shows the label Attachments on one line` (E2E): a large button is 64 px wide, up to
    72 px for a longer word. The whole word counts: WebKit would take its hyphenated parts
  - `PDF ribbon has no vertical scrollbar at 1280, 1024 and 768 px` (E2E)
  - `PDF tabs that do not fit go into the overflow menu at 390 px` (E2E)
  - `PDF Edit tab is shown on open` (E2E)
  - `PDF Home Edit button opens the Edit tab and starts editing` (E2E)
  - `PDF extract images skips tiny images, keeps one of identical images and converts to PNG` (unit)
  - `PDF extract images reads only the chosen pages and objects` (unit)
  - `PDF image hit-test picks the topmost image under the point` (unit)
  - `PDF extracts images from the current page only` (E2E)
  - `PDF Select chooses an image and saves it with Save image as` (E2E)
  - `PDF Save image as saves a picture whose menu item lies over empty paper` (E2E)
  - `PDF action menu keeps its presses from the page under it` (unit)
  - `PDF Save image as shows an error toast when the save fails` (unit)
  - `PDF scanned document offers OCR in a bar that can be closed` (unit)
  - `PDF with text or without pictures shows no scanned bar` (unit)
  - `the scanned PDF bar wraps Recognize text below its message at phone width` (E2E, e2e/web/ui-consistency.spec.ts)
  - `shell converts an Office file to PDF in a hidden editor` (apps/web unit)
  - `shell drop overlay lets a drop reach a file drop zone` (apps/web unit)

### PDF status bar zoom group (owner request, 2026-11-09)

The PDF status bar's zoom controls are the artboard editors' zoom group (Status bar zoom
group, below), from the same shared component (`@gladoffice/ui/svelte/ZoomGroup.svelte`).
After the facing-pages and night display buttons the bar reads **Zoom out**, **the zoom
slider**, **Zoom in**, **the zoom percentage**, **Fit width** and
**Fit width & height**; there is no Present button and no zoom drop-down any more (the
Home › Zoom menu keeps its steps).

- **Zoom out / Zoom in**, and the slider's arrow keys, step through the PDF zoom steps
  (`ZOOM_STEPS`, 25 % to 800 %), as before.
- **The slider** runs from the PDF minimum (10 %) at the left end to 100 % at the centre
  tick and on to the PDF maximum (800 %) at the right end; Home and End go to 10 % and
  800 %. Everything else (snap to 100 %, `role="slider"`, the editable percentage clamped to
  10–800 %; no separate Reset to 100 % button) is as in the artboard editors.
- **Fit width** and **Fit width & height** set the zoom mode `fit-width` and `fit-page`;
  the button of the mode in force shows pressed (`aria-pressed`) and stays pressed while
  the window resizes; any other zoom (a step, the slider, a typed percent, 100 %) makes the
  mode custom and releases both.
- Tooltips are the PDF editor's ScreenTips (`data-tip`), with the shortcut in
  `data-tip-kbd` for the fits. Below `sm` the slider is hidden, as in the
  artboard editors; below 420 px Fit width is hidden too, the bar's gaps and side
  padding halve and the page counter is the compact "N / M" in every language (no "of"
  word; coordinator decision for the owner, 2026-11-21), so the bar still fits a 320 px window with page navigation, facing pages,
  night display and the Keyboard shortcuts button (editors.md, Keyboard shortcuts button;
  the hidden controls' shortcuts keep working).
- Zoom leaves fields alone and accepts AZERTY and keypad digits (`PDF zoom respects fields and digit positions`).
- **Shortcuts** are the artboard editors' (owner decision, 2026-11-09): Ctrl/⌘+0 fit width
  & height (it already was), Ctrl/⌘+Alt+0 fit width, Ctrl/⌘+Alt+1 100 %; the Alt ones match
  `e.code` (`Digit0`, `Digit1`). The PDF editor's former Ctrl/⌘+1 (actual size) is
  dropped, so 100 % has one shortcut in every editor and Ctrl/⌘+1 is left to the browser
  (its first tab), as in the artboard editors. Ctrl/⌘+0 with Alt no longer fits the page.
- **Facing pages** (owner decision, 2026-11-09) is disabled in a one-page PDF, its
  tooltip saying "Facing pages needs two pages or more".

- **Acceptance** (`apps/pdf/tests/app/pdf-status-zoom.test.ts`, unit):
  - `PDF status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height`
  - `PDF zoom slider runs from 10 % to 800 % with 100 % at the centre`
  - `PDF zoom out and zoom in step through the zoom steps`
  - `PDF zoom percentage is edited in place and clamped to 800 %`
  - `PDF fit buttons set the zoom mode and show pressed while it holds`
  - `PDF fit tooltips show their shortcuts`
  - `PDF facing pages is disabled for a one-page PDF with a tooltip`
  - `below 420 px the page counter reads N / M in every language`
  - (`apps/pdf/tests/app/pdf-keyboard-routing.test.ts`) `PDF Ctrl+0 fits width and height,
Ctrl+Alt+0 fits the width and Ctrl+Alt+1 zooms to 100 %, by key code`
  - E2E (`e2e/web/pdf-reading.spec.ts`, `pdf-open.spec.ts`, `pdf-mobile.spec.ts`) use the
    percentage instead of the old drop-down.

### Undo

Undo takes back the last 20 operations on the document (pages, comments, forms, decorations,
protection). Each step holds the whole file from before it, so the oldest is dropped without a
message, and the help page names the number. In edit mode the text editor has its own history of 200
steps, which Undo uses first; the next operation turns those edits into one of the 20.
Acceptance: `keeps the last 20 steps and drops the oldest` (`apps/pdf/tests/app/history.test.ts`).

### Keys in fields (2026-11-20)

PDF's single-key shortcuts and page keys stay inert where the user types: the shared
`isEditableTarget` (`@gladoffice/ui/editable-target`: an input, a text area, a select or
editable content, a text node counting as its parent, a `contenteditable="false"` island not)
and, PDF's own addition, the ARIA text and value widgets (`role` `textbox`, `combobox`,
`slider`, `spinbutton`, such as the zoom slider). PDF keeps no copy of the shared check.
Acceptance (`apps/pdf/tests/app/pdf-navigation.test.ts`): `PDF keys stay inert in fields
and ARIA text and value widgets`.

### Docs and Sheets status bar icons and zoom group (owner request, 2026-11-09)

- **View icons.** The view switchers left of the zoom group are drawn like the artboard
  editors' status bar icons, the same in both editors: lucide icons at 14 px (stroke 2) in
  28 × 28 px buttons with a rounded hover background, 2 px apart; the view in force shows
  pressed (the accent on its soft background). The bar is 32 px tall on a wide window.
  Docs: Print Layout (FileText), Web Layout (Globe), Outline (ListTree), Read Mode
  (BookOpen). Sheets: Normal (Grid3x3), Page Break Preview (PanelTopBottomDashed). What
  each does, its name, tooltip and pressed or checked state stay as they were.
- **Zoom group.** Both editors use the shared `@gladoffice/ui/svelte/ZoomGroup.svelte` (Status
  bar zoom group, below) in place of their −, range input, + and percentage button, with
  their own limits and steps: Docs 10–500 %, ten points per Zoom out / Zoom in; Sheets
  10–400 %, ten points per step. The slider puts 100 % at its centre tick; the percentage is
  edited in place (clamped); the Zoom dialog stays on the View tab (Sheets: the last
  choice of View › Zoom, "Custom…", after the presets; test `the View tab Zoom menu ends
with Custom… which opens the Zoom dialog`). Docs reads Zoom out,
  slider, Zoom in, percentage, **Fit width** (fit the page width, as View › Page Width) and
  **Fit width & height** (one whole page, as View › One Page). Sheets reads Zoom out, slider,
  Zoom in and the percentage only, with no fit buttons (owner decision): the fits are
  optional props of the component and a group without them shows none.
  Below 640 px the slider is hidden in both, as in the artboard and PDF editors, so Docs'
  phone row (views, Zoom out, Zoom in, percentage, both fits) fits a 320 px window.
- **Shortcuts.** Sheets: Ctrl/⌘+Alt+1 zooms to 100 % (by key code `Digit1`), not while
  editing a cell or typing in a field; Ctrl/⌘+0 stays Excel's Hide Columns. Docs keeps its
  shortcuts for now, as each of the shared ones is taken (reported to the owner,
  2026-11-09): Ctrl/⌘+0 is Zoom to 100 %, Ctrl/⌘+Alt+0 the Normal style and Ctrl/⌘+Alt+1
  Heading 1 (Word's), so Docs' fit tooltips show no shortcut.
- **Status bar checklist (Sheets).** The statistics checklist (Average, Count, Numerical
  Count, Min, Max, Sum) opens only from a right-click, the context-menu key or Shift+F10
  on the status bar itself (ours, or Univer's statistics strip right of the sheet tabs),
  never from a cell or anything else in the grid (Univer's grid area is a
  `section[data-range-selector]` too, so the footer is the one with no canvas). It closes
  on a press outside it (pointer, captured before the grid can cancel it), Escape or any
  other context menu; Escape gives focus back where it was. Its choices still set the
  aggregates shown and their stored setting.
- **Acceptance:**
  - (`apps/docs/tests/svelte-status-bar.test.ts`) `Docs status bar view icons are lucide icons in 28 px buttons with the pressed view`,
    `Docs status bar zoom group reads zoom out, slider, zoom in, percentage, fit width, fit width & height`,
    `Docs status bar zoom steps ten points and the percentage is edited in place within 10–500 %`,
    `Docs status bar fit buttons fit the page width and the whole page`
  - (`apps/sheets/tests/chrome-a11y.test.ts`) `Sheets status bar view icons are lucide icons in 28 px buttons with the checked view`,
    `Sheets status bar zoom group reads zoom out, slider, zoom in, percentage and no fits`,
    `the zoom slider is named and reads its value as a percentage in the app language`,
    `the status bar checklist opens only from the status bar and closes on an outside click`
  - (`apps/sheets/tests/global-shortcuts.test.ts`) `Ctrl+Alt+1 zooms to 100 %, matched by key code`
  - (`apps/sheets/tests/sheet-context-menu.test.ts`) `a cell right-click never opens the status bar checklist`
