// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Portuguese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_PT: Record<PageKind, string> = {
  deck: 'apresentação',
  poster: 'cartaz',
  site: 'site',
  doc: 'documento',
  social: 'publicação nas redes sociais',
  card: 'cartão',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`

export const PROMPT_PT: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Identidade visual',
  palette: 'Paleta',
  type: 'Tipografia',
  detail: 'Linhas, formas e imagens',
  composition: 'Composição',
  pictures: 'Imagens',
  avoid: 'Evitar',
  accentOnly: 'Em pequenos apontamentos',
  picture: {
    lead: 'Estilo {name}',
    palette: 'Paleta',
    roles: {
      ground: 'fundo',
      text: 'traços em primeiro plano',
      primary: 'cor principal',
      accent: 'cor de destaque',
      accent2: 'pequenos apontamentos de cor',
    },
    aspect: 'Proporção: 3:2 (ajuste conforme necessário)',
    avoid: 'Evitar',
    exclusions: {
      text: 'texto ou letras',
      logos: 'logótipos',
      watermarks: 'marcas de água',
      brands: 'marcas reais',
      people: 'pessoas reais',
    },
  },
  forKind: (name, kind) => `Crie um modelo de ${KIND_PT[kind]} no estilo ${name}.`,
  forUser: (name) => `Crie um design no estilo ${name}.`,
  forAi: (name) => `Estilo: ${name}. Crie o design neste estilo.`,
  reference:
    'Use estas indicações como referência, não como um regulamento: mantenha o espírito do estilo e adapte os pormenores ao conteúdo.',
  roles: {
    ground: 'fundo da página',
    surface: 'painéis e cartões',
    text: 'texto',
    muted: 'texto secundário',
    primary: 'cor principal: títulos, formas de maior destaque, botões',
    accent: 'segunda cor, em áreas menores',
    accent2: 'terceira cor, nos apontamentos mais pequenos',
    line: 'filetes e contornos',
  },
  lightSet: 'Páginas claras',
  darkSet: 'Páginas escuras',
  voiceLabel: 'Tom dos textos',
  cjk: 'Para texto em chinês, japonês e coreano',
  heading: 'Títulos',
  body: 'Corpo do texto',
  accentFace: 'Citações e destaques',
  lines: 'Linhas',
  shapes: 'Formas e molduras de imagem',
  photos: 'Tratamento das fotografias',
  icons: 'Ícones',
  density: 'Densidade',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'filete duplo',
          thickThin: 'filete grosso seguido de fino',
          thinThick: 'filete fino seguido de grosso',
          tri: 'filete triplo',
        }[l.compound],
      l.dash &&
        { dashed: 'tracejado', dotted: 'pontilhado', 'dash-dot': 'traços e pontos alternados' }[
          l.dash
        ],
      `filetes de ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'imagens recortadas nesta forma'
        : s.corners === 0
          ? 'cantos retos'
          : `cantos arredondados com um raio de ${Math.round(s.corners * 100)} % do lado menor`,
      s.shadow && 'sombra suave',
      s.glow && 'brilho',
      s.outlined && 'cartões com contorno',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Layouts a alternar:',
  plan: {
    deck: (l) =>
      `Planeie os diapositivos: use ${l[0]} na capa, ${l[1] ?? l[0]} nas aberturas de secção e alterne entre ${list(l)} nos diapositivos de conteúdo. Nunca repita o mesmo layout em dois diapositivos seguidos; dê a cada um um ponto focal claro.`,
    poster: (l) =>
      `Escolha um layout, ${l[0]}${l[1] ? ` ou ${l[1]}` : ''}, e mantenha essa escolha: um elemento dominante e todos os outros claramente menores.`,
    site: (l) =>
      `Use ${l[0]} na secção de abertura; nas secções seguintes, alterne entre ${list(l.slice(1).length ? l.slice(1) : l)} sobre uma grelha comum.`,
    doc: (l) =>
      `Use ${l[0]} na capa, ${l[1] ?? l[0]} nas páginas interiores e ${l[2] ?? l[0]} nas páginas de destaque.`,
    social: (l) =>
      `Um layout por publicação, ${l[0]}; ao longo de uma série, alterne entre ${list(l)}.`,
    card: (l) =>
      `Use ${l[0]} na frente e ${l[1] ?? l[0]} no verso, com um tratamento mais discreto.`,
  },
  examples: {
    title: 'Exemplos a estudar',
    intro:
      'Se conseguir abrir ligações web, estude primeiro estes exemplos: mostram o estilo em uso. Reproduza a linguagem visual (cor, tipografia, linhas, textura, composição); nunca copie o conteúdo, os textos ou as imagens. Sem acesso à web, ignore-os.',
    page: 'Uma página web em funcionamento neste estilo',
    picture: 'Uma imagem neste estilo',
    preview: 'Um design neste estilo',
    colon: ': ',
  },
  fonts: {
    title: 'Fontes',
    roles: {
      heading: 'Títulos',
      body: 'Corpo do texto',
      accent: 'Citações e destaques',
      'zh-heading': 'Títulos em chinês',
      'zh-body': 'Corpo do texto em chinês',
      'ja-heading': 'Títulos em japonês',
      'ja-body': 'Corpo do texto em japonês',
      'ko-heading': 'Títulos em coreano',
      'ko-body': 'Corpo do texto em coreano',
    },
    gladoffice:
      'Carregue cada fonte a partir do site de fontes do GladOffice: coloque a respetiva linha no <head> da página e depois defina a propriedade font-family em CSS.',
    google:
      'Carregue as fontes a partir do Google Fonts: coloque esta linha no <head> da página e depois defina a propriedade font-family de cada uma em CSS.',
    googleMissing:
      'Estas fontes não estão no Google Fonts; carregue-as a partir do site de fontes do GladOffice, com uma linha por fonte no <head>:',
    download: 'Disponibilize as fontes junto da página. Para cada fonte abaixo:',
    steps: [
      '1. Descarregue todos os seus zips e extraia-os para a pasta dessa fonte junto da página; mantenha aí o documento de licença (todos os zips contêm o mesmo).',
      '2. Coloque as respetivas linhas no <head> da página.',
      '3. Defina a propriedade font-family em CSS.',
    ],
    zip: 'Zip',
    folder: 'Pasta',
    fallback:
      'Se uma fonte não carregar, use a família genérica mais próxima (serif, sans-serif, monospace ou cursive, conforme o caso), nunca outra fonte com nome próprio.',
    colon: ': ',
  },
  forUserKind: (name, kind) =>
    `Crie ${kind === 'deck' || kind === 'social' ? 'uma' : 'um'} ${KIND_PT[kind]} no estilo ${name}.`,
  guide: {
    process: 'Como trabalhar',
    processLines: [
      '1. Antes de compor, anote o que está a criar, quem o vai usar e onde, o que se deve perceber em três segundos e o recurso visual característico deste estilo que ficará na memória.',
      '2. Imagine a versão que qualquer pessoa faria e depois crie uma diferente: deixe que o estilo determine a composição, em vez de apenas mudar as cores de um layout predefinida.',
      '3. Use conteúdo real e específico (nomes, lugares, datas, preços). Nada de lorem ipsum, Acme ou Jane Doe, nem de testemunhos, prémios ou estatísticas inventados. Omita os factos que não lhe foram fornecidos em vez de os inventar; não deixe espaços em branco nem notas como «a confirmar».',
      '4. Reveja uma vez antes de responder. Com a imagem desfocada, o elemento principal continua a ser o primeiro a perceber-se? O design serviria para outro tema sem alterações? Cada elemento tem uma função? O estilo perdeu força? Corrija tudo numa só passagem e pare.',
    ],
    craft: 'Execução',
    craftLines: [
      '- Tipografia: use apenas as fontes acima; cada nível deve ter pelo menos 1.3 vezes o tamanho do seguinte; títulos com três linhas no máximo; entrelinha do corpo do texto de 1.4 a 1.6 (1.6 a 1.8 para chinês, japonês e coreano), 45 a 75 caracteres por linha; destaque pelo peso ou pelo tamanho, nunca mudando a cor de uma única palavra.',
      '- Espaço: uma só escala (4, 8, 16, 24, 32, 48, 64, 96 px); proximidade dentro dos grupos, espaço generoso entre eles, mais acima de um título do que abaixo; algumas linhas de alinhamento comuns.',
      '- Cor: siga as funções da paleta acima. Contraste do corpo do texto de pelo menos 4.5:1 com o fundo efetivo, 3:1 para texto grande; texto sobre imagens apenas numa área calma ou sobre uma camada de contraste semitransparente.',
      '- Texto: curto e concreto, com um título próprio deste tema e botões que dizem o que fazem. Sem expressões vazias (elevar, sem esforço, libertar o potencial, próxima geração), nem slogans como «Não é X. É Y.».',
      '- Imagens: use o meio próprio do estilo e uma linguagem visual comum; poucas, grandes e cada uma com uma função; objetos isolados recortados, sem fundo; nenhum elemento importante cortado pelo enquadramento. Sem texto, logótipos, marcas reais ou pessoas reais, nem imagens montadas a partir de formas básicas. Se não conseguir criar imagens, escreva para cada uma uma instrução segundo o modelo acima e deixe uma moldura identificada.',
      '- Evite os tiques visuais habituais da AI, salvo quando o estilo os pedir: uma etiqueta em maiúsculas sobre cada título, «01 —» ou «02 / 06» decorativos, faixas «A · B · C», setas acrescentadas aos botões, três cartões idênticos com ícones em fila, cartões dentro de cartões, degradês de roxo para azul, brilhos, ícones de emoji.',
      '- Variedade: altere a composição entre páginas e secções, nunca o mesmo layout duas vezes seguidas; não adote por defeito uma abertura centrada, uma grelha de cartões ou uma divisão em duas metades iguais.',
      '- Se puder anexar imagens, junte duas ou três imagens de exemplo deste estilo como referência de meio, cor e textura, sem usar os seus temas como referência.',
    ],
    kind: {
      site: {
        title: 'Para um site',
        lines: [
          '- Uma página funcional e responsiva em HTML e CSS: de 320 px de largura até dispositivos de grande formato, sem deslocamento horizontal, uma coluna nos dispositivos móveis; corpo do texto de 16 a 18 px, nada abaixo de 14 px; títulos de secção com pelo menos 32 px no computador.',
          '- A primeira área visível explica do que se trata e oferece uma ação principal. Evite a sequência automática de abertura, três funcionalidades, testemunhos e apelo à ação: cada secção deve ter composição e propósito próprios.',
          '- Tudo o que leva a um endereço é uma ligação <a href>, mesmo com aspeto de botão; as ligações para outros sites abrem num novo separador (rel="noopener noreferrer"). Cada ligação e botão tem estados visíveis ao passar o ponteiro e ao receber foco, sem se deslocar nem ocultar o texto, um cursor de ponteiro e uma área de interação de 44 px.',
          '- Quando houver paletas clara e escura, siga prefers-color-scheme e verifique o contraste em ambas.',
          '- Animação: breve (150 a 500 ms, transform e opacity), entradas uma só vez, sem movimento contínuo; respeite prefers-reduced-motion; conteúdo visível sem JavaScript.',
          '- Filetes, pontos, blocos e molduras em CSS, não em SVG nem em imagens; ícones de um único conjunto e com a mesma espessura de traço; HTML semântico, texto alternativo, rótulos acima dos campos.',
          '- Verifique a 320, 390, 768 e 1280 px.',
        ],
      },
      deck: {
        title: 'Para uma apresentação',
        lines: [
          '- Diapositivos em 16:9 (1920 × 1080). Comece pelo plano: para cada diapositivo, a função, o título, a mensagem numa frase e o elemento visual principal. Uma ideia por diapositivo.',
          '- Os títulos enunciam a mensagem («Reservas aumentaram 28 % desde maio», em vez de «Reservas»), numa ou duas linhas.',
          '- A 1920 px de largura: títulos de 56 a 96 px, corpo do texto com pelo menos 28 px, nada abaixo de 20 px, cerca de 40 palavras por diapositivo no máximo. Divida um diapositivo sobrecarregado em vez de reduzir o texto.',
          '- Uma única grelha e um único sistema de margens em todos os diapositivos; títulos e elementos recorrentes mantêm a posição.',
          '- Pelo menos quatro famílias de layouts em oito diapositivos, nunca o mesmo layout duas vezes seguidas; um diapositivo mais leve depois de um denso.',
          '- A partir de três números, use um gráfico com rótulos diretamente nos dados e destaque o valor principal; os passos tornam-se um fluxograma; um só número em destaque pode ocupar um diapositivo inteiro.',
          '- Cada diapositivo tem notas para quem apresenta: duas a quatro frases com o que dizer.',
          '- Termine com uma conclusão concreta: uma ação, um contacto ou uma data.',
        ],
      },
      poster: {
        title: 'Para um cartaz ou folheto',
        lines: [
          '- Entregue uma área de trabalho de tamanho fixo (por exemplo A3 vertical ou 1080 × 1350 px), não uma página com deslocamento.',
          '- Um elemento dominante, a imagem ou o título, e três níveis claros: título, informações essenciais e texto em corpo pequeno. Deve ser legível em meio segundo a 300 px de largura e a alguns metros de distância.',
          '- Um título de poucas palavras; data, local e forma de participar agrupados no ponto onde termina o percurso do olhar.',
          '- Uma ideia visual em vez de decoração: imagem e palavras formam uma única composição.',
          '- Todos os elementos importantes a pelo menos 5 % de distância dos limites; para impressão, acrescente 3 mm de sangria e mantenha o texto em corpo pequeno com pelo menos 8 pt.',
          '- Nenhum texto sobre zonas visualmente carregadas de uma imagem; contraste que resista à impressão e à luz do dia.',
        ],
      },
      social: {
        title: 'Para uma publicação nas redes sociais',
        lines: [
          '- Use o tamanho da plataforma: 1080 × 1080, 1080 × 1350 ou 1080 × 1920 para uma história (mantenha o texto essencial fora dos 220 px superiores e dos 300 px inferiores).',
          '- A publicação faz parar o movimento do dedo em meio segundo: um tema, uma mensagem, um título de três a oito palavras com pelo menos 80 px, nada abaixo de 24 px.',
          '- Um carrossel começa com uma chamada de atenção, apresenta uma ideia por diapositivo e termina com o próximo passo; um só sistema visual, uma composição diferente em cada diapositivo.',
          '- Contraste forte e poucas palavras; sem texto em corpo pequeno, nem ligações ou códigos QR que ninguém consegue usar num fluxo de publicações.',
        ],
      },
      doc: {
        title: 'Para um documento',
        lines: [
          '- Páginas A4 ou Carta com margens de 18 a 25 mm; corpo do texto de 10 a 12 pt, entrelinha de cerca de 1.45, linhas de 60 a 75 caracteres; níveis de títulos bem distintos, capazes de formar um índice.',
          '- O estilo sobressai na capa, nos títulos, nos filetes e nos apontamentos de cor; as páginas de texto mantêm-se sóbrias e legíveis e continuam a imprimir bem em tons de cinzento.',
          '- Abra com uma introdução curta que enuncie a mensagem; destaque em tamanho grande uma citação ou um número importante como ponto focal de uma página.',
          '- Tabelas com linhas de cabeçalho, números alinhados com as respetivas unidades e sem filetes verticais; figuras com legendas.',
          '- Títulos sempre junto do respetivo texto, sem linhas isoladas no início ou no fim da página; números de página e cabeçalho corrente.',
          '- Em HTML, acrescente CSS de impressão (tamanho e margens em @page).',
        ],
      },
      card: {
        title: 'Para um cartão',
        lines: [
          '- Um formato pequeno e fixo (convite de 5 × 7 in, cartão de felicitações, cartão de visita de 85 × 55 mm), com frente e, se necessário, um verso mais discreto.',
          '- Uma mensagem principal; informações essenciais (nomes, data, hora, local, como responder) agrupadas e bem legíveis, nada abaixo de 7 pt num cartão de visita ou 9 pt nos restantes casos.',
          '- Uma imagem ou um ornamento característico do estilo; composições centradas funcionam bem em convites e cartões de felicitações.',
          '- Mantenha o texto a 4 mm da linha de corte e acrescente 3 mm de sangria para impressão.',
        ],
      },
    },
  },
  subject:
    'Escreva cada instrução para imagem segundo este modelo, substituindo `{subject}` por uma frase simples que nomeie todos os elementos que devem aparecer, por exemplo: «Tema: uma natureza-morta sobre uma mesa: um bule redondo de cerâmica, dois copos pequenos e um livro fechado.» Sem texto, logótipos ou rostos nas imagens.',
}
