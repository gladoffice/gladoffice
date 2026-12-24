<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs password-encrypted Word files

Word can encrypt a document with a password to open. The file is then not a ZIP
package but an OLE compound file (CFB) holding an `EncryptionInfo` stream, an
`EncryptedPackage` stream (the encrypted ZIP) and a `\x06DataSpaces` storage
(MS-OFFCRYPTO). Docs opens and saves such files in the browser, with WebCrypto for
AES and HMAC and `@noble/hashes` for the iterated password hash (100 000 chained
SHA-512 rounds are too slow as awaited WebCrypto calls), run in slices so that the
window answers meanwhile (quality.md, Long tasks yield). Nothing leaves the browser.

## Opening

A docx, docm, dotx or dotm file whose bytes start with the CFB signature and that
has an `EncryptedPackage` stream is encrypted. Docs asks for its password in a
dialog (title, the file name, one password field with show/hide, OK and Cancel)
over the editor area, before anything else reads the file, and keeps the dialog in
front of the shell's loading screen. The dialog follows live language changes.

- **Agile encryption** (Word 2010 and later, LibreOffice): the password key is
  derived once (salt, UTF-16LE password, spin count from the file; SHA-1, SHA-256,
  SHA-384 or SHA-512; AES-128, AES-192 or AES-256 in CBC). The verifier hash checks
  the password, then the intermediate key decrypts the package in 4096-byte
  segments. The `dataIntegrity` HMAC is checked; a mismatch is a damaged file.
- **Standard encryption** (Word 2007): SHA-1 with 50 000 rounds, AES-128/192/256
  in ECB, verified by the encrypted verifier.
- A wrong password shows "The password is incorrect. Try again." in the dialog,
  keeps the dialog open and clears nothing else; the user can retry at once.
- Cancel rejects the open with `appDocsPasswordCancelled`; the shell shows the tab's
  failure panel, without a bug report, as for a file no password opens (quality.md, Bug
  reports).
- Other schemes (extensible encryption, RC4, certificate-only key encryptors,
  `.doc` files that are CFB without an `EncryptedPackage`) are refused with
  `appDocsEncryptionUnsupported` before any dialog. A decrypted package that is not
  a Word package fails like any other damaged file (`appDocsInvalidPackage`).

The decrypted package then opens exactly as an unencrypted one (format check, macro
detection, parse). The password itself is never stored: the editor keeps only the
derived intermediate key and the source's key encryptor in memory, for the life of
the tab. The CFB reader (`cfb`) and the hash code load only when an encrypted file
is opened. `cfb` makes each stream number by number, which held the page for 1.6 to 2 s at
40 MB, so `docx-crypto` follows the package's sectors itself and gives `cfb` the file with
those sectors empty; a package under 4096 bytes and a file it cannot follow go to `cfb` whole.
The segments, on opening and on saving, give the page back every 64.

## Saving

The saved file keeps its password, as in Word:

- An untouched document saves its original encrypted bytes exactly.
- Every other capture of the current format, including Save As to the same format
  and the shell's background recovery captures, is the serialized package encrypted
  with agile encryption under the same password. The source's password key
  encryptor (salt, spin count, verifier and encrypted key) is reused unchanged, so no
  password hash runs on save; the package gets a fresh `keyData` salt and a new
  `dataIntegrity` HMAC. Every other stream and storage of the source compound file
  (`\x06DataSpaces`, summary information) is copied unchanged; the `cfb` writer
  adds its own 4-byte `\x01Sh33tJ5` marker stream, which readers ignore. `cfb` lays the
  file out and writes the other streams; the package is copied into its place, as `cfb`
  writes byte by byte and held the page for seconds at 40 MB.
- A standard-encrypted source is saved with agile encryption (what Word 2013 and
  later do): opening it also derives a new agile key encryptor (AES-256, SHA-512,
  100 000 rounds) from the password, which the editor keeps instead of the password.
- Save As to another Word format (docx, docm, dotx, dotm) is encrypted the same way.
- Save As to doc, odt, rtf, txt, md or html writes an unencrypted file. The Save As
  capture carries the notice `appDocsSavedWithoutPassword` so the user knows the
  new file has no password.
- Changing or removing the password to open is not offered (the Protect Document
  fields were dropped, owner decision 2026-10-12). Saving in another format, then
  back as docx, removes it.

## Sheets and Slides

