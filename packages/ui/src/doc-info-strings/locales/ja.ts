// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: '作成者',
  authorName: '名前',
  authorRole: '役割',
  addAuthor: '作成者を追加',
  removeAuthor: '削除',
  description: '説明',
  language: '言語',
  languageError: 'enやzh-Hansなどの言語タグをカンマで区切って入力してください。',
  limitError: '各項目は4,096文字以内で、最大100件まで入力できます。',
  license: 'ライセンス',
  licenseError: 'CC-BY-4.0やMIT OR Apache-2.0などのSPDXライセンス式を入力してください。',
  licenseText: 'ライセンス本文',
  source: '出典',
  roleAuthor: '著作者',
  roleComposer: '作曲者',
  roleLyricist: '作詞者',
  roleArranger: '編曲者',
  roleArtist: 'アーティスト',
  roleEditor: '編集者',
  roleTranslator: '翻訳者',
  roleIllustrator: 'イラストレーター',
} satisfies Record<keyof typeof en, string>
