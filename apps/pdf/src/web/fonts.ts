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
import caladea from '@gladoffice/docs/src/renderer/fonts/Caladea-Regular.ttf?url';
import caladeaBold from '@gladoffice/docs/src/renderer/fonts/Caladea-Bold.ttf?url';
import sans from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Regular.ttf?url';
import sansBold from '@gladoffice/docs/src/renderer/fonts/LiberationSans-Bold.ttf?url';
import serif from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Regular.ttf?url';
import serifBold from '@gladoffice/docs/src/renderer/fonts/LiberationSerif-Bold.ttf?url';
import mono from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Regular.ttf?url';
import monoBold from '@gladoffice/docs/src/renderer/fonts/LiberationMono-Bold.ttf?url';
import latin from '../../assets/fonts/NotoSans-Regular.ttf?url';
import rareHan from '../../assets/fonts/RareHan.ttf.gz?url';
import {
  setFallbackFontSource,
  setOfficeFaceSource,
  setRareHanFontSource,
  setRegionalFontSource,
  type CjkRegion,
  type FontProgramCache,
} from '@/engine/text/config';
import { REGIONAL_FAMILIES } from '@/engine/fonts/fallback';

export function configureFonts(cache?: FontProgramCache, baseUrl = document.baseURI): void {
  const absolute = (url: string) => new URL(url, baseUrl).href;
  setFallbackFontSource({ url: absolute(latin) });
  for (const region of Object.keys(REGIONAL_FAMILIES) as CjkRegion[]) {
    setRegionalFontSource(region, { family: REGIONAL_FAMILIES[region] });
  }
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
  setRareHanFontSource({
    url: absolute(rareHan),
    cache,
    sha256: '7349b5c24e496755ed5be6148e7d1aa73e7eb21dd67866d4e2fbb5151bfcd058',
  });
}
