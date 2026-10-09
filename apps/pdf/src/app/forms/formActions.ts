/** Form field mutations through the document pipeline, plus a per-revision read cache. */
import {
  createField,
  deleteField,
  FIELD,
  flattenForms,
  readFields,
  resetFields,
  setFieldValue,
  updateField,
  type FieldPatch,
  type FieldSpec,
  type FieldType,
  type FormField,
} from '@/engine/pdfium/forms';
import { exportXfdf, importXfdf } from '@/engine/forms/xfdf';
import type { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import {
  DocumentOpCancelled,
  readDocument,
  runBytesOp,
  runDocumentOp,
} from '@/app/document/runDocumentOp';
import {
  commitFieldValue,
  hasFormScripts,
  runCalculations,
  type ScriptOutcome,
} from '@/engine/forms/scripts';
import { rangeAlert } from '@/engine/forms/sandbox';
import { getFormScriptRunner } from '@/engine/forms/scriptRunner';
import i18next from 'i18next';
import { addSignatureField } from '@/engine/sign/placeholder';
import { getPlatform } from '@/platform';
import { create } from 'zustand';

const cache = new Map<string, FormField[]>();
let cachedDoc: PdfDocument | null = null;

export function pageFields(doc: PdfDocument, pageIndex: number, revision: number): FormField[] {
  if (cachedDoc !== doc) {
    cache.clear();
    cachedDoc = doc;
  }
  const key = `${pageIndex}:${revision}`;
  let list = cache.get(key);
  if (!list) {
    try {
      list = readFields(doc, pageIndex);
    } catch {
      list = [];
    }
    cache.set(key, list);
  }
  return list;
}

export interface SelectedField {
  pageIndex: number;
  index: number;
  name: string;
}

interface FormUiState {
  selected: SelectedField | null;
  select(sel: SelectedField | null): void;
}

export const useFormStore = create<FormUiState>((set) => ({
  selected: null,
  select(selected) {
    set({ selected });
  },
}));

const XFDF_FILTER = { name: 'XFDF', extensions: ['xfdf', 'xml'] };

/** Word an `app.alert` for the user (AFRange rejections in the UI language). */
function alertText(text: string): string {
  const range = rangeAlert(text);
  if (!range) return text;
  if (range.min !== null && range.max !== null) return i18next.t('forms.scripts.rangeBoth', range);
  if (range.min !== null) return i18next.t('forms.scripts.rangeMin', range);
  return i18next.t('forms.scripts.rangeMax', range);
}

function report(outcome: ScriptOutcome | null): void {
  if (!outcome) return;
  const ui = useUiStore.getState();
  if (!outcome.accepted) {
    const lines = (outcome.rejection ?? []).map(alertText).filter(Boolean);
    ui.showError(
      i18next.t('forms.scripts.invalidTitle'),
      lines.join('\n') || i18next.t('forms.scripts.invalidValue'),
    );
    return;
  }
  for (const text of outcome.alerts.slice(0, 3)) ui.toast('info', alertText(text));
  const [first] = outcome.errors;
  if (first)
    ui.toast(
      'error',
      i18next.t('forms.scripts.error', {
        field: first.field,
        message: first.message,
        count: outcome.errors.length,
      }),
    );
}

/** Once per document: point out scripts that are not running yet. */
function hintAvailableScripts(): void {
  const st = useDocumentStore.getState();
  if (st.formScriptsHinted || !st.doc) return;
  useDocumentStore.setState({ formScriptsHinted: true });
  try {
    if (hasFormScripts(st.doc))
      useUiStore.getState().toast('info', i18next.t('forms.scripts.available'));
  } catch {
    /* a hint is optional */
  }
}

/** Recalculate after a bulk change when the user enabled this document's scripts. */
async function recalculate(doc: PdfDocument): Promise<ScriptOutcome | null> {
  return useDocumentStore.getState().formScripts
    ? runCalculations(doc, getFormScriptRunner())
    : null;
}

export const formActions = {
  /** Unsigned signature field (PDFium cannot create these; the raw writer appends one). */
  async createSignatureField(
    pageIndex: number,
    rect: FieldSpec['rect'],
    name?: string,
  ): Promise<boolean> {
    const st = useDocumentStore.getState();
    const existing = st.doc
      ? readFields(st.doc, pageIndex).filter((f) => f.type === FIELD.SIGNATURE).length
      : 0;
    return runBytesOp('field', (bytes) =>
      addSignatureField(bytes, pageIndex, rect, name ?? `Signature${existing + 1}`),
    );
  },
  async create(pageIndex: number, spec: FieldSpec): Promise<boolean> {
    let name = '';
    const ok = await runDocumentOp('field', (doc) => {
      const idx = createField(doc, pageIndex, spec);
      name = readFields(doc, pageIndex).find((f) => f.index === idx)?.name ?? '';
    });
    if (ok && name) {
      const st = useDocumentStore.getState();
      const found = st.doc
        ? pageFields(st.doc, pageIndex, st.pageRevisions[pageIndex] ?? 0).find(
            (f) => f.name === name,
          )
        : undefined;
      if (found) useFormStore.getState().select({ pageIndex, index: found.index, name });
    }
    return ok;
  },
  update(pageIndex: number, index: number, patch: FieldPatch): Promise<boolean> {
    if (patch.name !== undefined) {
      const sel = useFormStore.getState().selected;
      if (sel && sel.pageIndex === pageIndex && sel.index === index)
        useFormStore.getState().select({ ...sel, name: patch.name });
    }
    return runDocumentOp('field', (doc) => updateField(doc, pageIndex, index, patch));
  },
  /** Resolves false when nothing changed (including a value rejected by a validation script). */
  async setValue(
    pageIndex: number,
    index: number,
    value: string | boolean | string[],
  ): Promise<boolean> {
    if (!useDocumentStore.getState().formScripts) {
      const ok = await runDocumentOp('fill', (doc) => setFieldValue(doc, pageIndex, index, value));
      if (ok) hintAvailableScripts();
      return ok;
    }
    let outcome: ScriptOutcome | null = null;
    const ok = await runDocumentOp('fill', async (doc) => {
      outcome = await commitFieldValue(doc, pageIndex, index, value, getFormScriptRunner());
      if (!outcome.accepted) throw new DocumentOpCancelled();
    });
    report(outcome);
    return ok;
  },
  async remove(pageIndex: number, index: number): Promise<boolean> {
    const ok = await runDocumentOp('field', (doc) => deleteField(doc, pageIndex, index));
    if (ok) useFormStore.getState().select(null);
    return ok;
  },
  async reset(): Promise<boolean> {
    let outcome: ScriptOutcome | null = null;
    const ok = await runDocumentOp('reset', async (doc) => {
      resetFields(doc);
      outcome = await recalculate(doc);
    });
    report(outcome);
    return ok;
  },
  /** Allow or stop this document's calculation / validation scripts. */
  setScriptsEnabled(on: boolean): void {
    useDocumentStore.getState().setFormScripts(on);
  },
  flatten(): Promise<boolean> {
    return runDocumentOp('flatten', (doc) => flattenForms(doc));
  },
  async exportXfdf(): Promise<boolean> {
    const st = useDocumentStore.getState();
    const xml = await readDocument('export', (doc) => exportXfdf(doc, st.file?.name ?? ''));
    if (!xml) return false;
    const name = (st.file?.name ?? 'form.pdf').replace(/\.pdf$/i, '') + '.xfdf';
    return (await getPlatform().saveAs(name, new TextEncoder().encode(xml), [XFDF_FILTER])).ok;
  },
  async importXfdf(): Promise<boolean> {
    const [file] = await getPlatform().openFiles({ filters: [XFDF_FILTER] });
    if (!file) return false;
    const xml = new TextDecoder().decode(file.bytes);
    let applied = 0;
    let outcome: ScriptOutcome | null = null;
    const ok = await runDocumentOp('import', async (doc) => {
      applied = importXfdf(doc, xml).applied;
      outcome = await recalculate(doc);
    });
    if (ok) useUiStore.getState().toast('success', i18next.t('forms.imported', { count: applied }));
    report(outcome);
    return ok;
  },
};

export const TOOL_FIELD_TYPE: Record<string, FieldType> = {
  'field-text': FIELD.TEXTFIELD,
  'field-checkbox': FIELD.CHECKBOX,
  'field-radio': FIELD.RADIOBUTTON,
  'field-combo': FIELD.COMBOBOX,
  'field-list': FIELD.LISTBOX,
  'field-button': FIELD.PUSHBUTTON,
  'field-signature': FIELD.SIGNATURE,
};

useDocumentStore.subscribe((state, prev) => {
  if (state.doc !== prev.doc) {
    const sel = useFormStore.getState().selected;
    if (!state.doc || !sel) {
      if (!state.doc) useFormStore.getState().select(null);
      return;
    }
    const found = pageFields(
      state.doc,
      sel.pageIndex,
      state.pageRevisions[sel.pageIndex] ?? 0,
    ).find((f) => f.name === sel.name);
    if (!found) useFormStore.getState().select(null);
    else if (found.index !== sel.index)
      useFormStore.getState().select({ ...sel, index: found.index });
  }
});
