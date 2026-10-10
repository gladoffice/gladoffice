// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/pt.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Verificação IA',
    prompt:
      'Verifique esta planilha em busca de problemas: 1) erros de fórmula (#REF!, #DIV/0!, etc.), intervalos que não cobrem todos os dados, colunas faltando nas linhas de total; 2) números e texto misturados na mesma coluna, formatos de data inconsistentes, valores discrepantes evidentes e linhas duplicadas; 3) totais que não batem com o detalhamento, colunas de percentuais que não somam 100%. Liste os problemas encontrados e sugira correções',
  },
  'sheets.analyze': {
    label: 'Análise IA',
    prompt:
      'Analise os dados desta planilha e resuma as principais descobertas, tendências e anomalias',
  },
  'sheets.translate': {
    label: 'Traduzir',
    prompt:
      'Traduza o texto do intervalo selecionado para {language} e escreva as traduções nas mesmas células.',
  },
} satisfies AgentPanelSheetsPresetStrings
