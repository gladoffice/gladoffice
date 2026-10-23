// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import '../engine/helpers/pdfium';
import { formScriptPdf, SAMPLE_FIELDS } from '../engine/helpers/formScriptFixture';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, createField, FIELD, FIELD_FLAG } from '@/engine/pdfium/forms';
import { formActions, formFieldFocus, useFormStore } from '@/app/forms/formActions';
import FormLayer from '@/app/components/stage/FormLayer.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useUiStore } from '@/app/stores/uiStore';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { setFormScriptRunner } from '@/engine/forms/scriptRunner';
import { useHistoryStore } from '@/app/stores/historyStore';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { annotationActions } from '@/app/annotations/annotationActions';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { staticFormMark } from '@/app/forms/static-form-marks';

beforeAll(async () => {
  const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
  setFormScriptRunner(async (request) => evaluateFormScript(quickjs, request));
});
afterEach(async () => {
  await cleanupSvelte();
  useDocumentStore.getState().close();
  useUiStore.setState({ errorDialog: null, busy: null });
  vi.restoreAllMocks();
});
async function open() {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  for (const [pageIndex, name, flags] of [
    [0, 'Name', FIELD_FLAG.REQUIRED],
    [1, 'Other', FIELD_FLAG.REQUIRED],
    [1, 'Locked', FIELD_FLAG.REQUIRED | FIELD_FLAG.READONLY],
  ] as const)
    createField(doc, pageIndex, {
      type: FIELD.TEXTFIELD,
      name,
      flags,
      rect: { left: 10, bottom: 20, right: 110, top: 50 },
    });
  await useDocumentStore.getState().openBytes({ name: 'form.pdf', bytes: doc.save() });
  doc.dispose();
}

it('PDF Finish reports each empty required field once and focuses the first missing field', async () => {
  await open();
  expect(
    (await formActions.finishFilling()).missing.map((group) => group.target.field.name),
  ).toEqual(['Name', 'Other']);
  expect(await formActions.setValue(0, 0, 'Ada')).toBe(true);
  const result = await formActions.finishFilling();
  expect(result.status).toBe('missing');
  expect(result.missing.map((group) => group.target.pageIndex)).toEqual([1]);
  expect(useViewStore.getState().scrollTarget?.page).toBe(1);
  expect(useFormStore.getState().filling).toBe(true);
  expect(await formActions.setValue(1, 0, 'Complete')).toBe(true);
  expect((await formActions.finishFilling()).status).toBe('complete');
});

it('Finish awaits a blur validation and rejects the script-rejected draft without changing history', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'scripts.pdf', bytes: formScriptPdf(SAMPLE_FIELDS, ['total', 'double']) });
  formActions.setScriptsEnabled(true);
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const age = allFields(useDocumentStore.getState().doc!).find(
    ({ field }) => field.name === 'age',
  )!;
  const input = view.getByTestId(`fill-0-${age.field.index}`) as HTMLInputElement;
  fireEvent.focus(input);
  fireEvent.input(input, { target: { value: '150' } });
  fireEvent.blur(input);
  const result = await formActions.finishFilling();
  flushSync();
  expect(result.status).toBe('rejected');
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(input.value).toBe(age.field.value);
});

it('Finish commits the active text draft before reporting complete', async () => {
  await open();
  await formActions.setValue(1, 0, 'Done');
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const input = view.getByTestId('fill-0-0');
  fireEvent.focus(input);
  fireEvent.input(input, { target: { value: 'Ada' } });
  expect((await formActions.finishFilling()).status).toBe('complete');
  flushSync();
  expect(allFields(useDocumentStore.getState().doc!)[0]!.field.value).toBe('Ada');
});

it('Finish cannot focus a different source after an awaited draft', async () => {
  await open();
  const target = allFields(useDocumentStore.getState().doc!)[0]!;
  const generation = useDocumentStore.getState().sourceGeneration;
  let resolve!: (accepted: boolean) => void;
  const pending = new Promise<boolean>((yes) => {
    resolve = yes;
  });
  const unregister = formFieldFocus.register(generation, target, {
    focus: vi.fn(),
    commit: () => pending,
  });
  formFieldFocus.activate(generation, target);
  const finish = formActions.finishFilling();
  useDocumentStore.getState().close();
  resolve(true);
  expect((await finish).status).toBe('stale');
  unregister();
});

