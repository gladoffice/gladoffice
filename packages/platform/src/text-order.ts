// SPDX-License-Identifier: Apache-2.0
/** the order of texts in a language, as Office takes the system's; numbers in them by value */
export const textOrder = (locale: string) =>
  new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }).compare
