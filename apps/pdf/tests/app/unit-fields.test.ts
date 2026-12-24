// SPDX-License-Identifier: Apache-2.0
// Units inside number fields (docs/spec/shell.md, UI consistency › Units inside number fields):
// every PDF length, size, angle and percentage field shows its unit (pt for lengths and sizes)
// inside the field, as the field's description, and a typed value with a unit converts.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { annotationActions } from '@/app/annotations/annotationActions';
import { decorationActions } from '@/app/document/decoration-actions';
import { pageActions } from '@/app/document/pageActions';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import AnnotationProperties from '@/app/components/panels/AnnotationProperties.svelte';
import WatermarkDialog from '@/app/components/dialogs/WatermarkDialog.svelte';
import BatesDialog from '@/app/components/dialogs/BatesDialog.svelte';
import HeaderFooterDialog from '@/app/components/dialogs/HeaderFooterDialog.svelte';
import PageNumbersDialog from '@/app/components/dialogs/PageNumbersDialog.svelte';
import BackgroundDialog from '@/app/components/dialogs/BackgroundDialog.svelte';
import CropDialog from '@/app/components/dialogs/CropDialog.svelte';
import NumberInput from '@/app/components/dialogs/NumberInput.svelte';

const defaultStyle = { ...annotationStore.getState().style };

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore
    .getState()
    .openBytes({ name: 'units.pdf', bytes: await makeFixture('two-pages') });
  viewStore.setState({ currentPage: 0, selectedPages: [] });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  annotationStore.setState({ style: { ...defaultStyle }, selected: null, editing: null });
  vi.restoreAllMocks();
});

/** The unit a field shows: the text of the element that describes it. */
function unitOf(field: HTMLElement): string | null | undefined {
  const id = field.getAttribute('aria-describedby');
  return id ? document.getElementById(id)?.textContent : null;
}
const field = (name: string | RegExp) => screen.getByRole('textbox', { name });
function type(input: HTMLElement, value: string) {
  flushSync(() => fireEvent.input(input, { target: { value } }));
  flushSync(() => fireEvent.blur(input));
}
const noop = () => {};

it('pdf: the font size field shows its unit', () => {
  renderSvelte(EditTab, {});
  expect(unitOf(command('ribbon.edit.font.size'))).toBe('pt');
});

it('pdf: annotation properties show pt for width and font size, % for opacity, and convert a typed unit', async () => {
  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 50, bottom: 600, right: 250, top: 650 },
    contents: 'Sized',
    fontSize: 12,
    strokeWidth: 1,
  });
  renderSvelte(AnnotationProperties, {});
  const width = command<HTMLInputElement>('annot-props.width');
  const size = command<HTMLInputElement>('annot-props.fontSize');
  const opacity = command<HTMLInputElement>('annot-props.opacity');
  expect(unitOf(width)).toBe('pt');
  expect(unitOf(size)).toBe('pt');
  expect(unitOf(opacity)).toBe('%');
  // 32 px = 24 pt
  type(size, '32px');
  await waitFor(() =>
    expect(readAnnotations(documentStore.getState().doc!, 0)[0]!.fontSize).toBe(24),
  );
});

it('pdf: annotation opacity is one change when the typing is done, not one per key', async () => {
  await annotationActions.create(0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 50, bottom: 600, right: 200, top: 700 },
    opacity: 1,
  });
  renderSvelte(AnnotationProperties, {});
  const update = vi.spyOn(annotationActions, 'update');
  const opacity = command<HTMLInputElement>('annot-props.opacity');
  for (const value of ['4', '40']) flushSync(() => fireEvent.input(opacity, { target: { value } }));
  expect(update).not.toHaveBeenCalled();
  flushSync(() => fireEvent.change(opacity, { target: { value: '40' } }));
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0]![2]).toEqual({ opacity: 0.4 });
  // a value that ends unreadable shows the annotation's opacity again
  for (const value of ['6', '60', '60em'])
    flushSync(() => fireEvent.input(opacity, { target: { value } }));
  flushSync(() => fireEvent.change(opacity, { target: { value: '60em' } }));
  expect(update).toHaveBeenCalledTimes(1);
  expect(opacity.value).toBe('40');
});

