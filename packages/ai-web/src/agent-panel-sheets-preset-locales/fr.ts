// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/fr.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Vérification IA',
    prompt:
      'Vérifiez cette feuille : 1) erreurs de formule (#REF!, #DIV/0!, etc.), plages ne couvrant pas toutes les données, colonnes manquantes dans les lignes de total ; 2) nombres et texte mélangés dans une même colonne, formats de date incohérents, valeurs aberrantes et doublons ; 3) totaux ne correspondant pas au détail, colonnes de pourcentages ne totalisant pas 100 %. Listez les problèmes trouvés et proposez des corrections',
  },
  'sheets.analyze': {
    label: 'Analyse IA',
    prompt:
      'Analysez les données de cette feuille et résumez les principaux constats, tendances et anomalies',
  },
  'sheets.translate': {
    label: 'Traduire',
    prompt:
      'Traduis le texte de la sélection en {language} et réécris les traductions dans les mêmes cellules.',
  },
} satisfies AgentPanelSheetsPresetStrings
