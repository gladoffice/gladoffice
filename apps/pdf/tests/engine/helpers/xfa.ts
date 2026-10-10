// SPDX-License-Identifier: Apache-2.0
import { buildClassicPdf, streamBody } from '../text/pdfFixtures';

export function xfaFixture(
  kind: 'full' | 'foreground' | 'acroform' | 'text',
  withField = false,
): Uint8Array {
  return buildClassicPdf(
    [
      {
        num: 1,
        body: `<< /Type /Catalog /Pages 2 0 R ${kind === 'full' ? '/NeedsRendering true' : ''} ${kind === 'text' ? '' : '/AcroForm 4 0 R'} >>`,
      },
      { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 >>' },
      {
        num: 3,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 6 0 R ${withField ? '/Annots [7 0 R]' : ''} >>`,
      },
      {
        num: 4,
        body: `<< /Fields [${withField ? '7 0 R' : ''}] ${kind === 'full' || kind === 'foreground' ? '/XFA 5 0 R' : ''} >>`,
      },
      {
        num: 5,
        body: streamBody(
          '',
          '<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"><template xmlns="http://www.xfa.org/schema/xfa-template/3.3/"/></xdp:xdp>',
        ),
      },
      { num: 6, body: streamBody('', 'BT (/XFA is ordinary page text) Tj ET') },
      {
        num: 7,
        body: '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Name) /Rect [30 150 250 175] /P 3 0 R /V () /DA (/Helv 12 Tf 0 g) >>',
      },
    ],
    1,
  );
}
