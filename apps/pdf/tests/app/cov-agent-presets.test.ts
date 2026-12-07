// SPDX-License-Identifier: Apache-2.0
// The Key points, Process notes and Fill form presets: their trusted prompts, what they
// require, and a run with a stubbed model (docs/spec/pdf-agent.md, Presets).
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import { addDisplayedText } from '../engine/helpers/page-tools';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, createAnnotation } from '@/engine/pdfium/annots';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { createPdfAgentSurface } from '@/app/ai/agent-surface';
import {
  capturePdfTextSelection,
  requestPdfAgentAction,
  resolvePdfAgentPreset,
} from '@/app/ai/presets';
import { documentStore } from '@/app/stores/documentStore';
import {
  createAgentSession,
  type AgentSession,
} from '../../../../packages/ai-web/src/agent-session';
import { forgetConfiguration, setConfiguration } from '../../../../packages/ai-web/src/settings';

vi.mock('@gladoffice/agent-core', () => import('../../../../packages/agent-core/src/index'));
const store = vi.hoisted(() => ({
  get: vi.fn(async () => null),
  set: vi.fn(async () => undefined),
}));
vi.mock('@gladoffice/platform', () => ({ platform: { settings: store } }));
vi.mock('@/platform', () => ({
  PDF_FILTER: { name: 'PDF', extensions: ['pdf'] },
  getPlatform: vi.fn(() => {
    throw new Error('Unexpected file lifecycle');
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

/** A two-page PDF with text, a review note with a reply, and a form field. */
async function reviewPdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  try {
    addDisplayedText(doc, 0, 'Revenue grew by ten percent', 40, 100);
    addDisplayedText(doc, 1, 'Costs stayed flat', 40, 100);
    createAnnotation(doc, 0, {
      subtype: ANNOT.TEXT,
      name: 'review-note',
      contents: 'Source for the ten percent?',
      rect: { left: 300, bottom: 50, right: 320, top: 70 },
    });
    createField(doc, 1, {
      type: FIELD.TEXTFIELD,
      name: 'Approver',
      rect: { left: 50, bottom: 300, right: 250, top: 330 },
    });
    return doc.save();
  } finally {
    doc.dispose();
  }
}

type Step = { name: string; input: Record<string, unknown> }[];
/** Send `prompt` through the shared runtime; the stubbed model makes each step's calls, then answers. */
async function runPreset(
  presetId: string,
  steps: (() => Step)[],
  answer: string,
  selectionId?: string,
) {
  const requests: Record<string, unknown>[] = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    const step = steps[requests.length - 1] as (() => Step) | undefined;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: step
              ? {
                  content: '',
                  tool_calls: step().map((item, index) => ({
                    id: `call-${requests.length}-${index}`,
                    function: { name: item.name, arguments: JSON.stringify(item.input) },
                  })),
                }
              : { content: answer },
            finish_reason: step ? 'tool_calls' : 'stop',
          },
        ],
      }),
    );
  });
  agent = createAgentSession({ sessionId: `preset-${presetId}`, surface: surface!, fetch });
  const asked: unknown[] = [];
  const session = agent;
  session.subscribe((snapshot) => {
    const request = snapshot.confirm;
    if (!request || asked.includes(request.id)) return;
    asked.push(request.id);
    queueMicrotask(() => session.confirm(request.id, true));
  });
  await setConfiguration({
    provider: 'openai',
    model: 'mock',
    apiKey: 'PRESET_KEY_SENTINEL',
    remember: false,
    verified: true,
  });
  const preset = resolvePdfAgentPreset(presetId)!;
  const result = await agent.send({
    ...(selectionId ? { selectionId } : {}),
    text: preset.prompt,
  });
  expect(result.outcome, JSON.stringify(result)).toBe('finished');
  expect(fetch).toHaveBeenCalledTimes(steps.length + 1);
  const offered = (requests[0]!.tools as { function: { name: string } }[]).map(
    (tool) => tool.function.name,
  );
  return { result, requests, offered, asked, sent: JSON.stringify(requests) };
}

/** The tool results the runtime sent back to the model. */
const toolResults = (requests: Record<string, unknown>[]) =>
  (requests.at(-1)!.messages as { role: string; content: string }[])
    .filter((message) => message.role === 'tool')
    .map((message) => message.content);

it('the PDF Key points, Process notes and Fill form presets need no selection and send their trusted prompts', () => {
  const keyPoints = resolvePdfAgentPreset('pdf.key-points')!;
  expect(keyPoints).toMatchObject({ label: 'Key points', requiresSelection: false });
  expect(keyPoints.prompt).toBe(
    'List the key points in the captured selection, or the PDF if no selection was captured. Keep the PDF unchanged.',
  );
  const notes = resolvePdfAgentPreset('pdf.process-notes')!;
  expect(notes).toMatchObject({ label: 'Process notes', requiresSelection: false });
  expect(notes.prompt).toContain('review notes');
  expect(notes.prompt).toContain('Ask before applying document changes');
  const fill = resolvePdfAgentPreset('pdf.fill-form')!;
  expect(fill).toMatchObject({ label: 'Fill form', requiresSelection: false });
  expect(fill.prompt).toContain('never invent personal details');
  expect(fill.prompt).toContain('Never sign, save or export.');
  const requestAgent = vi.fn();
  const host = { requestAgent } as unknown as AgentHostPort;
  for (const presetId of ['pdf.key-points', 'pdf.process-notes', 'pdf.fill-form'])
    expect(
      requestPdfAgentAction({
        host,
        sessionId: 'presets',
        available: true,
        presetId,
        intent: 'send-preset',
      }),
    ).toEqual({ ok: true, value: undefined });
  expect(requestAgent.mock.calls.map(([request]) => request.presetId)).toEqual([
    'pdf.key-points',
    'pdf.process-notes',
    'pdf.fill-form',
  ]);
});

