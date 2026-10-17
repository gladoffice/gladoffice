// SPDX-License-Identifier: Apache-2.0
// docs/spec/pdf-agent.md, Render. PDFium draws for real; the canvas encoder is stubbed
// (Node has no canvas) and records the bitmap it is given.
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { createPdfAgentSurface, type PdfAgentSurface } from '@/app/ai/agent-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { PdfDocument } from '@/engine/pdfium/document';

const bitmaps = vi.hoisted(() => [] as { width: number; height: number; ink: number }[]);
vi.mock('@gladoffice/platform/agent-render', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/agent-render')>()),
  pixelsImage: async (data: Uint8ClampedArray, width: number, height: number) => {
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 128) ink++;
    bitmaps.push({ width, height, ink });
    return { base64: 'QUJD', mime: 'image/png' };
  },
}));

let surface: PdfAgentSurface | undefined;
afterEach(() => {
  surface?.dispose();
  surface = undefined;
  useDocumentStore.getState().close();
  bitmaps.length = 0;
});

async function render(input: Record<string, unknown>) {
  const fixture = await PdfDocument.open(await makeFixture('two-pages'));
  addDisplayedText(fixture, 1, 'Page two', 40, 100);
  const bytes = fixture.save();
  fixture.dispose();
  await useDocumentStore.getState().openBytes({ name: 'source.pdf', bytes });
  surface = createPdfAgentSurface();
  const context = await surface.inspect({});
  expect(context.ok && context.value.manifest.tools.map((tool) => tool.name)).toContain('render');
  await surface.beginRun({ runId: 'r', attachmentIds: [] });
  return surface.execute({ runId: 'r', call: { id: 'c', name: 'render', input } });
}

it('PDF render draws the listed pages with PDFium at the default size', async () => {
  const reply = await render({ pages: [2] });
  expect(reply).toMatchObject({
    ok: true,
    value: { images: [{ base64: 'QUJD', mime: 'image/png' }], summary: 'Rendered page 2' },
  });
  expect(bitmaps).toHaveLength(1);
  const [page] = bitmaps;
  expect(Math.max(page!.width, page!.height)).toBe(1568);
  // the page's text is drawn
  expect(page!.ink).toBeGreaterThan(0);
  expect(reply.ok && reply.value.mutated).toBeFalsy();
  expect(useDocumentStore.getState().dirty).toBe(false);
});

it('PDF render defaults to the page in view and refuses pages outside the document', async () => {
  useViewStore.setState({ currentPage: 1 });
  const reply = await render({ scale: 0.5 });
  expect(reply).toMatchObject({ ok: true, value: { summary: 'Rendered page 2' } });
  expect(Math.max(bitmaps[0]!.width, bitmaps[0]!.height)).toBe(784);
  const outside = await surface!.execute({
    runId: 'r',
    call: { id: 'd', name: 'render', input: { pages: [3] } },
  });
  expect(outside).toMatchObject({
    ok: false,
    code: 'invalid',
    message: 'Page 3 does not exist; pages run from 1 to 2.',
  });
  useViewStore.setState({ currentPage: 0 });
});
