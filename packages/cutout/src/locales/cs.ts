// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Odstranit pozadí',
  method: 'Metoda',
  oneClick: 'Odstranit jedním kliknutím',
  byColor: 'Podle barvy',
  original: 'Původní',
  result: 'Výsledek',
  firstUse: 'Jednorázově stáhne asi {size}',
  downloading: 'Stahování… {percent}%',
  finding: 'Hledání hlavního objektu…',
  failed: 'Funkce „Odstranit jedním kliknutím“ na tomto zařízení nefunguje. Zkuste „Podle barvy“.',
  cannotChange: 'Tento obrázek nelze zde změnit.',
  colorToRemove: 'Barva k odebrání',
  clickColor: 'Klikněte na barvu, kterou chcete odebrat',
  tolerance: 'Tolerance',
  fromEdges: 'Pouze tam, kde se dotýká okrajů',
  apply: 'Použít',
  cancel: 'Zrušit',
  close: 'Zavřít',
} satisfies Record<keyof typeof en, string>
