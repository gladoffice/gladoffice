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
  designmd: {
    title: '{name} — sistema de design',
    intro:
      'Este é o sistema de design do projeto. Todos os ecrãs, páginas e documentos do projeto seguem este ficheiro: use apenas estes tokens e regras e nunca invente cores, fontes, tamanhos ou efeitos novos.',
    colours: 'Tokens de cor',
    lightScheme: 'Tema claro',
    darkScheme: 'Tema escuro',
    oneScheme: 'Este estilo tem apenas um tema: mantenha estas cores também no modo escuro.',
    tokens: {
      bg: 'fundo da página',
      surface: 'painéis, cartões e campos de entrada',
      text: 'corpo do texto e títulos',
      'text-muted': 'texto secundário',
      primary:
        'cor principal: botões principais, formas de maior destaque, ligações onde o contraste o permita',
      secondary: 'segunda cor, em áreas menores',
      accent: 'terceira cor, nos apontamentos mais pequenos',
      border: 'filetes e contornos',
      'on-primary': 'texto e ícones sobre a cor principal',
    },
    css: 'Use-os sempre como propriedades personalizadas de CSS, nunca como valores diretos nos componentes:',
    pass: 'Pares de texto que cumprem AA (4.5:1); use texto apenas nestes pares:',
    pair: '{fg} sobre {bg}: {ratio}:1',
    typography: 'Tipografia',
    families: 'Use estas famílias em todo o texto:',
    scale:
      'Escala tipográfica: razão {ratio} sobre um corpo de texto de 16 px. Use apenas estes tamanhos:',
    scaleHead: '| Nível | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Título 1',
      h2: 'Título 2',
      h3: 'Título 3',
      h4: 'Título 4',
      body: 'Corpo do texto',
      small: 'Pequeno',
      caption: 'Legenda',
    },
    weights: 'Pesos: títulos {heading}, corpo do texto {body}, ênfase {bold}.',
    accentWeight: 'Citações e destaques: peso {accent}.',
    leading:
      'Entrelinhas: títulos {heading}, corpo do texto {body}, corpo do texto em chinês, japonês e coreano {cjk}.',
    space: 'Espaçamento, forma e profundidade',
    spacing:
      'Escala de espaçamento; o passo base é de {base} px. Cada margem, intervalo e preenchimento corresponde a um destes passos:',
    corners: 'Cantos: pequeno {sm}, médio {md}, grande {lg}, totalmente arredondado {full}.',
    pillCorners:
      'Os botões, os campos e os chips são totalmente arredondados; os cartões e as caixas de diálogo usam o canto grande.',
    border: 'Contorno: {border}.',
    noBorder: 'Contorno: nenhum; separe as áreas com a cor de superfície e o espaço.',
    shadows:
      'Sombras: {one} para os elementos elevados, {two} para as caixas de diálogo e os menus.',
    noShadow: 'Sombras: nenhuma; a profundidade vem apenas da cor e dos contornos.',
    rules: 'Filetes: {name} ({detail}).',
    surface: 'Superfícies: preenchimentos lisos.',
    glass:
      'Superfícies: painéis translúcidos sobre um fundo desfocado (`backdrop-filter: blur(16px)`), com o contorno como realce.',
    texture:
      'Textura: {texture}, apenas sobre o fundo da página, nunca por baixo de texto pequeno.',
    components: 'Componentes',
    componentsIntro:
      'Construa cada controlo a partir dos tokens acima. Todos os controlos têm estes estados:',
    states: {
      hover: 'Ao passar o rato: {hover}.',
      active: 'Ativo (premido): {active}.',
      focus: 'Focus-visible: {focus}; nunca o remova.',
      disabled: 'Desativado: {disabled}; sem efeito ao passar o rato.',
      selected: 'Selecionado: {selected}.',
    },
    parts: {
      primary: 'Botão principal',
      secondary: 'Botão secundário',
      ghost: 'Botão fantasma',
      input: 'Campos e seletores',
      card: 'Cartões',
      nav: 'Barra de navegação',
      chip: 'Etiquetas e chips',
      link: 'Ligações',
      table: 'Tabelas',
      dialog: 'Caixas de diálogo',
      icons: 'Ícones',
    },
    layout: 'Layout e design responsivo',
    patterns: 'Use estes padrões de página e alterne-os de página para página:',
    grid: 'Grelha: 12 colunas com {gutter} px de espaçamento; conteúdo com no máximo {max} px de largura, centrado.',
    breakpoints: 'Pontos de quebra:',
    steps: {
      small:
        'Abaixo de 640 px: uma coluna; cada título desce um nível; margens laterais de {margin} px.',
      medium: 'De 640 a 1023 px: até 6 colunas; a navegação recolhe-se num botão de menu.',
      large: 'De 1024 a 1279 px: 12 colunas e a barra de navegação completa.',
      wide: '1280 px ou mais: o conteúdo mantém-se em {max} px; só cresce o espaço à sua volta.',
    },
    pictures: 'Imagens',
    photos: 'Tratamento das fotografias: {photos}.',
    frames: 'Molduras: {name} ({detail}).',
    pattern: 'Instrução para um modelo de imagens; substitua {subject} pelo que a imagem mostra:',
    materials: 'Outros materiais',
    slides:
      'Diapositivos: 1920 × 1080 px; títulos de {title} px (Título 1 × 2); corpo do texto com pelo menos 24 px; uma ideia por diapositivo; alterne os padrões de página acima.',
    documents:
      'Documentos: corpo do texto de {body} pt; títulos de {h4}, {h3}, {h2} e {h1} pt; as mesmas cores e famílias.',
    posters:
      'Cartazes: defina primeiro o tamanho Display ({display} px com 1080 px de largura); tudo o resto é claramente mais pequeno.',
    never: 'Nunca',
    tokensOnly:
      'Nunca use cores, fontes, tamanhos, cantos ou sombras que não sejam um dos tokens acima.',
    failing: 'Nunca aplique texto {fg} sobre {bg}: {ratio}:1 não cumpre AA.',
  },
  forUserKind: (name, kind) =>
    `Crie ${kind === 'deck' || kind === 'social' ? 'uma' : 'um'} ${KIND_PT[kind]} no estilo ${name}.`,
  subject:
    'Escreva cada instrução para imagem segundo este modelo, substituindo `{subject}` por uma frase simples que nomeie todos os elementos que devem aparecer, por exemplo: «Tema: uma natureza-morta sobre uma mesa: um bule redondo de cerâmica, dois copos pequenos e um livro fechado.» Sem texto, logótipos ou rostos nas imagens.',
  video: {
    intro: 'Crie um vídeo no estilo {name}.',
    motion: 'Movimento',
    rules: 'Vídeo',
    personalities: {
      calm: 'Calmo: sem pressa e suave; nada salta. Suavização: ease-out.',
      smooth:
        'Fluido: os elementos deslizam cerca de 12 px até à posição final e assentam sem a ultrapassar. Suavização: cubic-bezier(0.22, 1, 0.36, 1), um ease-out acentuado.',
      spring:
        'Elástico: os elementos crescem a partir de 96 % com uma ligeira ultrapassagem e depois assentam. Suavização: do tipo mola.',
      'stop-motion':
        'Stop motion: cada movimento em 4 passos visíveis, como se fosse filmado fotograma a fotograma; cada elemento pousa com uma inclinação aleatória até 1°.',
      showcase:
        'Espetáculo: um movimento característico leva toda a energia; tudo o resto fica sereno. Suavização: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Títulos e números',
      text: 'Texto e botões',
      picture: 'Imagens',
      other: 'Ícones, gráficos e formas',
    },
    entrance: '{part} entram: {effect}, {ms} ms ({frames} fotogramas)',
    stagger:
      'Desfasamento de {ms} ms ({frames} fotogramas), para fora a partir do que causou o movimento; cada elemento começa quando o anterior vai a um terço.',
    exit: 'Saídas de {min}–{max} ms, 40–50 % mais curtas do que a entrada e com aceleração, ou a sair com a câmara; nunca um desvanecimento depois de uma pausa.',
    emphasis: 'Ênfase: {effect}, uma só vez, no número principal ou no apelo à ação.',
    noEmphasis: 'Ênfase pelo tamanho e pela cor, não pelo movimento.',
    transition:
      'Transição característica, tirada do meio próprio do estilo (o papel que se dobra ou rasga, a tinta que se espalha, uma foto que se abre através de um objeto nela): {effect}, {ms} ms ({frames} fotogramas), no corte que mais importa.',
    effects: {
      fade: 'fundido',
      'fly-up': 'subida até à posição, vinda de baixo',
      'fly-left': 'deslize vindo da esquerda',
      zoom: 'crescimento a partir de algo mais pequeno',
      wipe: 'varrimento',
      typewriter: 'escrita letra a letra',
      pulse: 'um pulso',
      grow: 'crescimento ligeiro e assentamento',
      teeter: 'um pequeno balanço de um lado para o outro',
      spin: 'uma volta completa',
    },
    transitions: {
      fade: 'a cor de fundo jorra de um objeto no ecrã e depois recua, revelando o plano seguinte',
      dissolve: 'um corte por correspondência numa forma ou cor que os dois planos partilham',
      push: 'o plano seguinte empurra o anterior para fora na direção em que as coisas já se movem',
      wipe: 'um varrimento feito por uma forma do próprio mundo da imagem (a borda de uma página, um traço, um objeto que atravessa o enquadramento)',
      zoom: 'a câmara atravessa um objeto (uma janela, uma letra, um ponto) e entra no plano seguinte',
      cover:
        'o plano seguinte desliza por cima do anterior atrás de um objeto que atravessa o enquadramento',
      uncover: 'o plano anterior desliza como uma página ou um cartão e revela o seguinte',
      split: 'o enquadramento abre-se ao longo de uma linha da imagem',
      morph: 'os elementos comuns deslocam-se para os seus novos lugares',
      circle: 'uma íris que se abre a partir de um objeto no ecrã (um sol, um ponto, uma lente)',
    },
    frame:
      'Formato: 16:9 (1920 × 1080) ou 9:16 (1080 × 1920), 30 fps. Mantenha o texto e os rostos na zona de segurança, a 5 % de distância de cada extremidade; em 9:16, deixe ainda livres os 15 % superiores e os 20 % inferiores, onde as aplicações colocam os botões.',
    shots:
      'Planos de {min}–{max} s; cada plano diz o que o sujeito faz (com um verbo de ação: «aparece» não é um). Alterne os layouts acima de plano para plano.',
    subject:
      'Filme um sujeito, não uma página: {subject}. O sujeito age em cada plano (desloca-se, gira, inclina-se, pousa) e conduz o olhar através dos cortes; em pelo menos metade dos planos, algo gira.',
    subjects: {
      photo: 'um recorte de uma só coisa real das fotos (um barco, uma chávena, uma bicicleta)',
      painting: 'um só objeto pintado (um barco, uma fruta, uma ave)',
      drawing: 'um só objeto desenhado a traço, que se desenha a si próprio',
      print:
        'um só motivo impresso, gravado como uma matriz ou um carimbo (uma ave, uma chave, um sol)',
      craft:
        'um só objeto de papel ou artesanal (uma ave de papel recortado, um barco dobrado, um coração cosido)',
      digital: 'um só objeto vetorial plano ou pictograma',
      'art-movement': 'um só objeto desenhado com as formas próprias do movimento',
      'east-asian': 'um só objeto pintado a pincel (um peixe, um ramo, a lua)',
      'world-folk': 'um só motivo popular (uma ave, uma flor, uma figura)',
      design:
        'um só objeto geométrico que se comporta como uma coisa real (um disco e um cabo: uma frigideira levantada, inclinada e pousada)',
      animation: 'uma só personagem ou um só adereço desenhado no estilo',
      genre: 'um só objeto emblemático do género',
      literature: 'um só objeto do mundo da história (um livro, um candeeiro, uma carta)',
      profession: 'uma só ferramenta ou um só produto do ofício',
      'world-contemporary': 'um só objeto das ruas e dos ecrãs dessa cultura',
    },
    craft: {
      photo:
        'Deixe a lente fazer o movimento: um avanço lento, uma passagem rente a algo próximo e desfocado, uma mudança de foco do perto ao longe. Uma foto que só cresce parece um slide: separe o assunto do fundo e mova os dois em velocidades diferentes. Som: o próprio lugar (vento, rua, sala), mãos nas coisas, no máximo um clique de obturador.',
      print:
        'Construa a imagem como uma prensa: uma tinta chapada por vez, um fio fora de registro, e então pressionada; as folhas se erguem, viram e se empilham sob uma câmera de frente para o papel. Sombras suaves e brilhos transformam tinta em luz: deixe-os de fora e faça cada cor chegar inteira. Som: o rolo, o baque da prensa, papel deslizando e rasgando.',
      'east-asian':
        'Deixe o vazio atuar: a câmera o percorre como a mão desenrola um pergaminho, e névoa, água ou fundo nu unem dois lugares. Ornamento de borda a borda não deixa para onde olhar: mova só uma coisa na parte aberta e deixe-a assentar antes do corte. Som: uma corda dedilhada ou uma batida de madeira cercada de silêncio, água, papel.',
      painting:
        'Deixe a tinta fazer a mudança: uma pincelada assenta uma forma, uma aguada se espalha, uma cor se infiltra sob a vizinha; a câmera chega perto da superfície, seja trama, relevo ou brilho. Textura que rasteja sobre uma forma em movimento parece filtro: prenda o grão ao suporte e as pinceladas ao seu objeto. Som: cerdas, água, um pano na superfície.',
      drawing:
        'Faça as marcas surgirem como a mão as faz (linha, ponto, esfregado, mancha), a forma principal antes dos detalhes, a câmera perto de onde caem. Um desenho que se traça em toda parte ao mesmo tempo parece de máquina: que um ponto conduza. A linha de um ser vivo pode tremer de desenho em desenho; a folha fica parada. Som: a ferramenta no suporte.',
      craft:
        'Mova as peças como os dedos fariam: deslizar, dobrar, girar na dobradiça, pousar, com uma breve pausa quando a mão solta; câmera baixa e próxima. Peça que desliza sem peso parece colada: mantenha uma luz fixa, à frente ou atrás, que responda a cada gesto, e deixe o papel vincar, a linha esticar, a argila amassar. Som: o material tocado, dobrado, batido de leve.',
      digital:
        'Mova pela regra que constrói a imagem: pixels saltam células inteiras, caracteres mudam no lugar, contornos se curvam pelos pontos, sólidos giram sob uma luz fixa. Pixels ou caracteres que giram ou escalam suavemente quebram a grade: redesenhe-os a cada passo e faça panorâmicas por células inteiras; no resto a câmera pode deslizar. Som: tons curtos e limpos, cliques, um zumbido baixo.',
      'art-movement':
        'Ponha em movimento a ideia do próprio movimento artístico: planos que se cruzam, pontos que formam uma figura, um corpo modelado que gira sob uma luz rasante. Uma tela conhecida sob zoom lento é slide de museu: crie uma cena nova com suas formas e faça-as agir uma após outra. Som: a ferramenta no suporte e um instrumento ou ruído da época.',
      'world-folk':
        'Deixe o padrão ser feito diante dos olhos: ele cresce na ordem em que é tecido, bordado, entalhado ou pintado, e a câmera segue uma borda e depois abre para o todo. Um motivo deformado ou misturado ao de outra região perde o sentido: mova-o inteiro e mantenha a simetria. Som: o tear, a agulha, o cinzel ou o pincel trabalhando, um pátio ao fundo.',
      design:
        'Mova por construção: as partes deslizam pelos eixos do layout, travam, dividem-se, giram num pivô real; a câmera corre reta por uma borda ou sobe uma parede. Quando tudo se move, a ordem se perde: mova uma, deixe as outras responderem e termine o plano num quadro que valha como pôster. Som: cliques secos, um trinco, madeira, vidro ou aço.',
      animation:
        'Mova de pose em pose: um pequeno impulso, uma mudança rápida e então uma pausa em que só olhos, cabelo ou tecido se mexem, enquanto o fundo corre no próprio ritmo. Uma figura suavizada por igual parece flutuar: o peso lidera e as partes soltas seguem atrás. Sem figura, as marcas saltam e mudam de quadro a quadro. Som: passos, tecido, uma batida exata por contato.',
      genre:
        'Deixe a luz criar o clima antes de qualquer objeto: ela varre, cintila, treme ou falha, e o assunto responde; a câmera descobre as coisas atrás de uma quina ou seguindo um rastro. Todos os adereços do gênero de uma vez são uma loja de fantasias: uma pista por plano e o resto fora de quadro. Som: a sala ou o tempo, depois um ruído ainda sem explicação.',
      literature:
        'Conte pelo que as pessoas deixam: uma porta entreaberta, vapor sobre uma xícara, uma lâmpada se apagando; a câmera vai de um detalhe ao seu sentido, e um corte responde a uma pergunta ou a adia. Imagem que repete as palavras ao lado não acrescenta nada: mostre o momento antes ou depois. Som: uma página, uma caneta, passos ao lado, depois silêncio.',
      profession:
        'Mostre o trabalho na ordem verdadeira: a ferramenta pega, faz uma coisa exata, e o resultado fica à vista; a câmera vai da bancada ao ponto de contato e volta. Apertos de mão e ícones flutuantes servem a qualquer ofício: filme o único gesto que só este faz, à luz do próprio local de trabalho. Som: essa ferramenta no seu material, a sala em atividade.',
      'world-contemporary':
        'Mova como o lugar se move: um letreiro acende parte por parte, um painel pintado passa rolando, uma porta de enrolar sobe, uma etiqueta é colada com um tapa; a câmera passa na altura dos olhos e para numa coisa. Um monte de símbolos nacionais é banca de lembranças: escolha um objeto do dia a dia e deixe cores e desgaste dizerem o lugar. Som: trânsito, vozes, um rádio.',
    },
  },
  check: {
    strongest:
      'Reserve os recursos mais marcantes do estilo para um único ponto de atenção inicial. Mantenha o corpo do texto e os detalhes pequenos simples e legíveis.',
    share: 'cerca de {pct} %',
    ratio: 'Escala tipográfica: cada tamanho é {ratio} vezes o tamanho imediatamente menor.',
    tiers: {
      display: 'Destaques',
      heading: 'Títulos',
      label: 'Rótulos',
      body: 'Corpo do texto',
    },
    cases: {
      upper: 'tudo em maiúsculas',
      lower: 'tudo em minúsculas',
      title: 'iniciais maiúsculas de título',
      sentence: 'maiúsculas como em uma frase',
      'small-caps': 'versaletes',
    },
    tier: '{tier}: {case}, espaçamento de letras {tracking} em, altura de linha {leading}',
    title: 'Antes de concluir, confira',
    colours: 'Apenas estas cores:',
    shares: 'Apenas estas cores, cada uma abrangendo aproximadamente a proporção indicada da área:',
    fonts: 'Apenas estas fontes e pesos: {fonts}.',
    pairs: 'Corpo do texto apenas nestes pares de cores (4.5:1):',
    large:
      'Títulos e textos grandes também podem usar estes pares com pelo menos 3:1 de contraste:',
    pair: '{fg} sobre {bg} ({ratio}:1)',
    buttons:
      'Rótulos de botão sobre {bg}: nenhuma cor atinge 4.5:1; a melhor é {fg}, com {ratio}:1, então use texto grande e em negrito.',
    avoid: 'Nada disto',
    preview:
      'Se puder visualizar ou renderizar o resultado, examine-o e corrija tudo o que estiver fora destas regras.',
  },
  never: {
    items: {
      colour: 'Paletas de cores',
      fonts: 'Combinações de fontes',
      layout: 'Layouts',
      motion: 'Movimento',
      texture: 'Texturas',
      ornaments: 'Ornamentos',
      charts: 'Estilos de gráficos',
    },
    hues: 'Uma cor principal ou de destaque nestes tons: {hues}',
    hue: {
      red: 'vermelho',
      orange: 'laranja',
      yellow: 'amarelo',
      green: 'verde',
      cyan: 'ciano',
      blue: 'azul',
      purple: 'roxo',
      pink: 'rosa',
    },
    flags: {
      gradient: 'Preenchimentos em degradê',
      shadow: 'Sombras de qualquer tipo',
      'soft-shadow': 'Sombras suaves e difusas (sombras duras e deslocadas são permitidas)',
      glow: 'Brilhos',
    },
    rounded: 'Cantos arredondados',
    radius: 'Cantos arredondados com raio maior que {pct} % do lado menor',
  },
}
