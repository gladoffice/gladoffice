// SPDX-License-Identifier: Apache-2.0
/**
 * The editor's fonts (docs/spec/fonts.md, PDF editor): the CJK fallback is the GladOffice
 * Noto Sans SC, TC and JP, read through sfntBytes; the Latin and Rare Han fallback
 * programs are served from our origin and fetched on first use. Only subsets are embedded.
 */
import latin from '../../assets/fonts/NotoSans-Regular.ttf?url';
import rareHan from '../../assets/fonts/RareHan.ttf.gz?url';
import {
  setFallbackFontSource,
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
  setRareHanFontSource({
    url: absolute(rareHan),
    cache,
    sha256: '7349b5c24e496755ed5be6148e7d1aa73e7eb21dd67866d4e2fbb5151bfcd058',
  });
}
