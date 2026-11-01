// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Abrir GladOffice',
  navAbout: 'Sobre',
  navPrivacy: 'Privacidade',
  navLicenses: 'Licenças',
  navStyles: 'Estilos',
  opensInNewTab: 'abre em uma nova aba',

  // Not found (404.html)
  notFoundTitle: 'Página não encontrada',
  notFoundText:
    'Não há nada neste endereço. O link pode estar desatualizado ou ter sido digitado incorretamente.',

  // About
  aboutTitle: 'Sobre o GladOffice',
  aboutDescription:
    'O GladOffice é uma suíte de escritório gratuita que funciona no seu navegador, sem conta. Seus arquivos ficam no seu dispositivo.',
  aboutIntro: 'O GladOffice é uma suíte de escritório gratuita que funciona no seu navegador.',
  aboutApps:
    'Inclui documentos, planilhas, apresentações, PDF, design, protótipos de sites e aplicativos, e código e texto.',
  aboutNoAccount: 'Não é preciso ter uma conta.',
  aboutOffline: 'Funciona offline.',
  aboutLocal: 'Seus arquivos ficam no seu dispositivo.',
  aboutFormats: 'Abre e salva arquivos Word, Excel, PowerPoint e PDF.',
  aboutAi: 'IA opcional com seu próprio provedor.',
  versionHeading: 'Versão',
  version: 'Versão {version}',
  licensesPointer: 'Código-fonte, licenças e permissões: {licenses}.',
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
    'O GladOffice tem código aberto sob a licença Apache-2.0: {license}. Código-fonte: {github}. Os componentes de terceiros mantêm suas próprias licenças.',
  ownershipHeading: 'Seus arquivos são seus',
  ownershipText:
    'Os documentos e outras obras que você cria são seus. Não reivindicamos nenhum direito sobre eles.',
  permissionHeading: 'Permissão adicional à licença Apache-2.0',
  permissionText:
    'Além da licença MIT, documentos, slides, sites, vídeos, músicas e outras obras que você cria com os modelos, imagens, ícones, músicas e sons do GladOffice podem ser usados para qualquer finalidade, inclusive comercial, sem atribuição e sem incluir qualquer aviso de licença.',
  permissionScope:
    'Esta permissão se refere às suas obras. Fontes e componentes de terceiros mantêm suas próprias licenças.',
  templatesHeading: 'Modelos',
  templatesText: 'Os modelos do GladOffice são feitos por seus colaboradores com a ajuda de IA.',
  templatesGallery:
    'Os modelos de sites da coleção TheGallery são adaptados do TheGallery de Kyle Provost (licença MIT, copyright 2026 Kyle Provost), também feitos com a ajuda de IA. Todos os modelos são licenciados sob a licença MIT, com a permissão adicional acima para as obras que você cria com eles.',
  picturesHeading: 'Imagens',
  picturesText:
    'As imagens do GladOffice são feitas por seus colaboradores com a ajuda de IA e são dedicadas ao domínio público sob a CC0 1.0 Universal.',
  picturesGallery:
    'As imagens dos modelos de sites do TheGallery são extraídas do próprio código dos sites e licenciadas sob a licença MIT: TheGallery, copyright 2026 Kyle Provost. Obrigado. Os créditos completos e a licença estão no {notice}.',
  iconsHeading: 'Ícones',
  iconsText:
    'Phosphor Icons é uma biblioteca de ícones de terceiros sob a licença MIT. Sua licença completa está nos {notices}.',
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
    'O som é gerado no seu navegador pelo sintetizador do GladOffice (código sob a licença Apache-2.0). Os sons dos instrumentos são arquivos de parâmetros desse sintetizador, parte do software sob a licença Apache-2.0, ajustados a gravações sob CC0 ou em domínio público que não são distribuídas com ele. As fontes estão no {notice} e nas {assets}.',
  musicEffects:
    'Os efeitos sonoros são gerados pelo sintetizador a partir de parâmetros de síntese definidos no código (MIT). Alguns desses parâmetros foram derivados da análise de gravações de referência, que não são distribuídas com o software; consulte “Sound effects analysed from recordings” nas {assets}.',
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
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract e QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX e Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow e tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz e Mediabunny (diagramação, fontes e vídeo).',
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
    'Nenhum cookie ou dado semelhante é enviado a um servidor. O que o GladOffice mantém no seu navegador (configurações como idioma e tema, arquivos recentes, cópias de recuperação) serve apenas para fazer o aplicativo funcionar: fica no seu navegador, nunca é sincronizado entre dispositivos e é excluído quando você limpa os dados deste site no navegador. O site em si é estático; o aplicativo funciona localmente no seu navegador.',
  noneFonts:
    'Sem fontes externas. Todas as fontes são hospedadas no nosso próprio domínio; não usamos Google Fonts nem qualquer outro serviço de fontes.',
  noneResources:
    'Sem recursos externos. Os modelos e outros arquivos são hospedados no nosso próprio domínio; não vinculamos diretamente nem incorporamos conteúdo de outros sites.',
  documentsHeading: 'Seus documentos',
  documentsText:
    'Os documentos que você abre, cria e edita nunca saem do seu dispositivo. A lista de arquivos recentes e as cópias de recuperação que protegem o trabalho não salvo ficam no armazenamento do seu navegador (IndexedDB). O cache offline contém apenas o aplicativo, os modelos e as fontes, nunca seus documentos.',
  aiHeading: 'IA',
  aiText:
    'A IA vem desativada por padrão. Somente depois que você configura seu próprio provedor de IA e pressiona Enviar é que o conteúdo é enviado, diretamente do seu navegador, para esse provedor, sob a política de privacidade dele. Não há nenhum servidor nosso no meio, e suas chaves ficam no seu dispositivo.',
  externalHeading: 'Conteúdo externo em documentos',
  externalText:
    'As imagens que um documento referencia por links de outros sites não são carregadas: o GladOffice mostra um espaço reservado ou um link no lugar delas, de modo que abrir um documento nunca faz contato com outro site.',
  logsHeading: 'Registros do servidor',
  logsText:
    'O site consiste em páginas estáticas hospedadas na Cloudflare; não operamos nenhum servidor próprio nem mantemos registros de acesso. Para entregar páginas e bloquear ataques, a Cloudflare processa detalhes técnicos de cada visita (como endereço IP e detalhes do navegador, além de um cookie de segurança quando necessário) de acordo com {cloudflarePolicy}, sem estar sob nosso controle. Desativamos todos os recursos opcionais de estatísticas da Cloudflare (como Web Analytics e análises de desempenho do navegador), e nossas páginas não contêm nenhum script de análise de dados de qualquer tipo; o painel mostra apenas os totais integrados da plataforma, nunca visitantes individuais.',
  cloudflarePolicy: 'sua própria política de privacidade',
  logsOtherSites:
    'Nossos outros sites em gladoffice.com (os sites de modelos, tmpl…; os sites de fontes, font…; os sites de imagens, img…) e os arquivos do conversor de documentos são hospedados da mesma forma.',
  extensionHeading: 'Extensão de navegador e ferramentas de IA no seu computador',
  extensionText:
    'A extensão do GladOffice para navegador é opcional. Ela funciona apenas em gladoffice.com, pede uma única permissão (para se comunicar com um programa no seu computador), não coleta nada e não envia nada para a internet. Ela apenas repassa mensagens entre a página do GladOffice e a ferramenta de linha de comando do GladOffice no seu computador, por meio da qual uma ferramenta de IA que você mesmo executa pode ler e editar os documentos abertos na página. Nada se conecta até que você permita na página; enquanto uma ferramenta estiver conectada, a página informa isso, e você pode desconectar a qualquer momento. O aplicativo para computador aceita as mesmas conexões, apenas do seu próprio computador. O que uma ferramenta desse tipo envia ao seu provedor de IA depende dessa ferramenta e desse provedor.',
  desktopHeading: 'Aplicativos para computador e dispositivos móveis, linha de comando',
  desktopText:
    'Os aplicativos para computador e dispositivos móveis e a ferramenta de linha de comando não coletam nada. Nos aplicativos, a IA funciona conforme descrito acima, exceto que as solicitações partem do aplicativo em vez de um navegador, e as chaves que você opta por manter salvas ficam no armazenamento seguro do sistema. A ferramenta de linha de comando não faz solicitações de rede por conta própria.',
  changesHeading: 'Alterações',
  changesText: 'Quando esta página muda, atualizamos a data no final dela.',
  questionsHeading: 'Sugestões e perguntas',
  questionsText:
    'Sugestões e perguntas são bem-vindas como questões e discussões no GitHub ({github}) ou por e-mail para {email}.',
  updated: 'Última atualização: {date}',
} satisfies SiteStrings
