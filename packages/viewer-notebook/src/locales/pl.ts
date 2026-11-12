// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  notebook: 'Notatnik',
  emptyNotebook: 'Ten notatnik nie ma komórek',
  htmlOutput: 'Wynik HTML',
  notNotebook: 'Ten plik nie jest notatnikiem Jupyter, który można odczytać',
} satisfies Record<keyof typeof en, string>