An encrypted workbook or presentation is the same container, so it opens and saves with the
same code and the same dialog. The editor frame (`apps/web/src/editor-runtime.ts`) asks
through `apps/docs/src/web/protected-file.ts` before Sheets or Slides mounts, and the editor
then opens the package inside, knowing nothing of the password. The prompt, the wrong
password, Cancel, the untouched file's exact bytes (from Save As in the file's own format too)
and the encrypted saves and recovery captures are as in Docs. Any Excel or PowerPoint package type keeps the password; another
format (`.ods`, `.gladsheet`, `.csv`, …) is written without it, with a notice that says so.
Exports follow the same rule, from the Export dialog (Slides' PowerPoint) and from an outside
AI's `document_export`: an Office package is encrypted again, a PDF or a picture is not and
says so.

Only a file named as an Office package is taken for a protected one: a `.msg` with a protected
attachment or an `.xls` that embeds one holds the same stream name and opens as ever. A
workbook under Excel's own password (`VelvetSweatshop`: Excel opens it without asking) opens
without asking here too, is saved under it again, and no notice speaks
of a password that nobody set. `docx-crypto` alone knows that password (`unaskedPassword`,
`openUnasked`). A file that no password opens (rights management, an unknown
encryption) is refused before any prompt, in Docs too, and the prompt forgets the password as
it closes. Inspect document on a protected file says that the file is protected with a password; a
workbook under Excel's own is inspected, and Remove writes it under that password again
(`apps/web/tests/components/hidden-data-dialog.test.ts`).

A protected `.xltx`, `.xltm`, `.potx`, `.potm` or `.ppsm` asks for its password and opens as a new
document, as an unprotected one does (a `.dotx` opens in Docs as the template it is, with or
without a password). The shell names the new document without seeing its content, so a `.potm`
or `.ppsm` without macros becomes a `.pptm`, not a `.pptx`; the editor frame makes the package
inside a document by its content type (`asDocument`, `apps/web/src/templates.ts`). Its saves keep
the password, the first one also when nothing was edited.

Nobody sees a hidden editor (Batch convert, Office files to PDF), so there every encrypted
file, a Word one too, fails at once and says that it is protected with a password; a workbook
under Excel's own password is converted as any other.

## Old formats

A `.doc`, `.xls` or `.ppt` with a password goes to LibreOffice, which cannot open it here.
The file then says "This file is protected with a password. Save it without the password in
Office first, then open it here." `needsPassword` (`@gladoffice/platform/compound-file`)
reads it from the FilePass record after an xls's BOF, a doc's `fEncrypted` and the
encrypted headerToken of a ppt's CurrentUserAtom. It is asked only once the conversion has
failed: Excel writes FilePass with a built-in password for some workbooks that open without
asking, and LibreOffice opens those. The words of this section and the last are
`@gladoffice/ui/open-errors`, one lazy dictionary.

## CLI and MCP

The code is store-free in `@gladoffice/docs-core/docx-crypto`; the Docs app and the CLI
both call it. Every command that reads a Word, Excel or PowerPoint file takes `--password <pw>`
for an encrypted one: `docs read|apply|check`, `sheet read|apply|check`,
`slides read|apply|audit|replace`, `info`, `convert`, `export`, `render`, `merge`, `inspect`
and `clean` (the MCP tools of the same names take `password`), as they do for a PDF. One
function opens the file for all of them (`officePackage`, `packages/cli/src/formats/docx-password.ts`):

- Without `--password` an encrypted file is refused (`missing_argument`, "pass
  --password <pw>"); a wrong password is `invalid_argument`; another scheme is
  `unsupported`, a damaged package or a file of another kind than its name says
  `invalid_file`. A file no password opens is `unsupported` without `--password` too.
- A workbook under Excel's own password opens without `--password`, as in the app, and with
  another one (a batch gives one password for all its files); an edit keeps it.
- An edit keeps the encryption, with `--out` too: the edited package is encrypted under the
  same password, as the app's save is. So are a `clean`ed file and every file `merge` fills
  from an encrypted template, with `--split` too. `--out` to a `.gladdoc` or `.gladsheet` writes it
  unencrypted.
- The password is in no result, error or audit log entry.
- The decrypted package stays in memory, the copies a conversion or a workbook edit makes on
  the way included; nothing decrypted is written to disk except the output asked for. A
  converted file has no password, and the result of `convert` (and of `export`, which runs it)
  says so: `detail.password_removed` and the warning `password_removed`, but not for Excel's own
  password. A `convert` refused for its password makes no folder.
- `export` without `--to` lists the formats of an encrypted file without its password, with
  `detail.encrypted` and `--password <pw>` in each command line; a wrong password is refused.
- The decrypted bytes belong to that one request: a concurrent MCP call on the same path reads the file as it is.
- Telling an encrypted Office file from an ordinary one reads the file's first 8 bytes; only an
  OLE compound file is read further.

Acceptance criteria:

- `docs read and apply open an encrypted docx with --password and keep it encrypted`
- `an encrypted docx without --password or with a wrong one is refused`
- `converts an encrypted docx with --password`
- `a decrypted input is held for its own request only, never for a concurrent one`
- `export --to md takes --password for an encrypted docx`
- `MCP docs_check takes password for an encrypted docx`
- `sheet read, check and apply open an encrypted xlsx with --password and keep it encrypted`
- `slides read, audit and apply open an encrypted pptx with --password and keep it encrypted`
- `info and convert read an encrypted xlsx, xlsm and pptx with --password`
- `render and convert --to pdf draw an encrypted xlsx and pptx, with no decrypted copy on disk`
- `an encrypted xlsx or pptx without --password, with a wrong one or named as the other is refused`
- `inspect and clean open an encrypted file with --password, and clean keeps it encrypted`
- `merge fills an encrypted docx, pptx and xlsx template, and each file it writes is encrypted`
- `a workbook under Excel's own password opens without --password and keeps it`
- `the commands that take a password never say it and leave no decrypted copy on disk`
- `a refused convert of an encrypted file makes no folder`
- `export without --to says the file is encrypted, and refuses a wrong password`
- `a file converted from an encrypted one says that it has no password`
- `MCP export, inspect, clean and merge take password`
- `telling an encrypted docx from a ZIP reads only the first 8 bytes of a ZIP`
- `cfb reads the compound file without the package, whose 40 MB it held the page for`,
  `gives the page back between the segments of a large package`,
  `reads a package in scattered sectors, and one whose chain is cut or a ring is damaged`,
  `reads and encrypts a Node Buffer, whose memory holds other bytes too`
  (`packages/docs-core/tests/docx-crypto.test.ts`)
- `decrypts an agile-encrypted docx made by msoffcrypto-tool`
- `hashes the password a step at a time: other tasks run meanwhile`
- `decrypts a standard-encrypted docx`
- `rejects a wrong password and accepts the right one afterwards`
- `refuses extensible encryption and CFB files without an encrypted package`
- `re-encrypts with the source key encryptor and a fresh package salt`
- `a standard-encrypted source re-encrypts as agile`
- `the HMAC of a re-encrypted package verifies`
- `writes the compound file as cfb does, whatever the size and place of the package`
- `keeps the other compound-file streams when re-encrypting`
- `Docs browser entry opens an encrypted docx after asking for its password`
- `Docs browser entry saves an edited encrypted docx with the same password`
- `Docs browser entry saves an untouched encrypted docx byte-identical`
- `Docs browser entry warns when Save As writes an encrypted document unencrypted`
- `Docs browser entry rejects the open when the password dialog is cancelled`
- `a protected workbook opens after its password, the wrong one asks again`,
  `a protected workbook keeps its password on save, and its bytes when untouched`,
  `cancelling the password leaves the workbook closed, with the reason`,
  `an export of a protected deck keeps the password, or says that its format has none`,
  `a workbook under Excel's own password opens without asking and keeps it`,
  `a file no password opens is refused before the prompt`
  (`apps/docs/tests/protected-file.test.ts`)
- `a file with a password fails with that reason instead of an unseen prompt`
  (`apps/web/tests/hidden-editor.test.ts`)
- `a workbook under Excel's own password opens unseen, as the package inside`
  (`apps/web/tests/hidden-editor.test.ts`),
  `a template under Excel's own password opens as any other` (`apps/web/tests/templates.test.ts`)
- `a template with a password becomes a new document still under it`,
  `a template's package is made a document's by its content type, any other left alone`
  (`apps/web/tests/templates.test.ts`),
  `a protected template opens as a document, and its first save is one under the password`
  (`apps/docs/tests/protected-file.test.ts`),
  `a protected xltx asks for its password and opens as a new workbook`
  (`e2e/web/protected-office-files.spec.ts`),
  `a document with a password says that it cannot be inspected`
  (`apps/web/tests/components/hidden-data-dialog.test.ts`),
  `an export tells what its format could not keep, once it is written`
  (`apps/web/tests/workspace-page-export.test.ts`)
- `only a file named as an Office package is a protected one`,
  `a FilePass record after the BOF of an xls needs a password`,
  `an encrypted doc and an encrypted ppt need a password`,
  `never calls an ordinary file protected` (`packages/platform/tests/needs-password.test.ts`)
- `a file with a password is named when the conversion fails, an ordinary one never`
  (`packages/office-convert/tests/refused.test.ts`)
- `a protected xlsx opens after its password and saves protected`,
  `a protected pptx opens after its password and saves protected`,
  `cancelling the password names the reason in the tab`,
  `an old file with a password says so` (`e2e/web/protected-office-files.spec.ts`)
- Chromium `an encrypted docx opens after its password and saves encrypted`

Fixtures are made by `packages/docs-core/tests/fixtures/encrypted/make-fixtures.py`, which
encrypts a docx with `msoffcrypto-tool` (agile) and writes a standard-encrypted copy
with its own short implementation that `msoffcrypto-tool` then decrypts as a check.
The script also decrypts Docs' own re-encrypted output when given one, as an
independent check of the encryptor. It runs in a virtual environment under
`~/.cache`, never in CI; the small fixtures are committed.
