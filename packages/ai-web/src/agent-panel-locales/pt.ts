// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Assistente de IA',
  close: 'Fechar o painel de IA',
  conversation: 'Conversa',
  you: 'Você',
  assistant: 'Assistente',
  empty: 'Faça uma pergunta ou descreva uma alteração neste documento.',
  prompt: 'Sua mensagem',
  placeholder: 'O que você gostaria de fazer?',
  send: 'Enviar',
  stop: 'Parar',
  preparing: 'Preparando sua solicitação…',
  running: 'Trabalhando…',
  stopping: 'Parando e verificando as alterações concluídas…',
  indeterminate: 'O estado das alterações é incerto. Verifique antes de continuar.',
  disposed: 'Esta sessão do documento foi encerrada.',
  reconcile: 'Verificar o estado das alterações',
  attach: 'Anexar arquivos',
  attaching: 'Preparando os anexos…',
  attachments: 'Anexos',
  removeAttachment: 'Remover {name}',
  selection: 'Contexto selecionado',
  clearSelection: 'Limpar o contexto selecionado',
  queue: 'Fila de seleções',
  useSelection: 'Usar {name}',
  removeSelection: 'Remover a seleção {name} da fila',
  presets: 'Prompts sugeridos',
  restorePrompt: 'Usar o último prompt',
  changes: 'Alterações',
  changeCount: 'Alterações: {count}',
  undoTool: 'Desfazer alteração',
  undoRun: 'Desfazer execução',
  undoPending: 'Desfazendo…',
  undone: 'Desfeito',
  undoConflict: 'Estas alterações se sobrepõem a trabalhos posteriores. Nada foi desfeito.',
  undoExpired: 'Não é mais possível desfazer estas alterações.',
  undoIndeterminate: 'O estado da operação de desfazer é incerto. Verifique antes de continuar.',
  undoTailOnly: 'Só é possível desfazer enquanto estas forem as edições mais recentes.',
  requestFailed: 'Não foi possível concluir a solicitação. Seu rascunho não enviado foi mantido.',
  attachmentFailed: 'Não foi possível preparar os anexos.',
  actionFailed: 'Não foi possível concluir a ação.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Configure um provedor nas configurações para enviar uma nova solicitação.',
  tools: 'Atividade das ferramentas',
  toolRunning: 'Executando {name}…',
  toolFailed: 'Falha na ferramenta',
  keyboardHint: 'Enter para enviar · Shift+Enter para uma nova linha · Esc para parar',
  noSaveNote: 'As alterações da IA não são salvas automaticamente.',
  copyReply: 'Copiar resposta',
  copied: 'Copiado',
  continue: 'Continuar',
  incomplete: 'A resposta parou antes de terminar.',
  trackRevisions: 'Controlar edições da IA como alterações',
} satisfies AgentPanelStrings
