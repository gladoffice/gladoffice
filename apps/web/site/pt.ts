// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Abrir {brand}',
  navAbout: 'Sobre',
  navPrivacy: 'Privacidade',
  navLicenses: 'Licenças',
  navStyles: 'Estilos',
  navHelp: 'Ajuda',
  navDocs: 'Documentação',
  opensInNewTab: 'abre em uma nova aba',

  // Not found (404.html)
  notFoundTitle: 'Página não encontrada',
  notFoundText:
    'Não há nada neste endereço. O link pode estar desatualizado ou ter sido digitado incorretamente.',

  // About
  aboutTitle: 'Sobre o {brand}',
  aboutDescription:
    'O que é este aplicativo e o que ele faz, qual versão está no ar, onde estão o código-fonte e as licenças e como falar com a gente.',
  aboutIntro:
    'O {brand} é uma suíte de escritório gratuita e de código aberto para o navegador e o computador.',
  aboutApps:
    'Inclui documentos, planilhas, apresentações, PDF, design, protótipos de sites e aplicativos, vídeos, imagens, desenhos vetoriais, música, áudio, código e texto.',
  aboutNoAccount: 'Não exige conta nem rastreia você.',
  aboutOffline: 'Funciona offline.',
  aboutLocal: 'Seus arquivos ficam no seu dispositivo.',
  aboutFormats: 'Abre e salva arquivos Word, Excel, PowerPoint e PDF.',
  aboutAi:
    'A IA é opcional e usa o provedor que você escolher. O reconhecimento de texto, a remoção de fundo e de objetos e a conversão de texto em fala são executados no seu dispositivo.',
  versionHeading: 'Versão',
  version: 'Versão {version}',
  licensesPointer: 'Código-fonte, licenças e permissões: {licenses}.',
  footerLicence: 'Texto {text} · Imagens {pictures} · Código {code}',
  connectorPointer:
    'Ferramentas de IA no seu computador, como Claude Code ou Codex, podem trabalhar no GladOffice por meio do {connector}.',
  licenseLink: 'Licença',
  thirdPartyNotices: 'Avisos de terceiros',
  noticeLink: 'Aviso',
  converterText:
    'O conversor opcional abre e salva arquivos antigos do Office e arquivos OpenDocument (doc, xls, ppt, odt, ods, odp e rtf) usando o LibreOffice, compilado para WebAssembly e licenciado sob a Mozilla Public License 2.0. Seu código-fonte: {libreoffice}. Nossas alterações nele e os scripts usados para compilá-lo: {buildScripts}.',
  contactHeading: 'Contato',
  contactText: 'Perguntas e sugestões são bem-vindas em {email}.',
  privacyPointer: 'Como o GladOffice trata seus dados: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licenças e créditos',
  licensesDescription:
    'Licenças, permissões e créditos do GladOffice, de suas bibliotecas e das obras que você cria com ele.',
  openSourceHeading: 'Código aberto',
  openSourceText:
    'O GladOffice tem código aberto e é distribuído sob a Apache License 2.0 ({license}). O código-fonte está em {github}. Os componentes de terceiros mantêm suas próprias licenças.',
  ownershipHeading: 'Seus arquivos são seus',
  ownershipText:
    'Os documentos e outras obras que você cria são seus. Não reivindicamos nenhum direito sobre eles.',
  permissionHeading: 'Permissão adicional para suas obras',
  permissionText:
    'Além disso, os documentos, slides, sites, vídeos, músicas e outras obras que você cria com os modelos, imagens, ícones, músicas e sons do GladOffice podem ser usados para qualquer finalidade, inclusive comercial, sem atribuição nem aviso de licença.',
  permissionScope:
    'Esta permissão se refere às suas obras. Fontes e componentes de terceiros mantêm suas próprias licenças.',
  templatesHeading: 'Modelos',
  templatesText: 'Os modelos do GladOffice são feitos por seus colaboradores com a ajuda de IA.',
  websiteTextHeading: 'Textos dos sites e prompts',
  websiteText:
    'Os textos que aparecem apenas nos sites do GladOffice, ou seja, as descrições de estilos no site Estilos e os artigos no site de Ajuda, são licenciados sob a {ccBySa}. Os textos que também acompanham o aplicativo ou a ferramenta de linha de comando, como os guias de IA e a ajuda do aplicativo, seguem a Licença Apache 2.0, assim como o código.',
  promptsText:
    'Os prompts que você pode copiar no site de estilos e no aplicativo são dedicados ao domínio público sob a {cc0}.',
  promptsCheck:
    'Confira o que a IA gera a partir de um prompt antes de usar o resultado. Verifique também se ele respeita os direitos de terceiros.',
  picturesHeading: 'Imagens',
  picturesText:
    'As imagens do GladOffice são feitas por seus colaboradores com a ajuda de IA e são dedicadas ao domínio público sob a CC0 1.0 Universal.',
  illustrationsText:
    'Alguns personagens da biblioteca de recursos SVG são desenhos de quatro coleções dedicadas ao domínio público sob a CC0 1.0. São elas Humaaans e Open Peeps, de Pablo Stanley, e Toon Characters 1 e Shape Characters, de Kenney. Agradecemos aos autores das coleções. Para o GladOffice, os desenhos foram recortados novamente em partes separadas e receberam um esqueleto para animação. As figuras de Open Peeps foram coloridas com a paleta oficial dessa coleção. A fonte de cada desenho está indicada em {assets}.',
  iconsHeading: 'Ícones',
  iconLibrariesText:
    'Os ícones vêm de bibliotecas de ícones de terceiros: Phosphor Icons, Octicons e Fluent UI System Icons sob a licença MIT, e Lucide sob a licença ISC. Suas licenças completas estão nos {notices}.',
  fontsHeading: 'Fontes',
  fontsText:
    'Todas as famílias de fontes incluídas no GladOffice são licenciadas sob a SIL Open Font License (OFL) ou a Apache 2.0. É permitido incorporá-las em documentos. Os Nomes de Fonte Reservados e quaisquer renomeações locais estão documentados no {notice} e nas licenças das fontes incluídas nos {notices}. Os arquivos de fontes OFL não podem ser vendidos isoladamente.',
  musicHeading: 'Músicas e sons',
  musicIntro:
    'As músicas e os sons do GladOffice são armazenados como partituras ou como parâmetros de síntese no código, não como gravações.',
  musicScores:
    'Um arquivo .gladmusic contém dados de notas: notas, ritmo e escolha de instrumento. Os arquivos de partituras tanto das peças originais quanto das peças clássicas estão sob a CC0 1.0 Universal; consulte a {scoreLicense}.',
  musicSources:
    'As partituras clássicas vêm de edições impressas em domínio público e de codificações sob CC0 ou em domínio público. Agradecemos a OpenScore, PDMX, Mutopia e às outras fontes listadas no {notice}.',
  musicSynth:
    'O som é gerado no seu navegador pelo sintetizador do GladOffice (código sob a licença Apache-2.0). Os sons dos instrumentos são definidos em arquivos de parâmetros do sintetizador que fazem parte do software sob a licença Apache-2.0. Esses parâmetros foram ajustados com base em gravações sob CC0 ou em domínio público que não acompanham o software. As fontes estão no {notice} e nas {assets}.',
  musicEffects:
    'Os efeitos sonoros são gerados pelo sintetizador a partir de parâmetros de síntese definidos no código (Apache-2.0). Alguns desses parâmetros foram obtidos pela análise de gravações de referência que não acompanham o software. Consulte a seção “Sound effects analysed from recordings” nas {assets}.',
  musicExports:
    'As músicas e os sons que você exporta ou coloca nas suas apresentações são suas obras nos termos da permissão adicional acima. Isso inclui MP3, WAV, FLAC, M4A, partituras em PDF/PNG/SVG e vídeos.',
  builtOnHeading: 'Tecnologias utilizadas e código-fonte',
  builtOnIntro:
    'O GladOffice usa principalmente os seguintes mecanismos e bibliotecas de terceiros (entre outros):',
  builtOnSvelte: 'Svelte (quase toda a interface, exceto Sheets);',
  builtOnText:
    'GenOffice de Mainfunc, Inc. (Genspark), Apache-2.0 (o editor de documentos e os mecanismos que leem, gravam e convertem arquivos .docx, .xlsx e .pptx);',
  builtOnDocs: 'Tiptap e ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc e Calamine (Sheets);',
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract e QuickJS (PDF; o Tesseract também reconhece texto em imagens);',
  builtOnCode: 'CodeMirror, marked, KaTeX e Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow e tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz e Mediabunny (diagramação, fontes e vídeo).',
  builtOn3d: 'three.js (modelos e cenas 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (remoção do fundo de imagens) e MI-GAN (remoção de objetos e imperfeições; treinado com o conjunto de dados Places2, que seus autores disponibilizam para pesquisa acadêmica e educação);',
  builtOnUpscale:
    'Real-ESRGAN (ampliação de imagens; os autores treinaram o modelo com os conjuntos de imagens DF2K e OST. O DIV2K, que faz parte do DF2K, é “disponibilizado apenas para fins de pesquisa acadêmica”);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba e pypinyin (conversão de texto em fala offline; os dados de treinamento das vozes em chinês do Kokoro foram licenciados pela LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD e OpenCC (conversão de fala em texto offline);',
  enginesText:
    'Suas licenças e créditos estão nos {notices}; outros agradecimentos estão no {notice}.',
  mtxText:
    'O decodificador MicroType Express (MTX) está sob a MPL-2.0. Seu código-fonte está no repositório em {mtx}.',
  trademarksHeading: 'Declaração',
  trademarksText:
    'O GladOffice é um projeto independente. Não é afiliado à Microsoft, à Adobe, à Genspark nem a qualquer outra empresa ou organização. Word, Excel, PowerPoint, PDF e os outros nomes mencionados são marcas de seus respectivos proprietários e são usados apenas para descrever a compatibilidade com formatos de arquivo.',
  sourceStatementText:
    'Este projeto não desassemblou nem realizou engenharia reversa de nenhum software proprietário de código fechado. Todo o código e todas as bibliotecas externas que ele usa são livres e de código aberto, sob licenças permissivas (como MIT, Apache 2.0 e BSD) ou licenças de copyleft fraco (MPL 2.0); ele não usa código sob licenças de copyleft forte, como GPL, AGPL ou LGPL.',
  copyrightHeading: 'Questões de direitos autorais',
  copyrightText:
    'Se você tiver alguma questão relativa a direitos autorais, entre em contato pelo endereço {email}, informando o item e os detalhes para que possamos investigar.',
  scoreLicenseLink: 'Licença das partituras (CC0 1.0)',
  assetModificationsLink: 'Alterações dos recursos',

  // Connector (connector.html)
  connectorTitle: 'Conector do GladOffice',
  connectorDescription:
    'Instale o conector do GladOffice, o pequeno programa que permite que ferramentas de IA no seu computador trabalhem com o GladOffice.',
  connectorIntro:
    'Ferramentas de IA no seu computador, como Claude Code, Codex ou Cursor, trabalham com o GladOffice por meio de um pequeno programa no mesmo computador: o conector do GladOffice. Uma página da web ou uma extensão de navegador não pode ser esse programa, por isso você o instala uma única vez, fora do navegador.',
  connectorInstallHeading: 'Instalar',
  connectorNode:
    'O conector precisa do Node.js 22.12 ou mais recente. Execute o comando para o seu sistema em um terminal: ele conecta seus navegadores e suas ferramentas de IA em uma única etapa.',
  connectorMacLinux: 'macOS e Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Desenvolvedores (npm)',
  connectorAfter:
    'Em seguida, reinicie as ferramentas de IA que já estavam em execução, para que encontrem o conector, e selecione Tentar novamente na extensão do GladOffice para navegador.',
  connectorRemoveHeading: 'Remover',
  connectorRemove: 'Para desconectar novamente seus navegadores e ferramentas de IA, execute:',
  connectorReleases:
    'Os scripts de instalação fazem parte de cada versão do GladOffice ({releases}). Eles verificam a presença do Node.js e depois executam o comando de configuração acima.',
  copy: 'Copiar',
  copied: 'Copiado',

  // Privacy
  privacyTitle: 'Privacidade',
  privacyDescription:
    'O GladOffice não coleta nada sobre você. Seus documentos nunca saem do seu dispositivo.',
  privacyIntro:
    'O GladOffice funciona no seu navegador. Não coletamos nada sobre você, e seus documentos nunca saem do seu dispositivo.',
  noneHeading: 'O que não temos',
  noneAnalytics: 'Sem análises de dados ou estatísticas de qualquer tipo.',
  noneTracking: 'Sem publicidade e sem rastreamento por plugins de redes sociais.',
  noneAccounts: 'Sem contas.',
  noneCookies:
    'Nenhum cookie ou dado semelhante é enviado a um servidor. O que o GladOffice mantém no navegador (configurações como idioma, tema e nome usado nos comentários; lista de arquivos recentes; cópias de recuperação) serve apenas para o aplicativo funcionar. Esses dados ficam no navegador, nunca são sincronizados entre dispositivos e são excluídos quando você limpa os dados deste site no navegador. Em Configurações, é possível exportar suas configurações para um arquivo, incluir os documentos armazenados no navegador se quiser e depois importar tudo de volta. O arquivo fica onde você o salvar; as chaves dos provedores de IA nunca são exportadas. O site é estático e o aplicativo é executado localmente no navegador.',
  noneFonts:
    'Sem fontes externas. Todas as fontes são hospedadas no nosso próprio domínio; não usamos Google Fonts nem qualquer outro serviço de fontes.',
  noneResources:
    'Sem recursos externos. Os modelos e outros arquivos são hospedados no nosso próprio domínio; não vinculamos diretamente nem incorporamos conteúdo de outros sites.',
  documentsHeading: 'Seus documentos',
  documentsText:
    'Os documentos que você abre, cria e edita nunca saem do dispositivo. Além do que vai para um provedor de IA (abaixo), há três exceções, e é você quem inicia todas. Quando outro site envia um arquivo ao GladOffice e você concorda em abri-lo, salvar envia o arquivo editado de volta a esse site. O recurso Controle no celular do aplicativo de desktop envia os slides e as notas do orador ao celular pela rede local, sem criptografia. Quando você publica um site, os arquivos dele vão para o serviço que você escolheu (abaixo).A lista de arquivos recentes e as cópias de recuperação que protegem o trabalho não salvo ficam no armazenamento do navegador (IndexedDB). O cache offline guarda somente o aplicativo e os arquivos baixados dos nossos próprios sites: modelos de documento, imagens, músicas e fontes, além do conversor, dos dados de reconhecimento de texto, dos modelos de IA e das vozes depois do primeiro uso. Seus documentos nunca ficam nesse cache.',
  aiHeading: 'IA',
  aiText:
    'A IA fica desativada por padrão. Depois que você configura seu próprio provedor de IA, o conteúdo só vai para ele, diretamente do navegador, quando você clica em Enviar ou inicia um comando de IA, como Traduzir documento, Verificar ortografia ou Gerar uma imagem. Testar conexão e Usar estas configurações enviam um teste curto. Nenhum servidor nosso intermedeia a comunicação, e suas chaves ficam no dispositivo. O reconhecimento de texto, o reconhecimento de fala, a remoção de fundo, a remoção de objetos com IA, a ampliação e aprimoramento inteligentes, a redução de ruído inteligente e a conversão de texto em fala dispensam provedor: funcionam no dispositivo, com modelos e dados baixados do nosso próprio site no primeiro uso, e o conteúdo processado permanece no dispositivo.',
  externalHeading: 'Conteúdo externo em documentos',
  externalText:
    'Imagens vinculadas a outros sites pelo documento não são carregadas. O GladOffice mostra um espaço reservado ou um link; assim, abrir um documento nunca faz contato com outro site. Conteúdo incorporado por você no Design, no Website & App ou no Slides, como um vídeo ou mapa, só é carregado do site de origem depois que você clica em Visualizar. Um site exportado carrega esse conteúdo normalmente. Ao assinar um documento com carimbo do tempo, apenas a impressão digital da assinatura é enviada ao servidor de carimbo do tempo que você indicar.',
  publishHeading: 'Publicação de um site',
  publishText:
    'Quando você clica em Publicar, o GladOffice envia os arquivos do site e seu token de acesso ou login diretamente do seu dispositivo para o serviço que você escolheu, Cloudflare ou GitHub, e para mais ninguém. Quando você clica em Entrar, ou abre ou salva os artigos de um site publicado, o GladOffice também se comunica diretamente com esse serviço. Fora isso, nada é enviado antes de você clicar em Publicar. Qualquer pessoa pode abrir o site publicado, e todos podem ver os arquivos de um repositório público.',
  publishToken:
    'O token ou login nunca faz parte de um documento nem de um backup das configurações. No app para computador, ele fica no chaveiro do sistema ou, quando não há um, só até você fechar o app; a linha de comando guarda o login dela em um arquivo que só você pode ler. No app web, que publica apenas no GitHub, o token fica na memória até você fechar ou recarregar a página ou, se você escolher lembrá-lo, sem criptografia neste navegador até você limpar os dados do site. “Esquecer token” ou “Sair” o remove a qualquer momento.',
  publishKept:
    'O documento lembra onde o site está: no Cloudflare, a conta, o nome e o endereço; no GitHub, o repositório, o branch e a pasta. O repositório também guarda o ID interno do documento e uma lista dos arquivos do site.',
  logsHeading: 'Registros do servidor',
  logsText:
    'O site consiste em páginas estáticas hospedadas na Cloudflare; não operamos nenhum servidor próprio nem mantemos registros de acesso. Para entregar páginas e bloquear ataques, a Cloudflare processa detalhes técnicos de cada visita (como endereço IP e detalhes do navegador, além de um cookie de segurança quando necessário) de acordo com {cloudflarePolicy}, sem estar sob nosso controle. Desativamos todos os recursos opcionais de estatísticas da Cloudflare (como Web Analytics e análises de desempenho do navegador), e nossas páginas não contêm nenhum script de análise de dados de qualquer tipo; o painel mostra apenas os totais integrados da plataforma, nunca visitantes individuais.',
  cloudflarePolicy: 'sua própria política de privacidade',
  logsOtherSites:
    'Nossos outros sites em gladoffice.com (sites de modelos, tmpl…; de fontes, font…; de imagens, img…; imagens do site de estilos, thumb… e preview…; repositório de pacotes do aplicativo para computador, apt…) e os arquivos do conversor de documentos são hospedados da mesma forma.',
  extensionHeading: 'Extensão de navegador e ferramentas de IA no seu computador',
  extensionText:
    'A extensão do GladOffice para navegador é opcional. Ela funciona apenas em gladoffice.com e pede duas permissões: comunicar-se com um programa no seu computador e salvar as configurações da própria extensão. Não coleta nada nem envia nada para a internet. Ela apenas repassa mensagens entre a página do GladOffice e a ferramenta de linha de comando do GladOffice no seu computador. Uma ferramenta de IA que você mesmo executa pode usar esse programa para ler e editar os documentos abertos na página. A conexão só é feita depois que você a autoriza na página. Enquanto uma ferramenta estiver conectada, a página informa isso, e você pode desconectá-la a qualquer momento. O aplicativo para computador aceita as mesmas conexões, mas apenas do seu próprio computador. O que a ferramenta de IA encaminha ao provedor de IA depende da ferramenta e do provedor.',
  extensionSees:
    'Depois que você autoriza uma ferramenta assim, ela lê sem perguntar novamente. Isso inclui duas listas. Suas guias abertas no GladOffice: o nome e o tipo de cada uma, se há alterações não salvas, os formatos em que pode ser salva e o que está reproduzindo. Seus arquivos recentes: o nome, o tipo, o tamanho e a data da última alteração de cada um, se você o marcou com estrela e se está aberto. As listas não contêm nada do que há nos arquivos.',
  extensionOpenCheck:
    'Um programa no seu computador que indique um arquivo pelo caminho completo pode saber, sem perguntar a você, se esse arquivo está aberto no GladOffice e tem alterações não salvas. Isso impede que ele grave por cima do seu trabalho.',
  extensionLimitedUse:
    'O uso de informações pelo GladOffice Bridge está em conformidade com a Política de Dados do Usuário da Chrome Web Store, incluindo os requisitos de uso limitado (Limited Use).',
  desktopHeading: 'Aplicativos para computador e dispositivos móveis, linha de comando',
  desktopText:
    'Os aplicativos para computador e dispositivos móveis e a ferramenta de linha de comando não coletam nada. Nos aplicativos, a IA funciona como descrito acima, mas as solicitações saem do aplicativo, não do navegador. As chaves que você optar por memorizar ficam no armazenamento seguro do sistema. Cerca de uma vez por dia, o aplicativo para computador consulta o GitHub, onde as versões são publicadas, para verificar se há uma nova versão. O único identificador enviado é o número da versão. Em Atualizações e armazenamento, é possível optar por receber um aviso antes da verificação ou desativá-la. A ferramenta de linha de comando baixa somente as imagens cujo endereço você informa a ela, além de modelos, músicas, imagens e arquivos de reconhecimento de texto dos nossos próprios sites quando um comando precisa deles; o comando verify-site dela também lê o site que você indicar e a lista de versões no GitHub. Os comandos publish e content dela se conectam ao Cloudflare ou ao GitHub com seu token de acesso quando você os executa, para publicar um site ou para ler e salvar os artigos dele.',
  changesHeading: 'Alterações',
  changesText: 'Quando esta página muda, atualizamos a data no final dela.',
  questionsHeading: 'Sugestões e perguntas',
  questionsText:
    'Sugestões e perguntas são bem-vindas como questões e discussões no GitHub ({github}) ou por e-mail para {email}.',
  updated: 'Última atualização: {date}',
} satisfies SiteStrings
