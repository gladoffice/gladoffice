import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import releaseSync from '@jitl/quickjs-wasmfile-release-sync';
import '../engine/helpers/pdfium';
import { formScriptPdf, SAMPLE_FIELDS } from '../engine/helpers/formScriptFixture';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
import { formActions } from '@/app/forms/formActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { evaluateFormScript } from '@/engine/forms/sandbox';
import { setFormScriptRunner } from '@/engine/forms/scriptRunner';
import { allFields } from '@/engine/pdfium/forms';
import i18next from 'i18next';
import en from '@/locales/en.json';

const values = () =>
  Object.fromEntries(
    allFields(useDocumentStore.getState().doc!).map(({ field }) => [field.name, field.value]),
  );
const index = (name: string) =>
  allFields(useDocumentStore.getState().doc!).find((f) => f.field.name === name)!.field.index;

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
  useDocumentStore.getState().close();
  useUiStore.setState({ toasts: [], errorDialog: null });
});

async function open() {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'form.pdf', bytes: formScriptPdf(SAMPLE_FIELDS, ['total', 'double']) });
}

describe('form scripts in the app', () => {
  it('leaves scripts off until the user enables them, with a one-time hint', async () => {
    await open();
    expect(await formActions.setValue(0, index('a'), '10')).toBe(true);
    expect(values()).toMatchObject({ a: '10', total: '' });
    expect(useUiStore.getState().toasts.map((t) => t.message)).toEqual([
      en.forms.scripts.available,
    ]);
    expect(await formActions.setValue(0, index('b'), '4')).toBe(true);
    expect(useUiStore.getState().toasts).toHaveLength(1);
  });

  it('recalculates on fill, reset and undo once enabled', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    expect(await formActions.setValue(0, index('a'), '10')).toBe(true);
    expect(values()).toMatchObject({ a: '10', total: '13', double: '26' });
    expect(useHistoryStore.getState().past).toHaveLength(1);
    expect(await undoDocumentOp()).toBe(true);
    expect(values()).toMatchObject({ a: '2', total: '', double: '' });
    expect(await formActions.reset()).toBe(true);
    expect(values()).toMatchObject({ a: '', b: '', total: '0', double: '0' });
  });

  it('rejects an invalid value without changing the document or its history', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    const doc = useDocumentStore.getState().doc;
    expect(await formActions.setValue(0, index('age'), '150')).toBe(false);
    expect(useDocumentStore.getState().doc === doc).toBe(true);
    expect(useDocumentStore.getState().dirty).toBe(false);
    expect(useHistoryStore.getState().past).toHaveLength(0);
    expect(useUiStore.getState().errorDialog).toEqual({
      title: 'Invalid value',
      message: 'The value must be between 0 and 120.',
    });
  });

  it('turns scripts off again for every newly opened document', async () => {
    await open();
    formActions.setScriptsEnabled(true);
    await open();
    expect(useDocumentStore.getState().formScripts).toBe(false);
  });
});
