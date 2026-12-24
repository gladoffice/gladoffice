// SPDX-License-Identifier: Apache-2.0
/** Form field mutations through the document pipeline, plus a per-revision read cache. */
import { showToast } from '@gladoffice/ui/toast-bus';
import {
  allFields,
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
import { onPages } from '@/app/document/edits';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import {
  DocumentOpCancelled,
  readDocument,
  runBytesOp,
  runDocumentOp,
  settleRestores,
  type DocumentOpGuard,
} from '@/app/document/runDocumentOp';
import {
  commitFieldValue,
  hasFormScripts,
  runCalculations,
  type ScriptOutcome,
} from '@/engine/forms/scripts';
import { rangeAlert } from '@/engine/forms/sandbox';
import { getFormScriptRunner } from '@/engine/forms/scriptRunner';
import { t } from '@/app/i18n.svelte';
import { addSignatureField } from '@/engine/sign/placeholder';
import { getPlatform } from '@/platform';
import { createStore } from '@/app/stores/store.svelte';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { isSigned } from '@/app/document/saveDocument';
import {
  createFieldFocusController,
  fieldProgress,
  logicalFieldKey,
  logicalFields,
  nextField,
  type LogicalField,
} from './field-navigation';
import { missingRequiredFields } from './required-fields';
import { completedSignatureFields } from './signature-completion';
import { UserFacingError } from '@/app/error-message';
import { staticFormMark, type StaticFormMark } from './static-form-marks';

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

interface SelectedField {
  pageIndex: number;
  index: number;
  name: string;
}

interface FormUiState {
  filling: boolean;
  focusRevision: number;
  selected: SelectedField | null;
  select(sel: SelectedField | null): void;
}

export const formStore = createStore<FormUiState>((set) => ({
  selected: null,
  filling: false,
  focusRevision: 0,
  select(selected) {
    set({ selected, filling: false });
  },
}));

export function canFillForms(): boolean {
  const { doc, loading } = documentStore.getState();
  if (!doc || doc.isDisposed || loading) return false;
  const permissions = readPermissions(doc);
  return isOwnerUnlocked(doc) || permissions.fillForms;
}

export const formFieldFocus = createFieldFocusController({
  getDocument: () => documentStore.getState().sourceGeneration,
  goToField: ({ pageIndex }) => viewStore.getState().goToPage(pageIndex),
  onChange: () => formStore.setState((state) => ({ focusRevision: state.focusRevision + 1 })),
});

interface FormFillResult {
  status: 'complete' | 'missing' | 'rejected' | 'stale' | 'unavailable';
  missing: LogicalField[];
}
let pendingFieldCommit: Promise<boolean> | null = null;
let fillingRequest = 0;

/**
 * Ends the field edit in progress and waits for every field commit; false when one was
 * refused. Synchronous `true` with nothing to wait for, so a save that follows starts in
 * the same task.
 */
export function settleFieldCommits(): Promise<boolean> | true {
  const pending = pendingFieldCommit;
  if (!pending && !formFieldFocus.active()) return true;
  return (async () => {
    const accepted = await formFieldFocus.commitActive();
    const previousAccepted = pending ? await pending : true;
    return accepted && previousAccepted;
  })();
}

async function prepareFilling(request: number): Promise<FormFillResult['status'] | null> {
  const { sourceGeneration } = documentStore.getState();
  if (!canFillForms()) return 'unavailable';
  const settled = await settleFieldCommits();
  const current = documentStore.getState();
  if (request !== fillingRequest || current.sourceGeneration !== sourceGeneration || !current.doc)
    return 'stale';
  if (!canFillForms()) return 'unavailable';
  if (!settled) return 'rejected';
  formStore.setState({ filling: true, selected: null });
  viewStore.getState().setTool('hand');
  return null;
}

const XFDF_FILTER = { name: 'XFDF', extensions: ['xfdf', 'xml'] };

/** Word an `app.alert` for the user (AFRange rejections in the UI language). */
function alertText(text: string): string {
  const range = rangeAlert(text);
  if (!range) return text;
  if (range.min !== null && range.max !== null)
    return t('forms.scripts.rangeBoth', { min: range.min, max: range.max });
  if (range.min !== null) return t('forms.scripts.rangeMin', { min: range.min });
  return t('forms.scripts.rangeMax', { max: range.max ?? '' });
}

function report(outcome: ScriptOutcome | null): void {
  if (!outcome) return;
  const ui = uiStore.getState();
  if (!outcome.accepted) {
    const lines = (outcome.rejection ?? []).map(alertText).filter(Boolean);
    ui.showError(
      t('forms.scripts.invalidTitle'),
      lines.join('\n') || t('forms.scripts.invalidValue'),
    );
    return;
  }
  // the alerts and the first error say so together, one per line (shell.md, One editor toast)
  const lines = outcome.alerts.slice(0, 3).map(alertText).filter(Boolean);
  const [first] = outcome.errors;
  if (first)
    lines.push(
      t('forms.scripts.error', {
        field: first.field,
        message: first.message,
        count: outcome.errors.length,
      }),
    );
  if (lines.length) showToast(lines.join('\n'), first ? 'error' : 'info');
}

/** Once per document: point out scripts that are not running yet. */
function hintAvailableScripts(): void {
  const st = documentStore.getState();
  if (st.formScriptsHinted || !st.doc) return;
  documentStore.setState({ formScriptsHinted: true });
  try {
    if (hasFormScripts(st.doc)) showToast(t('forms.scripts.available'), 'info');
  } catch {
    /* a hint is optional */
  }
}

/** Recalculate after a bulk change when the user enabled this document's scripts. */
async function recalculate(doc: PdfDocument): Promise<ScriptOutcome | null> {
  return documentStore.getState().formScripts ? runCalculations(doc, getFormScriptRunner()) : null;
}

/** A rejected or stale field commit never adds a history entry. */
async function applyFieldValue(
  pageIndex: number,
  index: number,
  value: string | boolean | string[],
  guard: DocumentOpGuard,
): Promise<boolean> {
  const captured = documentStore.getState();
  const expected = captured.doc;
  if (
    !expected ||
    !canFillForms() ||
    !Number.isInteger(pageIndex) ||
    pageIndex < 0 ||
    pageIndex >= expected.pageCount ||
    !Number.isInteger(index) ||
    index < 0
  )
    return false;
  const field = readFields(expected, pageIndex).find((item) => item.index === index);
  if (
    !field ||
    field.readOnly ||
    field.type === FIELD.SIGNATURE ||
    field.type === FIELD.PUSHBUTTON ||
    field.type === FIELD.UNKNOWN
  )
    return false;
  const assertCurrent = () => {
    guard.assertCurrent?.();
    const current = documentStore.getState();
    if (
      current.doc !== expected ||
      current.sourceGeneration !== captured.sourceGeneration ||
      current.formScripts !== captured.formScripts ||
      current.revision !== captured.revision ||
      current.pageRevisions !== captured.pageRevisions ||
      !canFillForms()
    )
      throw new DocumentOpCancelled();
  };
  let outcome: ScriptOutcome | null = null;
  const ok = await runDocumentOp(
    `fill: ${onPages([pageIndex])}, field "${field.name}"`,
    async (doc) => {
      assertCurrent();
      const target = readFields(doc, pageIndex).find((item) => item.index === index);
      if (!target || target.name !== field.name || target.type !== field.type || target.readOnly)
        throw new DocumentOpCancelled();
      if (!captured.formScripts) setFieldValue(doc, pageIndex, index, value);
      else {
        outcome = await commitFieldValue(doc, pageIndex, index, value, getFormScriptRunner());
        if (!outcome.accepted) throw new DocumentOpCancelled();
      }
    },
    { assertCurrent, onCommitted: guard.onCommitted, run: guard.run },
  );
  if (documentStore.getState().sourceGeneration === captured.sourceGeneration) {
    report(outcome);
    if (ok && !captured.formScripts) hintAvailableScripts();
  }
  return ok;
}

export const formActions = {
  /** Unsigned signature field (PDFium cannot create these; the raw writer appends one). */
  async createSignatureField(
    pageIndex: number,
    rect: FieldSpec['rect'],
    name?: string,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const { doc } = documentStore.getState();
    // Names are document-wide: two fields of one name are one logical field.
    const taken = new Set(doc ? allFields(doc).map((f) => f.field.name) : []);
    let n = 1;
    while (taken.has(`Signature${n}`)) n++;
    const field = name ?? `Signature${n}`;
    return runBytesOp(
      `field: ${onPages([pageIndex])}, "${field}"`,
      (bytes) => addSignatureField(bytes, pageIndex, rect, field),
      guard,
    );
  },
  async create(pageIndex: number, spec: FieldSpec, guard: DocumentOpGuard = {}): Promise<boolean> {
    let name = '';
    const ok = await runDocumentOp(
      `field: ${onPages([pageIndex])}, new`,
      (doc) => {
        const idx = createField(doc, pageIndex, spec);
        name = readFields(doc, pageIndex).find((f) => f.index === idx)?.name ?? '';
      },
      guard,
    );
    if (ok && name) {
      const st = documentStore.getState();
      const found = st.doc
        ? pageFields(st.doc, pageIndex, st.pageRevisions[pageIndex] ?? 0).find(
            (f) => f.name === name,
          )
        : undefined;
      if (found) formStore.getState().select({ pageIndex, index: found.index, name });
    }
    return ok;
  },
  update(
    pageIndex: number,
    index: number,
    patch: FieldPatch,
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    if (patch.name !== undefined) {
      const sel = formStore.getState().selected;
      if (sel && sel.pageIndex === pageIndex && sel.index === index)
        formStore.getState().select({ ...sel, name: patch.name });
    }
    return runDocumentOp(
      `field: ${onPages([pageIndex])}, ${JSON.stringify(patch)}`,
      (doc) => {
        // A tooltip edit rewrites the file, which would invalidate its signatures.
        if (patch.alternateName !== undefined && isSigned(doc))
          throw new UserFacingError(t('forms.tooltipSigned'));
        updateField(doc, pageIndex, index, patch);
      },
      guard,
    );
  },
  /**
   * One field commit at a time: a commit made while another is saving waits for it
   * instead of being refused (and its text reset) by the busy document pipeline.
   */
  setValue(
    pageIndex: number,
    index: number,
    value: string | boolean | string[],
    guard: DocumentOpGuard = {},
  ): Promise<boolean> {
    const { sourceGeneration } = documentStore.getState();
    const previous = pendingFieldCommit;
    const work = (async () => {
      if (previous) await previous.catch(() => false);
      // asked again after each wait: an Undo queued meanwhile may have taken the document
      for (let restores; (restores = settleRestores());) await restores;
      if (documentStore.getState().sourceGeneration !== sourceGeneration) return false;
      return applyFieldValue(pageIndex, index, value, guard);
    })();
    pendingFieldCommit = work;
    void work
      .finally(() => {
        if (pendingFieldCommit === work) pendingFieldCommit = null;
      })
      .catch(() => {
        /* The caller receives committed-acknowledgement errors. */
      });
    return work;
  },
  fillProgress() {
    const { doc, loading } = documentStore.getState();
    return fieldProgress(
      doc && !loading ? logicalFields(allFields(doc)) : [],
      formFieldFocus.active(),
    );
  },
  async navigateField(direction: 1 | -1): Promise<boolean> {
    const active = formFieldFocus.active();
    const request = ++fillingRequest;
    if (await prepareFilling(request)) return false;
    const { doc } = documentStore.getState();
    if (!doc) return false;
    const target = nextField(logicalFields(allFields(doc)), active, direction);
    if (!target) return false;
    formFieldFocus.request(target);
    return true;
  },
  previousField(): Promise<boolean> {
    return formActions.navigateField(-1);
  },
  nextField(): Promise<boolean> {
    return formActions.navigateField(1);
  },
  async finishFilling(): Promise<FormFillResult> {
    const request = ++fillingRequest;
    const blocked = await prepareFilling(request);
    if (blocked) return { status: blocked, missing: [] };
    const current = documentStore.getState();
    const doc = current.doc;
    if (!doc) return { status: 'unavailable', missing: [] };
    const fields = allFields(doc);
    let signatures = new Set<string>();
    if (
      fields.some(
        ({ field }) => field.required && field.type === FIELD.SIGNATURE && !field.readOnly,
      )
    ) {
      const stale = () => {
        const after = documentStore.getState();
        return (
          request !== fillingRequest ||
          after.doc !== doc ||
          after.sourceGeneration !== current.sourceGeneration ||
          after.revision !== current.revision ||
          after.pageRevisions !== current.pageRevisions
        );
      };
      const bytes = await currentDocumentBytes();
      if (!bytes || stale()) return { status: 'stale', missing: [] };
      if (!canFillForms()) return { status: 'unavailable', missing: [] };
      signatures = await completedSignatureFields(doc, bytes);
      if (stale()) return { status: 'stale', missing: [] };
    }
    const missing = missingRequiredFields(fields, (field) =>
      signatures.has(logicalFieldKey(field)),
    );
    if (missing[0]) formFieldFocus.request(missing[0].target);
    return { status: missing.length ? 'missing' : 'complete', missing };
  },
  async chooseStaticMark(kind: StaticFormMark): Promise<boolean> {
    const generation = documentStore.getState().sourceGeneration;
    const request = ++fillingRequest;
    if (
      !(await settleFieldCommits()) ||
      generation !== documentStore.getState().sourceGeneration ||
      request !== fillingRequest
    )
      return false;
    const { doc, loading } = documentStore.getState();
    if (
      !doc ||
      loading ||
      doc.isDisposed ||
      (!isOwnerUnlocked(doc) && !readPermissions(doc).annotate)
    )
      return false;
    annotationStore.getState().setStamp({
      kind: 'image',
      image: staticFormMark(kind),
      width: 24,
      labelKey: `forms.fill.${kind}`,
    });
    viewStore.getState().setTool('stamp');
    return true;
  },
  async remove(pageIndex: number, index: number, guard: DocumentOpGuard = {}): Promise<boolean> {
    const ok = await runDocumentOp(
      `field: ${onPages([pageIndex])}, one deleted`,
      // a signed file keeps its old revisions (and the value in them) to keep its signatures
      (doc) => deleteField(doc, pageIndex, index, !isSigned(doc)),
      guard,
    );
    if (ok) formStore.getState().select(null);
    return ok;
  },
  async reset(guard: DocumentOpGuard = {}): Promise<boolean> {
    let outcome: ScriptOutcome | null = null;
    const ok = await runDocumentOp(
      'reset: every form field',
      async (doc) => {
        resetFields(doc);
        outcome = await recalculate(doc);
      },
      guard,
    );
    report(outcome);
    return ok;
  },
  /** Allow or stop this document's calculation / validation scripts. */
  setScriptsEnabled(on: boolean): void {
    documentStore.getState().setFormScripts(on);
  },
  flatten(guard: DocumentOpGuard = {}): Promise<boolean> {
    return runDocumentOp('flatten: every form field', (doc) => flattenForms(doc), guard);
  },
  async exportXfdf(): Promise<boolean> {
    const captured = documentStore.getState();
    const source = captured.doc;
    if (!source || source.isDisposed || captured.loading) return false;
    const isCurrent = () => {
      const current = documentStore.getState();
      return (
        current.doc === source &&
        !source.isDisposed &&
        !current.loading &&
        current.sourceGeneration === captured.sourceGeneration &&
        current.revision === captured.revision &&
        current.pageRevisions === captured.pageRevisions &&
        (isOwnerUnlocked(source) || readPermissions(source).copy)
      );
    };
    if (!isCurrent()) return false;
    const sourceName = captured.file?.name ?? 'form.pdf';
    const xml = await readDocument('export', (doc) =>
      doc === source && isCurrent() ? exportXfdf(doc, sourceName) : null,
    );
    if (!xml || !isCurrent()) return false;
    const name = sourceName.replace(/\.pdf$/i, '') + '.xfdf';
    return (await getPlatform().saveAs(name, new TextEncoder().encode(xml), [XFDF_FILTER])).ok;
  },
  async importXfdf(): Promise<boolean> {
    const [file] = await getPlatform().openFiles({ filters: [XFDF_FILTER] });
    if (!file) return false;
    const xml = new TextDecoder().decode(file.bytes);
    let applied = 0;
    let outcome: ScriptOutcome | null = null;
    const ok = await runDocumentOp('import: form fields', async (doc) => {
      applied = importXfdf(doc, xml).applied;
      outcome = await recalculate(doc);
    });
    if (ok) showToast(t('forms.imported', { count: applied }), 'success');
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

documentStore.subscribe((state, prev) => {
  if (state.sourceGeneration !== prev.sourceGeneration) {
    formFieldFocus.sync();
    formStore.setState({ selected: null, filling: false });
  }
  if (state.doc !== prev.doc) {
    const sel = formStore.getState().selected;
    if (!state.doc || !sel) {
      if (!state.doc) formStore.getState().select(null);
      return;
    }
    const found = pageFields(
      state.doc,
      sel.pageIndex,
      state.pageRevisions[sel.pageIndex] ?? 0,
    ).find((f) => f.name === sel.name);
    if (!found) formStore.getState().select(null);
    else if (found.index !== sel.index) formStore.getState().select({ ...sel, index: found.index });
  }
});
