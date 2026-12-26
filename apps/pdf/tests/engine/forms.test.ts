// SPDX-License-Identifier: Apache-2.0
import { zlibSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  createField,
  deleteField,
  FIELD,
  FIELD_FLAG,
  type FieldType,
  flattenForms,
  readFields,
  resetFields,
  setFieldValue,
  updateField,
} from '@/engine/pdfium/forms';
import { exportXfdf, importFormData, importXfdf, parseXfdfValues } from '@/engine/forms/xfdf';
import { parseFdfValues } from '@/engine/forms/fdf';
import { fromLatin1, toLatin1 } from '@/engine/text/pdfdoc/bytes';
import { extractPageText } from '@/engine/pdfium/text';
import { appearanceOf } from '@/engine/pdfium/undrawn-text';
import { renderPage } from '@/engine/pdfium/render';
import { makeFixture } from './helpers/fixtures';
import { buildClassicPdf } from './text/pdfFixtures';
import { readFileSync } from 'node:fs';
import { readUtf16 } from '@/engine/pdfium/memory';
import { encryptDocument, isEncrypted } from '@/engine/pdfium/security';

async function reopen(doc: PdfDocument): Promise<PdfDocument> {
  const bytes = doc.save();
  doc.dispose();
  return PdfDocument.open(bytes);
}

/** An FDF file as Acrobat writes it, with its line of bytes above 127. */
const fdf = (fields: string, objects = '') =>
  fromLatin1(
    `%FDF-1.2\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<</FDF<</F(form.pdf)/Fields[${fields}]>>>>\nendobj\n${objects}trailer\n<</Root 1 0 R>>\n%%EOF\n`,
  );

