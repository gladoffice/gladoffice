// SPDX-License-Identifier: Apache-2.0
// Forms ribbon commands: XFDF import, Previous field, Home > Fill and the Delete-field key.
import '../engine/helpers/pdfium';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import FormsTab from '@/app/components/ribbon/tabs/FormsTab.svelte';
import HomeTab from '@/app/components/ribbon/tabs/HomeTab.svelte';
import FormLayer from '@/app/components/stage/FormLayer.svelte';
import { formScriptPdf, SAMPLE_FIELDS } from '../engine/helpers/formScriptFixture';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { setFormScriptRunner } from '@/engine/forms/scriptRunner';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { historyStore } from '@/app/stores/historyStore';
import { formActions, formStore } from '@/app/forms/formActions';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { setPlatform, type Platform } from '@/platform';
import { initI18n, changeLanguage } from '@/app/i18n';

beforeAll(async () => {
  const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
  setFormScriptRunner(async (request) => evaluateFormScript(quickjs, request));
});
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.getState().setTool('hand');
  uiStore.setState({ toasts: [] });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  uiStore.setState({ toasts: [], errorDialog: null, busy: null });
  vi.restoreAllMocks();
});

async function open(bytes: Uint8Array) {
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes });
}
async function committed(count: number) {
  await waitFor(() => {
    expect(historyStore.getState().past).toHaveLength(count);
    expect(blocked()).toBe(false);
  });
  flushSync();
}
const values = () =>
  Object.fromEntries(
    allFields(documentStore.getState().doc!).map(({ field }) => [field.name, field.value]),
  );
function pickFile(text: string | null) {
  const openFiles = vi.fn<Platform['openFiles']>(async () =>
    text === null ? [] : [{ name: 'data.xfdf', bytes: new TextEncoder().encode(text) }],
  );
  setPlatform({ openFiles } as unknown as Platform);
  return openFiles;
}
const xfdf = (fields: Record<string, string>) =>
  `<?xml version="1.0" encoding="UTF-8"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><fields>${Object.entries(
    fields,
  )
    .map(([name, value]) => `<field name="${name}"><value>${value}</value></field>`)
    .join('')}</fields></xfdf>`;

it('Import data applies XFDF values from the picked file, recalculates, toasts and undoes', async () => {
  await open(formScriptPdf(SAMPLE_FIELDS));
  formActions.setScriptsEnabled(true);
  const openFiles = pickFile(xfdf({ a: '10', b: '5', missing: 'x' }));
  const ribbon = renderSvelte(FormsTab, {});
  flushSync(() => fireEvent.click(ribbon.getByRole('button', { name: /Import data/ })));
  await committed(1);
  expect(openFiles).toHaveBeenCalledOnce();
  expect(openFiles.mock.calls[0]![0]).toMatchObject({
    filters: [expect.objectContaining({ extensions: expect.arrayContaining(['xfdf']) })],
  });
  expect(values()).toMatchObject({ a: '10', b: '5', total: '15', double: '30' });
  await waitFor(() =>
    expect(uiStore.getState().toasts.map((t) => [t.kind, t.message])).toContainEqual([
      'success',
      '2 field(s) filled',
    ]),
  );
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  expect(
    Object.fromEntries(allFields(saved).map(({ field }) => [field.name, field.value])),
  ).toMatchObject({ a: '10', b: '5', total: '15' });
  saved.dispose();
  expect(await undoDocumentOp()).toBe(true);
  expect(values()).toMatchObject({ a: '2', b: '3' });
});

it('Import data with a cancelled picker changes nothing', async () => {
  await open(formScriptPdf(SAMPLE_FIELDS));
  pickFile(null);
  expect(await formActions.importXfdf()).toBe(false);
  expect(historyStore.getState().past).toHaveLength(0);
  expect(values()).toMatchObject({ a: '2', b: '3' });
  expect(uiStore.getState().toasts).toHaveLength(0);
});

