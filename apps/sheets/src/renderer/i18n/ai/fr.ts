// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const fr = {
  aiOpenAssistant: "Ouvrir l'assistant IA",
  aiAskBtn: "Demander à l'IA",
  aiCheckBtn: 'Vérification IA',
  aiCheckPrompt:
    'Vérifiez cette feuille : 1) erreurs de formule (#REF!, #DIV/0!, etc.), plages ne couvrant pas toutes les données, colonnes manquantes dans les lignes de total ; 2) nombres et texte mélangés dans une même colonne, formats de date incohérents, valeurs aberrantes et doublons ; 3) totaux ne correspondant pas au détail, colonnes de pourcentages ne totalisant pas 100 %. Listez les problèmes trouvés et proposez des corrections',
  aiAnalyzeBtn: 'Analyse IA',
  aiAnalyzePrompt:
    'Analysez les données de cette feuille et résumez les principaux constats, tendances et anomalies',
  aiComposerPlaceholder: "Demandez à l'IA d'analyser ou de modifier ce classeur…",
  aiSend: 'Envoyer',
  aiCancel: 'Annuler',
  aiToolWorkbookContext: 'Lire les informations du classeur',
  aiToolReadRange: 'Lire la plage',
  aiToolReadRangeOf: 'Lire la plage {range}',
  aiToolAggregate: 'Agréger la plage',
  aiToolAggregateOf: 'Agréger la plage {range}',
  aiToolLoadGuide: 'Charger le guide',
  aiToolLoadGuideOf: 'Charger les guides {names}',
  aiToolReadFormats: 'Lire les formats',
  aiToolReadFormatsOf: 'Lire les formats {range}',
  aiToolSheetFeatures: "Lire l'état des fonctionnalités de la feuille",
  aiToolReadCells: 'Lire les cellules',
  aiToolReadCellsCount: 'Lire {count} cellules',
  aiToolPropose: "Générer l'aperçu des modifications",
  aiToolCreateDocument: 'Créer un nouveau fichier',
  aiToolCreatedDocument: '{name} créé',
  aiToolFindCells: 'Rechercher des cellules',
  aiToolFindCellsOf: 'Recherche de « {query} » ({count} correspondances)',
  aiToolFindErrors: 'Analyse des erreurs de formule ({count})',
  aiToolSelectRange: 'Sélectionner une plage',
  aiToolSelectRangeOf: 'Sélection de {range}',
  aiToolTracePrecedents: 'Repérer les antécédents',
  aiToolTracePrecedentsOf: 'Antécédents de {address}',
  aiToolTraceDependents: 'Repérer les dépendants',
  aiToolTraceDependentsOf: 'Dépendants de {address} ({count})',
} satisfies Record<keyof typeof zh, string>
