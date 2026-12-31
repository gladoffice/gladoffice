// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { sameBytes } from '@gladoffice/platform/same-bytes';
import { PDFDocument, PDFName, PDFNull, PDFString } from 'pdf-lib';
import '../engine/helpers/pdfium';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { PdfDocument } from '@/engine/pdfium/document';
import { readAccessibility } from '@/engine/pdfium/accessibility';
import { readPdfSections } from '@/headless/read-sections';

/** Three pages: a named field with and without a tooltip, and a page whose Tab order is set. */
async function form(complete: boolean): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const pages = [0, 1, 2].map(() => pdf.addPage([300, 300]));
  for (const [at, name] of [
    [0, 'first'],
    [1, 'second'],
  ] as const) {
    const field = pdf.getForm().createTextField(name);
    field.addToPage(pages[at]!, { x: 20, y: 200, width: 100, height: 20 });
    if (at === 0) field.addToPage(pages[0]!, { x: 20, y: 100, width: 100, height: 20 });
    if (complete || at === 1) field.acroField.dict.set(PDFName.of('TU'), PDFString.of('Your name'));
  }
  pages[1]!.node.set(PDFName.of('Tabs'), PDFName.of('S'));
  if (!complete) pages[0]!.node.set(PDFName.of('Tabs'), PDFNull);
  if (complete) {
    pages[0]!.node.set(PDFName.of('Tabs'), PDFName.of('R'));
    pdf.setTitle('Form');
    pdf.catalog.set(PDFName.of('Lang'), PDFString.of('en'));
    pdf.catalog.set(PDFName.of('MarkInfo'), pdf.context.obj({ Marked: true }));
  }
  return pdf.save();
}

let dialog: ReturnType<typeof mount> | undefined;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
});
afterEach(async () => {
  if (dialog) await unmount(dialog);
  dialog = undefined;
  document.body.replaceChildren();
});

it('a PDF reports the title, language, tags, field tooltips and Tab order it lacks', async () => {
  const lacking = await PdfDocument.open(await form(false));
  const before = lacking.save();
  expect(readAccessibility(lacking)).toEqual({
    tagged: false,
    title: false,
    language: false,
    fieldsWithoutTooltip: [{ page: 1, name: 'first' }],
    pagesWithoutTabOrder: [1],
  });
  // reading it changes nothing in it
  expect(sameBytes(lacking.save(), before)).toBe(true);
  lacking.dispose();
  const whole = await PdfDocument.open(await form(true));
  expect(readAccessibility(whole)).toEqual({
    tagged: true,
    title: true,
    language: true,
    fieldsWithoutTooltip: [],
    pagesWithoutTabOrder: [],
  });
  whole.dispose();
});

it('pdf read --with accessibility gives the same report', async () => {
  const read = await readPdfSections(await form(false), {
    pages: [1],
    sections: ['accessibility'],
  });
  expect(read).toEqual({
    accessibility: {
      tagged: false,
      title: false,
      language: false,
      fields_without_tooltip: [{ page: 1, name: 'first' }],
      pages_without_tab_order: [1],
    },
  });
});

it('Document Properties lists what a PDF lacks, the title until one is typed', async () => {
  await documentStore.getState().openBytes({ name: 'form.pdf', bytes: await form(false) });
  dialog = mount(PropertiesDialog, { target: document.body, props: { onClose: () => {} } });
  flushSync();
  const rows = () =>
    [...(screen.queryByTestId('prop-accessibility')?.children ?? [])].map((row) => row.textContent);
  await waitFor(() =>
    expect(rows()).toEqual([
      'No title',
      'No language',
      'No tags for screen readers',
      'Form fields without a tooltip: 1 (pages: 1)',
      'No Tab order set (pages: 1)',
    ]),
  );
  const title = screen.getByLabelText<HTMLInputElement>('Title');
  title.value = 'Form';
  title.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  expect(rows()).not.toContain('No title');
  await unmount(dialog);
  await documentStore.getState().openBytes({ name: 'whole.pdf', bytes: await form(true) });
  dialog = mount(PropertiesDialog, { target: document.body, props: { onClose: () => {} } });
  await waitFor(() =>
    expect(rows()).toEqual(['Title, language, tags and form fields: nothing missing']),
  );
});
