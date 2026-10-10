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
  indeterminate: 'Der Änderungsstatus ist unklar. Prüfen Sie ihn, bevor Sie fortfahren.',
  disposed: 'Diese Dokumentsitzung wurde geschlossen.',
  reconcile: 'Änderungsstatus prüfen',
  attach: 'Dateien anhängen',
  attaching: 'Anhänge werden vorbereitet…',
  attachments: 'Anhänge',
  removeAttachment: '{name} entfernen',
  selection: 'Ausgewählter Kontext',
  clearSelection: 'Ausgewählten Kontext löschen',
  queue: 'Auswahlwarteschlange',
  useSelection: '{name} verwenden',
  removeSelection: 'Auswahl {name} aus der Warteschlange entfernen',
  presets: 'Vorgeschlagene Prompts',
  restorePrompt: 'Letzten Prompt verwenden',
  changes: 'Änderungen',
  changeCount: 'Änderungen: {count}',
  undoTool: 'Änderung rückgängig machen',
  undoRun: 'Durchlauf rückgängig machen',
  undoPending: 'Wird rückgängig gemacht…',
  undone: 'Rückgängig gemacht',
  undoConflict:
    'Diese Änderungen überschneiden sich mit späteren Arbeiten. Nichts wurde rückgängig gemacht.',
  undoExpired: 'Diese Änderungen können nicht mehr rückgängig gemacht werden.',
  undoIndeterminate:
    'Der Status des Rückgängigmachens ist unklar. Prüfen Sie ihn, bevor Sie fortfahren.',
  undoTailOnly: 'Rückgängig machen ist nur möglich, solange dies die neuesten Änderungen sind.',
  requestFailed:
    'Die Anfrage konnte nicht abgeschlossen werden. Ihr ungesendeter Entwurf bleibt erhalten.',
  attachmentFailed: 'Die Anhänge konnten nicht vorbereitet werden.',
  actionFailed: 'Die Aktion konnte nicht abgeschlossen werden.',
  providerUnavailable:
    'Richten Sie in den Einstellungen einen Anbieter ein, um eine neue Anfrage zu senden.',
  tools: 'Werkzeugaktivität',
  toolRunning: '{name} wird ausgeführt…',
  toolFailed: 'Werkzeug fehlgeschlagen',
  keyboardHint: 'Enter zum Senden · Shift+Enter für eine neue Zeile · Esc zum Stoppen',
  noSaveNote: 'KI-Änderungen werden nicht automatisch gespeichert.',
  copyReply: 'Copy reply', // i18n: untranslated
  copied: 'Copied', // i18n: untranslated
  continue: 'Continue', // i18n: untranslated
  incomplete: 'The answer stopped before it was finished.', // i18n: untranslated
  trackRevisions: 'Track AI edits as revisions', // i18n: untranslated
} satisfies AgentPanelStrings
