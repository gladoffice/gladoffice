// SPDX-License-Identifier: Apache-2.0
// Whether an Office package or an OpenDocument file is digitally signed, without the repair code
// (`@gladoffice/ooxml-repair/has-signature`): the shell asks it as a tab saves
// (docs/spec/conversions.md, 11, A signed file).
import { zipDirectory } from './zip'

/** the signature's parts: where Office writes them, and where .NET's packaging library does */
export const SIGNATURE_PART = /^(?:_xmlsignatures|package\/services\/digital-signature)\//i

/** where OpenDocument keeps a document's signatures (ODF 1.2, part 3, 3.5) */
const ODF_SIGNATURES = 'META-INF/documentsignatures.xml'

/** Whether a package holds a signature (read from the zip's directory, nothing inflated). */
export const hasSignature = (bytes: Uint8Array): boolean =>
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  [...zipDirectory(bytes).keys()].some(
    (name) => name === ODF_SIGNATURES || SIGNATURE_PART.test(name),
  )
