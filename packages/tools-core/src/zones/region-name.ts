// SPDX-License-Identifier: Apache-2.0
// Stands in until packages/i18n has `regionName` (the names of countries and regions in all tools).
export const regionName = (code: string, lang: string): string =>
  new Intl.DisplayNames([lang], { type: 'region' }).of(code) ?? code
