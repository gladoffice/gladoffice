// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Render, Rulers: the PDF render's rulers read in the points the
// rectangles of the PDF tools take. jsdom has no canvas, so the encoding is a stub.
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { withRulers } from '@gladoffice/platform/rulers';
import { renderPdfPages } from '@/app/ai/render-executor';
import { detachEditor } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { rotatePages, setCropBox } from '@/engine/pdfium/pages';
import { makeFixture } from '../engine/helpers/fixtures';

const sizes = vi.hoisted(() => [] as number[][]);
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<object>()),
  pixelsImage: async (_data: unknown, width: number, height: number) => {
    sizes.push([width, height]);
    return { base64: '', mime: 'image/png' };
  },
}));
vi.mock('@gladoffice/platform/rulers', async (original) => {
  const own = await original<typeof import('@gladoffice/platform/rulers')>();
  return { ...own, withRulers: vi.fn(own.withRulers) };
});

afterEach(() => {
  detachEditor();
  documentStore.getState().close();
  vi.mocked(withRulers).mockClear();
  sizes.length = 0;
});

it('PDF render draws rulers in native points on request, and none on a rotated page', async () => {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  setCropBox(doc, [0], { left: 30, bottom: 20, right: 180, top: 170 });
  rotatePages(doc, [1], 1);
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });

  await renderPdfPages({ pages: [1] }, () => {});
  expect(withRulers).not.toHaveBeenCalled();
  const result = await renderPdfPages({ pages: [1, 2], rulers: true, grid: true }, () => {});
  expect(withRulers).toHaveBeenCalledTimes(1);
  expect(vi.mocked(withRulers).mock.calls[0]![1]).toMatchObject({
    pageWidth: 150,
    pageHeight: 150,
    grid: true,
    bottomLeft: { x: 30, y: 20 },
  });
  // the bands take their room from the page, not from the picture's limit
  expect(Math.max(...sizes[1]!)).toBeLessThanOrEqual(Math.max(...sizes[0]!) + 1);
  expect(result.output).toMatch(/page 2: [^;]* without rulers, as the page is rotated/);
});
