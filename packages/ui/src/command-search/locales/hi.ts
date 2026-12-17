// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'कमांड खोजें',
  placeholder: 'कमांड खोजें',
  results: 'कमांड',
  noResults: 'कोई नतीजा नहीं',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'शॉर्टकट: {key}',
  contextMenu: 'राइट-क्लिक मेनू में',
  unavailable: 'यहाँ अभी उपलब्ध नहीं है',
  runCommand: 'कमांड चलाएँ',
  quickAccess: 'तुरंत पहुँच',
  saveAsType: '{format} के रूप में सहेजें',
  topBar: 'ऊपरी बार',
} satisfies Record<keyof typeof en, string>
