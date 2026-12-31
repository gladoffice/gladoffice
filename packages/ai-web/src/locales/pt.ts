// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  helpAbout: 'Sobre: {topic}',
  notReady:
    'As configurações foram salvas, mas o assistente de IA continuará desativado até que o teste de conexão seja bem-sucedido.',
  byokNote:
    'O GladOffice não oferece servidor de IA, conta nem créditos. Só os botões “Usar estas configurações”, “Testar conexão” e “Enviar” e os comandos de IA que você inicia se comunicam com o provedor escolhido, que pode cobrar pelo uso.',
  provider: 'Provedor',
  customProvider: 'Personalizado compatível com OpenAI',
  customBaseUrl: 'URL base da API personalizada',
  hostsLabel: 'Outros hosts aos quais o app pode se conectar (um por linha)',
  hostsNote: 'Os hosts adicionados entram em vigor depois que você recarregar a página.',
  hostNotAllowed:
    'Esta página não pode se conectar a {host}. Adicione-o em “Outros hosts aos quais o app pode se conectar” e recarregue a página.',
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
  savedRemembered:
    'Salvo neste navegador. Nada é enviado até você pressionar Enviar ou Testar conexão, ou iniciar um comando de IA.',
  savedSession:
    'Pronto. A chave é mantida até esta página ser fechada ou recarregada. Nada é enviado até você pressionar Enviar ou Testar conexão, ou iniciar um comando de IA.',
  sessionNotStored:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar no armazenamento do navegador e voltar após recarregar. Limpe os dados deste site nas configurações do navegador para removê-la.',
  saveFailed: 'Não foi possível salvar as configurações.',
  forgotten: 'A chave foi apagada.',
  forgetPartial:
    'A chave está desativada nesta página, mas uma chave salva antes pode continuar no armazenamento do navegador. Limpe os dados deste site nas configurações do navegador para removê-la.',
  forgetFailed:
    'Não foi possível limpar o armazenamento do navegador. Limpe os dados deste site nas configurações do navegador.',
  help_anthropic:
    'As solicitações vão direto para api.anthropic.com. Sua chave e o texto que você envia vão só para lá.',
  help_openai:
    'As solicitações vão direto para api.openai.com. A chave fica neste navegador, onde outros scripts e extensões deste site poderiam lê-la, então use uma chave que você possa revogar.',
  help_gemini:
    'As solicitações vão direto para generativelanguage.googleapis.com. A chave viaja em um cabeçalho, nunca no endereço.',
  help_custom:
    'Para qualquer serviço que funcione como a API de chat da OpenAI. Digite a URL base dele, que normalmente termina em /v1. O serviço precisa aceitar solicitações de páginas da web; Testar conexão avisa se ele não aceitar. O http:// simples só funciona com localhost.',
  error_provider: 'Escolha um provedor de IA compatível.',
  error_key: 'Digite sua própria chave de API.',
  error_model: 'Digite um ID de modelo do seu provedor.',
  error_modelSpaces: 'Um ID de modelo não pode conter espaços.',
  error_baseUrl: 'Digite a URL base completa do serviço, como https://api.example.com/v1.',
  error_ipv6:
    'Para endpoints HTTP locais, use http://localhost ou http://127.0.0.1. HTTP via IPv6 é bloqueado pela política de segurança do navegador.',
  error_https: 'Endpoints personalizados devem usar HTTPS (ou HTTP em localhost).',
  error_endpointParts:
    'O endpoint não pode conter credenciais, parâmetros de consulta ou um fragmento.',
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
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'Lembrar minhas chaves no chaveiro do sistema',
  rememberNoteDesktop:
    'Desmarcado: apenas na memória, apagada ao fechar o GladOffice ou recarregar esta janela. Marcado: armazenada no chaveiro do sistema (Keychain no macOS, Gerenciador de Credenciais no Windows, Secret Service no Linux) até você esquecê-la. Nunca use uma chave compartilhada.',
  storageUnavailableDesktop:
    'O chaveiro do sistema não está disponível. As chaves ainda podem ser usadas na memória.',
  savedRememberedDesktop:
    'Salvo no chaveiro do sistema. Nada é enviado até você pressionar Enviar ou Testar conexão, ou iniciar um comando de IA.',
  sessionNotStoredDesktop:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar no chaveiro do sistema e voltar após reiniciar. Remova a entrada do GladOffice no app de chaveiro para excluí-la.',
  forgetPartialDesktop:
    'A chave está desativada nesta janela, mas uma chave salva antes pode continuar no chaveiro do sistema. Remova a entrada do GladOffice no app de chaveiro para excluí-la.',
  forgetFailedDesktop:
    'Não foi possível limpar o chaveiro do sistema. Remova a entrada do GladOffice no app de chaveiro.',
  help_customDesktop:
    'Para qualquer serviço que funcione como a API de chat da OpenAI. Digite a URL base dele, que normalmente termina em /v1. O http:// simples só funciona com localhost.',
  instructionsNoteApp:
    'Instruções permanentes que a IA segue em um editor, como formatos de número ou regras de marca. Elas ficam salvas no GladOffice neste dispositivo e são enviadas a cada solicitação desse editor.',
  instructionsSavedApp: 'Salvo neste dispositivo.',
  rememberMobile: 'Lembrar minhas chaves neste dispositivo',
  rememberNoteMobile:
    'Desmarcado: apenas na memória, apagada ao fechar o GladOffice. Marcado: armazenada no armazenamento seguro deste dispositivo (Android Keystore ou iOS Keychain) até você esquecê-la. Nunca use uma chave compartilhada.',
  storageUnavailableMobile:
    'O armazenamento seguro deste dispositivo não está disponível. As chaves ainda podem ser usadas na memória.',
  savedRememberedMobile:
    'Salvo no armazenamento seguro deste dispositivo. Nada é enviado até você pressionar Enviar ou Testar conexão, ou iniciar um comando de IA.',
  sessionNotStoredMobile:
    'Pronto para esta sessão. A nova chave não foi armazenada, mas uma chave salva antes pode continuar neste dispositivo e voltar após reiniciar. Limpe o armazenamento do GladOffice nas configurações do dispositivo para excluí-la.',
  forgetPartialMobile:
    'A chave está desativada por enquanto, mas uma chave salva antes pode continuar neste dispositivo. Limpe o armazenamento do GladOffice nas configurações do dispositivo para excluí-la.',
  forgetFailedMobile:
    'Não foi possível limpar o armazenamento seguro deste dispositivo. Limpe o armazenamento do GladOffice nas configurações do dispositivo.',
  help_customMobile:
    'Para qualquer serviço que funcione como a API de chat da OpenAI. Digite a URL base dele, que normalmente termina em /v1. O http:// simples só funciona com localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'As solicitações vão direto para api.deepseek.com. Crie uma chave em platform.deepseek.com. O deepseek-flash lê imagens, então consegue olhar páginas renderizadas; o deepseek-v4-pro lê apenas texto.',
  help_openrouter:
    'As solicitações vão direto para openrouter.ai, que as repassa ao modelo que você escolher. Crie uma chave em openrouter.ai; Testar conexão lista os IDs de modelo dele.',
  thinkingMode: 'Raciocínio',
  thinkingAuto: 'Automático (conforme o editor)',
  thinkingOn: 'Sempre ativado',
  thinkingOff: 'Sempre desativado',
  thinkingModeNote:
    'O raciocínio é mais lento, mas comete menos erros. No modo automático, o modelo raciocina em documentos, planilhas, PDF e código, onde a precisão importa, e responde mais rápido em designs, sites, apps, apresentações e música.',
  pictures: 'Este modelo lê imagens',
  picturesNote:
    'Marque se o modelo aceita imagens (páginas renderizadas, imagens anexadas, anotações). Testar conexão marca esta opção quando o provedor informa.',
  modelReadsPictures: 'lê imagens',
  modelTextOnly: 'somente texto',
  testConnection: 'Testar conexão',
  testing: 'Testando a conexão…',
  testOk: 'Conectado. A chave funciona e o modelo “{model}” está disponível.',
  testPictures: 'Ele lê imagens, então consegue olhar páginas renderizadas.',
  testNoPictures: 'Ele não lê imagens, então não consegue olhar páginas renderizadas.',
  testModelMissing:
    'Conectado e a chave funciona, mas este provedor não lista o modelo “{model}”. Escolha um dos IDs de modelo dele.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'O provedor rejeitou a chave de API. Confira se você copiou a chave inteira e se ela ainda está ativa.',
  problem_rateLimit:
    'O limite de requisições ou a cota do provedor foi atingido. Aguarde um momento ou confira seu plano e seu saldo no provedor.',
  problem_notFound:
    'Nada foi encontrado neste endereço. Confira a URL base: ela normalmente termina em /v1, sem /chat/completions.',
  problem_model:
    'O provedor não conhece este ID de modelo. Confira o ID do modelo nas configurações de IA.',
  problem_tooLarge:
    'A solicitação era grande demais para o modelo. Inicie uma nova conversa ou anexe menos arquivos ou arquivos menores.',
  problem_badRequest:
    'O provedor recusou a solicitação. Confira o ID do modelo nas configurações de IA; alguns modelos não aceitam imagens nem ferramentas.',
  problem_server: 'O provedor teve um problema do lado dele. Tente novamente em instantes.',
  problem_unreachable:
    'Não foi possível acessar o provedor. Confira sua conexão e o endereço. Alguns serviços não aceitam solicitações de páginas da web.',
  problem_unreachableDesktop:
    'Não foi possível acessar o provedor. Confira sua conexão e o endereço nas configurações de IA.',
  problem_connectionLost:
    'A conexão com o provedor foi perdida antes de a resposta terminar. Tente novamente.',
  problem_invalidResponse:
    'O provedor enviou uma resposta que o GladOffice não conseguiu ler. Tente novamente; se continuar acontecendo, tente outro modelo.',
  localAgent: 'Agente local (ACP)',
  help_acp:
    'O GladOffice usa um agente de programação que você instalou neste computador e no qual já fez login. O uso está incluído na sua assinatura do agente. O GladOffice só inicia o agente quando você pressiona Enviar.',
  acpAgent: 'Agente',
  acpCustomAgent: 'Agente personalizado',
  acpCommand: 'Comando',
  acpTermsNote: 'O uso do agente aqui segue os termos do fornecedor.',
  acpChecking: 'Procurando o agente…',
  acpFound: 'Agente encontrado: {path}',
  acpNotFound: 'Agente não encontrado neste computador. Instale-o:',
  acpLogin: 'Depois, faça login:',
  acpNeedsExtension: 'Você precisa da extensão de navegador e do conector do GladOffice.',
  acpConnectorLink: 'Obter a extensão e o conector',
  acpSetup: 'Depois, configure o conector:',
  acpNeedsConnector: 'Você precisa do conector do GladOffice. Configure-o:',
  copyCommand: 'Copiar',
  commandCopied: 'Copiado',
  error_agent: 'Escolha um agente local.',
  acpProblem_noHost:
    'Para usar agentes locais, você precisa da extensão de navegador e do conector do GladOffice ou do aplicativo para computador. Consulte as configurações de IA.',
  acpProblem_notFound:
    'O comando do agente não foi encontrado neste computador. Consulte as configurações de IA.',
  acpProblem_noConnector:
    'O agente não consegue se conectar ao GladOffice. O conector não está configurado. Consulte as configurações de IA.',
  acpProblem_start: 'O agente não iniciou ou não respondeu.',
  acpProblem_login: 'Para usar o agente, faça login em um terminal e tente novamente:',
  acpProblem_exited: 'O agente parou inesperadamente. Tente novamente.',
  acpProblem_refused: 'O agente recusou a solicitação.',
  acpProblem_protocol: 'O agente enviou uma resposta que o GladOffice não conseguiu ler.',
  acpProblem_off:
    'Os agentes locais estão desativados ou a caixa deste agente não está marcada. Ative a função e marque o agente nas configurações da extensão do GladOffice.',
  acpProblem_offDesktop:
    'Os agentes locais estão desativados ou a caixa deste agente não está marcada. Ative a função e marque o agente na seção “Agentes locais neste computador” das configurações de IA.',
  acpOff: 'Ative os agentes locais nas configurações da extensão do GladOffice.',
  acpOffDesktop: 'Ative os agentes locais abaixo, na seção “Agentes locais neste computador”.',
  acpNoneTicked: 'Marque um agente nas configurações da extensão do GladOffice.',
  acpNoneTickedDesktop: 'Marque um agente abaixo.',
  acpOpenSettings: 'Abrir as configurações da extensão',
  acpLocalTitle: 'Agentes locais neste computador',
  acpSwitch: 'Permitir que o GladOffice use agentes locais de IA',
  acpNoticeLead:
    'Com esta opção ativada, as páginas do GladOffice podem iniciar neste computador os agentes de IA que você marcar abaixo. Esses agentes usam sua conta e sua assinatura para editar seus documentos.',
  acpNoticeTrust:
    'Você precisa confiar no site gladoffice.com. O código executado nesse site pode iniciar os agentes que você marcar e responder, em seu nome, aos pedidos de permissão desses agentes.',
  acpNoticeTerms:
    'Antes de usar um agente, verifique se os termos do fornecedor permitem o uso da sua assinatura por um aplicativo de terceiros. Alguns fornecedores proíbem esse uso. Por exemplo, as assinaturas do Claude, da Anthropic, não podem ser usadas aqui.',
  acpNoticeResponsible:
    'Você é responsável pelas consequências de violar os termos de um fornecedor (por exemplo, se sua conta sofrer restrições ou for encerrada).',
  acpNoticeTurnOff: 'Desative esta opção quando não precisar dela.',
  acpUnderstand: 'Entendi',
  acpAllowed: 'Agentes que o GladOffice tem permissão para iniciar',
  acpSaveFailed: 'Não foi possível salvar a configuração.',
  acpSaved: 'Configuração salva.',
  acpSaveCancelled: 'Salvamento cancelado. Nenhuma alteração foi feita.',
  copyPromptProvider: 'Copiar o prompt para minha ferramenta de IA (via MCP)',
  help_prompt:
    'Nada é enviado daqui. Cada ação de IA copia um prompt. Cole o prompt na sua própria ferramenta de IA conectada ao servidor MCP do GladOffice. A ferramenta vai editar o documento aberto. Configure a conexão com o comando “npx gladoffice setup”.',
  problem_offline:
    'A opção “Trabalhar totalmente offline” está ativada nas configurações. Por isso, nada foi enviado. Desative-a para usar este provedor.',
  acpProblem_offline:
    'A opção “Trabalhar totalmente offline” está ativada nas configurações. Por isso, os agentes locais não são iniciados. Desative-a para usar um agente local.',
  encryptKey: 'Criptografar a chave de API com uma frase secreta',
  encryptKeyNote:
    'A chave é armazenada criptografada, e o aplicativo pede a frase secreta uma vez por página, antes da primeira solicitação. Se você esquecer a frase, não será possível recuperá-la: selecione “Esquecer chave” e digite a chave novamente.',
  passphrase: 'Frase secreta',
  passphraseConfirm: 'Confirmar frase secreta',
  passphraseKeep: 'Deixe em branco para manter a frase secreta atual',
  error_passphrase: 'Digite a mesma frase secreta nos dois campos.',
  error_locked:
    'A chave continua bloqueada. Digite a frase secreta para alterar estas configurações.',
  unlockTitle: 'Desbloquear a chave de API',
  unlockText: 'Digite a frase secreta usada para criptografar sua chave de API neste navegador.',
  unlockWrong: 'A frase secreta está incorreta.',
  unlockButton: 'Desbloquear',
  unlockCancel: 'Cancelar',
  problem_quota:
    'A conta neste provedor não tem mais saldo nem cota. Confira seu plano e saldo com o provedor.',
} satisfies AiPanelStrings
