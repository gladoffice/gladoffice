// SPDX-License-Identifier: Apache-2.0
// Field tools placed through the form layer, and the field properties panel editing a field.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command, pickColor, queryCommand } from './helpers/commands';
import FormLayer from '@/app/components/stage/FormLayer.svelte';
import FieldProperties from '@/app/components/panels/FieldProperties.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { allFields, createField, FIELD, readFields, type FormField } from '@/engine/pdfium/forms';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore, type Tool } from '@/app/stores/viewStore';
import { historyStore } from '@/app/stores/historyStore';
import { formActions, formStore } from '@/app/forms/formActions';
import { rgbToHex } from '@/app/annotations/annotationActions';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

const H = 842;

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.getState().setTool('hand');
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
});

async function open(bytes?: Uint8Array) {
  await documentStore
    .getState()
    .openBytes({ name: 'fields.pdf', bytes: bytes ?? (await makeFixture('blank')) });
}
function pointer(element: HTMLElement, type: string, x: number, y: number) {
  element.setPointerCapture = vi.fn();
  flushSync(() =>
    fireEvent(element, new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y })),
  );
}
async function committed(count: number) {
  await waitFor(() => {
    expect(historyStore.getState().past).toHaveLength(count);
    expect(blocked()).toBe(false);
  });
  flushSync();
}
const live = (): FormField[] => readFields(documentStore.getState().doc!, 0);
async function saved(): Promise<FormField[]> {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return readFields(doc, 0);
  } finally {
    doc.dispose();
  }
}
function formLayer() {
  return renderSvelte(FormLayer, { pageIndex: 0, zoom: 1, revision: 0, design: true }).getByTestId(
    'form-layer-0',
  );
}
/** Click a field tool on the page (no drag, so the default size applies). */
function clickTool(layer: HTMLElement, tool: Tool, x: number, y: number) {
  flushSync(() => viewStore.getState().setTool(tool));
  pointer(layer, 'pointerdown', x, y);
  pointer(layer, 'pointerup', x, y);
}

it('radio button tool places 14pt radios that join one group with ChoiceN export values', async () => {
  await open();
  const props = { pageIndex: 0, zoom: 1, revision: 0, design: true };
  const view = renderSvelte(FormLayer, props);
  const layer = view.getByTestId('form-layer-0');
  clickTool(layer, 'field-radio', 100, 100);
  await committed(1);
  expect(viewStore.getState().tool).toBe('hand');
  // The layer reads fields at its revision; re-render at the new one so the second radio joins.
  await cleanupSvelte();
  const next = renderSvelte(FormLayer, {
    ...props,
    revision: documentStore.getState().pageRevisions[0] ?? 0,
  });
  clickTool(next.getByTestId('form-layer-0'), 'field-radio', 100, 140);
  await committed(2);
  const radios = await saved();
  expect(radios.map((f) => f.type)).toEqual([FIELD.RADIOBUTTON, FIELD.RADIOBUTTON]);
  expect(radios[0]!.name).toBe(radios[1]!.name);
  expect(radios.map((f) => f.exportValue)).toEqual(['Choice1', 'Choice2']);
  expect(radios[0]!.rect).toMatchObject({ left: 100, top: H - 100, right: 114, bottom: H - 114 });
  expect(formStore.getState().selected?.name).toBe(radios[0]!.name);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(1);
});

