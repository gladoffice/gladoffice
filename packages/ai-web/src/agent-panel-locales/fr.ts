// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Assistant IA',
  close: 'Fermer le panneau IA',
  conversation: 'Conversation',
  you: 'Vous',
  assistant: 'Assistant',
  empty: 'Posez une question ou décrivez une modification de ce document.',
  prompt: 'Votre message',
  placeholder: 'Que souhaitez-vous faire ?',
  send: 'Envoyer',
  stop: 'Arrêter',
  preparing: 'Préparation de votre requête…',
  running: 'Traitement en cours…',
  stopping: 'Arrêt et vérification des modifications effectuées…',
  indeterminate: 'L’état des modifications est incertain. Vérifiez-le avant de continuer.',
  disposed: 'La session de ce document est fermée.',
  reconcile: 'Vérifier l’état des modifications',
  attach: 'Joindre des fichiers',
  attaching: 'Préparation des pièces jointes…',
  attachments: 'Pièces jointes',
  removeAttachment: 'Retirer {name}',
  selection: 'Contexte sélectionné',
  clearSelection: 'Effacer le contexte sélectionné',
  queue: 'File des sélections',
  useSelection: 'Utiliser {name}',
  removeSelection: 'Retirer la sélection {name} de la file',
  presets: 'Prompts suggérés',
  restorePrompt: 'Utiliser le dernier prompt',
  changes: 'Modifications',
  changeCount: 'Modifications : {count}',
  undoTool: 'Annuler la modification',
  undoRun: 'Annuler l’exécution',
  undoPending: 'Annulation en cours…',
  undone: 'Annulé',
  undoConflict: 'Ces modifications chevauchent des travaux ultérieurs. Rien n’a été annulé.',
  undoExpired: 'Ces modifications ne peuvent plus être annulées.',
  undoIndeterminate: 'L’état de l’annulation est incertain. Vérifiez-le avant de continuer.',
  undoTailOnly:
    'L’annulation est possible uniquement tant qu’il s’agit des dernières modifications.',
  requestFailed:
    'La requête n’a pas pu être menée à bien. Votre brouillon non envoyé est conservé.',
  attachmentFailed: 'Les pièces jointes n’ont pas pu être préparées.',
  actionFailed: 'L’action n’a pas pu être menée à bien.',
  providerUnavailable:
    'Configurez un fournisseur dans les paramètres pour envoyer une nouvelle requête.',
  tools: 'Activité des outils',
  toolRunning: 'Exécution de {name}…',
  toolFailed: 'Échec de l’outil',
  keyboardHint: 'Enter pour envoyer · Shift+Enter pour un saut de ligne · Esc pour arrêter',
  noSaveNote: 'Les modifications de l’IA ne sont pas enregistrées automatiquement.',
  copyReply: 'Copy reply', // i18n: untranslated
  copied: 'Copied', // i18n: untranslated
  continue: 'Continue', // i18n: untranslated
  incomplete: 'The answer stopped before it was finished.', // i18n: untranslated
  trackRevisions: 'Track AI edits as revisions', // i18n: untranslated
} satisfies AgentPanelStrings
