// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Asistent AI',
  close: 'Zavřít panel AI',
  conversation: 'Konverzace',
  you: 'Vy',
  assistant: 'Asistent',
  empty: 'Položte otázku nebo popište změnu v tomto dokumentu.',
  prompt: 'Vaše zpráva',
  placeholder: 'Co chcete udělat?',
  send: 'Odeslat',
  stop: 'Zastavit',
  preparing: 'Příprava požadavku…',
  running: 'Pracuji…',
  stopping: 'Zastavování a kontrola dokončených změn…',
  indeterminate: 'Stav změn je nejistý. Před pokračováním ho zkontrolujte.',
  disposed: 'Tato relace dokumentu byla ukončena.',
  reconcile: 'Zkontrolovat stav změn',
  attach: 'Přiložit soubory',
  attaching: 'Příprava příloh…',
  attachments: 'Přílohy',
  removeAttachment: 'Odebrat {name}',
  selection: 'Vybraný kontext',
  clearSelection: 'Vymazat vybraný kontext',
  queue: 'Fronta výběrů',
  useSelection: 'Použít {name}',
  removeSelection: 'Odebrat výběr {name} z fronty',
  presets: 'Navrhované prompty',
  restorePrompt: 'Použít poslední prompt',
  changes: 'Změny',
  changeCount: 'Změny: {count}',
  undoTool: 'Vrátit změnu zpět',
  undoRun: 'Vrátit změny tohoto běhu',
  undoPending: 'Vracení zpět…',
  undone: 'Vráceno zpět',
  undoConflict: 'Tyto změny se překrývají s pozdějšími úpravami. Nic nebylo vráceno zpět.',
  undoExpired: 'Tyto změny již nelze vrátit zpět.',
  undoIndeterminate: 'Stav vrácení zpět je nejistý. Před pokračováním ho zkontrolujte.',
  undoTailOnly: 'Vrácení zpět je dostupné pouze tehdy, pokud jde o nejnovější úpravy.',
  requestFailed: 'Požadavek se nepodařilo dokončit. Neodeslaný koncept byl zachován.',
  attachmentFailed: 'Přílohy se nepodařilo připravit.',
  actionFailed: 'Akci se nepodařilo dokončit.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Pro odeslání nového požadavku nastavte poskytovatele v nastavení.',
  tools: 'Aktivita nástrojů',
  toolRunning: 'Provádění {name}…',
  toolFailed: 'Nástroj selhal',
  keyboardHint: 'Enter pro odeslání · Shift+Enter pro nový řádek · Esc pro zastavení',
  noSaveNote: 'Změny AI se neukládají automaticky.',
  copyReply: 'Kopírovat odpověď',
  copied: 'Zkopírováno',
  continue: 'Pokračovat',
  incomplete: 'Odpověď se zastavila před dokončením.',
  trackRevisions: 'Sledovat úpravy AI jako změny',
} satisfies AgentPanelStrings