it('combo box, list box and button tools place default-size fields with their defaults', async () => {
  await open();
  const layer = formLayer();
  clickTool(layer, 'field-combo', 50, 100);
  await committed(1);
  clickTool(layer, 'field-list', 50, 200);
  await committed(2);
  clickTool(layer, 'field-button', 50, 300);
  await committed(3);
  const [combo, list, button] = await saved();
  const labels = (f: FormField) => f.options?.map((o) => o.label);
  expect(combo!.type).toBe(FIELD.COMBOBOX);
  expect(labels(combo!)).toEqual(['Option 1', 'Option 2', 'Option 3']);
  expect(combo!.rect).toMatchObject({ left: 50, top: H - 100, bottom: H - 122 });
  expect(combo!.rect.right - combo!.rect.left).toBeCloseTo(160, 0);
  expect(list!.type).toBe(FIELD.LISTBOX);
  expect(labels(list!)).toEqual(['Option 1', 'Option 2', 'Option 3']);
  expect(list!.rect.top - list!.rect.bottom).toBeCloseTo(60, 0);
  expect(button!.type).toBe(FIELD.PUSHBUTTON);
  expect(button!.rect.top - button!.rect.bottom).toBeCloseTo(22, 0);
  expect(formStore.getState().selected?.name).toBe(button!.name);
  expect(await undoDocumentOp()).toBe(true);
  expect(live().map((f) => f.type)).toEqual([FIELD.COMBOBOX, FIELD.LISTBOX]);
});

it('a dragged field tool uses the dragged rectangle', async () => {
  await open();
  const layer = formLayer();
  flushSync(() => viewStore.getState().setTool('field-list'));
  pointer(layer, 'pointerdown', 60, 60);
  pointer(layer, 'pointermove', 260, 160);
  pointer(layer, 'pointerup', 260, 160);
  await committed(1);
  expect((await saved())[0]!.rect).toMatchObject({
    left: 60,
    right: 260,
    top: H - 60,
    bottom: H - 160,
  });
});

it('signature field tool places an unsigned SignatureN field of default size', async () => {
  await open();
  const layer = formLayer();
  clickTool(layer, 'field-signature', 80, 120);
  await committed(1);
  expect(viewStore.getState().tool).toBe('hand');
  const [signature] = await saved();
  expect(signature!.type).toBe(FIELD.SIGNATURE);
  expect(signature!.name).toBe('Signature1');
  expect(signature!.rect.left).toBeCloseTo(80, 0);
  expect(signature!.rect.top).toBeCloseTo(H - 120, 0);
  expect(signature!.rect.top - signature!.rect.bottom).toBeCloseTo(40, 0);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
});

it('signature fields on different pages get different names', async () => {
  await open(await makeFixture('two-pages'));
  const rect = { left: 72, bottom: 100, right: 272, top: 140 };
  expect(await formActions.createSignatureField(0, rect)).toBe(true);
  expect(await formActions.createSignatureField(1, rect)).toBe(true);
  const names = allFields(documentStore.getState().doc!).map((f) => f.field.name);
  expect(names).toEqual(['Signature1', 'Signature2']);
});

async function openTextAndCombo() {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'city',
    fontSize: 12,
    rect: { left: 50, bottom: 700, right: 250, top: 722 },
  });
  createField(doc, 0, {
    type: FIELD.COMBOBOX,
    name: 'country',
    options: ['France', 'Spain'],
    rect: { left: 50, bottom: 600, right: 250, top: 622 },
  });
  await open(doc.save());
  doc.dispose();
}
function selectField(index: number) {
  const field = live().find((f) => f.index === index)!;
  formStore.getState().select({ pageIndex: 0, index, name: field.name });
  return renderSvelte(FieldProperties, {});
}
function commitInput(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  fireEvent.input(input, { target: { value } });
  fireEvent.change(input);
  fireEvent.blur(input);
}

