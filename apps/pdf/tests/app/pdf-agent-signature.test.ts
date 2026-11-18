// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import type { AgentHostPort } from '@gladoffice/platform';
import type { PdfAgentSurface } from '@/app/ai/agent-surface';
import * as signaturePlacement from '@/app/forms/signature-placement';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { FIELD, readFields } from '@/engine/pdfium/forms';
import { call, openAgent, saved, send, textPdf } from './helpers/agent-ops';

// The browser decoder of the image picker; jsdom has no canvas.
vi.mock('@/engine/text/util/imagePicking', () => ({
  decodeImageForEmbed: vi.fn(async (file: File) => {
    if (file.size < 4) throw new Error('not a picture');
    return { decoded: { rgba: new Uint8Array(2 * 1 * 4).fill(40), width: 2, height: 1 } };
  }),
}));

let agent: PdfAgentSurface | undefined;
afterEach(() => {
  agent?.dispose();
  agent = undefined;
  documentStore.getState().close();
  vi.clearAllMocks();
});
const picture = (bytes = new Uint8Array(16)) =>
  vi.fn<NonNullable<AgentHostPort['readAttachment']>>(async (request) =>
    request.accept.includes('png')
      ? { ok: true, value: { name: 'signature.png', bytes } }
      : { ok: false, code: 'unsupported', message: 'not accepted' },
  );

it('PDF agent places an attached signature picture as a stamp in proportion', async () => {
  const readAttachment = picture();
  agent = await openAgent(await textPdf(), { readAttachment });
  const [placed, both, missing] = await send(
    agent,
    'run',
    [
      call('pdf_signature_place', {
        attachment: 0,
        page: 2,
        rect: { left: 100, bottom: 100, right: 300, top: 200 },
      }),
      call('pdf_signature_place', {
        attachment: 0,
        page: 2,
        rect: { left: 100, bottom: 100, right: 300, top: 200 },
        fieldIndex: 0,
        name: 'Signature1',
      }),
      call('pdf_signature_place', {
        attachment: 1,
        page: 1,
        rect: { left: 0, bottom: 0, right: 9, top: 9 },
      }),
    ],
    { attachmentIds: ['a'] },
  );
  expect(placed).toMatchObject({ ok: true, value: { mutated: true } });
  expect(both).toMatchObject({ ok: false, code: 'invalid' });
  expect(missing).toMatchObject({ ok: false, code: 'invalid' });
  const [stamp] = readAnnotations(documentStore.getState().doc!, 1);
  expect(stamp!.subtype).toBe(ANNOT.STAMP);
  // A 2:1 picture fills the 200 x 100 rectangle exactly.
  expect(stamp!.rect.right - stamp!.rect.left).toBeCloseTo(200, 0);
  expect(stamp!.rect.top - stamp!.rect.bottom).toBeCloseTo(100, 0);
  expect(await agent.undoRun({ runId: 'run' })).toEqual({ ok: true, value: 'undone' });
  expect(readAnnotations(documentStore.getState().doc!, 1)).toHaveLength(0);
});

it('PDF agent places a signature picture in an empty signature field', async () => {
  agent = await openAgent(await textPdf(), { readAttachment: picture() });
  const place = vi.spyOn(signaturePlacement, 'placeCapturedVisualSignature');
  await send(agent, 'field', [
    call('pdf_field_create', {
      page: 1,
      type: 'signature',
      rect: { left: 300, bottom: 100, right: 500, top: 150 },
      name: 'Approver',
    }),
  ]);
  const [field] = readFields(documentStore.getState().doc!, 0);
  expect(field).toMatchObject({ type: FIELD.SIGNATURE, name: 'Approver' });
  const [wrong, placed] = await send(
    agent,
    'sign',
    [
      call('pdf_signature_place', { attachment: 0, page: 1, fieldIndex: field!.index, name: 'X' }),
      call('pdf_signature_place', {
        attachment: 0,
        page: 1,
        fieldIndex: field!.index,
        name: 'Approver',
      }),
    ],
    { attachmentIds: ['a'] },
  );
  expect(wrong).toMatchObject({ ok: false, code: 'invalid' });
  expect(placed).toMatchObject({ ok: true, value: { mutated: true } });
  expect(place).toHaveBeenCalledTimes(1);
  // The saved page carries the picture as a stamp centred inside the field, in proportion.
  const stamps = () =>
    saved((doc) => readAnnotations(doc, 0).filter((a) => a.subtype === ANNOT.STAMP));
  const [stamp] = await stamps();
  expect(stamp).toBeDefined();
  expect(stamp!.rect.right - stamp!.rect.left).toBeCloseTo(84, 0);
  expect(stamp!.rect.top - stamp!.rect.bottom).toBeCloseTo(42, 0);
  expect((stamp!.rect.left + stamp!.rect.right) / 2).toBeCloseTo(400, 0);
  expect((stamp!.rect.bottom + stamp!.rect.top) / 2).toBeCloseTo(125, 0);
  expect(await saved((doc) => readFields(doc, 0))).toMatchObject([{ name: 'Approver' }]);
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['field', 'sign']);
  expect(await agent.undoRun({ runId: 'sign' })).toEqual({ ok: true, value: 'undone' });
  expect(historyStore.getState().past.map((entry) => entry.run)).toEqual(['field']);
  expect(await stamps()).toHaveLength(0);
  expect(await saved((doc) => readFields(doc, 0))).toMatchObject([{ name: 'Approver' }]);
});
