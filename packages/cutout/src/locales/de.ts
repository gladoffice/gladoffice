// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Hintergrund entfernen',
  method: 'Methode',
  oneClick: 'Mit einem Klick entfernen',
  byColor: 'Nach Farbe',
  original: 'Original',
  result: 'Ergebnis',
  firstUse: 'Lädt einmalig etwa {size} herunter',
  downloading: 'Wird heruntergeladen… {percent}%',
  finding: 'Motiv wird erkannt…',
  failed: '„Mit einem Klick entfernen“ funktioniert auf diesem Gerät nicht. Versuche „Nach Farbe“.',
  cannotChange: 'Dieses Bild kann hier nicht geändert werden.',
  colorToRemove: 'Zu entfernende Farbe',
  clickColor: 'Auf die zu entfernende Farbe klicken',
  tolerance: 'Toleranz',
  fromEdges: 'Nur dort, wo sie die Ränder berührt',
  apply: 'Anwenden',
  cancel: 'Abbrechen',
  close: 'Schließen',
  upscaleTitle: 'Intelligent vergrößern und verbessern',
  upscaleScale: 'Modus',
  upscale2x: '2× vergrößern',
  upscale4x: '4× vergrößern',
  upscaleKeep: 'Verbessern (Größe beibehalten)',
  upscaleSizes: '{before} → {after}',
  upscalePixels: '{width} × {height} px',
  upscaleTooLarge: 'Zu groß: höchstens {max} px pro Seite',
  upscaleHelp:
    'Kanten und Texturen wirken schärfer, doch Details, die im Bild nicht vorhanden sind, werden nicht wiederhergestellt.',
  upscaleBefore: 'Vorher',
  upscaleAfter: 'Nachher',
  upscalePreviewing: 'Vorschau wird erstellt…',
  upscaleWorking: 'Wird vergrößert… {done} von {total}',
  upscaleFailed: 'Das Vergrößern funktioniert auf diesem Gerät nicht.',
  upscaleProgress: 'Wird vergrößert… {done} von {total}, noch etwa {time}',
  upscaleEstimate: 'Etwa {time} auf diesem Gerät',
  upscaleDownloadFailed:
    'Das Modell konnte nicht heruntergeladen werden. Prüfe die Verbindung und versuche es erneut.',
  retry: 'Erneut versuchen',
  upscaleCloseStops:
    '„Intelligent vergrößern und verbessern“ läuft noch. Wenn du den Tab schließt, wird der Vorgang abgebrochen und das Bild bleibt unverändert.',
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
