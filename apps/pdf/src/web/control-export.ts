// SPDX-License-Identifier: Apache-2.0
/**
 * The workspace control's exports of a PDF (docs/spec/agent-rpc.md, Workspace control):
 * the Convert tab's Word, Excel and PowerPoint, its page images and text, each through
 * the same action as its button, the file handed back instead of saved.
 */
import {
  mimeTypeForName,
  type AgentCallOptions,
  type OfficeFile,
  type SaveFormat,
} from '@gladoffice/platform';
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface';
import { convertActions, type Deliver } from '@/app/convert/convertActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { useViewStore } from '@/app/stores/viewStore';

/** Convert › To Images' default resolution. */
const IMAGE_DPI = 150;

export const PDF_EXPORT_FORMATS: readonly SaveFormat[] = [
  { id: 'docx', extensions: ['docx'], mimeType: mimeTypeForName('a.docx'), notice: 'converter' },
  { id: 'xlsx', extensions: ['xlsx'], mimeType: mimeTypeForName('a.xlsx'), notice: 'converter' },
  { id: 'pptx', extensions: ['pptx'], mimeType: mimeTypeForName('a.pptx'), notice: 'converter' },
  // every page as a PNG in a ZIP; one PNG for a one-page document
  { id: 'images', extensions: ['zip', 'png'], mimeType: 'application/zip' },
  // the current page
  { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  { id: 'txt', extensions: ['txt'], mimeType: 'text/plain' },
];

export async function exportPdfAs(format: string, options?: AgentCallOptions): Promise<OfficeFile> {
  if (!PDF_EXPORT_FORMATS.some((entry) => entry.id === format))
    throw new AgentSurfaceError('unsupported', `A PDF does not export as ${format}.`);
  // the actions refuse to start under another operation's busy overlay
  if (useUiStore.getState().busy)
    throw new AgentSurfaceError('busy', 'The PDF editor is busy with another operation.');
  let file: OfficeFile | undefined;
  const deliver: Deliver = async (name, bytes) => {
    file = {
      id: crypto.randomUUID(),
      name,
      bytes: bytes.slice(),
      mimeType: /\.zip$/i.test(name) ? 'application/zip' : mimeTypeForName(name),
      lastModified: Date.now(),
    };
    return { ok: true, name };
  };
  // a long conversion reports each page, which keeps the control's request alive
  const onProgress = (done: number, total: number) => options?.onProgress?.({ done, total });
  if (format === 'docx' || format === 'xlsx' || format === 'pptx')
    await convertActions.toOffice(format, { deliver, onProgress });
  else if (format === 'images' || format === 'png') {
    const count = useDocumentStore.getState().pages.length;
    const pages =
      format === 'png'
        ? [Math.min(useViewStore.getState().currentPage, count - 1)]
        : Array.from({ length: count }, (_, index) => index);
    await convertActions.toImages({ format: 'png', dpi: IMAGE_DPI, pages, deliver, onProgress });
  } else await convertActions.toText(undefined, deliver);
  if (!file)
    throw new AgentSurfaceError(
      'stale',
      'The export did not finish: the PDF is still opening, changed meanwhile, does not allow copying its content, or the conversion failed.',
    );
  return file;
}
