// SPDX-License-Identifier: Apache-2.0
/**
 * GladOffice Rare Han (18 MB), which `pdf apply` downloads from our own site when a text needs
 * it (docs/spec/fonts.md, PDF editor). The path is the one the web build gives
 * apps/pdf/assets/fonts/RareHan.ttf.gz; tools/check-web-build.mjs fails a build without it.
 * No imports: that check loads this file in plain Node.
 */
export const RARE_HAN = {
  path: 'assets/RareHan.ttf-CxPnMfxx.gz',
  sha256: '33dad953940456ef613f5bf664dd83879890db297b12e2bafc9f496bb54e87ff',
}
