// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Hulpmiddelen',
  failed: 'Het hulpmiddel kon niet worden geopend: {error}',
  copy: 'Kopiëren',
  copied: 'Gekopieerd',
  notCopied: 'De browser stond kopiëren niet toe.',
  files: 'Bestanden',
  everyday: 'Dagelijks gebruik',
  'short_merge-pdf': 'Pdf’s samenvoegen',
  'short_compress-pictures': 'Afbeeldingen comprimeren',
  'short_remove-background': 'Achtergrond verwijderen',
  'short_picture-text': 'Tekst uit een afbeelding',
  'short_recording-text': 'Tekst uit een opname',
  tool_calculator: 'Rekenmachine',
  tool_qr: 'QR-code',
  tool_zones: 'Tijdzones',
  tool_timer: 'Timer',
  tool_dates: 'Datums',
  tool_units: 'Eenheden',
  tool_text: 'Tekst',
  about_calculator: 'Rekenen, percentages en leningen',
  about_qr: 'Een QR-code maken of lezen',
  about_zones: 'Hetzelfde moment in meerdere steden',
  about_timer: 'Aftellen en stopwatch',
  about_dates: 'Kalender, feestdagen en dagen tellen',
  about_units: 'Lengte, gewicht, temperatuur en meer',
  about_text: 'Tellen, sorteren, opschonen en vergelijken',
  words_convert:
    'bestandsconverter, bestandsindeling wijzigen, bestand omzetten, bestanden converteren, meerdere bestanden tegelijk, naar een ander formaat omzetten',
  words_calculator:
    'rekenen, procent, percentage, korting, lening, rente, hypotheek, maandbedrag, optellen',
  words_qr:
    'barcode, streepjescode, codescanner, code scannen, met camera scannen, code uit afbeelding lezen, wifi-code, contactkaart, vcard',
  words_zones:
    'wereldklok, tijdverschil, lokale tijd, hoe laat is het, tijd in andere steden, vergadertijd, utc, gmt',
  words_timer: 'stopwatch, aftellen, countdown, alarm, kookwekker, eierwekker, rondetijd',
  words_dates:
    'kalender, feestdag, officiële feestdagen, leeftijd, hoe oud, verjaardag, dagen tussen twee datums, dagen tot, werkdagen, dagen optellen, weeknummer',
  words_units:
    'eenheden omrekenen, eenhedenconverter, lengte, gewicht, temperatuur, oppervlakte, inhoud, snelheid, gegevensgrootte, inch naar cm, pond naar kg, fahrenheit naar celsius, hectare naar vierkante meter, milliliter naar liter, km/u naar m/s, megabyte naar gigabyte',
  words_text:
    'woorden tellen, aantal woorden, tekens tellen, aantal tekens, teksten vergelijken, tekstverschillen, regels sorteren, dubbele regels verwijderen, hoofdletters, kleine letters, spaties verwijderen',
  'words_merge-pdf':
    'pdf combineren, pdf-bestanden bundelen, meerdere pdf’s in één bestand, pdf’s verenigen, pdf aan elkaar plakken',
  'words_compress-pictures':
    'foto verkleinen, afbeeldingen kleiner maken, bestandsgrootte verminderen, beeldcompressie, fotoformaat wijzigen, jpeg comprimeren',
  'words_remove-background':
    'onderwerp vrijstaand maken, onderwerp uitknippen, transparante achtergrond, achtergrond wissen, foto vrijstaand maken',
  'words_picture-text':
    'ocr, scan, tekstherkenning, tekst herkennen, tekst uit foto halen, tekst uit scan halen, foto naar tekst',
  'words_recording-text':
    'audiotranscriptie, audiobestand transcriberen, audio naar tekst, spraakopname uitschrijven, spraakherkenning uit bestand, mp3 naar tekst',
} satisfies Record<keyof typeof en, string>
