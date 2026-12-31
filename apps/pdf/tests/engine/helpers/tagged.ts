// SPDX-License-Identifier: Apache-2.0
import { PDFDocument, PDFName, PDFString, type PDFObject, type PDFRef } from 'pdf-lib';

const name = (key: string) => PDFName.of(key);

/**
 * A tagged PDF of two pages. Page 1 has a paragraph (0) and three figures: a photo (1), whose role
 * is a program's own; a chart (2) with a tagged label (3) in it; an ornament (4), whose number the
 * page's resources give. Page 2 has a described picture and a field in the structure. `figures` adds
 * so many figures more to page 2.
 */
export async function taggedPdf({ figures = 0 } = {}) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const { context } = pdf;
  const pages = [pdf.addPage([300, 300]), pdf.addPage([300, 300])];
  const font = await pdf.embedFont('Helvetica');
  const [first, second] = pages.map(({ node }) => node);
  first!.setFontDictionary(name('F1'), font.ref);
  first!.Resources()!.set(name('Properties'), context.obj({ MC0: { MCID: 4 } }));
  const square = (x: number) => `${x} 100 40 40 re f`;
  // each line a stream of its own, in an array that is an object of its own
  const draw = (page: typeof first, content: string) =>
    page!.set(
      name('Contents'),
      context.register(
        context.obj(content.split('\n').map((line) => context.register(context.flateStream(line)))),
      ),
    );
  draw(
    first,
    [
      '/P <</MCID 0>> BDC BT /F1 12 Tf 20 200 Td (A paragraph \\(/X <</MCID 1>> BDC) Tj ET EMC',
      `/Photo <</MCID 1>> BDC ${square(20)} EMC`,
      `/Figure <</MCID 2>> BDC ${square(80)} EMC`,
      '/Span <</MCID 3>> BDC BT /F1 8 Tf 80 90 Td (Label) Tj ET EMC',
      `/Figure /MC0 BDC ${square(140)} EMC`,
    ].join('\n'),
  );
  const more = Array.from({ length: figures }, (_, i) => i + 1);
  draw(
    second,
    [0, ...more].map((id) => `/Figure <</MCID ${id}>> BDC ${square(20)} EMC`).join('\n'),
  );

  const [root, document] = [context.nextRef(), context.nextRef()];
  const element = (role: string, parent: PDFRef, page: typeof first, k: unknown, more = {}) => {
    const dict = context.obj({ S: role, P: parent, K: k as PDFObject, ...more });
    dict.set(name('Pg'), context.getObjectRef(page!)!);
    return context.register(dict);
  };
  const paragraph = element('P', document, first, 0);
  const photo = element('Photo', document, first, [1]);
  const chart = context.nextRef();
  const label = element('Span', chart, first, 3);
  const chartDict = context.obj({ S: 'Figure', P: document, K: [2, label] });
  chartDict.set(name('Pg'), context.getObjectRef(first!)!);
  context.assign(chart, chartDict);
  const sect = context.nextRef();
  const ornament = element('Figure', sect, first, 4, { Alt: PDFString.of(' ') });
  context.assign(sect, context.obj({ S: 'Sect', P: document, K: ornament }));
  const described = element('Figure', document, second, 0, { Alt: PDFString.of('A map') });
  const others = more.map((id) => element('Figure', document, second, id));

  const field = pdf.getForm().createTextField('Name');
  field.addToPage(pages[1]!, { x: 20, y: 20, width: 100, height: 20 });
  field.acroField.getWidgets()[0]!.dict.set(name('StructParent'), context.obj(2));
  field.acroField.dict.set(name('TU'), PDFString.of('Your name'));
  second!.delete(name('Tabs'));
  const form = element('Form', document, second, {
    Type: 'OBJR',
    Obj: second!.Annots()!.get(0),
  });
  context.assign(
    document,
    context.obj({
      S: 'Document',
      P: root,
      K: [paragraph, photo, chart, sect, described, form, ...others],
    }),
  );
  const leaf = context.register(
    context.obj({
      Limits: [0, 2],
      Nums: [
        0,
        [paragraph, photo, chart, label, ornament],
        1,
        context.register(context.obj([described, ...others])),
        2,
        form,
      ],
    }),
  );
  first!.set(name('StructParents'), context.obj(0));
  second!.set(name('StructParents'), context.obj(1));
  context.assign(
    root,
    context.obj({
      Type: 'StructTreeRoot',
      K: document,
      RoleMap: { Photo: 'Picture', Picture: 'Figure', Loop: 'Loop' },
      ParentTree: { Kids: [leaf] },
    }),
  );
  pdf.catalog.set(name('StructTreeRoot'), root);
  pdf.catalog.set(name('MarkInfo'), context.obj({ Marked: true }));
  const ids = {
    photo: photo.objectNumber,
    chart: chart.objectNumber,
    ornament: ornament.objectNumber,
    more: others.map((ref) => ref.objectNumber),
  };
  return { bytes: await pdf.save(), ids };
}
