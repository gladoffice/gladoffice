// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { numberedPages } from '../engine/helpers/page-tools';
import { command } from './helpers/commands';
import { cleanupSvelte, renderSvelte } from './svelte-render';
import { initI18n } from '@/app/i18n.svelte';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, FIELD_FLAG, readFields } from '@/engine/pdfium/forms';
import { createAnnotation, ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { writeMetadata } from '@/engine/pdfium/metadata';
import { writeBookmarks } from '@/engine/pdfium/bookmarks';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { formStore } from '@/app/forms/formActions';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { typedIn } from '@/app/document/turns';
import FieldProperties from '@/app/components/panels/FieldProperties.svelte';
import AnnotationProperties from '@/app/components/panels/AnnotationProperties.svelte';
import BookmarksPanel from '@/app/components/panels/BookmarksPanel.svelte';
import PropertiesDialog from '@/app/components/dialogs/PropertiesDialog.svelte';

afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
});

describe('untouched PDF properties', () => {
  it.each(['value', 'tooltip', 'options', 'bookmark', 'annotation', 'properties'])(
    '%s',
    async (part) => {
      await initI18n();
      const pdf = await PdfDocument.open(await numberedPages(1));
      const rect = { left: 20, bottom: 100, right: 200, top: 160 };
      const lines = 'Main Street\r\nLondon';
      createField(pdf, 0, {
        type: FIELD.TEXTFIELD,
        rect,
        name: 'Address',
        value: lines,
        alternateName: 'Street\nCity',
        flags: FIELD_FLAG.MULTILINE,
      });
      createField(pdf, 0, {
        type: FIELD.COMBOBOX,
        rect: { ...rect, top: 250, bottom: 225 },
        name: 'Country',
        options: ['', 'France', 'Spain'],
      });
      createAnnotation(pdf, 0, {
        subtype: ANNOT.SQUARE,
        rect,
        author: 'J. Smith\r\nEditorial',
        contents: lines,
        strokeWidth: 1.375,
        opacity: 0.456,
      });
      writeBookmarks(pdf, [{ title: 'Introduction ', pageIndex: 0, y: 456.75, children: [] }]);
      writeMetadata(pdf, { title: lines, author: 'J. Smith', custom: { Edition: 'Spring' } });
      const bytes = pdf.save();
      pdf.dispose();
      await documentStore.getState().openBytes({ name: 'form.pdf', bytes });
      const doc = documentStore.getState().doc!;
      if (part === 'properties') {
        const onClose = vi.fn();
        renderSvelte(PropertiesDialog, { onClose });
        fireEvent.click(screen.getByTestId('prop-submit'));
        await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
      } else if (part === 'bookmark') {
        renderSvelte(BookmarksPanel, {});
        flushSync(() => fireEvent.dblClick(screen.getByTestId('bookmark-0')));
        fireEvent.keyDown(command('bookmarks.Rename.input'), { key: 'Enter' });
      } else if (part === 'annotation') {
        const { name, index } = readAnnotations(doc, 0)[0]!;
        annotationStore.getState().select({ name, index, pageIndex: 0 });
        renderSvelte(AnnotationProperties, {});
        for (const field of [
          screen.getByRole('textbox', { name: 'Author' }),
          command('annot-props.width'),
          command('annot-props.opacity'),
          screen.getByTestId('prop-contents'),
        ]) {
          field.focus();
          field.blur();
        }
      } else {
        const { name, index } = readFields(doc, 0)[part === 'options' ? 1 : 0]!;
        formStore.getState().select({ name, index, pageIndex: 0 });
        renderSvelte(FieldProperties, {});
        const field = command('field-props.' + part);
        field.focus();
        field.blur();
      }
      await typedIn();
      expect(historyStore.getState().past).toHaveLength(0);
      expect(await currentDocumentBytes()).toEqual(bytes);
    },
  );
});