it('pdf: a measuring field in ft or m converts a typed length', () => {
  renderSvelte(NumberInput, { value: 3, unit: 'ft', 'aria-label': 'Known length' });
  const known = field('Known length') as HTMLInputElement;
  expect(unitOf(known)).toBe('ft');
  type(known, '12in');
  expect(known.value).toBe('1');
  // a short length in a large unit keeps its digits
  type(known, '1in');
  expect(known.value).toBe('0.0833');
  // a tiny length is not shown as 0, typed plainly or in scientific notation
  type(known, '0.00001');
  expect(known.value).toBe('0.00001');
  type(known, '2e-6');
  expect(known.value).toBe('0.000002');
});

it('pdf: the watermark dialog shows pt, ° and % and converts a typed size', async () => {
  const watermark = vi.spyOn(decorationActions, 'watermark').mockResolvedValue(true);
  renderSvelte(WatermarkDialog, { onClose: noop });
  expect(unitOf(field('Size'))).toBe('pt');
  expect(unitOf(field('Opacity'))).toBe('%');
  expect(unitOf(field('Rotation'))).toBe('°');
  type(field('Size'), '1in');
  flushSync(() => fireEvent.click(screen.getByRole('button', { name: 'Apply' })));
  await waitFor(() => expect(watermark).toHaveBeenCalledOnce());
  expect(watermark.mock.calls[0]![0].style?.size).toBe(72);
  flushSync(() => fireEvent.click(screen.getByRole('radio', { name: 'Image' })));
  expect(unitOf(field('Width (% of page)'))).toBe('%');
});

it('pdf: the Bates dialog shows pt for its margin and size', async () => {
  const bates = vi.spyOn(decorationActions, 'bates').mockResolvedValue(true);
  renderSvelte(BatesDialog, { onClose: noop });
  expect(unitOf(field('Margin'))).toBe('pt');
  expect(unitOf(field('Size'))).toBe('pt');
  // 16 px = 12 pt
  type(field('Size'), '16px');
  flushSync(() => fireEvent.click(screen.getByRole('button', { name: 'Apply' })));
  await waitFor(() => expect(bates).toHaveBeenCalledOnce());
  expect(bates.mock.calls[0]![0].style.size).toBe(12);
});

it.each([
  ['header and footer', HeaderFooterDialog],
  ['page numbers', PageNumbersDialog],
] as const)('pdf: the %s dialog shows pt for its size and margin', (_name, dialog) => {
  renderSvelte(dialog, { onClose: noop });
  expect(unitOf(field('Size'))).toBe('pt');
  expect(unitOf(field('Margin'))).toBe('pt');
});

it('pdf: the background dialog shows % for its opacity', () => {
  renderSvelte(BackgroundDialog, { onClose: noop });
  expect(unitOf(field('Opacity'))).toBe('%');
});

it('pdf: the crop margins show the chosen unit and convert a typed one', async () => {
  const crop = vi.spyOn(pageActions, 'crop').mockResolvedValue(undefined as never);
  renderSvelte(CropDialog, { onClose: noop });
  const left = screen.getByTestId('crop-left');
  expect(unitOf(left)).toBe('mm');
  flushSync(() => fireEvent.click(screen.getByRole('combobox')));
  flushSync(() => fireEvent.click(screen.getByRole('option', { name: 'pt' })));
  expect(unitOf(left)).toBe('pt');
  type(left, '1in');
  flushSync(() => fireEvent.click(screen.getByTestId('crop-submit')));
  await waitFor(() => expect(crop).toHaveBeenCalledOnce());
  expect(crop.mock.calls[0]![1]).toMatchObject({ left: 72 });
});
