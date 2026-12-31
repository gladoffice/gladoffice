// SPDX-License-Identifier: Apache-2.0
// A password-encrypted Office file in the CLI, read and saved with the Docs app's code
// (docs/spec/docs-encrypted-files.md, CLI and MCP).
import { isEncryptedPackage } from '@gladoffice/platform/magic'
import { flagString, type ParsedArgs } from '../args'
import { ensureDom } from '../dom'
import { extension, readInput, resolveInputPath, withHeldInput, type PathContext } from '../fs'
import { assertPackageWithinLimits, FAMILY } from '../limits'
import { CliError, EXIT } from '../result'
import { assertOfficeInput, isEncryptedFile, withOpen, type OfficeFamily } from '../sniff'

export interface OfficePackage {
  plain: Uint8Array
  /** For an encrypted source: the edited package encrypted under the same password. */
  encrypt?: (plain: Uint8Array) => Promise<Uint8Array>
  /** Encrypted under a password somebody set, not Excel's own. */
  asked?: boolean
}

/**
 * The package of the Office file at `abs`: an encrypted one decrypted with `password`, or with
 * Excel's own, which Excel asks nobody for.
 */
export async function officePackage(
  abs: string,
  password: string | undefined,
  family: OfficeFamily,
): Promise<OfficePackage> {
  const bytes = readInput(abs)
  if (!isEncryptedPackage(bytes)) return { plain: bytes }
  // the EncryptionInfo XML is read with the DOM's parser
  await ensureDom()
  const { decryptDocx, DocxCryptoError, unaskedPassword } =
    await import('@gladoffice/docs-core/docx-crypto')
  const own = unaskedPassword(`.${family}`)
  let asked = password !== own
  try {
    const { plain, encrypt } = await decryptDocx(bytes, password).catch((err: unknown) => {
      if (!own || !(err instanceof DocxCryptoError) || err.reason !== 'wrong-password') throw err
      asked = false
      return decryptDocx(bytes, own)
    })
    assertPackageWithinLimits(plain, family)
    assertOfficeInput(abs, extension(abs), family, { source: plain, size: plain.length })
    return {
      plain,
      asked,
      // a Buffer's own slice shares its memory, and the encryption reads past it
      encrypt: (edited) =>
        encrypt(new Uint8Array(edited.buffer, edited.byteOffset, edited.byteLength)),
    }
  } catch (err) {
    if (!(err instanceof DocxCryptoError)) throw err
    if (err.reason === 'wrong-password' && password === undefined)
      throw new CliError(EXIT.usage, `the .${family} is encrypted`, undefined, {
        reason: 'missing_argument',
        suggestion: 'pass --password <pw>',
      })
    throw err.reason === 'wrong-password'
      ? new CliError(EXIT.usage, `wrong password for this .${family}`, undefined, {
          reason: 'invalid_argument',
          suggestion: 'check the --password value',
        })
      : new CliError(EXIT.file, `not a readable encrypted .${family}: ${err.message}`, undefined, {
          reason: err.reason === 'damaged' ? 'invalid_file' : 'unsupported',
        })
  }
}

/**
 * `run` with an encrypted Office file at `abs` read decrypted, in memory; with `keep`, the
 * Office files it writes are encrypted under the same password. `run` hears whether somebody
 * set that password (`asked`). A workbook is read as `readableWorkbook` gives it.
 */
export async function withOfficePassword<T>(
  abs: string,
  password: string | undefined,
  run: (asked: boolean) => Promise<T>,
  { family = FAMILY[extension(abs)], keep = false }: { family?: OfficeFamily; keep?: boolean } = {},
): Promise<T> {
  if (!family) return run(false)
  if (!isEncryptedFile(abs)) {
    if (family !== 'xlsx' || !(await needsChange(abs))) return run(false)
    return withHeldInput(abs, await readableWorkbook(readInput(abs)), () => run(false))
  }
  const { plain, encrypt, asked = false } = await officePackage(abs, password, family)
  const read = family === 'xlsx' ? await readableWorkbook(plain) : plain
  return withHeldInput(abs, read, () => run(asked), keep ? encrypt : undefined)
}

/** Whether `readableWorkbook` changes the file, told without reading all of it. */
async function needsChange(abs: string): Promise<boolean> {
  const { partRenames, utf16Workbook } = await import('./xlsx-package')
  try {
    return !!(await withOpen(abs, partRenames)) || !!withOpen(abs, utf16Workbook)
  } catch {
    // a damaged or oversized package: the command that reads it says what is wrong
    return false
  }
}

async function readableWorkbook(bytes: Uint8Array): Promise<Uint8Array> {
  return (await import('./xlsx-package')).readableWorkbook(bytes)
}

/** withOfficePassword for a command whose first argument is the file. */
export const withInputPassword = <T>(
  args: ParsedArgs,
  ctx: PathContext,
  run: () => Promise<T>,
  options?: { keep?: boolean },
): Promise<T> =>
  withOfficePassword(
    resolveInputPath(args.positionals[0], ctx),
    flagString(args, 'password'),
    run,
    options,
  )
