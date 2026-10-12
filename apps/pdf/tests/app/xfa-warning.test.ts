// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest';
import type { PdfDocument } from '@/engine/pdfium/document';
import { createXfaWarningController, type XfaWarningSnapshot } from '@/app/forms/xfa-warning';

function document(formType = 3): PdfDocument {
  return {
    m: { FPDF_GetFormType: () => formType },
    handle: 10,
    pageCount: 1,
  } as unknown as PdfDocument;
}
function setup(formType = 3) {
  const snapshot: XfaWarningSnapshot = {
    document: document(formType),
    documentKey: {},
    revision: 0,
    canSave: true,
    willRewrite: true,
  };
  const onChange = vi.fn();
  const controller = createXfaWarningController({ getSnapshot: () => snapshot, onChange });
  controller.sync();
  return { snapshot, onChange, controller };
}

it('PDF XFA open notice appears once per logical document and survives rewritten bytes', async () => {
  const { controller, snapshot } = setup();
  expect(controller.getState()?.kind).toBe('open');
  controller.respond(controller.getState()!, false);
  snapshot.document = document(0);
  snapshot.revision = 1;
  controller.sync();
  expect(controller.getState()).toBeNull();
  const save = controller.beforeSave('user');
  expect(controller.getState()?.kind).toBe('save');
  controller.respond(controller.getState()!, true);
  expect(await save).toBe(true);
  snapshot.documentKey = {};
  controller.sync();
  expect(await controller.beforeSave('user')).toBe(true);
  snapshot.documentKey = {};
  snapshot.document = document();
  controller.sync();
  expect(controller.getState()?.kind).toBe('open');
  controller.dispose();
});

it('ordinary AcroForms save without a notice', async () => {
  const { controller, onChange } = setup(1);
  expect(await controller.beforeSave('user')).toBe(true);
  expect(controller.getState()).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it('a source loaded asynchronously still receives its initial notice', () => {
  const { controller, snapshot } = setup(0);
  snapshot.document = null;
  controller.sync();
  snapshot.document = document();
  controller.sync();
  expect(controller.getState()?.kind).toBe('open');
});

it('PDF user save requires a current explicit confirmation and cancellation preserves bytes and dirty state', async () => {
  const { controller, snapshot } = setup();
  const host = { bytes: new Uint8Array([1, 2, 3]), dirty: true };
  const serialize = vi.fn(() => {
    host.bytes = new Uint8Array([4]);
    host.dirty = false;
  });
  const original = snapshot.document;
  const save = controller.beforeSave('user');
  const settled = vi.fn();
  const hostSave = save.then((accepted) => {
    settled(accepted);
    if (accepted) serialize();
  });
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  controller.respond(controller.getState()!, false);
  expect(await save).toBe(false);
  await hostSave;
  expect(serialize).not.toHaveBeenCalled();
  expect(snapshot.document).toBe(original);
  expect(host.bytes).toEqual(new Uint8Array([1, 2, 3]));
  expect(host.dirty).toBe(true);
});

it('untouched byte-for-byte saves do not request data-loss confirmation', async () => {
  const { controller, snapshot, onChange } = setup();
  controller.respond(controller.getState()!, false);
  snapshot.willRewrite = false;
  onChange.mockClear();
  expect(await controller.beforeSave('user')).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  snapshot.willRewrite = true;
  const save = controller.beforeSave('user');
  expect(controller.getState()?.kind).toBe('save');
  controller.respond(controller.getState()!, false);
  expect(await save).toBe(false);
});

it('PDF background recovery never opens or waits for an XFA confirmation', async () => {
  const { controller, onChange } = setup();
  controller.respond(controller.getState()!, false);
  onChange.mockClear();
  expect(await controller.beforeSave('recovery')).toBe(true);
  expect(onChange).not.toHaveBeenCalled();
  const userSave = controller.beforeSave('user');
  const state = controller.getState();
  expect(await controller.beforeSave('recovery')).toBe(true);
  expect(controller.getState()).toBe(state);
  controller.respond(state!, false);
  expect(await userSave).toBe(false);
});

it.each(['document', 'documentKey', 'revision', 'permission'] as const)(
  'PDF stale XFA confirmations cannot approve saving (%s changes before host synchronization)',
  async (change) => {
    const { controller, snapshot } = setup();
    const save = controller.beforeSave('user');
    const state = controller.getState()!;
    if (change === 'document') snapshot.document = document();
    if (change === 'documentKey') snapshot.documentKey = {};
    if (change === 'revision') snapshot.revision = 1;
    if (change === 'permission') snapshot.canSave = false;
    controller.respond(state, true);
    expect(await save).toBe(false);
  },
);

it('synchronizing a replacement resolves a pending request without a click', async () => {
  const { controller, snapshot } = setup();
  const save = controller.beforeSave('user');
  snapshot.document = document();
  controller.sync();
  expect(await save).toBe(false);
  expect(controller.getState()).toBeNull();
});

it('superseded and detached responses cannot approve the current save', async () => {
  const { controller } = setup();
  const first = controller.beforeSave('user');
  const old = controller.getState()!;
  const second = controller.beforeSave('user');
  expect(await first).toBe(false);
  controller.respond(old, true);
  expect(controller.getState()?.kind).toBe('save');
  controller.respond(controller.getState()!, true);
  expect(await second).toBe(true);
});

it('disposal, closed documents and revoked permission cannot approve saving', async () => {
  const { controller, snapshot } = setup();
  const save = controller.beforeSave('user');
  const state = controller.getState()!;
  controller.dispose();
  controller.respond(state, true);
  expect(await save).toBe(false);
  expect(await controller.beforeSave('user')).toBe(false);
  const second = setup();
  second.snapshot.document = null;
  expect(await second.controller.beforeSave('user')).toBe(false);
  snapshot.canSave = false;
  second.snapshot.canSave = false;
  expect(await second.controller.beforeSave('user')).toBe(false);
});

it('recovery refuses unavailable or revoked documents without opening or disturbing dialogs', async () => {
  const { controller, snapshot, onChange } = setup();
  const opened = controller.getState();
  onChange.mockClear();
  snapshot.canSave = false;
  expect(await controller.beforeSave('recovery')).toBe(false);
  expect(controller.getState()).toBe(opened);
  expect(onChange).not.toHaveBeenCalled();
  snapshot.canSave = true;
  snapshot.document = null;
  expect(await controller.beforeSave('recovery')).toBe(false);
});

it('a changed rewrite plan rejects an already displayed save confirmation', async () => {
  const { controller, snapshot } = setup();
  const save = controller.beforeSave('user');
  const state = controller.getState()!;
  snapshot.willRewrite = false;
  controller.respond(state, true);
  expect(await save).toBe(false);
  expect(await controller.beforeSave('user')).toBe(true);
});

it('a disposed document cannot approve a pending or new user/recovery save', async () => {
  const { controller, snapshot } = setup();
  const save = controller.beforeSave('user');
  const state = controller.getState()!;
  Object.defineProperty(snapshot.document!, 'isDisposed', { value: true });
  controller.respond(state, true);
  expect(await save).toBe(false);
  expect(await controller.beforeSave('user')).toBe(false);
  expect(await controller.beforeSave('recovery')).toBe(false);
});
