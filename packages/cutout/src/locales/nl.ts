// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Achtergrond verwijderen',
  method: 'Methode',
  oneClick: 'Met één klik verwijderen',
  byColor: 'Op kleur',
  original: 'Origineel',
  result: 'Resultaat',
  firstUse: 'Eenmalige download van ongeveer {size}',
  downloading: 'Downloaden… {percent}%',
  finding: 'Onderwerp zoeken…',
  failed: '‘Met één klik verwijderen’ werkt niet op dit apparaat. Probeer ‘Op kleur’.',
  cannotChange: 'Deze afbeelding kan hier niet worden gewijzigd.',
  colorToRemove: 'Te verwijderen kleur',
  clickColor: 'Klik op de kleur die u wilt verwijderen',
  tolerance: 'Tolerantie',
  fromEdges: 'Alleen waar de kleur de randen raakt',
  apply: 'Toepassen',
  cancel: 'Annuleren',
  close: 'Sluiten',
  upscaleTitle: 'Slim vergroten en verbeteren',
  upscaleScale: 'Modus',
  upscale2x: '2× vergroten',
  upscale4x: '4× vergroten',
  upscaleKeep: 'Verbeteren (formaat behouden)',
  upscaleSizes: '{before} → {after}',
  upscalePixels: '{width} × {height} px',
  upscaleTooLarge: 'Te groot: maximaal {max} px per zijde',
  upscaleHelp:
    'Randen en texturen worden scherper, maar details die niet in de afbeelding zitten, worden niet hersteld.',
  upscaleBefore: 'Voor',
  upscaleAfter: 'Na',
  upscalePreviewing: 'Voorbeeld maken…',
  upscaleWorking: 'Vergroten… {done} van {total}',
  upscaleFailed: 'Vergroten werkt niet op dit apparaat.',
  upscaleProgress: 'Vergroten… {done} van {total}, nog ongeveer {time}',
  upscaleEstimate: 'Ongeveer {time} op dit apparaat',
  upscaleDownloadFailed:
    'Het model kan niet worden gedownload. Controleer de verbinding en probeer het opnieuw.',
  retry: 'Opnieuw proberen',
  upscaleCloseStops:
    'De bewerking Slim vergroten en verbeteren loopt nog. Als je het tabblad sluit, stopt de bewerking en blijft de afbeelding ongewijzigd.',
  denoiseTitle: 'Slimme ruisonderdrukking',
  denoiseKeepGrain: 'Korrel behouden',
  denoiseHelp:
    'Verwijdert ruis uit foto’s die bij weinig licht of met een hoge ISO-waarde zijn gemaakt. Fijne details kunnen vervagen; met ‘Korrel behouden’ krijg je ze deels terug.',
  denoiseWorking: 'Ruis onderdrukken… {done} van {total}',
  denoiseProgress: 'Ruis onderdrukken… {done} van {total}, nog ongeveer {time}',
  denoiseFailed: 'Slimme ruisonderdrukking werkt niet op dit apparaat.',
  denoiseCloseStops:
    'De slimme ruisonderdrukking is nog bezig. Als je het tabblad sluit, stopt de bewerking en blijft de afbeelding ongewijzigd.',
  colorizeTitle: 'Inkleuren',
  colorizeStrength: 'Kleurintensiteit',
  colorizeHelp:
    'Kleurt een zwart-witfoto in. De kleuren zijn een schatting en worden zachter als je de intensiteit verlaagt.',
  colorizeFailed: 'Inkleuren werkt niet op dit apparaat.',
} satisfies Record<keyof typeof en, string>
