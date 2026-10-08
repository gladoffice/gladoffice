// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'Provedor de IA e configurações da chave local',
  byokTitle: 'Use sua própria chave',
  byokNote:
    'O GladOffice não tem servidor de IA, conta nem créditos. Só ao clicar em Enviar o provedor escolhido é contatado, o que pode gerar cobranças de API.',
  provider: 'Provedor',
  customProvider: 'Personalizado compatível com OpenAI',
  customBaseUrl: 'URL base da API personalizada',
  modelId: 'ID do modelo',
  modelPlaceholder: 'Use um ID de modelo do seu provedor',
  apiKey: 'Chave de API',
  remember: 'Lembrar minha chave neste navegador',
  rememberNote:
    'Desmarcado: apenas na memória, apagada ao fechar ou recarregar a página. Marcado: armazenada sem criptografia neste perfil do navegador até você esquecê-la ou limpar os dados do site. Scripts desta origem e extensões do navegador podem acessá-la. Nunca use uma chave compartilhada.',
  useSettings: 'Usar estas configurações',
  forgetKey: 'Esquecer chave',
  askTitle: 'Perguntar à IA',
  askNote:
    'As respostas são sugestões. Verifique-as antes de usar. Este painel não edita documentos automaticamente.',
  conversation: 'Conversa com a IA',
  yourMessage: 'Sua mensagem',
  promptPlaceholder: 'Escreva um pedido ou cole o texto com o qual quer ajuda',
  includeContext: 'Incluir o texto do documento atual neste pedido',
  send: 'Enviar ao provedor',
  stop: 'Parar',
  storageUnavailable:
    'O armazenamento do navegador não está disponível. As chaves ainda podem ser usadas na memória quando permitido.',
  savedRemembered: 'Salvo neste navegador. Nenhuma solicitação de rede foi feita.',
  savedSession: 'Pronto para esta sessão. Nenhuma solicitação de rede foi feita.',
  sessionNotStored:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar no armazenamento do navegador e voltar após recarregar. Limpe os dados deste site nas configurações do navegador para removê-la.',
  saveFailed: 'Não foi possível salvar as configurações.',
  forgotten: 'A chave e esta conversa foram apagadas.',
  forgetPartial:
    'A chave está desativada nesta página, mas uma chave salva antes pode continuar no armazenamento do navegador. Limpe os dados deste site nas configurações do navegador para removê-la.',
  forgetFailed:
    'Não foi possível limpar o armazenamento do navegador. Limpe os dados deste site nas configurações do navegador.',
  chooseProviderFirst:
    'Primeiro escolha um provedor e aplique acima as configurações da sua chave.',
  waitingFor: 'Aguardando {provider}…',
  you: 'Você',
  ai: 'IA',
  noText: 'Nenhum texto foi retornado.',
  maxTokens: 'O provedor parou no limite de tokens de saída.',
  requestFailed: 'A solicitação à IA falhou.',
  help_anthropic:
    'As solicitações diretas incluem o cabeçalho direct-browser-access exigido pela Anthropic. Sua chave e o texto escolhido vão apenas para api.anthropic.com.',
  help_openai:
    'As solicitações diretas vão para api.openai.com. A OpenAI recomenda manter as chaves no servidor; usar sua própria chave em um navegador a expõe a scripts e extensões. O suporte a CORS pode variar conforme o endpoint ou a conta.',
  help_gemini:
    'As solicitações diretas vão para generativelanguage.googleapis.com, com a chave em um cabeçalho, nunca na URL. O Google recomenda manter as chaves de produção no servidor.',
  help_custom:
    'Use um endpoint confiável. Ele precisa aceitar POST /chat/completions e solicitações de simulação OPTIONS que permitam sua origem, Content-Type e Authorization. O GladOffice não consegue contornar o CORS. HTTP só é permitido para localhost ou 127.0.0.1, sujeito às permissões de rede local do navegador.',
  error_provider: 'Escolha um provedor de IA compatível.',
  error_key: 'Digite sua própria chave de API.',
  error_model: 'Digite um ID de modelo do seu provedor.',
  error_modelSpaces: 'Um ID de modelo não pode conter espaços.',
  error_baseUrl: 'Digite a URL base completa da API personalizada.',
  error_ipv6:
    'Para endpoints HTTP locais, use http://localhost ou http://127.0.0.1. HTTP via IPv6 é bloqueado pela política de segurança do navegador.',
  error_https: 'Endpoints personalizados devem usar HTTPS (ou HTTP em localhost).',
  error_endpointParts:
    'O endpoint não pode conter credenciais, parâmetros de consulta ou um fragmento.',
} satisfies AiPanelStrings