it('field properties set a tooltip, max length, font size and text colour with undo', async () => {
  await openTextAndCombo();
  selectField(0);
  const city = () => live()[0]!;
  commitInput(command<HTMLInputElement>('field-props.tooltip'), 'Your city');
  await committed(1);
  expect(city().alternateName).toBe('Your city');
  commitInput(command<HTMLInputElement>('field-props.maxLen'), '8');
  await committed(2);
  expect(city().maxLen).toBe(8);
  const size = command<HTMLInputElement>('field-props.fontSize');
  // the font size shows its unit, pt; a size typed in px converts (16pt)
  expect(document.getElementById(size.getAttribute('aria-describedby')!)).toHaveTextContent('pt');
  commitInput(size, '21.333px');
  await committed(3);
  expect(city().fontSize).toBeCloseTo(16, 0);
  await pickColor(command('field-props.textColor'), 'Blue');
  await committed(4);
  expect(rgbToHex(city().textColor ?? null)).toBe('#0070c0');

  const [stored] = await saved();
  expect(stored!.alternateName).toBe('Your city');
  expect(stored!.maxLen).toBe(8);
  expect(stored!.fontSize).toBeCloseTo(16, 0);
  expect(rgbToHex(stored!.textColor ?? null)).toBe('#0070c0');

  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(city().textColor ?? null)).not.toBe('#0070c0');
  expect(await undoDocumentOp()).toBe(true);
  expect(city().fontSize).toBeCloseTo(12, 0);
  expect(await undoDocumentOp()).toBe(true);
  expect(city().maxLen ?? 0).toBe(0);
  expect(await undoDocumentOp()).toBe(true);
  expect(city().alternateName).toBe('');
});

it('field properties set and clear the border and background colours with undo', async () => {
  await openTextAndCombo();
  selectField(0);
  const city = () => live()[0]!;
  await pickColor(command('field-props.border'), 'Dark Blue');
  await committed(1);
  expect(rgbToHex(city().borderColor)).toBe('#002060');
  await pickColor(command('field-props.background'), 'Light Green');
  await committed(2);
  expect(rgbToHex(city().backgroundColor)).toBe('#92d050');
  let stored = (await saved())[0]!;
  expect(rgbToHex(stored.borderColor)).toBe('#002060');
  expect(rgbToHex(stored.backgroundColor)).toBe('#92d050');

  flushSync(() => fireEvent.click(command('field-props.border.clear')));
  await committed(3);
  expect(city().borderColor).toBeNull();
  flushSync(() => fireEvent.click(command('field-props.background.clear')));
  await committed(4);
  expect(city().backgroundColor).toBeNull();
  expect(queryCommand('field-props.border.clear')).toBeNull();
  expect(queryCommand('field-props.background.clear')).toBeNull();
  stored = (await saved())[0]!;
  expect(stored.borderColor).toBeNull();
  expect(stored.backgroundColor).toBeNull();

  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(city().backgroundColor)).toBe('#92d050');
  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(city().borderColor)).toBe('#002060');
});

it('field properties replace a choice field options list, one per line, with undo', async () => {
  await openTextAndCombo();
  selectField(1);
  const options = command<HTMLTextAreaElement>('field-props.options');
  expect(options).toHaveValue('France\nSpain');
  // Unchanged text commits nothing.
  fireEvent.blur(options);
  commitInput(options, ' Italy \n\nPortugal\nGreece\n');
  await committed(1);
  const labels = (f: FormField) => f.options?.map((o) => o.label);
  expect(labels(live()[1]!)).toEqual(['Italy', 'Portugal', 'Greece']);
  expect(labels((await saved())[1]!)).toEqual(['Italy', 'Portugal', 'Greece']);
  expect(await undoDocumentOp()).toBe(true);
  expect(labels(live()[1]!)).toEqual(['France', 'Spain']);
});

it('renaming a field keeps the next property field, its focus and what is typed in it', async () => {
  await openTextAndCombo();
  selectField(0);
  const name = command<HTMLInputElement>('field-props.name');
  name.focus();
  fireEvent.input(name, { target: { value: 'town' } });
  // Tab: the rename is saved while the user types on
  const tooltip = command<HTMLInputElement>('field-props.tooltip');
  tooltip.focus();
  fireEvent.input(tooltip, { target: { value: 'Your to' } });
  await committed(1);
  expect(live()[0]!.name).toBe('town');
  expect(command('field-props.tooltip')).toBe(tooltip);
  expect(document.activeElement).toBe(tooltip);
  expect(tooltip).toHaveValue('Your to');
});
