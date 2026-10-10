// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Resumir',
    prompt:
      'Resuma a seleção capturada, ou o PDF se nenhuma seleção tiver sido capturada. Leia mais páginas somente quando o escopo permitir. Mantenha o PDF inalterado.',
  },
  'pdf.key-points': {
    label: 'Pontos principais',
    prompt:
      'Liste os pontos principais da seleção capturada, ou do PDF se nenhuma seleção tiver sido capturada. Mantenha o PDF inalterado.',
  },
  'pdf.review-summary': {
    label: 'Resumo da revisão',
    prompt:
      'Resuma os problemas, as perguntas e as ações de acompanhamento na seleção capturada. Sem uma seleção, leia o PDF e seus comentários de revisão. Mantenha o PDF inalterado.',
  },
  'pdf.process-notes': {
    label: 'Processar comentários',
    prompt:
      'Leia os comentários de revisão do PDF dentro do escopo atual e proponha as próximas ações. Peça confirmação antes de aplicar alterações ao documento que o usuário não tenha solicitado.',
  },
  'pdf.fill-form': {
    label: 'Preencher formulário',
    prompt:
      'Examine os campos editáveis do formulário. Pergunte pelas respostas que faltam; nunca invente dados pessoais. Preencha apenas os valores que o usuário fornecer explicitamente. Nunca assine, salve ou exporte.',
  },
  'pdf.explain': {
    label: 'Explicar seleção',
    prompt: 'Explique apenas o texto selecionado capturado. Mantenha o PDF inalterado.',
  },
  'pdf.translate': {
    label: 'Traduzir seleção',
    prompt:
      'Traduza apenas o texto selecionado capturado para o idioma solicitado pelo usuário. Pergunte pelo idioma de destino se não estiver indicado. Apresente a tradução na conversa e mantenha o PDF inalterado, a menos que o usuário peça explicitamente para substituir o texto.',
  },
  'pdf.rewrite': {
    label: 'Reescrever seleção',
    prompt:
      'Melhore a clareza do texto selecionado capturado sem inventar fatos nem alterar seu significado. Aplique a reescrita somente dentro dessa seleção capturada usando a ferramenta de substituição de seleção. Nunca salve ou exporte.',
  },
  'pdf.redact': {
    label: 'Tarjar seleção',
    prompt:
      'Aplique tarjamento com remoção real do conteúdo apenas ao texto selecionado capturado usando a ferramenta de tarjamento da seleção. Não tarje nenhum outro conteúdo. Nunca salve ou exporte. Informe que esta operação só pode ser desfeita enquanto for a edição mais recente.',
  },
} satisfies AgentPanelPdfPresetStrings
