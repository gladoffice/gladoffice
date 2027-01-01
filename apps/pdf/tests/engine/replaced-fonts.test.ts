// SPDX-License-Identifier: Apache-2.0
// Fonts that will be replaced (docs/spec/font-embedding.md, 10): the PDF editor's new text.
import { replacedFonts } from '@gladoffice/fonts/substitution';
import { expect, it, vi } from 'vitest';
import { confirmReplacedPdfFonts, pdfFontState } from '../../src/app/convert/replacedFonts';

it('the PDF editor names the families its new text could not embed, not the PDF’s own fonts', () => {
  const page = (...fontIds: string[]) => ({ runs: fontIds.map((fontId) => ({ fontId })) });
  const state = pdfFontState([
    page('pdf:12:ABCDEF+Arial', 'base14:Helvetica', 'base14:Times-Bold', 'device:Lora'),
    page('base14:Nowhere Sans', 'base14:Nowhere Sans', 'base14:Courier-Oblique'),
  ]);
  expect(replacedFonts(state.rows)).toEqual([{ family: 'Nowhere Sans', face: null }]);
  expect(state.setting.embed).toBe(false);
});

it('the PDF editor’s picture export asks when new text fell back, and a failing check exports', async () => {
  const ask = vi.fn(async (_fonts: string, _families: string[]) => false);
  const pages = [{ runs: [{ fontId: 'base14:Nowhere Sans' }, { fontId: 'base14:Helvetica' }] }];
  expect(await confirmReplacedPdfFonts(pages, ask, 'similar')).toBe(false);
  expect(ask).toHaveBeenCalledExactlyOnceWith('Nowhere Sans → similar', ['Nowhere Sans']);
  ask.mockClear();
  expect(await confirmReplacedPdfFonts([{ runs: [{ fontId: 'pdf:1:Arial' }] }], ask, 's')).toBe(
    true,
  );
  expect(await confirmReplacedPdfFonts([null as never], ask, 's')).toBe(true);
  expect(ask).not.toHaveBeenCalled();
});
