// SPDX-License-Identifier: Apache-2.0
/** Fallback font programs, served from our origin and fetched on first use. */
import latin from '../../assets/fonts/NotoSans-Regular.ttf?url';
import SC from '../../assets/fonts/NotoSansSC-Regular.ttf?url';
import TC from '../../assets/fonts/NotoSansTC-Regular.ttf?url';
import JP from '../../assets/fonts/NotoSansJP-Regular.ttf?url';
import rareHan from '../../assets/fonts/RareHan.ttf.gz?url';

const absolute = (url: string) => new URL(url, document.baseURI).href;

export const fontUrls = {
  latin: absolute(latin),
  SC: absolute(SC),
  TC: absolute(TC),
  JP: absolute(JP),
  rareHan: absolute(rareHan),
};
