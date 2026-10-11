// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { OfficeFile } from '@gladoffice/platform';
import { numberedPages } from '../engine/helpers/page-tools';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { createPdfSharedSurface } from '@/app/ai/shared-surface';
import { useDocumentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';

let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(() => {
  surface?.dispose();
  useDocumentStore.getState().close();
  vi.restoreAllMocks();
});

it.each(['pdf_pages_nup', 'pdf_pages_split_grid'])(
  'PDF output %s opens the derived PDF as a new unsaved tab and leaves the source unchanged',
  async (name) => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'source.pdf', bytes: await numberedPages(4) });
    const openOutput = vi.fn<(file: OfficeFile) => void>();
    surface = createPdfAgentSurface({ sessionId: 'pdf-output', openOutput });
    const shared = createPdfSharedSurface(surface, 'pdf-output');
    const before = useDocumentStore.getState().file!.bytes.slice();
    expect((await shared.beginRun({ runId: 'run', attachmentIds: [] })).ok).toBe(true);
    const reply = await shared.execute({
      runId: 'run',
      call: {
        id: 'tool',
        name,
        input:
          name === 'pdf_pages_nup'
            ? { perSheet: 2, direction: 'horizontal', separator: false }
            : { count: 2 },
      },
    });
    expect(reply).toMatchObject({ ok: true, value: { mutated: false } });
    expect(openOutput).toHaveBeenCalledOnce();
    const file = openOutput.mock.calls[0]![0];
    expect(file.mimeType).toBe('application/pdf');
    const derived = await PdfDocument.open(file.bytes);
    try {
      expect(derived.pageCount).toBeGreaterThan(0);
    } finally {
      derived.dispose();
    }
    expect(useDocumentStore.getState().file!.bytes).toEqual(before);
    await shared.endRun({ runId: 'run' });
    expect(await shared.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'gone' });
  },
);
