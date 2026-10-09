// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  createField,
  FIELD,
  flattenForms,
  readFields,
  setFieldValue,
  updateField,
} from '@/engine/pdfium/forms';
import { extractPageText } from '@/engine/pdfium/text';
import { makeFixture } from './helpers/fixtures';

it('flattened auto-size text fields keep their filled value after save and reopen', async () => {
  let doc = await PdfDocument.open(await makeFixture('blank'));
  const reopen = async () => {
    const bytes = doc.save();
    doc.dispose();
    doc = await PdfDocument.open(bytes);
  };
  try {
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'email',
      rect: { left: 72, bottom: 476, right: 300, top: 500 },
    });
    await reopen();
    setFieldValue(doc, 0, 0, 'ada@example.org');
    await reopen();
    expect(readFields(doc, 0)[0].value).toBe('ada@example.org');
    flattenForms(doc);
    await reopen();
    expect(readFields(doc, 0)).toHaveLength(0);
    expect(extractPageText(doc, 0)).toContain('ada@example.org');
  } finally {
    doc.dispose();
  }
});

it('switching a filled field to auto-size keeps its flattened text', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  try {
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      name: 'email',
      fontSize: 12,
      rect: { left: 72, bottom: 476, right: 300, top: 500 },
    });
    setFieldValue(doc, 0, 0, 'ada@example.org');
    updateField(doc, 0, 0, { fontSize: 0 });
    flattenForms(doc);
    const saved = await PdfDocument.open(doc.save());
    try {
      expect(readFields(saved, 0)).toHaveLength(0);
      expect(extractPageText(saved, 0)).toContain('ada@example.org');
    } finally {
      saved.dispose();
    }
  } finally {
    doc.dispose();
  }
});
