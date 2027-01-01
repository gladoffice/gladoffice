// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Afbeelding genereren',
  fillTitle: 'Generatief opvullen',
  prompt: 'Beschrijf de afbeelding',
  fillPrompt: 'Beschrijf wat er in de selectie moet komen',
  shape: 'Vorm',
  fromFrame: 'De vorm van het kader',
  landscape: 'Liggend',
  square: 'Vierkant',
  portrait: 'Staand',
  model: 'Model-ID',
  cost: 'Genereren stuurt de beschrijving naar {provider}, je eigen AI-aanbieder, die je de afbeelding in rekening brengt.',
  fillCost:
    'Genereren stuurt de beschrijving en het deel van de afbeelding rond de selectie naar {provider}, je eigen AI-aanbieder, die je de afbeelding in rekening brengt.',
  generate: 'Genereren',
  cancel: 'Annuleren',
  close: 'Sluiten',
  started: 'Generating the picture…',
  working:
    'Afbeelding genereren… {seconds} s. {provider} kan ook kosten in rekening brengen als je annuleert.',
  refused:
    '{provider} heeft deze beschrijving geweigerd op grond van de inhoudsregels. Pas haar aan en probeer het opnieuw.',
  noPicture:
    '{provider} heeft geen afbeelding gestuurd. Misschien is de beschrijving geweigerd: pas haar aan en probeer het opnieuw.',
  changed:
    'De AI-instellingen zijn gewijzigd, dus er is niets verzonden. Sluit dit venster en probeer het opnieuw.',
  change: 'De bestaande afbeelding wijzigen',
  changePrompt: 'Beschrijf wat je wilt wijzigen',
  changeCost:
    'Genereren stuurt de beschrijving en de bestaande afbeelding (bijgesneden, maar zonder filters en vorm) naar {provider}, je eigen AI-aanbieder, die je de afbeelding in rekening brengt.',
  count: 'Afbeeldingen om uit te kiezen',
  each: '{provider} brengt elke afbeelding in rekening.',
  choose:
    'Kies de afbeelding die je wilt gebruiken. De andere worden niet bewaard, en met Annuleren vervallen ze allemaal.',
  option: 'Afbeelding {number}',
  unreadable: 'Deze afbeelding kon niet worden gelezen, dus er is niets verzonden.',
} satisfies PictureStrings
