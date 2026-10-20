// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Simplified Chinese (docs/spec/stylepick.md 8.1). */
import type { PromptKind, PromptStrings } from './style-prompt'

const KIND_ZH: Record<PromptKind, string> = {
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
  subject:
    '每张图片的提示词都按上述模板编写，将`{subject}`替换为一句直白的描述，列出所有必须出现的元素，例如：“Subject: a still life on a tabletop: a round ceramic teapot, two small cups and a closed book.”图片中不得出现文字、标志或人脸。',
}
