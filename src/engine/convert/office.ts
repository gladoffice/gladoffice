/** Office ↔ PDF through the platform's LibreOffice bridge. */
import { PdfError } from '../errors';

export interface OfficeBridge {
  hasLibreOffice(): Promise<boolean>;
  convertWithLibreOffice(bytes: Uint8Array, from: string, to: string): Promise<Uint8Array>;
}

export const OFFICE_EXTENSIONS = ['doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'odp', 'html', 'htm', 'epub'] as const;
export type OfficeTarget = 'docx' | 'xlsx' | 'pptx';

export function extensionOf(name: string): string {
  return name.split('.').pop()?.toLowerCase() ?? '';
}

export async function officeToPdf(bridge: OfficeBridge, file: { name: string; bytes: Uint8Array }): Promise<Uint8Array> {
  const ext = extensionOf(file.name);
  if (!(OFFICE_EXTENSIONS as readonly string[]).includes(ext)) throw new PdfError('UNSUPPORTED', `Cannot convert .${ext} files`);
  if (!(await bridge.hasLibreOffice())) throw new PdfError('UNSUPPORTED', 'LibreOffice is not installed');
  return bridge.convertWithLibreOffice(file.bytes, ext, 'pdf');
}

export async function pdfToOffice(bridge: OfficeBridge, bytes: Uint8Array, target: OfficeTarget): Promise<Uint8Array> {
  if (!(await bridge.hasLibreOffice())) throw new PdfError('UNSUPPORTED', 'LibreOffice is not installed');
  return bridge.convertWithLibreOffice(bytes, 'pdf', target);
}
