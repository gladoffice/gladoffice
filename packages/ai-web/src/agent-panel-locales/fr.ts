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
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable:
    'Configurez un fournisseur dans les paramètres pour envoyer une nouvelle requête.',
  tools: 'Activité des outils',
  toolRunning: 'Exécution de {name}…',
  toolFailed: 'Échec de l’outil',
  keyboardHint: 'Enter pour envoyer · Shift+Enter pour un saut de ligne · Esc pour arrêter',
  noSaveNote: 'Les modifications de l’IA ne sont pas enregistrées automatiquement.',
  copyReply: 'Copier la réponse',
  copied: 'Copié',
  continue: 'Continuer',
  incomplete: 'La réponse s’est arrêtée avant d’être terminée.',
  trackRevisions: 'Enregistrer les modifications de l’IA dans le suivi des modifications',
} satisfies AgentPanelStrings
