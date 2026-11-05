// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF `render` tool (docs/spec/pdf-agent.md, Render): pages drawn by PDFium as the
 * view draws them, annotations and form fields included.
 */
import type { AgentImage, ToolExecution } from '@gladoffice/platform';
import {
  pixelsImage,
  renderPages,
  renderRatio,
  renderScale,
  renderTool,
} from '@gladoffice/platform/agent-render';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { renderPage } from '@/engine/pdfium/render';
import { PdfAgentFailure } from './page-executor';
import { pdfToolSummary } from './summaries';

export const PDF_RENDER = renderTool(
  'Picture of PDF pages as the viewer draws them (annotations and form fields included). pages lists one-based page numbers, up to 4 (default: the page in view).',
  {
    pages: {
      type: 'array',
      items: { type: 'integer', minimum: 1 },
      minItems: 1,
      maxItems: 4,
      uniqueItems: true,
      description: 'One-based page numbers (default: the page in view)',
    },
  },
);

export async function renderPdfPages(
  input: Record<string, unknown>,
  assertCurrent: () => void,
): Promise<ToolExecution> {
  const scale = renderScale(input);
  const { pages } = documentStore.getState();
  const current = Math.min(viewStore.getState().currentPage, pages.length - 1);
  const indexes = renderPages(input, pages.length, Math.max(0, current), 1);
  // text typed in edit mode lands first, as for pdf_read_pages
  assertCurrent();
  await currentDocumentBytes();
  assertCurrent();
  const { doc } = documentStore.getState();
  if (!doc) throw new PdfAgentFailure('stale', 'The PDF is unavailable');
  const images: AgentImage[] = [];
  const sizes: string[] = [];
  for (const index of indexes) {
    const info = doc.pageInfo(index);
    const bitmap = renderPage(doc, index, {
      scale: renderRatio(info.width, info.height, scale),
      annotations: true,
      forms: true,
    });
    images.push(await pixelsImage(bitmap.data, bitmap.width, bitmap.height));
    assertCurrent();
    sizes.push(
      `page ${index + 1}: ${Math.round(info.width)}×${Math.round(info.height)} pt drawn at ${bitmap.width}×${bitmap.height}`,
    );
  }
  return {
    output: `Rendered ${sizes.join('; ')}.`,
    summary: pdfToolSummary('render', { pages: indexes.map((index) => index + 1) }),
    images,
  };
}
