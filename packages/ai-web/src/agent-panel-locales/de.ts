// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'KI-Assistent',
  close: 'KI-Bereich schließen',
  conversation: 'Unterhaltung',
  you: 'Sie',
  assistant: 'Assistent',
  empty: 'Stellen Sie eine Frage oder beschreiben Sie eine Änderung an diesem Dokument.',
  prompt: 'Ihre Nachricht',
  placeholder: 'Was möchten Sie tun?',
  send: 'Senden',
  stop: 'Stopp',
  preparing: 'Anfrage wird vorbereitet…',
  running: 'In Bearbeitung…',
  stopping: 'Vorgang wird gestoppt und abgeschlossene Änderungen werden geprüft…',
  disposed: 'Diese Dokumentsitzung wurde geschlossen.',
  attach: 'Dateien anhängen',
  attaching: 'Anhänge werden vorbereitet…',
  attachments: 'Anhänge',
  removeAttachment: '{name} entfernen',
  selection: 'Ausgewählter Kontext',
  clearSelection: 'Ausgewählten Kontext löschen',
  queue: 'Auswahlwarteschlange',
  useSelection: '{name} verwenden',
  removeSelection: 'Auswahl {name} aus der Warteschlange entfernen',
  presets: 'Vorgeschlagene Anweisungen',
  restorePrompt: 'Letzte Anweisung verwenden',
  changes: 'Änderungen',
  changeCount: 'Änderungen: {count}',
  undoRun: 'Durchlauf rückgängig machen',
  undoPending: 'Wird rückgängig gemacht…',
  undone: 'Rückgängig gemacht',
  undoConflict:
    'Nach diesem Durchlauf gab es weitere Änderungen. Nichts wurde rückgängig gemacht: Machen Sie diese zuerst mit „Rückgängig“ im Editor rückgängig, dann den KI-Schritt.',
  undoExpired: 'Diese Änderungen können nicht mehr rückgängig gemacht werden.',
  requestFailed:
    'Die Anfrage konnte nicht abgeschlossen werden. Ihr ungesendeter Entwurf bleibt erhalten.',
  attachmentFailed: 'Die Anhänge konnten nicht vorbereitet werden.',
  actionFailed: 'Die Aktion konnte nicht abgeschlossen werden.',
  providerUnauthorized:
    'Der Anbieter hat den API-Schlüssel abgelehnt. Prüfen Sie den Schlüssel und seine Berechtigungen in den KI-Einstellungen.',
  providerRateLimited:
    'Das Anfragelimit oder Kontingent des Anbieters wurde erreicht. Warten Sie einen Moment oder prüfen Sie Ihren Tarif und versuchen Sie es dann erneut.',
  providerUnreachable:
    'Der Anbieter ist nicht erreichbar. Prüfen Sie Ihre Verbindung. Ein benutzerdefinierter Endpunkt muss Anfragen von dieser App zulassen (CORS).',
  providerError:
    'Der Anbieter hat einen Fehler zurückgegeben. Prüfen Sie die Modell-ID und den Endpunkt in den KI-Einstellungen.',
  providerUnavailable:
    'Richten Sie in den Einstellungen einen Anbieter ein, um eine neue Anfrage zu senden.',
  tools: 'Werkzeugaktivität',
  toolRunning: '{name} wird ausgeführt…',
  toolProgress: '{name} wird ausgeführt… {done} von {total}',
  toolFailed: 'Werkzeug fehlgeschlagen',
  keyboardHint: 'Eingabetaste zum Senden · Shift+Enter für eine neue Zeile · Esc zum Stoppen',
  noSaveNote: 'KI-Änderungen werden nicht automatisch gespeichert.',
  copyReply: 'Antwort kopieren',
  copied: 'Kopiert',
  continue: 'Fortsetzen',
  incomplete: 'Die Antwort wurde vor ihrem Abschluss abgebrochen.',
  trackRevisions: 'KI-Bearbeitungen als Änderungen nachverfolgen',
} satisfies AgentPanelStrings
