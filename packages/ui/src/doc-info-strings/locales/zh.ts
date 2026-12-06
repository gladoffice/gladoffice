// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: '作者',
  authorName: '姓名',
  authorRole: '角色',
  addAuthor: '添加作者',
  removeAuthor: '移除',
  description: '描述',
  language: '语言',
  languageError: '请输入en或zh-Hans等语言标签，多个标签用逗号分隔。',
  limitError: '最多可输入100项，每项不超过4,096个字符。',
  license: '许可证',
  licenseError: '请输入SPDX许可证表达式，例如CC-BY-4.0或MIT OR Apache-2.0。',
  licenseText: '许可证文本',
  source: '来源',
  roleAuthor: '作者',
  roleComposer: '作曲者',
  roleLyricist: '作词者',
  roleArranger: '编曲者',
  roleArtist: '艺术家',
  roleEditor: '编辑',
  roleTranslator: '译者',
  roleIllustrator: '插画师',
} satisfies Record<keyof typeof en, string>
