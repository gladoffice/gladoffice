// SPDX-License-Identifier: Apache-2.0
// The UI language breaks ties between equally plausible legacy CSV decodings.
export const CSV_CHARSET_BY_LANG: Readonly<Record<string, string>> = {
  zh: 'gb18030',
  'zh-TW': 'big5',
  ja: 'shift_jis',
  ko: 'euc-kr',
}
