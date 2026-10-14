// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const pt = {
  aiOpenAssistant: 'Abrir assistente de IA',
  aiAskBtn: 'Perguntar à IA',
  aiCheckBtn: 'Verificar com IA',
  aiCheckPrompt:
    'Verifique esta planilha em busca de problemas: 1) erros de fórmula (#REF!, #DIV/0!, etc.), intervalos que não cobrem todos os dados, colunas faltando nas linhas de total; 2) números e texto misturados na mesma coluna, formatos de data inconsistentes, valores discrepantes evidentes e linhas duplicadas; 3) totais que não batem com o detalhamento, colunas de percentuais que não somam 100%. Liste os problemas encontrados e sugira correções',
  aiAnalyzeBtn: 'Analisar com IA',
  aiAnalyzePrompt:
    'Analise os dados desta planilha e resuma as principais descobertas, tendências e anomalias',
  aiComposerPlaceholder: 'Peça à IA para analisar ou modificar esta pasta de trabalho…',
  aiSend: 'Enviar',
  aiCancel: 'Cancelar',
  aiToolWorkbookContext: 'Ler informações da pasta de trabalho',
  aiToolReadRange: 'Ler intervalo',
  aiToolReadRangeOf: 'Ler intervalo {range}',
  aiToolAggregate: 'Agregar intervalo',
  aiToolAggregateOf: 'Agregar intervalo {range}',
  aiToolLoadGuide: 'Carregar guia',
  aiToolLoadGuideOf: 'Carregar guias {names}',
  aiToolReadFormats: 'Ler formatos',
  aiToolReadFormatsOf: 'Ler formatos {range}',
  aiToolSheetFeatures: 'Ler estado dos recursos da planilha',
  aiToolReadCells: 'Ler células',
  aiToolReadCellsCount: 'Ler {count} células',
  aiToolPropose: 'Preparar plano de alterações',
  aiToolCreateDocument: 'Criar novo arquivo',
  aiToolFindCells: 'Localizar células',
  aiToolFindCellsOf: 'Encontrado "{query}" ({count} correspondências)',
  aiToolFindErrors: 'Erros de fórmula encontrados: {count}',
  aiToolSelectRange: 'Selecionar intervalo',
  aiToolSelectRangeOf: 'Selecionou {range}',
  aiToolTracePrecedents: 'Rastrear precedentes',
  aiToolTracePrecedentsOf: 'Precedentes de {address}',
  aiToolTraceDependents: 'Rastrear dependentes',
  aiToolTraceDependentsOf: 'Dependentes de {address} ({count})',
} satisfies Record<keyof typeof zh, string>
