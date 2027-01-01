// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Vygenerovat obrázek',
  fillTitle: 'Generativní výplň',
  prompt: 'Popište obrázek',
  fillPrompt: 'Popište, co vložit do výběru',
  shape: 'Tvar',
  fromFrame: 'Tvar rámečku',
  landscape: 'Na šířku',
  square: 'Čtverec',
  portrait: 'Na výšku',
  model: 'ID modelu',
  cost: 'Tlačítko Generovat odešle popis službě {provider}, vašemu poskytovateli AI, který vám obrázek naúčtuje.',
  fillCost:
    'Tlačítko Generovat odešle popis a část obrázku kolem výběru službě {provider}, vašemu poskytovateli AI, který vám obrázek naúčtuje.',
  generate: 'Generovat',
  cancel: 'Zrušit',
  close: 'Zavřít',
  started: 'Generating the picture…',
  working:
    'Generování obrázku… {seconds} s. {provider} si může účtovat poplatek, i když generování zrušíte.',
  refused:
    '{provider} tento popis odmítl podle svých pravidel pro obsah. Upravte ho a zkuste to znovu.',
  noPicture: '{provider} neposlal žádný obrázek. Možná popis odmítl: upravte ho a zkuste to znovu.',
  changed: 'Nastavení AI se změnilo, takže se nic neodeslalo. Zavřete toto okno a zkuste to znovu.',
  change: 'Změnit stávající obrázek',
  changePrompt: 'Popište, co změnit',
  changeCost:
    'Tlačítko Generovat odešle popis a stávající obrázek (oříznutý, ale bez filtrů a tvaru) službě {provider}, vašemu poskytovateli AI, který vám obrázek naúčtuje.',
  count: 'Počet obrázků na výběr',
  each: '{provider} účtuje každý obrázek zvlášť.',
  choose:
    'Vyberte obrázek, který chcete použít. Ostatní se neuchovají a tlačítkem Zrušit zahodíte všechny.',
  option: 'Obrázek {number}',
  unreadable: 'Tento obrázek se nepodařilo přečíst, takže se nic neodeslalo.',
} satisfies PictureStrings
