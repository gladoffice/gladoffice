// SPDX-License-Identifier: Apache-2.0
/** Password protection and permissions. */
import { PdfError } from '../errors';
import type { PdfDocument } from './document';

/** Permission bits (PDF 1.7 table 22). */
export const PERMISSION = {
  PRINT: 1 << 2,
  MODIFY: 1 << 3,
  COPY: 1 << 4,
  ANNOTATE: 1 << 5,
  FILL_FORMS: 1 << 8,
  EXTRACT_ACCESSIBILITY: 1 << 9,
  ASSEMBLE: 1 << 10,
  PRINT_HIGH_QUALITY: 1 << 11,
} as const;
export const ALL_PERMISSIONS = 0xfffff0fc;

interface EncryptOptions {
  /** Password needed to open the document ('' = none). */
  userPassword: string;
  /** Password that unlocks permissions; defaults to the user password. */
  ownerPassword?: string;
  /** Allowed operations; defaults to everything. */
  permissions?: number;
}

interface Permissions {
  print: boolean;
  modify: boolean;
  copy: boolean;
  annotate: boolean;
  fillForms: boolean;
  extractAccessibility: boolean;
  assemble: boolean;
  printHighQuality: boolean;
  raw: number;
}

export function isEncrypted(doc: PdfDocument): boolean {
  return doc.m.EPDF_IsEncrypted(doc.handle);
}

export function isOwnerUnlocked(doc: PdfDocument): boolean {
  return doc.m.EPDF_IsOwnerUnlocked(doc.handle);
}

export function readPermissions(doc: PdfDocument): Permissions {
  const raw = doc.m.FPDF_GetDocPermissions(doc.handle) >>> 0;
  const has = (bit: number) => (raw & bit) !== 0;
  return {
    print: has(PERMISSION.PRINT),
    modify: has(PERMISSION.MODIFY),
    copy: has(PERMISSION.COPY),
    annotate: has(PERMISSION.ANNOTATE),
    fillForms: has(PERMISSION.FILL_FORMS),
    extractAccessibility: has(PERMISSION.EXTRACT_ACCESSIBILITY),
    assemble: has(PERMISSION.ASSEMBLE),
    printHighQuality: has(PERMISSION.PRINT_HIGH_QUALITY),
    raw,
  };
}

/** What the user may do: everything with the owner password, else the document's flags. */
export function userPermissions(doc: PdfDocument) {
  if (isOwnerUnlocked(doc))
    return { modify: true, copy: true, annotate: true, fillForms: true, assemble: true };
  const { modify, copy, annotate, fillForms, assemble } = readPermissions(doc);
  // whoever may change the document may assemble it; revision 2 leaves that bit set for everyone
  const mayAssemble = assemble && doc.m.FPDF_GetSecurityHandlerRevision(doc.handle) >= 3;
  return { modify, copy, annotate, fillForms, assemble: modify || mayAssemble };
}

/** Keeps the code callers already map ('UNSUPPORTED'); the editor recognises the class to say why. */
export class CopyNotAllowedError extends PdfError {
  constructor() {
    super(
      'UNSUPPORTED',
      "The PDF's permissions do not allow copying its content: the owner password is required",
    );
  }
}

/** Refuses a PDF whose content may not be copied out (its pages into another PDF, exports). */
export function assertCopyAllowed(doc: PdfDocument): void {
  if (!userPermissions(doc).copy) throw new CopyNotAllowedError();
}

export function canModifyDocument(doc: PdfDocument): boolean {
  return isOwnerUnlocked(doc) || readPermissions(doc).modify;
}

/** Mark the document for AES-256 encryption on the next (full) save. */
export function encryptDocument(doc: PdfDocument, opts: EncryptOptions): void {
  const owner = opts.ownerPassword || opts.userPassword;
  if (!opts.userPassword && !owner)
    throw new PdfError('INVALID_ARGUMENT', 'A password is required');
  const perms = (opts.permissions ?? ALL_PERMISSIONS) | 0xfffff000;
  if (!doc.m.EPDF_SetEncryption(doc.handle, opts.userPassword, owner, perms | 0)) {
    throw new PdfError('INTERNAL', 'EPDF_SetEncryption failed');
  }
  doc.rememberPassword(opts.userPassword);
}

/** Unlock owner permissions with the owner password (needed before removing security). */
export function unlockOwner(doc: PdfDocument, ownerPassword: string): boolean {
  const ok = doc.m.EPDF_UnlockOwnerPermissions(doc.handle, ownerPassword);
  if (ok) doc.rememberPassword(ownerPassword);
  return ok;
}

/** Mark the document for decryption on the next save. */
export function removeEncryption(doc: PdfDocument, ownerPassword?: string): void {
  if (!isEncrypted(doc)) return;
  if (!isOwnerUnlocked(doc)) {
    if (ownerPassword === undefined || !unlockOwner(doc, ownerPassword)) {
      throw new PdfError('WRONG_PASSWORD', 'The owner password is required to remove security');
    }
  }
  if (!doc.m.EPDF_RemoveEncryption(doc.handle))
    throw new PdfError('INTERNAL', 'EPDF_RemoveEncryption failed');
}
