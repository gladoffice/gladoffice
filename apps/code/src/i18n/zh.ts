// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: '自动换行',
  preview: '预览',
  find: '查找',
  syntax: '语法',
  plainText: '纯文本',
  position: '行{line}，列{col}',
  print: '打印…',
  exportWord: '导出为Word…',
  checkSpelling: '检查拼写',
  outline: '大纲',
  noHeadings: '暂无标题',
  diagram: '图示',
  previewOf: '{name}的预览',
  remoteNotLoaded: '此预览不加载来自其他网站的内容。',
  editorLabel: '{name}的文本',
  notText: '“{name}”不是UTF-8或UTF-16编码的文本文件，因此无法在此编辑。',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
