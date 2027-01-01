// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Werkzeuge',
  failed: 'Das Werkzeug konnte nicht geöffnet werden: {error}',
  copy: 'Kopieren',
  copied: 'Kopiert',
  notCopied: 'Der Browser hat das Kopieren blockiert.',
  files: 'Dateien',
  everyday: 'Für den Alltag',
  'short_merge-pdf': 'PDFs zusammenführen',
  'short_compress-pictures': 'Bilder komprimieren',
  'short_remove-background': 'Hintergrund entfernen',
  'short_picture-text': 'Text aus einem Bild',
  'short_recording-text': 'Text aus einer Aufnahme',
  tool_calculator: 'Taschenrechner',
  tool_qr: 'QR-Code',
  tool_zones: 'Zeitzonen',
  tool_timer: 'Timer',
  tool_dates: 'Kalender und Datum',
  tool_units: 'Einheiten',
  tool_text: 'Text',
  about_calculator: 'Rechnen, Prozente und Kredite',
  about_qr: 'Codes erstellen und lesen',
  about_zones: 'Derselbe Zeitpunkt in verschiedenen Städten',
  about_timer: 'Countdown und Stoppuhr',
  about_dates: 'Kalender, Feiertage und Tage zwischen zwei Daten',
  about_units: 'Länge, Gewicht, Temperatur und mehr',
  about_text: 'Zählen, sortieren, bereinigen und vergleichen',
  words_convert:
    'dateikonverter, dateiformat ändern, dateien umwandeln, in ein anderes format konvertieren, mehrere dateien auf einmal, dateien gesammelt konvertieren',
  words_calculator:
    'rechnen, prozent, prozente, prozentrechnung, rabatt, preisnachlass, kredit, darlehen, zinsen, hypothek, monatsrate',
  words_qr:
    'barcode, strichcode, codescanner, code scannen, mit kamera scannen, code aus bild lesen, wlan-code, wi-fi-code, kontaktkarte, vcard',
  words_zones:
    'weltuhr, zeitunterschied, zeitverschiebung, ortszeit, uhrzeit in anderen städten, wie spät ist es, zeit für ein treffen, utc, gmt',
  words_timer: 'stoppuhr, countdown, alarm, eieruhr, küchenuhr, rundenzeit, zeit stoppen',
  words_dates:
    'kalender, feiertag, gesetzliche feiertage, alter, wie alt, geburtstag, tage zwischen zwei daten, tage bis, arbeitstage, werktage, tage addieren, kalenderwoche',
  words_units:
    'einheitenrechner, maßeinheiten umrechnen, länge, gewicht, temperatur, fläche, volumen, geschwindigkeit, datengröße, zoll in cm, pfund in kg, fahrenheit in celsius, hektar in quadratmeter, milliliter in liter, km/h in m/s, megabyte in gigabyte',
  words_text:
    'wortanzahl, wörter zählen, zeichen zählen, zeichenzahl, texte vergleichen, textvergleich, zeilen sortieren, doppelte zeilen entfernen, duplikate löschen, großbuchstaben, kleinbuchstaben, leerzeichen entfernen',
  'words_merge-pdf':
    'pdf verbinden, pdf dateien kombinieren, mehrere pdfs in eine datei, pdfs vereinen, pdf zusammenfügen',
  'words_compress-pictures':
    'bilder verkleinern, fotos verkleinern, bildkompressor, dateigröße reduzieren, bildgröße ändern, jpeg komprimieren',
  'words_remove-background':
    'freistellen, motiv ausschneiden, transparenter hintergrund, hintergrund löschen, person freistellen',
  'words_picture-text':
    'ocr, scan, texterkennung, text erkennen, schrift aus foto lesen, text aus scan extrahieren, foto in text',
  'words_recording-text':
    'audiotranskription, audiodatei transkribieren, audio in text, sprachaufnahme verschriftlichen, spracherkennung aus datei, mp3 in text',
} satisfies Record<keyof typeof en, string>
