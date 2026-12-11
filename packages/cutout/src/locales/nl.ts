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
  denoiseTitle: 'Smart Denoise',
  denoiseKeepGrain: 'Keep grain',
  denoiseHelp:
    'Removes noise from photos taken in low light or at high ISO. Fine detail may soften; Keep grain brings some back.',
  denoiseWorking: 'Denoising… {done} of {total}',
  denoiseProgress: 'Denoising… {done} of {total}, about {time} left',
  denoiseFailed: 'Smart Denoise does not work on this device.',
  denoiseCloseStops:
    'Smart Denoise is still running. Closing the tab stops it, and the picture is not changed.',
  colorizeTitle: 'Colorize',
  colorizeStrength: 'Colour strength',
  colorizeHelp:
    'Colours a black and white photo. The colours are a guess; a lower strength gives softer colours.',
  colorizeFailed: 'Colorize does not work on this device.',
} satisfies Record<keyof typeof en, string>
