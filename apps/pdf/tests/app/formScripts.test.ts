// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import '../engine/helpers/pdfium';
import { formScriptPdf, SAMPLE_FIELDS } from '../engine/helpers/formScriptFixture';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { formActions } from '@/app/forms/formActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { setFormScriptRunner } from '@/engine/forms/scriptRunner';
import { allFields } from '@/engine/pdfium/forms';
import i18next from 'i18next';
import en from '@/locales/en.json';
import { recordToasts } from './toasts';

let toasts = recordToasts();

const values = () =>
  Object.fromEntries(
    allFields(documentStore.getState().doc!).map(({ field }) => [field.name, field.value]),
  );
const index = (name: string) =>
  allFields(documentStore.getState().doc!).find((f) => f.field.name === name)!.field.index;

beforeAll(async () => {
  if (!i18next.isInitialized)
    await i18next.init({
      lng: 'en',
      resources: { en: { translation: en } },
      interpolation: { escapeValue: false },
    });
  const quickjs = await newQuickJSWASMModuleFromVariant(releaseSync);
  setFormScriptRunner(async (req) => evaluateFormScript(quickjs, req));
});
afterEach(() => {
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  toasts = recordToasts();
});

async function open() {
  await documentStore
    .getState()
    .openBytes({ name: 'form.pdf', bytes: formScriptPdf(SAMPLE_FIELDS, ['total', 'double']) });
}

describe('form scripts in the app', () => {
  it('leaves scripts off until the user enables them, with a one-time hint', async () => {
    await open();
    expect(await formActions.setValue(0, index('a'), '10')).toBe(true);
    expect(values()).toMatchObject({ a: '10', total: '' });
    expect(toasts.map((t) => t.text)).toEqual([en.forms.scripts.available]);
    expect(await formActions.setValue(0, index('b'), '4')).toBe(true);
    expect(toasts).toHaveLength(1);
  });

  it('recalculates on fill, reset and undo once enabled', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    expect(await formActions.setValue(0, index('a'), '10')).toBe(true);
    expect(values()).toMatchObject({ a: '10', total: '13', double: '26' });
    expect(historyStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(values()).toMatchObject({ a: '2', total: '', double: '' });
    expect(await formActions.reset()).toBe(true);
    expect(values()).toMatchObject({ a: '', b: '', total: '0', double: '0' });
  });

  it('rejects an invalid value without changing the document or its history', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    const doc = documentStore.getState().doc;
    expect(await formActions.setValue(0, index('age'), '150')).toBe(false);
    expect(documentStore.getState().doc === doc).toBe(true);
    expect(documentStore.getState().dirty).toBe(false);
    expect(historyStore.getState().past).toHaveLength(0);
    expect(uiStore.getState().errorDialog).toEqual({
      title: 'Invalid value',
      message: 'The value must be between 0 and 120.',
    });
  });

  it('turns scripts off again for every newly opened document', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    await open();
    expect(documentStore.getState().formScripts).toBe(false);
  });
});