async function twoPageForm() {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  for (const [pageIndex, name] of [
    [0, 'First'],
    [1, 'Second'],
  ] as const)
    createField(doc, pageIndex, {
      type: FIELD.TEXTFIELD,
      name,
      rect: { left: 10, bottom: 20, right: 110, top: 50 },
    });
  await open(doc.save());
  doc.dispose();
}

it('Previous field walks back through the form, wrapping to the last field', async () => {
  await twoPageForm();
  const props = createComponentProps({ pageIndex: 0, zoom: 1, revision: 0, design: false });
  const view = renderSvelte(FormLayer, props);
  const ribbon = renderSvelte(FormsTab, {});
  const previous = ribbon.getByTestId('forms-previous');
  const status = ribbon.getByTestId('form-fill-controls').querySelector('[role="status"]')!;
  flushSync(() => fireEvent.click(previous));
  await waitFor(() => expect(viewStore.getState().scrollTarget?.page).toBe(1));
  flushSync(() => {
    props.pageIndex = 1;
  });
  expect(view.getByTestId('fill-1-0')).toHaveFocus();
  await waitFor(() => expect(status).toHaveAttribute('data-current', '2'));
  expect(status).toHaveAttribute('data-total', '2');
  flushSync(() => fireEvent.click(previous));
  await waitFor(() => expect(viewStore.getState().scrollTarget?.page).toBe(0));
  flushSync(() => {
    props.pageIndex = 0;
  });
  expect(view.getByTestId('fill-0-0')).toHaveFocus();
  expect(formActions.fillProgress()).toEqual({ current: 1, total: 2 });
  expect(await formActions.previousField()).toBe(true);
  expect(formActions.fillProgress()).toEqual({ current: 2, total: 2 });
  expect(historyStore.getState().past).toHaveLength(0);
});

it('Home > Fill moves to the first field of a form and picks the Text box tool without fields', async () => {
  await twoPageForm();
  const view = renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: false });
  const home = renderSvelte(HomeTab, {});
  flushSync(() => fireEvent.click(home.getByTestId('home-fill')));
  await waitFor(() => expect(view.getByTestId('fill-0-0')).toHaveFocus());
  expect(viewStore.getState().tool).toBe('hand');
  expect(formActions.fillProgress()).toEqual({ current: 1, total: 2 });
  await cleanupSvelte();

  await open(await makeFixture('blank'));
  const plain = renderSvelte(HomeTab, {});
  const fill = plain.getByTestId('home-fill');
  flushSync(() => fireEvent.click(fill));
  await waitFor(() => expect(viewStore.getState().tool).toBe('textbox'));
  flushSync();
  expect(fill).toHaveAttribute('aria-pressed', 'true');
  expect(historyStore.getState().past).toHaveLength(0);
});

it('Delete removes the selected field on the Forms tab only, with undo', async () => {
  await twoPageForm();
  document.body.innerHTML = '<div data-testid="page-stage" tabindex="0"></div>';
  const stop = listenKeyboardShortcuts();
  try {
    const stage = document.querySelector<HTMLElement>('[data-testid="page-stage"]')!;
    const first = readFields(documentStore.getState().doc!, 0)[0]!;
    formStore.getState().select({ pageIndex: 0, index: first.index, name: first.name });
    viewStore.getState().setTab('home');
    fireEvent.keyDown(stage, { key: 'Delete' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(historyStore.getState().past).toHaveLength(0);
    viewStore.getState().setTab('forms');
    fireEvent.keyDown(stage, { key: 'Backspace' });
    await committed(1);
    expect(readFields(documentStore.getState().doc!, 0)).toHaveLength(0);
    expect(formStore.getState().selected).toBeNull();
    expect(allFields(documentStore.getState().doc!).map(({ field }) => field.name)).toEqual([
      'Second',
    ]);
    expect(await undoDocumentOp()).toBe(true);
    expect(readFields(documentStore.getState().doc!, 0).map((f) => f.name)).toEqual(['First']);
  } finally {
    stop();
  }
});