it('a PDF Key points run reads the pages and leaves the PDF unchanged', async () => {
  await documentStore.getState().openBytes({ name: 'review.pdf', bytes: await reviewPdf() });
  surface = createPdfAgentSurface();
  const before = documentStore.getState().file!.bytes.slice();
  const { result, requests, offered, sent } = await runPreset(
    'pdf.key-points',
    [() => [{ name: 'pdf_read_pages', input: { pages: [1, 2] } }]],
    '- Revenue grew\n- Costs stayed flat',
  );
  expect(sent).toContain('List the key points in the captured selection');
  expect(offered).toContain('pdf_read_pages');
  const [read] = toolResults(requests);
  expect(read).toContain('Revenue grew by ten percent');
  expect(read).toContain('Costs stayed flat');
  expect(result.changes).toHaveLength(0);
  expect(documentStore.getState().file!.bytes).toEqual(before);
  expect(documentStore.getState().dirty).toBe(false);
});

it('a PDF Key points run on a selection reads only the captured text', async () => {
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  surface = createPdfAgentSurface();
  const selected = capturePdfTextSelection(surface, documentStore.getState().doc!, {
    pageIndex: 0,
    start: 6,
    count: 8,
  });
  if (!selected.ok) throw new Error(selected.message);
  const { result, requests, offered, sent } = await runPreset(
    'pdf.key-points',
    [() => [{ name: 'pdf_read_selection', input: {} }]],
    '- One True',
    selected.value.selectionId,
  );
  expect(offered).toEqual(
    expect.arrayContaining(['pdf_read_selection', 'pdf_replace_selection', 'pdf_redact_selection']),
  );
  expect(offered).not.toContain('pdf_read_pages');
  expect(toolResults(requests)).toEqual([expect.stringContaining('One True')]);
  expect(sent).not.toContain('Hello One True Doc');
  expect(result.changes).toHaveLength(0);
  expect(documentStore.getState().dirty).toBe(false);
});

it('a PDF Process notes run lists the review notes and changes nothing without asking', async () => {
  await documentStore.getState().openBytes({ name: 'review.pdf', bytes: await reviewPdf() });
  surface = createPdfAgentSurface();
  const before = documentStore.getState().file!.bytes.slice();
  const { result, requests, offered, asked, sent } = await runPreset(
    'pdf.process-notes',
    [() => [{ name: 'pdf_notes_list', input: { pages: [1, 2] } }]],
    'Next action: ask the author for the source of the ten percent.',
  );
  expect(sent).toContain('Read the PDF review notes within the current scope');
  expect(offered).toEqual(expect.arrayContaining(['pdf_notes_list', 'pdf_notes_reply']));
  const notes = JSON.parse(toolResults(requests)[0]!);
  expect(notes.items).toEqual([
    expect.objectContaining({
      page: 1,
      name: 'review-note',
      contents: 'Source for the ten percent?',
    }),
  ]);
  expect(asked).toEqual([]);
  expect(result.changes).toHaveLength(0);
  expect(documentStore.getState().file!.bytes).toEqual(before);
});

it('a PDF Fill form run lists the fields and fills only the given value, undone with the run', async () => {
  await documentStore.getState().openBytes({ name: 'review.pdf', bytes: await reviewPdf() });
  surface = createPdfAgentSurface();
  const approver = () => readFields(documentStore.getState().doc!, 1)[0]!;
  const { result, requests, offered, sent } = await runPreset(
    'pdf.fill-form',
    [
      () => [{ name: 'pdf_fields_list', input: { pages: [1, 2] } }],
      () => [
        {
          name: 'pdf_fields_set',
          input: { page: 2, fieldIndex: approver().index, name: 'Approver', value: 'Ada' },
        },
      ],
    ],
    'Filled Approver with the name you gave.',
  );
  expect(sent).toContain('Inspect the editable form fields.');
  expect(offered).toEqual(expect.arrayContaining(['pdf_fields_list', 'pdf_fields_set']));
  expect(JSON.parse(toolResults(requests)[0]!).items).toEqual([
    expect.objectContaining({ page: 2, name: 'Approver', type: FIELD.TEXTFIELD }),
  ]);
  expect(approver().value).toBe('Ada');
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    expect(readFields(saved, 1)[0]!.value).toBe('Ada');
  } finally {
    saved.dispose();
  }
  expect(result.changes).toHaveLength(1);
  expect(await agent!.undo(result.runId)).toEqual({ ok: true, value: 'undone' });
  expect(approver().value).toBe('');
});
