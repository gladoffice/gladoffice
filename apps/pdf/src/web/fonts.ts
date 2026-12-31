// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's fonts (docs/spec/fonts.md, PDF editor): the CJK fallback is the GladOffice
 * Noto Sans SC, TC and JP, read through sfntBytes; the Latin and Rare Han fallback
 * programs are served from our origin and fetched on first use, as are the metric-compatible
 * faces an Office family the device does not give is embedded from. Only subsets are embedded.
 */
import carlito from '@gladoffice/ui/fonts/Carlito-Regular.ttf?url';
import carlitoBold from '@gladoffice/ui/fonts/Carlito-Bold.ttf?url';
// the same files the Docs and Sheets PDF output use (one copy in the build)
import caladea from '@gladoffice/ui/fonts/Caladea-Regular.ttf?url';
import caladeaBold from '@gladoffice/ui/fonts/Caladea-Bold.ttf?url';
import sans from '@gladoffice/ui/fonts/LiberationSans-Regular.ttf?url';
import sansBold from '@gladoffice/ui/fonts/LiberationSans-Bold.ttf?url';
import serif from '@gladoffice/ui/fonts/LiberationSerif-Regular.ttf?url';
import serifBold from '@gladoffice/ui/fonts/LiberationSerif-Bold.ttf?url';
import mono from '@gladoffice/ui/fonts/LiberationMono-Regular.ttf?url';
import monoBold from '@gladoffice/ui/fonts/LiberationMono-Bold.ttf?url';
import latin from '../../assets/fonts/NotoSans-Regular.ttf?url';
import rareHan from '../../assets/fonts/RareHan.ttf.gz?url';
// relative: the CLI's typecheck reads this file too, and `@/` is the PDF editor's own path
import { setOfficeFaceSource, type FontProgramCache } from '../engine/text/config';
import { configureFallbackFonts } from '../engine/fonts/fallback';

export function configureFonts(cache?: FontProgramCache, baseUrl = document.baseURI): void {
  const absolute = (url: string) => new URL(url, baseUrl).href;
  configureFallbackFonts({ url: absolute(latin) }, { url: absolute(rareHan), cache });
  for (const [face, regular, bold] of [
    ['Carlito', carlito, carlitoBold],
    ['Caladea', caladea, caladeaBold],
    ['Liberation Sans', sans, sansBold],
    ['Liberation Serif', serif, serifBold],
    ['Liberation Mono', mono, monoBold],
  ] as const) {
    setOfficeFaceSource(face, 400, { url: absolute(regular) });
    setOfficeFaceSource(face, 700, { url: absolute(bold) });
  }
}