it('flat-form stamps use ordinary annotation history for exact undo', async () => {
  await open();
  const before = useDocumentStore.getState().file!.bytes;
  expect(
    await annotationActions.create(0, {
      subtype: ANNOT.STAMP,
      image: staticFormMark('check'),
      rect: { left: 150, bottom: 100, right: 175, top: 125 },
    }),
  ).toBe(true);
  expect(readAnnotations(useDocumentStore.getState().doc!, 0)).toHaveLength(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(useDocumentStore.getState().file!.bytes).toEqual(before);
  expect(readAnnotations(useDocumentStore.getState().doc!, 0)).toHaveLength(0);
});

it('PDF Previous and Next field wrap through document order and focus a virtualized target with progress', async () => {
  await open();
  const props = createComponentProps({ pageIndex: 0, zoom: 1, revision: 0, design: true });
  const view = renderSvelte(FormLayer, props);
  expect(await formActions.nextField()).toBe(true);
  flushSync();
  expect(view.getByTestId('fill-0-0')).toHaveFocus();
  expect(formActions.fillProgress()).toEqual({ current: 1, total: 2 });
  expect(await formActions.nextField()).toBe(true);
  flushSync();
  expect(useViewStore.getState().scrollTarget?.page).toBe(1);
  flushSync(() => {
    props.pageIndex = 1;
  });
  expect(view.getByTestId('fill-1-0')).toHaveFocus();
  expect(formActions.fillProgress()).toEqual({ current: 2, total: 2 });
  expect(await formActions.nextField()).toBe(true);
  flushSync();
  flushSync(() => {
    props.pageIndex = 0;
  });
  expect(view.getByTestId('fill-0-0')).toHaveFocus();
});

it('read-only field mutations are rejected before entering history', async () => {
  await open();
  expect(await formActions.setValue(1, 1, 'Forbidden')).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
  expect(
    allFields(useDocumentStore.getState().doc!).find(({ field }) => field.name === 'Locked')?.field
      .value,
  ).toBe('');
});

it('a newer navigation request supersedes an awaited Finish before it can steal focus', async () => {
  await open();
  const generation = useDocumentStore.getState().sourceGeneration;
  const target = allFields(useDocumentStore.getState().doc!)[0]!;
  let resolve!: (accepted: boolean) => void;
  const pending = new Promise<boolean>((yes) => {
    resolve = yes;
  });
  const unregister = formFieldFocus.register(generation, target, {
    focus: vi.fn(),
    commit: () => pending,
  });
  formFieldFocus.activate(generation, target);
  const finish = formActions.finishFilling();
  const next = formActions.nextField();
  resolve(true);
  expect((await finish).status).toBe('stale');
  expect(await next).toBe(true);
  expect(formActions.fillProgress()).toEqual({ current: 2, total: 2 });
  unregister();
});

it('invalid field addresses fail without changing the document or history', async () => {
  await open();
  expect(await formActions.setValue(-1, 0, 'Forbidden')).toBe(false);
  expect(await formActions.setValue(99, 0, 'Forbidden')).toBe(false);
  expect(await formActions.setValue(0.5, 0, 'Forbidden')).toBe(false);
  expect(await formActions.setValue(0, -1, 'Forbidden')).toBe(false);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it('field filling rechecks current permissions before the asynchronous commit', async () => {
  await open();
  const doc = useDocumentStore.getState().doc!;
  const before = useDocumentStore.getState().file!.bytes;
  vi.spyOn(doc.m, 'EPDF_IsOwnerUnlocked').mockReturnValue(false);
  const permissions = vi.spyOn(doc.m, 'FPDF_GetDocPermissions').mockReturnValue(0xffffffff);
  const commit = formActions.setValue(0, 0, 'Ada');
  permissions.mockReturnValue(0);
  expect(await commit).toBe(false);
  expect(useDocumentStore.getState().doc).toBe(doc);
  expect(useDocumentStore.getState().file!.bytes).toBe(before);
  expect(useHistoryStore.getState().past).toHaveLength(0);
});

it('choosing a flat mark waits for an in-flight blur commit even after its control unmounts', async () => {
  await open();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalOpen = PdfDocument.open.bind(PdfDocument);
  vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (bytes, password) => {
    await gate;
    return originalOpen(bytes, password);
  });
  const commit = formActions.setValue(0, 0, 'Ada');
  let settled = false;
  const mark = formActions.chooseStaticMark('check').then((value) => {
    settled = true;
    return value;
  });
  await Promise.resolve();
  await Promise.resolve();
  const settledBeforeCommit = settled;
  release();
  expect(await commit).toBe(true);
  expect(await mark).toBe(true);
  expect(settledBeforeCommit).toBe(false);
});

it('PDF field commits made while another is saving apply in order instead of being dropped', async () => {
  await open();
  const first = formActions.setValue(0, 0, 'Ada');
  const second = formActions.setValue(1, 0, 'Lovelace');
  expect(await first).toBe(true);
  expect(await second).toBe(true);
  expect(allFields(useDocumentStore.getState().doc!).map(({ field }) => field.value)).toEqual([
    'Ada',
    'Lovelace',
    '',
  ]);
  expect(useHistoryStore.getState().past).toHaveLength(2);
});

it('PDF a second edit of the same field during its save is committed, not wiped', async () => {
  await open();
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const input = view.getByTestId('fill-0-0') as HTMLInputElement;
  fireEvent.focus(input);
  fireEvent.input(input, { target: { value: 'Ad' } });
  fireEvent.blur(input);
  fireEvent.focus(input);
  fireEvent.input(input, { target: { value: 'Ada Lovelace' } });
  fireEvent.blur(input);
  expect((await formActions.finishFilling()).status).toBe('missing');
  flushSync();
  expect(allFields(useDocumentStore.getState().doc!)[0]!.field.value).toBe('Ada Lovelace');
});

it('PDF an older field commit preserves a newer focused draft until it is saved', async () => {
  await open();
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const input = view.getByTestId('fill-0-0') as HTMLInputElement;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const originalOpen = PdfDocument.open.bind(PdfDocument);
  vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (bytes, password) => {
    await gate;
    return originalOpen(bytes, password);
  });
  flushSync(() => input.focus());
  fireEvent.input(input, { target: { value: 'Ad' } });
  flushSync(() => input.blur());
  flushSync(() => input.focus());
  fireEvent.input(input, { target: { value: 'Ada Lovelace' } });
  input.setSelectionRange(4, 8);
  release();
  flushSync();
  await waitFor(() => expect(useHistoryStore.getState().past).toHaveLength(1));
  const current = view.getByTestId('fill-0-0') as HTMLInputElement;
  expect(current.value).toBe('Ada Lovelace');
  expect(current).toBe(input);
  expect(current).toHaveFocus();
  expect([current.selectionStart, current.selectionEnd]).toEqual([4, 8]);
  expect(allFields(useDocumentStore.getState().doc!)[0]!.field.value).toBe('Ad');
  flushSync(() => input.blur());
  await waitFor(() => expect(useHistoryStore.getState().past).toHaveLength(2));
  const saved = await PdfDocument.open(useDocumentStore.getState().file!.bytes);
  expect(allFields(saved)[0]!.field.value).toBe('Ada Lovelace');
  saved.dispose();
});

it('PDF clean form controls follow undo and reset drafts when a new source opens', async () => {
  await open();
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const input = view.getByTestId('fill-0-0') as HTMLInputElement;
  flushSync(() => input.focus());
  fireEvent.input(input, { target: { value: 'Ada' } });
  flushSync(() => input.blur());
  await waitFor(() => {
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(blocked()).toBe(false);
  });
  expect(await undoDocumentOp()).toBe(true);
  flushSync();
  expect((view.getByTestId('fill-0-0') as HTMLInputElement).value).toBe('');
  fireEvent.input(view.getByTestId('fill-0-0'), { target: { value: 'Unsaved source draft' } });
  await open();
  flushSync();
  expect((view.getByTestId('fill-0-0') as HTMLInputElement).value).toBe('');
});
