// SPDX-License-Identifier: Apache-2.0
// A password-encrypted .docx in the CLI, read and saved with the Docs app's code
// (docs/spec/docs-encrypted-files.md, CLI and MCP).
import { isEncryptedPackage } from '@gladoffice/docs-core/encrypted-package'
import { ensureDom } from '../dom'
import { readInput, withHeldInput } from '../fs'
import { assertPackageWithinLimits } from '../limits'
import { CliError, EXIT } from '../result'
import { isEncryptedFile } from '../sniff'

export interface DocxPackage {
  docx: Uint8Array
  /** For an encrypted source: the edited package encrypted under the same password. */
  encrypt?: (plain: Uint8Array) => Promise<Uint8Array>
}

/** A .docx's package: an encrypted file decrypted with `password`, any other as it is. */
export async function docxPackage(
  bytes: Uint8Array,
  password: string | undefined,
): Promise<DocxPackage> {
  if (!isEncryptedPackage(bytes)) return { docx: bytes }
  if (password === undefined)
    throw new CliError(EXIT.usage, 'the .docx is encrypted', undefined, {
      reason: 'missing_argument',
      suggestion: 'pass --password <pw>',
    })
  // the EncryptionInfo XML is read with the DOM's parser
  await ensureDom()
  const { decryptDocx, DocxCryptoError } = await import('@gladoffice/docs-core/docx-crypto')
  try {
    const { plain, encrypt } = await decryptDocx(bytes, password)
    assertPackageWithinLimits(plain, 'docx')
    return { docx: plain, encrypt }
  } catch (err) {
    if (!(err instanceof DocxCryptoError)) throw err
    throw err.reason === 'wrong-password'
      ? new CliError(EXIT.usage, 'wrong password for this .docx', undefined, {
          reason: 'invalid_argument',
          suggestion: 'check the --password value',
        })
      : new CliError(EXIT.file, `not a readable encrypted .docx: ${err.message}`, undefined, {
          reason: err.reason === 'damaged' ? 'invalid_file' : 'unsupported',
        })
  }
}

/** `run` with an encrypted .docx at `abs` read decrypted, in memory (convert, render, info). */
export async function withDocxPassword<T>(
  abs: string,
  password: string | undefined,
  run: () => Promise<T>,
): Promise<T> {
  if (!isEncryptedFile(abs)) return run()
  return withHeldInput(abs, (await docxPackage(readInput(abs), password)).docx, run)
}
