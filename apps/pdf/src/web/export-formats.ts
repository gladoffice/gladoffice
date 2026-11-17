// SPDX-License-Identifier: Apache-2.0
/**
 * The workspace control's exports of a PDF (docs/spec/agent-rpc.md, Workspace control), as
 * data: control-export.ts writes them, the conversion table lists them (conversions.md, 10.1).
 */
import { mimeTypeForName, type SaveFormat } from '@gladoffice/platform';

export const PDF_EXPORT_FORMATS: readonly SaveFormat[] = [
  { id: 'docx', extensions: ['docx'], mimeType: mimeTypeForName('a.docx'), notice: 'converter' },
  { id: 'xlsx', extensions: ['xlsx'], mimeType: mimeTypeForName('a.xlsx'), notice: 'converter' },
  { id: 'pptx', extensions: ['pptx'], mimeType: mimeTypeForName('a.pptx'), notice: 'converter' },
  // every page as a PNG in a ZIP; one PNG for a one-page document
  { id: 'images', extensions: ['zip', 'png'], mimeType: 'application/zip' },
  // Convert › To Images › JPEG: every page as a JPEG in one ZIP (conversions.md 10.7)
  { id: 'jpeg', extensions: ['jpg'], mimeType: 'application/zip' },
  // the current page
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'txt', extensions: ['txt'], mimeType: 'text/plain' },
];
