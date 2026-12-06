// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import { documentStore } from '@/app/stores/documentStore';
import {
  createAgentSession,
  type AgentSession,
} from '../../../../packages/ai-web/src/agent-session';
import { forgetConfiguration, setConfiguration } from '../../../../packages/ai-web/src/settings';
import { annotationActions } from '@/app/annotations/annotationActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { getPlatform } from '@/platform';

vi.mock('@gladoffice/agent-core', () => import('../../../../packages/agent-core/src/index'));
const store = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => undefined),
}));
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }));
vi.mock('@/platform', () => ({
  PDF_FILTER: { name: 'PDF', extensions: ['pdf'] },
  getPlatform: vi.fn(() => {
    throw new Error('Agent must not access file lifecycle');
  }),
}));
let agent: AgentSession | undefined;
let surface: ReturnType<typeof createPdfAgentSurface> | undefined;
afterEach(async () => {
  await agent?.dispose();
  surface?.dispose();
  agent = undefined;
  surface = undefined;
  documentStore.getState().close();
  await forgetConfiguration();
  vi.clearAllMocks();
});

it('PDF shared runtime uses a mocked provider with real guarded PDF mutations and no persistence', async () => {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Before',
    rect: { left: 10, bottom: 10, right: 150, top: 50 },
  });
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'source.pdf', bytes });
  const field = readFields(documentStore.getState().doc!, 0)[0]!;
  const requests: Record<string, unknown>[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const toolCalls =
      requests.length === 1
        ? [
            {
              id: 'rotate',
              function: {
                name: 'pdf_pages_rotate',
                arguments: JSON.stringify({ pages: [2], quarterTurns: 1 }),
              },
            },
            {
              id: 'field',
              function: {
                name: 'pdf_fields_set',
                arguments: JSON.stringify({
                  page: 1,
                  fieldIndex: field.index,
                  name: 'Name',
                  value: 'Ada',
                }),
              },
            },
            {
              id: 'note',
              function: {
                name: 'pdf_notes_add',
                arguments: JSON.stringify({
                  page: 1,
                  rect: { left: 200, bottom: 100, right: 220, top: 120 },
                  contents: 'Check this value',
                }),
              },
            },
          ]
        : [];
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: toolCalls.length ? '' : 'The requested PDF edits are complete.',
              ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
            },
            finish_reason: toolCalls.length ? 'tool_calls' : 'stop',
          },
        ],
      }),
    );
  });
  surface = createPdfAgentSurface();
  agent = createAgentSession({
    sessionId: 'pdf-runtime',
    surface: surface,
    fetch: fetchMock,
  });
  await agent.inspect();
  expect(fetchMock).not.toHaveBeenCalled();
  await setConfiguration({
    provider: 'openai',
    model: 'mock',
    apiKey: 'PROVIDER_KEY_SENTINEL',
    remember: false,
    verified: true,
  });
  expect(fetchMock).not.toHaveBeenCalled();
  const result = await agent.send({
    text: 'Rotate page two clockwise, fill Name with Ada, and add the review note.',
  });
  expect(result.outcome).toBe('finished');
  expect(result.changes).toHaveLength(3);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(getPlatform).not.toHaveBeenCalled();
  expect(JSON.stringify(result)).not.toContain('PROVIDER_KEY_SENTINEL');
  expect(JSON.stringify(agent.snapshot)).not.toContain('PROVIDER_KEY_SENTINEL');
  const reopened = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(reopened.pageInfo(1).rotation).toBe(1);
    expect(readFields(reopened, 0)[0]!.value).toBe('Ada');
    expect(
      readAnnotations(reopened, 0)
        .filter((note) => note.subtype === ANNOT.TEXT)
        .map((note) => note.contents),
    ).toEqual(['Check this value']);
  } finally {
    reopened.dispose();
  }
  await annotationActions.create(
    0,
    {
      subtype: ANNOT.TEXT,
      contents: 'Later manual work',
      rect: { left: 300, bottom: 100, right: 320, top: 120 },
    },
    false,
  );
  // Undo run waits until the later manual work is undone first.
  expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'not-latest' });
  expect(await undoDocumentOp()).toBe(true);
  expect(await agent.undo(result.runId)).toEqual({ ok: true, value: 'undone' });
  const afterUndo = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(afterUndo.pageInfo(1).rotation).toBe(0);
    expect(readFields(afterUndo, 0)[0]!.value).toBe('Before');
    expect(
      readAnnotations(afterUndo, 0)
        .filter((note) => note.subtype === ANNOT.TEXT)
        .map((note) => note.contents),
    ).toEqual([]);
  } finally {
    afterUndo.dispose();
  }
});
