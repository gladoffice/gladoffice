// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Zusammenfassen',
    prompt:
      'Fasse die erfasste Auswahl zusammen oder das PDF, wenn keine Auswahl erfasst wurde. Lies weitere Seiten nur, wenn der Umfang es erlaubt. Lasse das PDF unverändert.',
  },
  'pdf.key-points': {
    label: 'Kernaussagen',
    prompt:
      'Liste die Kernaussagen der erfassten Auswahl auf oder des PDFs, wenn keine Auswahl erfasst wurde. Lasse das PDF unverändert.',
  },
  'pdf.review-summary': {
    label: 'Überprüfung zusammenfassen',
    prompt:
      'Fasse Probleme, Fragen und Folgeschritte in der erfassten Auswahl zusammen. Lies ohne Auswahl das PDF und seine Überprüfungskommentare. Lasse das PDF unverändert.',
  },
  'pdf.process-notes': {
    label: 'Kommentare auswerten',
    prompt:
      'Lies die Überprüfungskommentare des PDFs innerhalb des aktuellen Umfangs und schlage nächste Schritte vor. Frage nach, bevor du Dokumentänderungen anwendest, die der Nutzer nicht angefordert hat.',
  },
  'pdf.fill-form': {
    label: 'Formular ausfüllen',
    prompt:
      'Prüfe die bearbeitbaren Formularfelder. Frage nach fehlenden Antworten; erfinde niemals persönliche Angaben. Trage nur Werte ein, die der Nutzer ausdrücklich angibt. Unterschreibe, speichere oder exportiere niemals.',
  },
  'pdf.explain': {
    label: 'Auswahl erklären',
    prompt: 'Erkläre nur den erfassten ausgewählten Text. Lasse das PDF unverändert.',
  },
  'pdf.translate': {
    label: 'Auswahl übersetzen',
    prompt:
      'Übersetze nur den erfassten ausgewählten Text in die vom Nutzer gewünschte Sprache. Frage nach der Zielsprache, wenn sie fehlt. Zeige die Übersetzung in der Unterhaltung und lasse das PDF unverändert, sofern der Nutzer nicht ausdrücklich darum bittet, den Text zu ersetzen.',
  },
  'pdf.rewrite': {
    label: 'Auswahl umformulieren',
    prompt:
      'Verbessere die Verständlichkeit des erfassten ausgewählten Textes, ohne Fakten zu erfinden oder seine Bedeutung zu verändern. Wende die Umformulierung nur innerhalb dieser erfassten Auswahl mit dem Werkzeug zum Ersetzen der Auswahl an. Speichere oder exportiere niemals.',
  },
  'pdf.redact': {
    label: 'Auswahl schwärzen',
    prompt:
      'Wende echte Schwärzung mit Inhaltsentfernung nur auf den erfassten ausgewählten Text an, mit dem Werkzeug zum Schwärzen der Auswahl. Schwärze keine anderen Inhalte. Speichere oder exportiere niemals. Weise darauf hin, dass diese Operation nur rückgängig gemacht werden kann, solange sie die neueste Änderung ist.',
  },
} satisfies AgentPanelPdfPresetStrings
