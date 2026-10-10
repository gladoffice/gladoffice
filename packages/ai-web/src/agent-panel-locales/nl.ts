// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AI-assistent',
  close: 'AI-paneel sluiten',
  conversation: 'Gesprek',
  you: 'Jij',
  assistant: 'Assistent',
  empty: 'Stel een vraag of beschrijf een wijziging aan dit document.',
  prompt: 'Je bericht',
  placeholder: 'Wat wil je doen?',
  send: 'Versturen',
  stop: 'Stoppen',
  preparing: 'Je verzoek wordt voorbereid…',
  running: 'Bezig…',
  stopping: 'Bezig met stoppen en voltooide wijzigingen controleren…',
  indeterminate: 'De wijzigingsstatus is onzeker. Controleer deze voordat je verdergaat.',
  disposed: 'Deze documentsessie is gesloten.',
  reconcile: 'Wijzigingsstatus controleren',
  attach: 'Bestanden bijvoegen',
  attaching: 'Bijlagen worden voorbereid…',
  attachments: 'Bijlagen',
  removeAttachment: '{name} verwijderen',
  selection: 'Geselecteerde context',
  clearSelection: 'Geselecteerde context wissen',
  queue: 'Selectiewachtrij',
  useSelection: '{name} gebruiken',
  removeSelection: 'Selectie {name} uit de wachtrij verwijderen',
  presets: 'Voorgestelde prompts',
  restorePrompt: 'Laatste prompt gebruiken',
  changes: 'Wijzigingen',
  changeCount: 'Wijzigingen: {count}',
  undoTool: 'Wijziging ongedaan maken',
  undoRun: 'Uitvoering ongedaan maken',
  undoPending: 'Bezig met ongedaan maken…',
  undone: 'Ongedaan gemaakt',
  undoConflict: 'Deze wijzigingen overlappen met later werk. Er is niets ongedaan gemaakt.',
  undoExpired: 'Deze wijzigingen kunnen niet meer ongedaan worden gemaakt.',
  undoIndeterminate:
    'De status van het ongedaan maken is onzeker. Controleer deze voordat je verdergaat.',
  undoTailOnly: 'Ongedaan maken kan alleen zolang dit de laatste bewerkingen zijn.',
  requestFailed: 'Het verzoek kon niet worden voltooid. Je niet-verstuurde concept blijft bewaard.',
  attachmentFailed: 'De bijlagen konden niet worden voorbereid.',
  actionFailed: 'De actie kon niet worden voltooid.',
  providerUnavailable: 'Stel in de instellingen een provider in om een nieuw verzoek te versturen.',
  tools: 'Toolactiviteit',
  toolRunning: '{name} wordt uitgevoerd…',
  toolFailed: 'Tool mislukt',
  keyboardHint: 'Enter om te versturen · Shift+Enter voor een nieuwe regel · Esc om te stoppen',
  noSaveNote: 'AI-wijzigingen worden niet automatisch opgeslagen.',
  copyReply: 'Copy reply', // i18n: untranslated
  copied: 'Copied', // i18n: untranslated
  continue: 'Continue', // i18n: untranslated
  incomplete: 'The answer stopped before it was finished.', // i18n: untranslated
  trackRevisions: 'Track AI edits as revisions', // i18n: untranslated
} satisfies AgentPanelStrings
