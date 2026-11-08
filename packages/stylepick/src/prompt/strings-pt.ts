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
  subject:
    'Escreva cada instrução para imagem segundo este modelo, substituindo `{subject}` por uma frase simples que nomeie todos os elementos que devem aparecer, por exemplo: «Tema: uma natureza-morta sobre uma mesa: um bule redondo de cerâmica, dois copos pequenos e um livro fechado.» Sem texto, logótipos ou rostos nas imagens.',
}
