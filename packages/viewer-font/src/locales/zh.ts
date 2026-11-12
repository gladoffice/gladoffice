// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: '字体视图',
  info: '信息',
  sample: '预览',
  glyphs: '字形',
  family: '字体系列',
  style: '样式',
  version: '版本',
  designer: '设计师',
  license: '许可协议',
  glyphCount: '字形',
  unitsPerEm: '每em单位数',
  scripts: '文字系统',
  axes: '可变轴',
  sampleText: '预览文字',
  sampleDefault: '敏捷的棕色狐狸跳过了那只懒狗',
  noGlyphs: '此字体没有映射任何字符。',
  copied: '已复制{char}',
  unknown: '此文件不是GladOffice可读取的字体。',
  collection: '不支持字体集合。',
  corrupt: '字体已损坏，无法读取。',
} satisfies Record<keyof typeof en, string>
