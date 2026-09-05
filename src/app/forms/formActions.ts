/** Form field mutations through the document pipeline, plus a per-revision read cache. */
import { createField, deleteField, FIELD, flattenForms, readFields, resetFields, setFieldValue, updateField, type FieldPatch, type FieldSpec, type FieldType, type FormField } from '@/engine/pdfium/forms';
import { exportXfdf, importXfdf } from '@/engine/forms/xfdf';
import type { PdfDocument } from '@/engine/pdfium/document';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { readDocument, runBytesOp, runDocumentOp } from '@/app/document/runDocumentOp';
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

export const formActions = {
  /** Unsigned signature field (PDFium cannot create these; the raw writer appends one). */
  async createSignatureField(pageIndex: number, rect: FieldSpec['rect'], name?: string): Promise<boolean> {
    const st = useDocumentStore.getState();
    const existing = st.doc ? readFields(st.doc, pageIndex).filter((f) => f.type === FIELD.SIGNATURE).length : 0;
    return runBytesOp('field', (bytes) => addSignatureField(bytes, pageIndex, rect, name ?? `Signature${existing + 1}`));
  },
  async create(pageIndex: number, spec: FieldSpec): Promise<boolean> {
    let name = '';
    const ok = await runDocumentOp('field', (doc) => {
      const idx = createField(doc, pageIndex, spec);
      name = readFields(doc, pageIndex).find((f) => f.index === idx)?.name ?? '';
    });
    if (ok && name) {
      const st = useDocumentStore.getState();
      const found = st.doc ? pageFields(st.doc, pageIndex, st.pageRevisions[pageIndex] ?? 0).find((f) => f.name === name) : undefined;
      if (found) useFormStore.getState().select({ pageIndex, index: found.index, name });
    }
    return ok;
  },
  update(pageIndex: number, index: number, patch: FieldPatch): Promise<boolean> {
    if (patch.name !== undefined) {
      const sel = useFormStore.getState().selected;
      if (sel && sel.pageIndex === pageIndex && sel.index === index) useFormStore.getState().select({ ...sel, name: patch.name });
    }
    return runDocumentOp('field', (doc) => updateField(doc, pageIndex, index, patch));
  },
  setValue(pageIndex: number, index: number, value: string | boolean | string[]): Promise<boolean> {
    return runDocumentOp('fill', (doc) => setFieldValue(doc, pageIndex, index, value));
  },
  async remove(pageIndex: number, index: number): Promise<boolean> {
    const ok = await runDocumentOp('field', (doc) => deleteField(doc, pageIndex, index));
    if (ok) useFormStore.getState().select(null);
    return ok;
  },
  reset(): Promise<boolean> {
    return runDocumentOp('reset', (doc) => resetFields(doc));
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
    const ok = await runDocumentOp('import', (doc) => {
      applied = importXfdf(doc, xml).applied;
    });
    if (ok) useUiStore.getState().toast('success', `${applied} field(s) filled`);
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
    const found = pageFields(state.doc, sel.pageIndex, state.pageRevisions[sel.pageIndex] ?? 0).find((f) => f.name === sel.name);
    if (!found) useFormStore.getState().select(null);
    else if (found.index !== sel.index) useFormStore.getState().select({ ...sel, index: found.index });
  }
});
