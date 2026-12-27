// SPDX-License-Identifier: Apache-2.0
/**
 * The workspace control's exports of a PDF (docs/spec/agent-rpc.md, Workspace control):
 * the Convert tab's Word, Excel and PowerPoint, its page images and text, each through
 * the same action as its button, the file handed back instead of saved. `jpeg` is
 * Convert › To Images › JPEG with Batch convert's `images` options (conversions.md 10.7).
 */
import { mimeTypeForName, type AgentCallOptions, type OfficeFile } from '@gladoffice/platform';
import { AgentSurfaceError } from '@gladoffice/platform/agent-surface';
import { exportSettingsFor, type ExportSettings } from '@gladoffice/platform/export-settings';
import { convertActions, type Deliver } from '@/app/convert/convertActions';
import { typedCommit, typedIn } from '@/app/document/turns';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { PDF_EXPORT_FORMATS } from './export-formats';

/** Convert › To Images' default resolution. */
const IMAGE_DPI = 150;

export async function exportPdfAs(
  format: string,
  options?: AgentCallOptions & { settings?: ExportSettings },
  conversion = false,
): Promise<OfficeFile> {
  if (!PDF_EXPORT_FORMATS.some((entry) => entry.id === format))
    throw new AgentSurfaceError('unsupported', `A PDF does not export as ${format}.`);
  // the actions refuse to start under another operation's busy overlay
  if ((typedCommit() && !(await typedIn())) || uiStore.getState().busy)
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
    const count = documentStore.getState().pages.length;
    const batchPng = conversion && format === 'png';
    const pages =
      format === 'png' && !batchPng
        ? [Math.min(viewStore.getState().currentPage, count - 1)]
        : Array.from({ length: count }, (_, index) => index);
    await convertActions.toImages({
      format: 'png',
      dpi: IMAGE_DPI,
      pages,
      deliver,
      onProgress,
      batchPng,
    });
  } else if (format === 'jpeg') {
    const { quality, scale } = exportSettingsFor('images', options?.settings);
    const count = documentStore.getState().pages.length;
    await convertActions.toImages({
      format: 'jpeg',
      dpi: 72 * scale!,
      quality: quality!,
      pages: Array.from({ length: count }, (_, index) => index),
      deliver,
      onProgress,
      zipSuffix: 'jpg',
      requireJpeg: true,
    });
  } else await convertActions.toText(undefined, deliver);
  if (!file)
    throw new AgentSurfaceError(
      'stale',
      'The export did not finish: the PDF is still opening, changed meanwhile, does not allow copying its content, or the conversion failed.',
    );
  return file;
}
