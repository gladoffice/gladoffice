// SPDX-License-Identifier: Apache-2.0
import type { TranslateDocumentStrings } from '../translate-document-strings'

export default {
  title: 'Dokument übersetzen',
  language: 'Übersetzen in',
  by: 'Übersetzen mit',
  ai: 'AI',
  device: 'Dieses Gerät',
  from: 'Übersetzen aus',
  deviceHint:
    'Die Übersetzung funktioniert offline und der Text bleibt auf diesem Gerät. KI übersetzt oft besser.',
  downloadFirst: 'Beim ersten Mal werden {size} MB heruntergeladen.',
  downloading: 'Download: {done} von {total} MB',
  downloadFailed:
    'Die Sprachdateien konnten nicht heruntergeladen werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.',
  choose:
    'Wählen Sie beide Sprachen aus. Dieses Gerät kann nur zwischen den aufgeführten Sprachen übersetzen.',
  noRoute: 'Dieses Gerät kann zwischen diesen beiden Sprachen nicht übersetzen.',
  missing: 'Die Übersetzung auf dem Gerät ist hier nicht verfügbar.',
  result: 'Ergebnis',
  copy: 'Neue Kopie',
  copyHint: 'Das geöffnete Dokument bleibt unverändert.',
  copyUnprotected:
    'Die Kopie ist nicht geschützt: Sie öffnet sich ohne Kennwort und hat keine Einschränkungen.',
  replace: 'Text ersetzen',
  replaceTracked: 'Deaktivieren Sie „Änderungen nachverfolgen“, um den Text zu ersetzen.',
  replaceLocked: 'Dieses Dokument kann nicht bearbeitet werden.',
  promptHint:
    'Ihr KI-Tool arbeitet am geöffneten Dokument. Erstellen Sie zuerst eine Kopie, um das Original zu behalten.',
  terms: 'Begriffe (optional)',
  termsHint:
    'Einer pro Zeile: Ausgangsbegriff = Übersetzung. Ein Begriff allein bleibt unverändert.',
  translate: 'Übersetzen',
  cancel: 'Abbrechen',
  close: 'Schließen',
  openCopy: 'Kopie öffnen',
  preparing: 'Dokument wird gelesen…',
  progress: 'Übersetzte Texte: {done} von {total}',
  done: 'Übersetzte Texte: {count}.',
  nothing: 'Es gibt keinen Text zu übersetzen.',
  kept: 'Nicht übersetzt; der Originaltext bleibt:',
  compared:
    'Nicht übersetzt, weil Formeln, Filter, Listen oder PivotTables Werte mit ihnen vergleichen:',
  thread: 'Nicht übersetzt, weil diese Kommentare mit dem Namen ihrer Verfasser versehen sind:',
  overflow: 'Der Text passt nicht mehr in diese Felder:',
  notRead:
    'Nicht übersetzt, weil ihr Text nicht gelesen werden kann (z. B. Scans): Seiten {pages}.',
  controls: 'Einige Inhaltssteuerelemente werden nicht übersetzt.',
  labels: 'Die Kategorien und Reihennamen einiger Diagramme werden nicht übersetzt.',
  failed: 'Das Dokument konnte nicht übersetzt werden. Es wurde nichts geändert.',
  changed: 'Das Dokument wurde zwischenzeitlich geändert. Es wurde nichts ersetzt.',
  onPage: 'Seite {page}',
  onSlide: 'Folie {page}',
  text: 'Text',
  table: 'Tabelle',
  header: 'Kopfzeile',
  footer: 'Fußzeile',
  footnote: 'Fußnote',
  endnote: 'Endnote',
  textBox: 'Textfeld',
  altText: 'Alternativtext',
  chart: 'Diagramm',
  diagram: 'SmartArt',
  notes: 'Notizen',
  cell: 'Zelle',
  sheetName: 'Blattname',
  comment: 'Kommentar',
} satisfies TranslateDocumentStrings
