// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { screen } from '@testing-library/dom';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { fromPdfDate, writeMetadata } from '@/engine/pdfium/metadata';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';
import CommentsPanel from '@/app/components/panels/CommentsPanel.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { changeLanguage, initI18n } from '@/app/i18n';

let comments: ReturnType<typeof mount>;
const DATE = 'D:20260304050607Z';

beforeEach(async () => {
  await initI18n();
  const doc = await PdfDocument.open(await makeFixture('blank'));
  writeMetadata(doc, { creationDate: DATE, modDate: DATE });
  createAnnotation(doc, 0, {
    subtype: 1,
    name: 'dated',
    contents: 'Dated note',
    rect: { left: 10, bottom: 10, right: 30, top: 30 },
  });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore.getState().openBytes({ name: 'dated.pdf', bytes });
});

afterEach(async () => {
  if (comments) await unmount(comments);
  document.body.replaceChildren();
  useDocumentStore.getState().close();
  await changeLanguage('en');
});

it('PDF dates in properties and comments follow the UI language', async () => {
  await changeLanguage('de');
  const german = fromPdfDate(DATE)!.toLocaleString('de');
  expect(german).not.toBe(fromPdfDate(DATE)!.toLocaleString('en'));
  const properties = mount(PropertiesDialog, {
    target: document.body,
    props: { onClose: () => {} },
  });
  flushSync();
  expect(screen.getAllByText(german).length).toBeGreaterThan(0);
  await unmount(properties);
  const modified = readAnnotations(useDocumentStore.getState().doc!, 0)[0]!.modified;
  const target = document.createElement('div');
  document.body.append(target);
  comments = mount(CommentsPanel, { target });
  flushSync();
  expect(target.textContent).toContain(fromPdfDate(modified)!.toLocaleString('de'));
});