describe('forms engine', () => {
  function nativeTooltip(doc: PdfDocument): string {
    const annot = doc.m.FPDFPage_GetAnnot(doc.page(0), 0);
    try {
      return readUtf16(doc.m, (b, n) =>
        doc.m.FPDFAnnot_GetFormFieldAlternateName(doc.form, annot, b, n),
      );
    } finally {
      doc.m.FPDFPage_CloseAnnot(annot);
    }
  }
  for (const algorithm of ['RC4-40', 'RC4-128', 'AES-128', 'AES-256-R5', 'AES-256']) {
    for (const password of ['open', 'owner']) {
      it(`writes Unicode tooltips to the field dictionary under ${algorithm} using the ${password} password`, async () => {
        const bytes = new Uint8Array(readFileSync(`tests/fixtures/encryption/${algorithm}.pdf`));
        const doc = await PdfDocument.open(bytes, password);
        createField(doc, 0, {
          type: FIELD.TEXTFIELD,
          rect: { left: 30, bottom: 50, right: 200, top: 75 },
          name: 'name',
          alternateName: '姓名 — Name 𠀀',
        });
        const saved = doc.save();
        doc.dispose();
        await expect(PdfDocument.open(saved)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
        const reopened = await PdfDocument.open(saved, password);
        expect(isEncrypted(reopened)).toBe(true);
        expect(nativeTooltip(reopened)).toBe('姓名 — Name 𠀀');
        updateField(reopened, 0, 0, { alternateName: '' });
        const cleared = await PdfDocument.open(reopened.save(), password);
        expect(nativeTooltip(cleared)).toBe('');
        reopened.dispose();
        cleared.dispose();
      });
    }
  }
  it('writes tooltips when encryption is added in the same save', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 30, bottom: 50, right: 200, top: 75 },
      name: 'name',
      alternateName: 'Your name',
    });
    encryptDocument(doc, { userPassword: 'open', ownerPassword: 'owner' });
    const saved = await PdfDocument.open(doc.save(), 'open');
    expect(nativeTooltip(saved)).toBe('Your name');
    doc.dispose();
    saved.dispose();
  });
  it('creates every field type, saves and reads back', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'name',
      alternateName: 'Your name',
      value: 'Ada',
      fontSize: 11,
      maxLen: 40,
    });
    createField(doc, 0, {
      type: FIELD.CHECKBOX,
      rect: { left: 72, bottom: 650, right: 86, top: 664 },
      name: 'agree',
      exportValue: 'Yes',
    });
    createField(doc, 0, {
      type: FIELD.RADIOBUTTON,
      rect: { left: 72, bottom: 600, right: 86, top: 614 },
      name: 'color',
      exportValue: 'Red',
    });
    createField(doc, 0, {
      type: FIELD.COMBOBOX,
      rect: { left: 72, bottom: 550, right: 200, top: 572 },
      name: 'country',
      options: ['France', 'Germany', 'Spain'],
      value: 'Germany',
    });
    createField(doc, 0, {
      type: FIELD.LISTBOX,
      rect: { left: 72, bottom: 450, right: 200, top: 520 },
      name: 'toppings',
      options: ['Cheese', 'Ham', 'Olives'],
      flags: FIELD_FLAG.MULTISELECT,
    });
    createField(doc, 0, {
      type: FIELD.PUSHBUTTON,
      rect: { left: 72, bottom: 400, right: 160, top: 424 },
      name: 'submit',
      value: 'Submit',
    });
    expect(() =>
      createField(doc, 0, {
        type: FIELD.SIGNATURE,
        rect: { left: 72, bottom: 300, right: 300, top: 340 },
        name: 'sig',
      }),
    ).toThrow();
    doc = await reopen(doc);
    const fields = readFields(doc, 0);
    expect(fields.map((f) => f.type)).toEqual([6, 2, 3, 4, 5, 1]);
    expect(fields.map((f) => f.name)).toEqual([
      'name',
      'agree',
      'color',
      'country',
      'toppings',
      'submit',
    ]);
    const text = fields[0]!;
    expect(nativeTooltip(doc)).toBe('Your name');
    expect(text).toMatchObject({ value: 'Ada', alternateName: 'Your name', maxLen: 40 });
    expect(text.fontSize).toBeCloseTo(11, 0);
    expect(fields[1]).toMatchObject({ checked: false, exportValue: 'Yes' });
    expect(fields[2]!.flags & FIELD_FLAG.RADIO).toBeTruthy();
    expect(fields[2]!.exportValue).toBe('Red');
    expect(fields[3]!.options?.map((o) => o.label)).toEqual(['France', 'Germany', 'Spain']);
    expect(fields[3]!.value).toBe('Germany');
    expect(fields[4]!.options).toHaveLength(3);
    doc.dispose();
  });

  it('fills, updates, resets, imports/exports XFDF and flattens', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'name',
    });
    createField(doc, 0, {
      type: FIELD.CHECKBOX,
      rect: { left: 72, bottom: 650, right: 86, top: 664 },
      name: 'agree',
    });
    createField(doc, 0, {
      type: FIELD.COMBOBOX,
      rect: { left: 72, bottom: 550, right: 200, top: 572 },
      name: 'country',
      options: ['France', 'Germany'],
    });
    setFieldValue(doc, 0, 0, 'Grace Hopper');
    setFieldValue(doc, 0, 1, true);
    setFieldValue(doc, 0, 2, 'France');
    doc = await reopen(doc);
    let f = readFields(doc, 0);
    expect(f[0]!.value).toBe('Grace Hopper');
    expect(f[1]!.checked).toBe(true);
    expect(f[2]!.value).toBe('France');
    // Filled text is visible in the widget appearance.
    const bmp = renderPage(doc, 0, { scale: 1 });
    let dark = 0;
    for (let y = 842 - 724; y < 842 - 700; y++)
      for (let x = 72; x < 300; x++) if (bmp.data[(y * bmp.width + x) * 4]! < 120) dark++;
    expect(dark).toBeGreaterThan(20);

    updateField(doc, 0, 0, {
      name: 'fullName',
      alternateName: 'Full name',
      flags: FIELD_FLAG.REQUIRED | FIELD_FLAG.READONLY,
      fontSize: 14,
      backgroundColor: { r: 240, g: 240, b: 255 },
    });
    doc = await reopen(doc);
    f = readFields(doc, 0);
    expect(f[0]).toMatchObject({
      name: 'fullName',
      alternateName: 'Full name',
      required: true,
      readOnly: true,
    });
    expect(f[0]!.fontSize).toBeCloseTo(14, 0);
    expect(f[0]!.backgroundColor).toEqual({ r: 240, g: 240, b: 255 });

    const xml = exportXfdf(doc, 'form.pdf');
    expect(xml).toContain('<field name="fullName">');
    expect(xml).toContain('<value>Grace Hopper</value>');
    expect(xml).toContain('<field name="agree">');
    expect(parseXfdfValues(xml).get('agree')).toEqual(['Yes']);

    resetFields(doc);
    f = readFields(doc, 0);
    expect(f[0]!.value).toBe('');
    expect(f[1]!.checked).toBe(false);
    const result = importXfdf(doc, xml.replace('Grace Hopper', 'Ada &amp; Bob') + '<!-- -->');
    expect(result.applied).toBe(3);
    f = readFields(doc, 0);
    expect(f[0]!.value).toBe('Ada & Bob');
    expect(f[1]!.checked).toBe(true);
    expect(f[2]!.value).toBe('France');

    deleteField(doc, 0, 2);
    expect(readFields(doc, 0)).toHaveLength(2);
    await flattenForms(doc);
    doc = await reopen(doc);
    expect(readFields(doc, 0)).toHaveLength(0);
    expect(extractPageText(doc, 0)).toContain('Ada & Bob');
    doc.dispose();
  });

  it('a multi-select list box takes several selected options and keeps them after saving', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.LISTBOX,
      rect: { left: 72, bottom: 450, right: 200, top: 520 },
      name: 'toppings',
      options: ['Cheese', 'Ham', 'Olives'],
      flags: FIELD_FLAG.MULTISELECT,
    });
    doc = await reopen(doc);
    setFieldValue(doc, 0, 0, ['Cheese', 'Olives']);
    doc = await reopen(doc);
    expect(readFields(doc, 0)[0]!.options!.map((o) => o.selected)).toEqual([true, false, true]);
    setFieldValue(doc, 0, 0, ['Ham']);
    doc = await reopen(doc);
    expect(readFields(doc, 0)[0]!.options!.map((o) => o.selected)).toEqual([false, true, false]);
    doc.dispose();
  });

  it('Reset clears list boxes of one and of several choices, chosen or not', async () => {
    let doc = await PdfDocument.open(await makeFixture('blank'));
    [FIELD_FLAG.MULTISELECT, 0].forEach((flags, i) =>
      createField(doc, 0, {
        type: FIELD.LISTBOX,
        rect: { left: 72, bottom: 450 - i * 100, right: 200, top: 520 - i * 100 },
        name: `toppings${i}`,
        options: ['Cheese', 'Ham', 'Olives'],
        flags,
      }),
    );
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'customer',
      value: 'Ada',
    });
    doc = await reopen(doc);
    resetFields(doc);
    expect(readFields(doc, 0)[2]!.value).toBe('');
    setFieldValue(doc, 0, 0, ['Cheese', 'Olives']);
    setFieldValue(doc, 0, 1, ['Ham']);
    resetFields(doc);
    doc = await reopen(doc);
    for (const field of readFields(doc, 0).slice(0, 2))
      expect(field.options!.map((o) => o.selected)).toEqual([false, false, false]);
    doc.dispose();
  });

  it('XFDF carries the chosen button of a radio group, whichever it is', async () => {
    const choices = ['Red', 'Green', 'Blue'];
    const doc = await PdfDocument.open(await makeFixture('blank'));
    choices.forEach((exportValue, i) =>
      createField(doc, 0, {
        type: FIELD.RADIOBUTTON,
        rect: { left: 72, bottom: 600 - 30 * i, right: 86, top: 614 - 30 * i },
        name: 'color',
        exportValue,
      }),
    );
    const checked = () => readFields(doc, 0).flatMap((f) => (f.checked ? [f.exportValue] : []));
    const empty = exportXfdf(doc);
    for (const [i, choice] of choices.entries()) {
      setFieldValue(doc, 0, i, true);
      expect(checked()).toEqual([choice]);
      const xml = exportXfdf(doc);
      expect(parseXfdfValues(xml)).toEqual(new Map([['color', [choice]]]));
      importXfdf(doc, empty);
      expect(checked()).toEqual([]);
      importXfdf(doc, xml);
      expect(checked()).toEqual([choice]);
    }
    doc.dispose();
  });

  it('a ticked button keeps the drawing its file has for it, as the others of its group do', async () => {
    const button = (num: number, field: string, states: string) => ({
      num,
      body: `<< /Type /Annot /Subtype /Widget /P 3 0 R /FT /Btn ${field} /AS /Off /MK << /CA (l) /BC [0] >> /BS << /W 1 >> /DA (/ZaDb 0 Tf 0 g) /Rect [20 ${num * 20} 36 ${num * 20 + 16}] /AP << /N << ${states} >> >> >>`,
    });
    const drawing = (num: number, content: string) => ({
      num,
      body: `<< /Type /XObject /Subtype /Form /BBox [0 0 16 16] /Length ${content.length} >>\nstream\n${content}\nendstream`,
    });
    const on = '2 2 5 5 re f';
    const off = '2 2 5 5 re S';
    const bytes = buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [4 0 R 5 0 R] >> >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Annots [4 0 R 5 0 R] >>',
        },
        button(4, '/T (status) /Ff 49152', '/single 6 0 R /Off 7 0 R'),
        // many files have no drawing for a box that is not ticked
        button(5, '/T (refund)', '/Yes 6 0 R'),
        drawing(6, on),
        drawing(7, off),
      ],
      1,
    );
    let doc = await PdfDocument.open(bytes);
    const drawn = () =>
      [0, 1].map((i) => {
        const annot = doc.m.FPDFPage_GetAnnot(doc.page(0), i);
        const text = appearanceOf(doc, annot);
        doc.m.FPDFPage_CloseAnnot(annot);
        return text;
      });
    for (const i of [0, 1]) setFieldValue(doc, 0, i, true);
    expect(drawn()).toEqual([on, on]);
    doc = await reopen(doc);
    expect(drawn()).toEqual([on, on]);
    for (const i of [0, 1]) setFieldValue(doc, 0, i, false);
    expect(drawn()).toEqual([off, '']);
    for (const i of [0, 1]) setFieldValue(doc, 0, i, true);
    expect(drawn()).toEqual([on, on]);
    expect(readFields(doc, 0).map((field) => field.checked)).toEqual([true, true]);
    doc.dispose();
    // one the file has no drawing for at all still shows its tick
    doc = await PdfDocument.open(fromLatin1(toLatin1(bytes).replaceAll('/AP <<', '/XX <<')));
    for (const i of [0, 1]) setFieldValue(doc, 0, i, true);
    for (const tick of drawn()) expect(tick).toMatch(/^f\*?$/m);
    doc.dispose();
  });

  it('buttons whose values stand in /Opt can be ticked, and XFDF fills them by state or by value', async () => {
    const button = (num: number, parent: number, state: string) => ({
      num,
      body: `<< /Type /Annot /Subtype /Widget /P 3 0 R /Parent ${parent} 0 R /AS /Off /Rect [20 ${num * 20} 40 ${num * 20 + 15}] /AP << /N << /${state} 9 0 R /Off 9 0 R >> >> >>`,
    });
    const group = (num: number, flags: number, name: string, opt: string, kids: string) => ({
      num,
      body: `<< /FT /Btn /Ff ${flags} /T (${name}) /V /Off /Opt [${opt}] /Kids [${kids}] >>`,
    });
    const bytes = buildClassicPdf(
      [
        {
          num: 1,
          body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R 20 0 R 25 0 R 30 0 R] >> >>',
        },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 600] /Annots [11 0 R 12 0 R 21 0 R 22 0 R 26 0 R 27 0 R 28 0 R 31 0 R 32 0 R] >>',
        },
        {
          num: 9,
          body: '<< /Type /XObject /Subtype /Form /BBox [0 0 20 15] /Length 0 >>\nstream\n\nendstream',
        },
        group(10, 49152, 'colour', '(Red) <FEFF00470072006F00DF>', '11 0 R 12 0 R'),
        button(11, 10, '0'),
        button(12, 10, '1'),
        group(20, 0, 'size', '(Small) (Large)', '21 0 R 22 0 R'),
        button(21, 20, '0'),
        button(22, 20, '1'),
        // each value is the state of the button after it
        group(25, 49152, 'rating', '(1) (2) (3)', '26 0 R 27 0 R 28 0 R'),
        button(26, 25, '0'),
        button(27, 25, '1'),
        button(28, 25, '2'),
        // states named in UTF-8
        { num: 30, body: '<< /FT /Btn /Ff 49152 /T (answer) /V /Off /Kids [31 0 R 32 0 R] >>' },
        button(31, 30, '#d0#94#d0#b0'),
        button(32, 30, '#d0#9d#d0#b5#d1#82'),
      ],
      1,
    );
    let doc = await PdfDocument.open(bytes);
    const ink = () =>
      renderPage(doc, 0, { scale: 1, forms: false }).data.filter((value) => value !== 255).length;
    // the file's drawings are empty: a chosen button is drawn all the same
    expect(ink()).toBe(0);
    importXfdf(doc, '<xfdf><field name="colour"><value>Red</value></field></xfdf>');
    await flattenForms(doc);
    doc = await reopen(doc);
    expect(ink()).toBeGreaterThan(0);
    doc.dispose();
    doc = await PdfDocument.open(bytes);
    const ticked = () => readFields(doc, 0).flatMap((f, i) => (f.checked ? [i] : []));
    const buttons = 'colour Red,colour Groß,size Small,size Large,rating 1,rating 2,rating 3';
    for (const [index, button] of buttons.split(',').entries()) {
      const [name, value] = button.split(' ');
      setFieldValue(doc, 0, index, true);
      const xml = exportXfdf(doc);
      expect(parseXfdfValues(xml).get(name!)).toEqual([value]);
      doc = await reopen(doc);
      expect(ticked()).toEqual([index]);
      setFieldValue(doc, 0, index, false);
      expect(ticked()).toEqual([]);
      importXfdf(doc, xml);
      expect(ticked()).toEqual([index]);
      setFieldValue(doc, 0, index, false);
      importXfdf(doc, `<xfdf><field name="${name}"><value>${value}</value></field></xfdf>`);
      expect(ticked()).toEqual([index]);
      importXfdf(doc, `<xfdf><field name="${name}"><value>Off</value></field></xfdf>`);
      expect(ticked()).toEqual([]);
    }
    importXfdf(doc, '<xfdf><field name="colour"><value>0</value></field></xfdf>');
    expect(ticked()).toEqual([0]);
    // FDF names a button's state: 1 is the second one, whose value is 2
    importFormData(doc, fdf('<< /T (rating) /V /1 >> << /T (colour) /V /Off >>'));
    expect(ticked()).toEqual([5]);
    for (const [index, state] of ['#d0#94#d0#b0', '#d0#9d#d0#b5#d1#82'].entries()) {
      importFormData(doc, fdf(`<< /T (answer) /V /${state} >> << /T (rating) /V /Off >>`));
      expect(ticked()).toEqual([7 + index]);
    }
    doc.dispose();
  });

  it('of two buttons with one value in /Opt, the one that is ticked is on', async () => {
    for (const [name, flags] of Object.entries({ radio: 49152, box: 0, locked: 49153 })) {
      const button = (state: number) => ({
        num: 11 + state,
        body: `<< /Type /Annot /Subtype /Widget /P 3 0 R /Parent 10 0 R /AS /Off /Rect [20 ${20 + state * 20} 40 ${35 + state * 20}] /AP << /N << /${state} 9 0 R /Off 9 0 R >> >> >>`,
      });
      const bytes = buildClassicPdf(
        [
          { num: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [10 0 R] >> >>' },
          { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
          {
            num: 3,
            body: '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 600] /Annots [11 0 R 12 0 R 13 0 R] >>',
          },
          {
            num: 9,
            body: '<< /Type /XObject /Subtype /Form /BBox [0 0 20 15] /Length 0 >>\nstream\n\nendstream',
          },
          {
            num: 10,
            body: `<< /FT /Btn /Ff ${flags} /T (${name}) /V /Off /Opt [(No) (Yes) (Yes)] /Kids [11 0 R 12 0 R 13 0 R] >>`,
          },
          button(0),
          button(1),
          button(2),
        ],
        1,
      );
      let doc = await PdfDocument.open(bytes);
      const ticked = () => readFields(doc, 0).flatMap((f, i) => (f.checked ? [i] : []));
      for (const index of [2, 1, 2, 0, 2]) {
        setFieldValue(doc, 0, index, true);
        expect([name, ticked()]).toEqual([name, [index]]);
        doc = await reopen(doc);
        expect([name, ticked()]).toEqual([name, [index]]);
      }
      expect(toLatin1(doc.saveWithoutSecurity())).toMatch(/\/V\s*\/2\b/);
      expect(readFields(doc, 0)[2]!.flags & 1).toBe(flags & 1);
      setFieldValue(doc, 0, 2, false);
      expect(ticked()).toEqual([]);
      // form data names the value only: the first button that has it
      importXfdf(doc, `<xfdf><field name="${name}"><value>Yes</value></field></xfdf>`);
      expect(ticked()).toEqual([1]);
      doc.dispose();
    }
  });

  it('XFDF ticks a check box by any word for on, and counts only the fields it filled', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    const add = (type: FieldType, name: string, exportValue?: string) =>
      createField(doc, 0, {
        type,
        rect: { left: 72, bottom: 600, right: 86, top: 614 },
        name,
        exportValue,
      });
    add(FIELD.CHECKBOX, 'agree');
    add(FIELD.PUSHBUTTON, 'print');
    add(FIELD.RADIOBUTTON, 'color', 'Red');
    add(FIELD.RADIOBUTTON, 'color', 'Blue');
    const fill = (name: string, value: string) =>
      importXfdf(doc, `<xfdf><field name="${name}"><value>${value}</value></field></xfdf>`).applied;
    const checked = () => readFields(doc, 0).map((f) => !!f.checked);
    const words = { Yes: 'Off', On: 'off', 1: '0', true: 'false', x: 'No' };
    for (const [on, off] of Object.entries(words)) {
      expect([fill('agree', on), checked()[0]]).toEqual([1, true]);
      expect([fill('agree', off), checked()[0]]).toEqual([1, false]);
    }
    expect(fill('print', 'x')).toBe(0);
    expect(fill('color', 'Blue')).toBe(2);
    // a value that no button has changes nothing
    expect([fill('color', 'Green'), checked()[3]]).toEqual([0, true]);
    doc.dispose();
  });

  it('FDF fills the fields it names, nested, in Unicode and in lists', async () => {
    expect(
      parseFdfValues(
        toLatin1(
          fdf(
            '<< /T (address) /Kids [<< /T (city) /V (K\\366ln \\(West\\)) >> 2 0 R] >> << /T (empty) /V () >> << /T (none) >>',
            '2 0 obj\n<< /T <FEFF6771> /V 3 0 R >>\nendobj\n3 0 obj\n[(a) (b)]\nendobj\n',
          ),
        ),
      ),
    ).toEqual(
      new Map([
        ['address.city', ['K\u00f6ln (West)']],
        ['address.\u6771', ['a', 'b']],
        ['empty', ['']],
      ]),
    );
    const doc = await PdfDocument.open(await makeFixture('blank'));
    const rect = { left: 72, bottom: 600, right: 300, top: 620 };
    createField(doc, 0, { type: FIELD.TEXTFIELD, rect, name: 'name' });
    createField(doc, 0, { type: FIELD.CHECKBOX, rect, name: 'agree' });
    expect(
      importFormData(
        doc,
        fdf('<< /T (name) /V <FEFF67714EAC> >> << /T (agree) /V /Yes >> << /T (x) /V (1) >>'),
      ),
    ).toEqual({ applied: 2, missing: ['x'] });
    expect(readFields(doc, 0).map((f) => f.checked ?? f.value)).toEqual(['\u6771\u4eac', true]);
    for (const bad of ['%FDF-1.2\nnothing', '%FDF-1.2\ntrailer\n<< /Root 9 0 R >>'])
      expect(() => importFormData(doc, fromLatin1(bad))).toThrow();
    doc.dispose();
  });

  it('FDF is read with its values as raw bytes, and with its objects packed', () => {
    const fields = '<< /T (a) /V (\xfe\xff\x67\x71\x4e\xac) >> 3 0 R';
    const third = '<< /T (b) /V (2) >>';
    const values = new Map([
      ['a', ['\u6771\u4eac']],
      ['b', ['2']],
    ]);
    const plain = fdf(fields, `3 0 obj\n${third}\nendobj\n`);
    expect(parseFdfValues(toLatin1(plain))).toEqual(values);
    const root = `<</FDF<</Fields[${fields}]>>>> `;
    const head = `1 0 3 ${root.length} `;
    const data = toLatin1(zlibSync(fromLatin1(head + root + third)));
    const stream = (num: number, dict: string, body: string) =>
      `${num} 0 obj\n<<${dict} /Length ${body.length}>>\nstream\r\n${body}\r\nendstream\nendobj\n`;
    const packed = `%FDF-1.5\n${stream(2, `/Type /ObjStm /N 2 /First ${head.length} /Filter /FlateDecode`, data)}${stream(4, '/Type /XRef /W [1 1 1] /Size 5 /Root 1 0 R', '\0\0\0')}startxref\n0\n%%EOF`;
    expect(parseFdfValues(packed)).toEqual(values);
    // another stream before the packed one, and a value that says trailer
    const picture = stream(6, '/Type /XObject /Filter /DCTDecode', 'jpeg');
    const said = '7 0 obj\n<< /T (c) /V (boat trailer) >>\nendobj\n';
    expect(parseFdfValues(packed.replace('2 0 obj', () => `${said}${picture}2 0 obj`))).toEqual(
      values,
    );
  });

  it('XFDF is read as XML, however another program writes it', () => {
    // Acrobat breaks lines inside its tags, so that they are no part of a value
    const acrobat = `<?xml version="1.0" encoding="UTF-8"?>
<xfdf xmlns="http://ns.adobe.com/xfdf/" xml:space="preserve"
><fields
><field name="Name"
><value
>Ren&#233; &amp;amp; Co&#xD;line 2</value
></field
><field name="group"
><field name="a"
><value
>1</value
></field
></field
></fields
></xfdf
>`;
    expect(parseXfdfValues(acrobat)).toEqual(
      new Map([
        ['Name', ['René &amp; Co\rline 2']],
        ['group.a', ['1']],
      ]),
    );
    const other = `<x:xfdf xmlns:x='http://ns.adobe.com/xfdf/'><x:fields>
      <!-- <x:field name="old"><x:value>1</x:value></x:field> -->
      <x:field name='a'><x:value/></x:field>
      <x:field name='b'><x:value><![CDATA[<b> & c]]></x:value></x:field>
      <x:field name='none'/>
    </x:fields></x:xfdf>`;
    expect(parseXfdfValues(other)).toEqual(
      new Map([
        ['a', ['']],
        ['b', ['<b> & c']],
      ]),
    );
    expect(() => parseXfdfValues('%FDF-1.2\n1 0 obj\n<< /FDF << >> >>')).toThrow();
  });

  it('XFDF keeps the line breaks of a value', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 600, right: 300, top: 700 },
      name: 'notes',
      flags: FIELD_FLAG.MULTILINE,
    });
    for (const text of ['one\rtwo', 'one\r\ntwo', 'one\ntwo']) {
      setFieldValue(doc, 0, 0, text);
      expect(parseXfdfValues(exportXfdf(doc)).get('notes')).toEqual([readFields(doc, 0)[0]!.value]);
    }
    doc.dispose();
  });

  it('a deleted field leaves neither its widget nor its value in the saved file; a radio group keeps its other buttons', async () => {
    const doc = await PdfDocument.open(await makeFixture('blank'));
    createField(doc, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'customer',
      value: 'Alice Customer',
    });
    for (const [bottom, exportValue] of [
      [600, 'Red'],
      [570, 'Blue'],
    ] as const)
      createField(doc, 0, {
        type: FIELD.RADIOBUTTON,
        rect: { left: 72, bottom, right: 86, top: bottom + 14 },
        name: 'color',
        exportValue,
      });
    expect(new TextDecoder('latin1').decode(doc.save())).toContain('Alice Customer');
    deleteField(doc, 0, 0);
    deleteField(doc, 0, 0);
    const saved = doc.save();
    doc.dispose();
    expect(new TextDecoder('latin1').decode(saved)).not.toContain('Alice Customer');
    const reopened = await PdfDocument.open(saved);
    expect(readFields(reopened, 0).map((f) => [f.name, f.type])).toEqual([
      ['color', FIELD.RADIOBUTTON],
    ]);
    // a new field of the old name does not inherit the old value
    createField(reopened, 0, {
      type: FIELD.TEXTFIELD,
      rect: { left: 72, bottom: 700, right: 300, top: 724 },
      name: 'customer',
    });
    expect(readFields(reopened, 0).find((f) => f.name === 'customer')?.value).toBe('');
    reopened.dispose();
  });
});
