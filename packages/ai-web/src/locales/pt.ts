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
  storageUnavailable:
    'O armazenamento do navegador não está disponível. As chaves ainda podem ser usadas na memória quando permitido.',
  savedRemembered: 'Salvo neste navegador. Nenhuma solicitação de rede foi feita.',
  savedSession: 'Pronto para esta sessão. Nenhuma solicitação de rede foi feita.',
  sessionNotStored:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar no armazenamento do navegador e voltar após recarregar. Limpe os dados deste site nas configurações do navegador para removê-la.',
  saveFailed: 'Não foi possível salvar as configurações.',
  forgotten: 'A chave foi apagada.',
  forgetPartial:
    'A chave está desativada nesta página, mas uma chave salva antes pode continuar no armazenamento do navegador. Limpe os dados deste site nas configurações do navegador para removê-la.',
  forgetFailed:
    'Não foi possível limpar o armazenamento do navegador. Limpe os dados deste site nas configurações do navegador.',
  help_anthropic:
    'As solicitações diretas incluem o cabeçalho direct-browser-access exigido pela Anthropic. Sua chave e o texto escolhido vão apenas para api.anthropic.com.',
  help_openai:
    'As solicitações diretas vão para api.openai.com. A OpenAI recomenda manter as chaves no servidor; usar sua própria chave em um navegador a expõe a scripts e extensões. O suporte a CORS pode variar conforme o endpoint ou a conta.',
  help_gemini:
    'As solicitações diretas vão para generativelanguage.googleapis.com, com a chave em um cabeçalho, nunca na URL. O Google recomenda manter as chaves de produção no servidor.',
  help_custom:
    'Use um endpoint confiável. Ele precisa aceitar POST /chat/completions e solicitações prévias OPTIONS que permitam sua origem, Content-Type e Authorization. O GladOffice não consegue contornar o CORS. HTTP só é permitido para localhost ou 127.0.0.1, sujeito às permissões de rede local do navegador.',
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
  decisionsTitle: 'Decisões',
  decisionsNote:
    'Algumas etapas envolvem escolher em vez de escrever, como qual layout é adequado. Seu modelo de chat cuida delas, a menos que você escolha Jev, um modelo de decisões, via OpenRouter.',
  decisionsChatModel: 'Usar o modelo de chat',
  decisionsJev: 'Jev via OpenRouter',
  openRouterKey: 'Chave de API do OpenRouter',
  help_jev:
    'As solicitações de decisão são então enviadas a openrouter.ai com esta chave, apenas quando uma etapa precisa de uma decisão. A opção de lembrar a chave indicada acima também se aplica a esta chave.',
  error_decisionsKey: 'Digite sua chave de API do OpenRouter para Jev.',
  instructionsTitle: 'Instruções',
  instructionsNote:
    'Instruções permanentes que a IA segue em um editor, como formatos de número ou regras de marca. Elas ficam salvas neste navegador e são enviadas a cada solicitação desse editor.',
  instructionsEditor: 'Editor',
  instructionsText: 'Instruções para este editor',
  instructionsPlaceholder: 'Por exemplo: use datas ISO e duas casas decimais.',
  saveInstructions: 'Salvar instruções',
  instructionsSaved: 'Salvo neste navegador.',
  instructionsFailed: 'Não foi possível salvar as instruções.',
  editor_docs: 'Documentos',
  editor_sheets: 'Planilhas',
  editor_slides: 'Apresentações',
  editor_pdf: 'PDF',
  editor_design: 'Designs, sites e apps',
  editor_code: 'Código e texto',
  editor_music: 'Música',
  error_decisionsKeyRejected:
    'O OpenRouter rejeitou a chave para as decisões do Jev. Confira a chave nas configurações de IA.',
  rememberDesktop: 'Lembrar minhas chaves no chaveiro do sistema',
  rememberNoteDesktop:
    'Desmarcado: apenas na memória, apagada ao fechar o GladOffice ou recarregar esta janela. Marcado: armazenada no chaveiro do sistema (Keychain no macOS, Gerenciador de Credenciais no Windows, Secret Service no Linux) até você esquecê-la. Nunca use uma chave compartilhada.',
  storageUnavailableDesktop:
    'O chaveiro do sistema não está disponível. As chaves ainda podem ser usadas na memória.',
  savedRememberedDesktop: 'Salvo no chaveiro do sistema. Nenhuma solicitação de rede foi feita.',
  sessionNotStoredDesktop:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar no chaveiro do sistema e voltar após reiniciar. Remova a entrada do GladOffice no app de chaveiro para excluí-la.',
  forgetPartialDesktop:
    'A chave está desativada nesta janela, mas uma chave salva antes pode continuar no chaveiro do sistema. Remova a entrada do GladOffice no app de chaveiro para excluí-la.',
  forgetFailedDesktop:
    'Não foi possível limpar o chaveiro do sistema. Remova a entrada do GladOffice no app de chaveiro.',
  help_customDesktop:
    'Use um endpoint confiável. Ele precisa aceitar POST /chat/completions. O app para desktop envia as solicitações por conta própria, então o CORS não se aplica. HTTP só é permitido para localhost ou 127.0.0.1.',
  decisionsNoteDesktop:
    'Algumas etapas envolvem escolher em vez de escrever, como qual layout é adequado. Seu modelo de chat cuida delas, a menos que você escolha Jev, um modelo de decisões, via OpenRouter ou TypeSafe.',
  decisionsJevTypeSafe: 'Jev via TypeSafe',
  typeSafeKey: 'Chave de API do TypeSafe',
  help_jevTypeSafe:
    'As solicitações de decisão são então enviadas a api.typesafe.ai com esta chave, apenas quando uma etapa precisa de uma decisão. A opção de lembrar a chave indicada acima também se aplica a esta chave.',
  error_decisionsKeyTypeSafe: 'Digite sua chave de API do TypeSafe para Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'O TypeSafe rejeitou a chave para as decisões do Jev. Confira a chave nas configurações de IA.',
  instructionsNoteApp:
    'Instruções permanentes que a IA segue em um editor, como formatos de número ou regras de marca. Elas ficam salvas no GladOffice neste dispositivo e são enviadas a cada solicitação desse editor.',
  instructionsSavedApp: 'Salvo neste dispositivo.',
  rememberMobile: 'Lembrar minhas chaves neste dispositivo',
  rememberNoteMobile:
    'Desmarcado: apenas na memória, apagada ao fechar o GladOffice. Marcado: armazenada no armazenamento seguro deste dispositivo (Android Keystore ou iOS Keychain) até você esquecê-la. Nunca use uma chave compartilhada.',
  storageUnavailableMobile:
    'O armazenamento seguro deste dispositivo não está disponível. As chaves ainda podem ser usadas na memória.',
  savedRememberedMobile:
    'Salvo no armazenamento seguro deste dispositivo. Nenhuma solicitação de rede foi feita.',
  sessionNotStoredMobile:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar neste dispositivo e voltar após reiniciar. Limpe o armazenamento do GladOffice nas configurações do dispositivo para excluí-la.',
  forgetPartialMobile:
    'A chave está desativada por enquanto, mas uma chave salva antes pode continuar neste dispositivo. Limpe o armazenamento do GladOffice nas configurações do dispositivo para excluí-la.',
  forgetFailedMobile:
    'Não foi possível limpar o armazenamento seguro deste dispositivo. Limpe o armazenamento do GladOffice nas configurações do dispositivo.',
  help_customMobile:
    'Use um endpoint confiável. Ele precisa aceitar POST /chat/completions. O app envia as solicitações por conta própria, então o CORS não se aplica. HTTP só é permitido para localhost ou 127.0.0.1.',
} satisfies AiPanelStrings
