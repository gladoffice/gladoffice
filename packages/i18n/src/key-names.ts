// SPDX-License-Identifier: Apache-2.0
import type { Lang } from './index'

export type KeyNames = Record<
  | 'Ctrl'
  | 'Alt'
  | 'Shift'
  | 'Backspace'
  | 'Delete'
  | 'Enter'
  | 'Space'
  | 'Esc'
  | 'Tab'
  | 'Home'
  | 'End'
  | 'PageUp'
  | 'PageDown'
  | 'Insert',
  string
>

const ENGLISH: KeyNames = {
  Ctrl: 'Ctrl',
  Alt: 'Alt',
  Shift: 'Shift',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Enter: 'Enter',
  Space: 'Space',
  Esc: 'Esc',
  Tab: 'Tab',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
}

// Microsoft Office shortcut tables, checked 2026-10-15. Use the key names in
// chords; isolated machine-translated "Home" headings are not keyboard labels.
// Capitalization is normalized for compact UI hints, without changing bindings.
export const KEY_NAMES: Record<Lang, KeyNames> = {
  // https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word
  en: ENGLISH,
  // https://support.microsoft.com/fr-fr/accessibility/word/keyboard-shortcuts-in-word
  // Insert: https://support.microsoft.com/fr-fr/accessibility/outlook/keyboard-shortcuts-for-outlook
  fr: {
    ...ENGLISH,
    Shift: 'Maj',
    Backspace: 'Ret. arr.',
    Delete: 'Suppr',
    Enter: 'Entrée',
    Space: 'Espace',
    Esc: 'Échap',
    Home: 'Origine',
    End: 'Fin',
    PageUp: 'Pg. préc.',
    PageDown: 'Pg. suiv.',
    Insert: 'Inser',
  },
  // https://support.microsoft.com/de-de/accessibility/word/keyboard-shortcuts-in-word
  // Insert: https://support.microsoft.com/de-de/accessibility/outlook/keyboard-shortcuts-for-outlook
  de: {
    ...ENGLISH,
    Ctrl: 'Strg',
    Shift: 'Umschalt',
    Backspace: 'Rücktaste',
    Delete: 'Entf',
    Enter: 'Eingabetaste',
    Space: 'Leertaste',
    Home: 'Pos1',
    End: 'Ende',
    PageUp: 'Bild-Auf',
    PageDown: 'Bild-Ab',
    Insert: 'Einfg',
  },
  // https://support.microsoft.com/es-es/accessibility/word/keyboard-shortcuts-in-word
  // Insert: https://support.microsoft.com/es-es/accessibility/windows/keyboard-shortcuts-in-windows
  es: {
    ...ENGLISH,
    Shift: 'Mayús',
    Backspace: 'Retroceso',
    Delete: 'Supr',
    Enter: 'Entrar',
    Space: 'Barra espaciadora',
    Home: 'Inicio',
    End: 'Fin',
    PageUp: 'Re Pág',
    PageDown: 'Av Pág',
    Insert: 'Insertar',
  },
  // https://support.microsoft.com/it-it/accessibility/word/keyboard-shortcuts-in-word
  // Insert: https://support.microsoft.com/it-it/accessibility/outlook/keyboard-shortcuts-for-outlook
  it: {
    ...ENGLISH,
    Shift: 'Maiusc',
    Delete: 'Canc',
    Enter: 'Invio',
    Space: 'Barra spaziatrice',
    End: 'Fine',
    PageUp: 'PgSu',
    PageDown: 'PgGiù',
    Insert: 'Ins',
  },
  // https://support.microsoft.com/zh-cn/accessibility/word/keyboard-shortcuts-in-word
  zh: ENGLISH,
  // https://support.microsoft.com/zh-tw/accessibility/word/keyboard-shortcuts-in-word
  // The shared ASCII key spellings need no Traditional Chinese conversion.
  'zh-TW': ENGLISH,
  // https://support.microsoft.com/ja-jp/accessibility/word/keyboard-shortcuts-in-word
  ja: ENGLISH,
  // https://support.microsoft.com/ko-kr/accessibility/word/keyboard-shortcuts-in-word
  ko: { ...ENGLISH, Backspace: '백스페이스', Space: '스페이스바' },
  // https://support.microsoft.com/pt-br/accessibility/word/keyboard-shortcuts-in-word
  pt: { ...ENGLISH, Space: 'Barra de espaços' },
  // https://support.microsoft.com/nl-nl/accessibility/word/keyboard-shortcuts-in-word
  nl: { ...ENGLISH, Space: 'Spatiebalk' },
  // https://support.microsoft.com/pl-pl/accessibility/word/keyboard-shortcuts-in-word
  pl: { ...ENGLISH, Space: 'Spacja' },
  // https://support.microsoft.com/cs-cz/accessibility/word/keyboard-shortcuts-in-word
  cs: { ...ENGLISH, Space: 'Mezerník' },
  // https://support.microsoft.com/ru-ru/accessibility/word/keyboard-shortcuts-in-word
  ru: { ...ENGLISH, Enter: 'Ввод', Space: 'Пробел' },
  // https://support.microsoft.com/ar-sa/accessibility/word/keyboard-shortcuts-in-word
  ar: { ...ENGLISH, Space: 'مفتاح المسافة' },
  // https://support.microsoft.com/he-il/accessibility/word/keyboard-shortcuts-in-word
  he: { ...ENGLISH, Space: 'מקש רווח' },
  // https://support.microsoft.com/hi-in/accessibility/word/keyboard-shortcuts-in-word
  // Microsoft redirects this locale to en-US; retain its English key names.
  hi: ENGLISH,
  // https://support.microsoft.com/th-th/accessibility/word/keyboard-shortcuts-in-word
  th: ENGLISH,
  // https://support.microsoft.com/vi-vn/accessibility/word/keyboard-shortcuts-in-word
  vi: { ...ENGLISH, Space: 'Phím cách' },
  // https://support.microsoft.com/id-id/accessibility/word/keyboard-shortcuts-in-word
  id: ENGLISH,
  // https://support.microsoft.com/ms-my/accessibility/word/keyboard-shortcuts-in-word
  // Microsoft redirects this locale to en-US; retain its English key names.
  ms: ENGLISH,
}
