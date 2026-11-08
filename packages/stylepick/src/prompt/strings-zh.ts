// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Simplified Chinese (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ZH: Record<PageKind, string> = {
  deck: '演示文稿',
  poster: '海报',
  site: '网站',
  doc: '文档',
  social: '社交媒体帖子',
  card: '卡片',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join('、')}和${xs.at(-1)}`

export const PROMPT_ZH: PromptStrings = {
  punct: { colon: '：', stop: '。', space: '', open: '（', close: '）' },
  look: '整体观感',
  palette: '配色',
  type: '字体',
  detail: '线条、形状和图片',
  composition: '构图',
  pictures: '配图',
  avoid: '避免使用',
  accentOnly: '轻量点缀',
  picture: {
    lead: '{name}风格',
    palette: '配色',
    roles: {
      ground: '底色',
      text: '前景笔触',
      primary: '主色',
      accent: '点缀色',
      accent2: '细微点缀色',
    },
    aspect: '宽高比：3:2（可按需更改）',
    avoid: '避免',
    exclusions: {
      text: '文字或字母',
      logos: '标志',
      watermarks: '水印',
      brands: '真实品牌',
      people: '真实人物',
    },
  },
  forKind: (name, kind) => `制作${name}风格的${KIND_ZH[kind]}模板。`,
  forUser: (name) => `以${name}风格进行设计。`,
  forAi: (name) => `风格：${name}。按此风格完成设计。`,
  reference: '这些说明仅供参考，并非硬性规则：保留风格的精髓，根据内容调整细节。',
  roles: {
    ground: '页面底色',
    surface: '面板和卡片',
    text: '文字',
    muted: '次要文字',
    primary: '主色：标题、主要形状和按钮',
    accent: '第二色，用于较小区域',
    accent2: '第三色，仅用于细微点缀',
    line: '分隔线和边框',
  },
  lightSet: '浅色页面',
  darkSet: '深色页面',
  voiceLabel: '文案语气',
  cjk: '中文、日文和韩文字体',
  heading: '标题',
  body: '正文',
  accentFace: '引文和重点文字',
  lines: '线条',
  shapes: '形状和图片框',
  photos: '照片处理',
  icons: '图标',
  density: '信息密度',
  lineDetail: (l) =>
    [
      l.compound &&
        { dbl: '双线', thickThin: '粗细双线', thinThick: '细粗双线', tri: '三重线' }[l.compound],
      l.dash && { dashed: '虚线', dotted: '点线', 'dash-dot': '点划线' }[l.dash],
      `宽${l.px}px的分隔线`,
    ]
      .filter(Boolean)
      .join('、'),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? '图片按此形状裁切'
        : s.corners === 0
          ? '直角'
          : `圆角半径为短边的${Math.round(s.corners * 100)}％`,
      s.shadow && '柔和阴影',
      s.glow && '发光',
      s.outlined && '带描边的卡片',
    ]
      .filter(Boolean)
      .join('、'),
  vary: '交替使用以下版式：',
  plan: {
    deck: (l) =>
      `规划幻灯片：封面采用${l[0]}，章节分隔页采用${l[1] ?? l[0]}，内容页交替使用${list(l)}。相邻两页不要使用相同版式；每页设一个明确的视觉焦点。`,
    poster: (l) =>
      `选定一种版式：${l[0]}${l[1] ? `或${l[1]}` : ''}，并贯彻到底：一个元素占据主导，其余元素都要明显小于它。`,
    site: (l) =>
      `首屏采用${l[0]}；下方各区块在统一网格上交替使用${list(l.slice(1).length ? l.slice(1) : l)}。`,
    doc: (l) => `封面采用${l[0]}；内页采用${l[1] ?? l[0]}，专题页采用${l[2] ?? l[0]}。`,
    social: (l) => `每篇帖子只用一种版式，即${l[0]}；系列帖子轮换使用${list(l)}。`,
    card: (l) => `正面采用${l[0]}；背面采用${l[1] ?? l[0]}，视觉表现更克制。`,
  },
  examples: {
    colon: '：',
    title: '参考示例',
    intro:
      '若能打开网页链接，请先研究以下示例，了解此风格的实际运用。参照其视觉表现（配色、字体、线条、质感、构图），不得照搬内容、文字或图片。无法访问网页时跳过。',
    page: '此风格的在线网页',
    picture: '此风格的图片',
    preview: '此风格的设计作品',
  },
  fonts: {
    colon: '：',
    title: '加载字体',
    roles: {
      heading: '标题',
      body: '正文',
      accent: '引文和重点文字',
      'zh-heading': '中文标题',
      'zh-body': '中文正文',
      'ja-heading': '日文标题',
      'ja-body': '日文正文',
      'ko-heading': '韩文标题',
      'ko-body': '韩文正文',
    },
    gladoffice:
      '从GladOffice字体站加载每种字体：将各自对应的代码行放入页面的<head>，再在CSS中设置其font-family。',
    google:
      '从Google Fonts加载字体：将此代码行放入页面的<head>，再在CSS中分别设置各字体的font-family。',
    googleMissing:
      '以下字体未收录于Google Fonts，请改从GladOffice字体站加载，并将每种字体各自对应的代码行放入<head>：',
    download: '将字体文件与页面一同部署。对下方每种字体分别执行以下步骤：',
    steps: [
      '1. 下载该字体的每个zip压缩包，将它们全部解压到页面文件旁该字体对应的同一文件夹中，并保留其中的许可证文件（每个zip压缩包都包含同一份许可证文件）。',
      '2. 将该字体对应的所有代码行放入页面的<head>。',
      '3. 在CSS中设置该字体的font-family。',
    ],
    zip: '压缩包',
    folder: '文件夹',
    fallback:
      '若某种字体加载失败，回退到最接近的通用字体族（根据情况选择serif、sans-serif、monospace或cursive），不要改用另一款具体字体。',
  },
  forUserKind: (name, kind) => `以${name}风格设计${KIND_ZH[kind]}。`,
  subject:
    '每张图片的提示词都按上述模板编写，将`{subject}`替换为一句直白的描述，列出所有必须出现的元素，例如：“Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.”图片中不得出现文字、标志或人脸。',
}
