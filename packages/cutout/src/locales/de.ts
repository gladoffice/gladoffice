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
  denoiseTitle: 'Intelligent entrauschen',
  denoiseKeepGrain: 'Körnung beibehalten',
  denoiseHelp:
    'Entfernt Bildrauschen bei Aufnahmen mit wenig Licht oder hohem ISO-Wert. Feine Details können weicher wirken; mit „Körnung beibehalten“ bleiben sie teilweise erhalten.',
  denoiseWorking: 'Wird entrauscht… {done} von {total}',
  denoiseProgress: 'Wird entrauscht… {done} von {total}, noch etwa {time}',
  denoiseFailed: '„Intelligent entrauschen“ funktioniert auf diesem Gerät nicht.',
  denoiseCloseStops:
    '„Intelligent entrauschen“ läuft noch. Wenn du den Tab schließt, wird der Vorgang abgebrochen und das Bild bleibt unverändert.',
  colorizeTitle: 'Kolorieren',
  colorizeStrength: 'Farbintensität',
  colorizeHelp:
    'Färbt ein Schwarz-Weiß-Foto ein. Die Farben werden geschätzt und wirken bei geringerer Intensität sanfter.',
  colorizeFailed: '„Kolorieren“ funktioniert auf diesem Gerät nicht.',
} satisfies Record<keyof typeof en, string>
