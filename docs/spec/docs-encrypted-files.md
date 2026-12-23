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
  failure panel.
- Other schemes (extensible encryption, RC4, certificate-only key encryptors,
  `.doc` files that are CFB without an `EncryptedPackage`) are refused with
  `appDocsEncryptionUnsupported` before any dialog. A decrypted package that is not
  a Word package fails like any other damaged file (`appDocsInvalidPackage`).

The decrypted package then opens exactly as an unencrypted one (format check, macro
detection, parse). The password itself is never stored: the editor keeps only the
derived intermediate key and the source's key encryptor in memory, for the life of
the tab. The CFB reader (`cfb`) and the hash code load only when an encrypted file
is opened.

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
  adds its own 4-byte `\x01Sh33tJ5` marker stream, which readers ignore.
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

## CLI and MCP

The code is store-free in `@gladoffice/docs-core/docx-crypto`; the Docs app and the CLI
both call it. `docs read`, `docs apply`, `docs check`, `info`, `convert`, `export` and
`render` take `--password <pw>` for an encrypted .docx (the MCP tools `docs_read`,
`docs_apply`, `docs_check`, `info`, `convert` and `render` take `password`), as they do for a
PDF:

- Without `--password` an encrypted .docx is refused (`missing_argument`, "pass
  --password <pw>"); a wrong password is `invalid_argument`; another scheme is
  `unsupported`, a damaged package `invalid_file`. An .xlsx or .pptx with a password is still refused: save it without
  one in Office first.
- `docs apply` keeps the encryption: the edited package is encrypted under the same
  password, as the app's save is. `--out` to a `.gladdoc` writes it unencrypted.
- `convert` and `render` read the decrypted package in memory; nothing decrypted is
  written to disk except the output asked for, which has no password. The decrypted bytes
  belong to that one request: a concurrent MCP call on the same path reads the file as it is.
- Telling an encrypted .docx from an ordinary one reads the file's first 8 bytes; only an
  OLE compound file is read further.

Acceptance criteria:

- `docs read and apply open an encrypted docx with --password and keep it encrypted`
- `an encrypted docx without --password or with a wrong one is refused`
- `converts an encrypted docx with --password`
- `a decrypted input is held for its own request only, never for a concurrent one`
- `export --to md takes --password for an encrypted docx`
- `MCP docs_check takes password for an encrypted docx`
- `telling an encrypted docx from a ZIP reads only the first 8 bytes of a ZIP`
- `decrypts an agile-encrypted docx made by msoffcrypto-tool`
- `hashes the password a step at a time: other tasks run meanwhile`
- `decrypts a standard-encrypted docx`
- `rejects a wrong password and accepts the right one afterwards`
- `refuses extensible encryption and CFB files without an encrypted package`
- `re-encrypts with the source key encryptor and a fresh package salt`
- `a standard-encrypted source re-encrypts as agile`
- `the HMAC of a re-encrypted package verifies`
- `keeps the other compound-file streams when re-encrypting`
- `Docs browser entry opens an encrypted docx after asking for its password`
- `Docs browser entry saves an edited encrypted docx with the same password`
- `Docs browser entry saves an untouched encrypted docx byte-identical`
- `Docs browser entry warns when Save As writes an encrypted document unencrypted`
- `Docs browser entry rejects the open when the password dialog is cancelled`
- Chromium `an encrypted docx opens after its password and saves encrypted`

Fixtures are made by `packages/docs-core/tests/fixtures/encrypted/make-fixtures.py`, which
encrypts a docx with `msoffcrypto-tool` (agile) and writes a standard-encrypted copy
with its own short implementation that `msoffcrypto-tool` then decrypts as a check.
The script also decrypts Docs' own re-encrypted output when given one, as an
independent check of the encryptor. It runs in a virtual environment under
`~/.cache`, never in CI; the small fixtures are committed.
